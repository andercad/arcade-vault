import type { Request, Response as ExpressResponse } from 'express';
import { createNeonAuth, SESSION_COOKIE, type NeonAuthEnv } from './neon-auth';

const env: NeonAuthEnv = {
  baseUrl: 'https://auth.test/neondb/auth/',
  siteUrl: 'https://arcade.test',
  secureCookies: false,
};

const TOKEN = 'abc.def%3D';

function fakeReq(cookie?: string, headers: Record<string, string> = {}): Request {
  return { headers: { ...(cookie ? { cookie } : {}), ...headers } } as unknown as Request;
}

function fakeRes(): { res: ExpressResponse; cookies: string[] } {
  const cookies: string[] = [];
  const res = { append: (_name: string, value: string) => cookies.push(value) };
  return { res: res as unknown as ExpressResponse, cookies };
}

function reply(body: unknown, init: { status?: number; cookies?: string[] } = {}): Response {
  const headers = new Headers({ 'content-type': 'application/json' });
  for (const c of init.cookies ?? []) headers.append('set-cookie', c);
  return new Response(JSON.stringify(body), { status: init.status ?? 200, headers });
}

const user = {
  id: 'u1',
  email: 'a@b.c',
  name: 'ANDER',
  image: 'https://img.test/a.png',
  emailVerified: true,
};

describe('createNeonAuth', () => {
  describe('getSession', () => {
    afterEach(() => vi.unstubAllEnvs());

    it('sin cookie no llama a Neon Auth', async () => {
      const fetchImpl = vi.fn();
      const { res } = fakeRes();
      const auth = createNeonAuth(env, fakeReq(), res, fetchImpl);
      expect(await auth.getSession()).toEqual({ data: null, error: null });
      expect(fetchImpl).not.toHaveBeenCalled();
    });

    it('con cookie reenvía token, Origin e IP de confianza y mapea el usuario', async () => {
      vi.stubEnv('VERCEL', '1');
      const fetchImpl = vi.fn().mockResolvedValue(reply({ session: {}, user }));
      const { res, cookies } = fakeRes();
      const req = fakeReq(`x=1; ${SESSION_COOKIE}=${TOKEN}`, { 'x-real-ip': '2.2.2.2' });
      const result = await createNeonAuth(env, req, res, fetchImpl).getSession();

      expect(result).toEqual({ data: user, error: null });
      const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
      expect(url).toBe('https://auth.test/neondb/auth/get-session');
      expect(init.method).toBe('GET');
      expect(init.headers).toEqual({
        Origin: 'https://arcade.test',
        Cookie: `__Secure-neon-auth.session_token=${TOKEN}`,
        'X-Forwarded-For': '2.2.2.2',
      });
      expect(cookies).toEqual([]);
    });

    it('no usa un valor de cookie con forma de inyección', async () => {
      const fetchImpl = vi.fn();
      const { res } = fakeRes();
      const req = fakeReq(`${SESSION_COOKIE}=a b`);
      expect(await createNeonAuth(env, req, res, fetchImpl).getSession()).toEqual({
        data: null,
        error: null,
      });
      expect(fetchImpl).not.toHaveBeenCalled();
    });

    it('sesión renovada: varias Set-Cookie intactas (con Expires) y cookie del BFF', async () => {
      const expires = new Date(Date.now() + 3600_000).toUTCString();
      const fetchImpl = vi.fn().mockResolvedValue(
        reply(
          { session: {}, user },
          {
            cookies: [
              `__Secure-neon-auth.session_data=zzz; Path=/; Max-Age=300`,
              `__Secure-neon-auth.session_token=new.tok; Path=/; Expires=${expires}; HttpOnly`,
            ],
          },
        ),
      );
      const { res, cookies } = fakeRes();
      const auth = createNeonAuth(
        { ...env, secureCookies: true },
        fakeReq(`${SESSION_COOKIE}=${TOKEN}`),
        res,
        fetchImpl,
      );
      await auth.getSession();

      expect(cookies).toHaveLength(1);
      expect(cookies[0]).toMatch(
        new RegExp(`^${SESSION_COOKIE}=new\\.tok; Path=/; Max-Age=(3599|3600)`),
      );
      expect(cookies[0]).toContain('HttpOnly');
      expect(cookies[0]).toContain('SameSite=Lax');
      expect(cookies[0]).toContain('Secure');
    });

    it('Max-Age manda sobre Expires', async () => {
      const fetchImpl = vi.fn().mockResolvedValue(
        reply(
          { user },
          {
            cookies: [
              'neon-auth.session_token=t; Max-Age=60; Expires=Wed, 21 Oct 2099 07:28:00 GMT',
            ],
          },
        ),
      );
      const { res, cookies } = fakeRes();
      await createNeonAuth(env, fakeReq(`${SESSION_COOKIE}=${TOKEN}`), res, fetchImpl).getSession();
      expect(cookies[0]).toContain('Max-Age=60');
      expect(cookies[0]).not.toContain('Secure');
    });

    it('respuesta sin usuario (token caducado) → sin sesión y borra la cookie', async () => {
      const fetchImpl = vi.fn().mockResolvedValue(reply(null));
      const { res, cookies } = fakeRes();
      const auth = createNeonAuth(env, fakeReq(`${SESSION_COOKIE}=${TOKEN}`), res, fetchImpl);
      expect(await auth.getSession()).toEqual({ data: null, error: null });
      expect(cookies[0]).toContain(`${SESSION_COOKIE}=;`);
      expect(cookies[0]).toContain('Max-Age=0');
    });

    it('error HTTP → AuthError normalizado', async () => {
      const fetchImpl = vi
        .fn()
        .mockResolvedValue(reply({ code: 'INVALID_ORIGIN', message: 'x' }, { status: 403 }));
      const { res } = fakeRes();
      const auth = createNeonAuth(env, fakeReq(`${SESSION_COOKIE}=${TOKEN}`), res, fetchImpl);
      expect(await auth.getSession()).toEqual({
        data: null,
        error: { code: 'INVALID_ORIGIN', status: 403 },
      });
    });

    it('cuerpo de error sin código → UNKNOWN_ERROR', async () => {
      const fetchImpl = vi.fn().mockResolvedValue(new Response('boom', { status: 500 }));
      const { res } = fakeRes();
      const auth = createNeonAuth(env, fakeReq(`${SESSION_COOKIE}=${TOKEN}`), res, fetchImpl);
      expect((await auth.getSession()).error).toEqual({ code: 'UNKNOWN_ERROR', status: 500 });
    });

    it('fallo de red → NETWORK_ERROR', async () => {
      const fetchImpl = vi.fn().mockRejectedValue(new Error('down'));
      const { res } = fakeRes();
      const auth = createNeonAuth(env, fakeReq(`${SESSION_COOKIE}=${TOKEN}`), res, fetchImpl);
      expect((await auth.getSession()).error).toEqual({ code: 'NETWORK_ERROR', status: 502 });
    });
  });

  describe('signOut', () => {
    it('sin cookie no llama a Neon Auth', async () => {
      const fetchImpl = vi.fn();
      const { res, cookies } = fakeRes();
      expect(await createNeonAuth(env, fakeReq(), res, fetchImpl).signOut()).toEqual({
        data: null,
        error: null,
      });
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(cookies).toEqual([]);
    });

    it('cierra la sesión y borra la cookie', async () => {
      const fetchImpl = vi.fn().mockResolvedValue(reply({ success: true }));
      const { res, cookies } = fakeRes();
      const auth = createNeonAuth(env, fakeReq(`${SESSION_COOKIE}=${TOKEN}`), res, fetchImpl);
      expect(await auth.signOut()).toEqual({ data: null, error: null });
      const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
      expect(url).toBe('https://auth.test/neondb/auth/sign-out');
      expect(init.method).toBe('POST');
      expect(init.body).toBe('{}');
      expect(cookies.at(-1)).toContain('Max-Age=0');
    });

    it('borra la cookie aunque Neon Auth falle', async () => {
      const fetchImpl = vi.fn().mockRejectedValue(new Error('down'));
      const { res, cookies } = fakeRes();
      const auth = createNeonAuth(env, fakeReq(`${SESSION_COOKIE}=${TOKEN}`), res, fetchImpl);
      expect((await auth.signOut()).error?.code).toBe('NETWORK_ERROR');
      expect(cookies.at(-1)).toContain('Max-Age=0');
    });
  });

  describe('changePassword', () => {
    it('envía la actual y la nueva con la sesión y revoca las otras sesiones', async () => {
      const fetchImpl = vi.fn().mockResolvedValue(reply({ status: true }));
      const { res } = fakeRes();
      const auth = createNeonAuth(env, fakeReq(`${SESSION_COOKIE}=${TOKEN}`), res, fetchImpl);
      expect(await auth.changePassword({ current: 'Vieja1!x', password: 'Nueva2@y' })).toEqual({
        data: null,
        error: null,
      });
      const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
      expect(url).toBe('https://auth.test/neondb/auth/change-password');
      expect(JSON.parse(init.body as string)).toEqual({
        currentPassword: 'Vieja1!x',
        newPassword: 'Nueva2@y',
        revokeOtherSessions: true,
      });
      expect((init.headers as Record<string, string>)['Cookie']).toContain(TOKEN);
    });

    it('contraseña actual errónea → AuthError INVALID_PASSWORD', async () => {
      const fetchImpl = vi
        .fn()
        .mockResolvedValue(reply({ code: 'INVALID_PASSWORD' }, { status: 400 }));
      const auth = createNeonAuth(
        env,
        fakeReq(`${SESSION_COOKIE}=${TOKEN}`),
        fakeRes().res,
        fetchImpl,
      );
      expect((await auth.changePassword({ current: 'x', password: 'y' })).error).toEqual({
        code: 'INVALID_PASSWORD',
        status: 400,
      });
    });
  });

  describe('deleteUser', () => {
    const platformEnv: NeonAuthEnv = {
      ...env,
      platform: { apiKey: 'key', projectId: 'proj 1', branchId: 'br-1' },
    };

    it('DELETE a la API de plataforma con Bearer y ids codificados', async () => {
      const fetchImpl = vi.fn().mockResolvedValue(reply({ user: {} }));
      const auth = createNeonAuth(platformEnv, fakeReq(), fakeRes().res, fetchImpl);
      expect(await auth.deleteUser('u/1')).toEqual({ data: null, error: null });
      const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
      expect(url).toBe(
        'https://console.neon.tech/api/v2/projects/proj%201/branches/br-1/auth/users/u%2F1',
      );
      expect(init).toEqual({ method: 'DELETE', headers: { Authorization: 'Bearer key' } });
    });

    it('404 (usuario ya borrado) cuenta como éxito', async () => {
      const fetchImpl = vi.fn().mockResolvedValue(reply({}, { status: 404 }));
      const auth = createNeonAuth(platformEnv, fakeReq(), fakeRes().res, fetchImpl);
      expect(await auth.deleteUser('u1')).toEqual({ data: null, error: null });
    });

    it('otro estado o fallo de red → error normalizado', async () => {
      const server = vi.fn().mockResolvedValue(reply({}, { status: 403 }));
      expect(
        (await createNeonAuth(platformEnv, fakeReq(), fakeRes().res, server).deleteUser('u1'))
          .error,
      ).toEqual({ code: 'UNKNOWN_ERROR', status: 403 });
      const network = vi.fn().mockRejectedValue(new Error('down'));
      expect(
        (await createNeonAuth(platformEnv, fakeReq(), fakeRes().res, network).deleteUser('u1'))
          .error?.code,
      ).toBe('NETWORK_ERROR');
    });

    it('sin configuración de plataforma no llama a la red', async () => {
      const fetchImpl = vi.fn();
      const result = await createNeonAuth(env, fakeReq(), fakeRes().res, fetchImpl).deleteUser(
        'u1',
      );
      expect(result.error?.code).toBe('PLATFORM_NOT_CONFIGURED');
      expect(fetchImpl).not.toHaveBeenCalled();
    });
  });

  describe('clearSession', () => {
    it('borra la cookie del BFF sin llamar a Neon Auth', () => {
      const fetchImpl = vi.fn();
      const { res, cookies } = fakeRes();
      createNeonAuth(env, fakeReq(`${SESSION_COOKIE}=${TOKEN}`), res, fetchImpl).clearSession();
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(cookies).toHaveLength(1);
      expect(cookies[0]).toContain(`${SESSION_COOKIE}=;`);
      expect(cookies[0]).toContain('Max-Age=0');
    });
  });

  describe('registro, acceso y códigos (OTP)', () => {
    const anon = (fetchImpl: ReturnType<typeof vi.fn>) =>
      createNeonAuth(env, fakeReq(), fakeRes().res, fetchImpl as unknown as typeof fetch);

    const lastCall = (fetchImpl: ReturnType<typeof vi.fn>) =>
      fetchImpl.mock.calls[0] as [string, RequestInit];

    it('signUp sin token → hasSession false; con token → true', async () => {
      const without = vi.fn().mockResolvedValue(reply({ token: null, user }));
      expect(await anon(without).signUp({ email: 'a@b.c', password: 'p', name: 'ANA' })).toEqual({
        data: { hasSession: false },
        error: null,
      });
      const [url, init] = lastCall(without);
      expect(url).toBe('https://auth.test/neondb/auth/sign-up/email');
      expect(init.method).toBe('POST');
      expect(init.body).toBe(JSON.stringify({ email: 'a@b.c', password: 'p', name: 'ANA' }));
      expect(init.headers).toEqual({
        Origin: 'https://arcade.test',
        'Content-Type': 'application/json',
      });

      const withToken = vi.fn().mockResolvedValue(reply({ token: 't', user }));
      const result = await anon(withToken).signUp({ email: 'a@b.c', password: 'p', name: 'ANA' });
      expect(result.data).toEqual({ hasSession: true });
    });

    it('signUp con usuario duplicado → AuthError', async () => {
      const fetchImpl = vi
        .fn()
        .mockResolvedValue(
          reply({ code: 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL' }, { status: 422 }),
        );
      const result = await anon(fetchImpl).signUp({ email: 'a@b.c', password: 'p', name: 'ANA' });
      expect(result.error).toEqual({ code: 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL', status: 422 });
    });

    it('signIn guarda el token de sesión en la cookie del BFF', async () => {
      const fetchImpl = vi
        .fn()
        .mockResolvedValue(
          reply({ user }, { cookies: ['__Secure-neon-auth.session_token=tok.1; Max-Age=600'] }),
        );
      const { res, cookies } = fakeRes();
      const auth = createNeonAuth(env, fakeReq(), res, fetchImpl);
      expect(await auth.signIn({ email: 'a@b.c', password: 'p' })).toEqual({
        data: null,
        error: null,
      });
      expect(lastCall(fetchImpl)[0]).toBe('https://auth.test/neondb/auth/sign-in/email');
      expect(cookies[0]).toContain(`${SESSION_COOKIE}=tok.1; Path=/; Max-Age=600`);
    });

    it('signIn sin verificar → EMAIL_NOT_VERIFIED y sin cookie', async () => {
      const fetchImpl = vi
        .fn()
        .mockResolvedValue(reply({ code: 'EMAIL_NOT_VERIFIED' }, { status: 403 }));
      const { res, cookies } = fakeRes();
      const result = await createNeonAuth(env, fakeReq(), res, fetchImpl).signIn({
        email: 'a@b.c',
        password: 'p',
      });
      expect(result.error).toEqual({ code: 'EMAIL_NOT_VERIFIED', status: 403 });
      expect(cookies).toEqual([]);
    });

    it.each([
      [
        'sendVerificationOtp',
        '/email-otp/send-verification-otp',
        { email: 'a@b.c', type: 'email-verification' },
      ],
      ['requestPasswordResetOtp', '/email-otp/request-password-reset', { email: 'a@b.c' }],
    ] as const)('%s → POST %s', async (method, path, body) => {
      const fetchImpl = vi.fn().mockResolvedValue(reply({ success: true }));
      expect(await anon(fetchImpl)[method]('a@b.c')).toEqual({ data: null, error: null });
      const [url, init] = lastCall(fetchImpl);
      expect(url).toBe(`https://auth.test/neondb/auth${path}`);
      expect(init.body).toBe(JSON.stringify(body));
    });

    it('verifyEmailOtp abre sesión con la cookie emitida', async () => {
      const fetchImpl = vi
        .fn()
        .mockResolvedValue(
          reply(
            { status: true },
            { cookies: ['__Secure-neon-auth.session_token=v.1; Max-Age=60'] },
          ),
        );
      const { res, cookies } = fakeRes();
      const auth = createNeonAuth(env, fakeReq(), res, fetchImpl);
      expect(await auth.verifyEmailOtp('a@b.c', '123456')).toEqual({ data: null, error: null });
      const [url, init] = lastCall(fetchImpl);
      expect(url).toBe('https://auth.test/neondb/auth/email-otp/verify-email');
      expect(init.body).toBe(JSON.stringify({ email: 'a@b.c', otp: '123456' }));
      expect(cookies[0]).toContain(`${SESSION_COOKIE}=v.1`);
    });

    it('verifyEmailOtp con código malo → INVALID_OTP', async () => {
      const fetchImpl = vi.fn().mockResolvedValue(reply({ code: 'INVALID_OTP' }, { status: 400 }));
      expect((await anon(fetchImpl).verifyEmailOtp('a@b.c', '000000')).error).toEqual({
        code: 'INVALID_OTP',
        status: 400,
      });
    });

    it('resetPasswordWithOtp envía email, código y contraseña sin abrir sesión', async () => {
      const fetchImpl = vi.fn().mockResolvedValue(reply({ success: true }));
      const { res, cookies } = fakeRes();
      const auth = createNeonAuth(env, fakeReq(), res, fetchImpl);
      expect(await auth.resetPasswordWithOtp('a@b.c', '123456', 'Aa1!aaaa')).toEqual({
        data: null,
        error: null,
      });
      const [url, init] = lastCall(fetchImpl);
      expect(url).toBe('https://auth.test/neondb/auth/email-otp/reset-password');
      expect(init.body).toBe(
        JSON.stringify({ email: 'a@b.c', otp: '123456', password: 'Aa1!aaaa' }),
      );
      expect(cookies).toEqual([]);
    });

    it('fallo de red en una llamada de código → NETWORK_ERROR', async () => {
      const fetchImpl = vi.fn().mockRejectedValue(new Error('down'));
      expect((await anon(fetchImpl).sendVerificationOtp('a@b.c')).error?.code).toBe(
        'NETWORK_ERROR',
      );
    });
  });

  describe('OAuth (Google y GitHub)', () => {
    const challengeCookies = [
      '__Secure-neon-auth.session_challenge=ch.1; Max-Age=600; Path=/; HttpOnly; Secure',
      '__Secure-neon-auth.session_challange=ch.1; Max-Age=600; Path=/; HttpOnly; Secure',
    ];

    it('socialSignInUrl devuelve la URL y guarda el reto en la cookie del BFF', async () => {
      const url = 'https://auth.test/neondb/auth/sign-in/social/init?token=t';
      const fetchImpl = vi.fn().mockResolvedValue(reply({ url }, { cookies: challengeCookies }));
      const { res, cookies } = fakeRes();
      const auth = createNeonAuth(env, fakeReq(), res, fetchImpl);

      expect(await auth.socialSignInUrl('github')).toEqual({ data: { url }, error: null });
      const [target, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
      expect(target).toBe('https://auth.test/neondb/auth/sign-in/social');
      expect(JSON.parse(init.body as string)).toEqual({
        provider: 'github',
        callbackURL: 'https://arcade.test/auth/callback',
        errorCallbackURL: 'https://arcade.test/auth/callback?error=oauth',
      });
      expect(cookies).toHaveLength(1);
      expect(cookies[0]).toContain('av_oauth=ch.1; Path=/; Max-Age=600; HttpOnly; SameSite=Lax');
    });

    it('socialSignInUrl con proveedor no habilitado → AuthError', async () => {
      const fetchImpl = vi
        .fn()
        .mockResolvedValue(reply({ code: 'PROVIDER_NOT_SUPPORTED' }, { status: 400 }));
      const { res } = fakeRes();
      const result = await createNeonAuth(env, fakeReq(), res, fetchImpl).socialSignInUrl('github');
      expect(result.error).toEqual({ code: 'PROVIDER_NOT_SUPPORTED', status: 400 });
    });

    it('socialSignInUrl con URL no https o ausente → UNKNOWN_ERROR', async () => {
      for (const body of [{}, { url: 'http://evil.test' }, { url: 7 }]) {
        const fetchImpl = vi.fn().mockResolvedValue(reply(body));
        const { res } = fakeRes();
        const result = await createNeonAuth(env, fakeReq(), res, fetchImpl).socialSignInUrl(
          'google',
        );
        expect(result.error).toEqual({ code: 'UNKNOWN_ERROR', status: 502 });
      }
    });

    it('completeSocialSignIn canjea el verificador con el reto y abre sesión', async () => {
      const fetchImpl = vi
        .fn()
        .mockResolvedValue(
          reply(
            { session: {}, user },
            { cookies: ['__Secure-neon-auth.session_token=s.1; Max-Age=60'] },
          ),
        );
      const { res, cookies } = fakeRes();
      const auth = createNeonAuth(env, fakeReq(`${'av_oauth'}=ch.1`), res, fetchImpl);

      expect(await auth.completeSocialSignIn('ver-123')).toEqual({ data: null, error: null });
      const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
      expect(url).toBe(
        'https://auth.test/neondb/auth/get-session?neon_auth_session_verifier=ver-123',
      );
      expect(init.method).toBe('GET');
      expect(init.headers).toMatchObject({
        Origin: 'https://arcade.test',
        Cookie:
          '__Secure-neon-auth.session_challenge=ch.1; __Secure-neon-auth.session_challange=ch.1',
      });
      expect(cookies.some((c) => c.startsWith('av_oauth=; Path=/; Max-Age=0'))).toBe(true);
      expect(cookies.some((c) => c.startsWith(`${SESSION_COOKIE}=s.1; Path=/; Max-Age=60`))).toBe(
        true,
      );
    });

    it('completeSocialSignIn sin reto o con verificador de forma inválida no llama a Neon Auth', async () => {
      for (const [cookie, verifier] of [
        [undefined, 'ver'],
        ['av_oauth=ch.1', 'a b'],
        ['av_oauth=ch.1', 'x&y=1'],
        ['av_oauth=ch.1', ''],
      ] as const) {
        const fetchImpl = vi.fn();
        const { res } = fakeRes();
        const result = await createNeonAuth(
          env,
          fakeReq(cookie),
          res,
          fetchImpl,
        ).completeSocialSignIn(verifier);
        expect(result.error).toEqual({ code: 'INVALID_OAUTH_STATE', status: 400 });
        expect(fetchImpl).not.toHaveBeenCalled();
      }
    });

    it('completeSocialSignIn con verificador caducado (sin usuario) → INVALID_OAUTH_STATE', async () => {
      const fetchImpl = vi.fn().mockResolvedValue(reply(null));
      const { res, cookies } = fakeRes();
      const result = await createNeonAuth(
        env,
        fakeReq('av_oauth=ch.1'),
        res,
        fetchImpl,
      ).completeSocialSignIn('ver');
      expect(result.error).toEqual({ code: 'INVALID_OAUTH_STATE', status: 400 });
      expect(cookies.some((c) => c.startsWith('av_oauth=; Path=/; Max-Age=0'))).toBe(true);
    });

    it('completeSocialSignIn con error de Neon Auth o de red → AuthError', async () => {
      const upstream = vi.fn().mockResolvedValue(reply({ code: 'INVALID_TOKEN' }, { status: 401 }));
      const a = await createNeonAuth(
        env,
        fakeReq('av_oauth=ch.1'),
        fakeRes().res,
        upstream,
      ).completeSocialSignIn('v');
      expect(a.error).toEqual({ code: 'INVALID_TOKEN', status: 401 });

      const down = vi.fn().mockRejectedValue(new Error('down'));
      const b = await createNeonAuth(
        env,
        fakeReq('av_oauth=ch.1'),
        fakeRes().res,
        down,
      ).completeSocialSignIn('v');
      expect(b.error?.code).toBe('NETWORK_ERROR');
    });
  });
});
