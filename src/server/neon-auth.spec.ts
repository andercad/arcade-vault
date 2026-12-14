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
    it('sin cookie no llama a Neon Auth', async () => {
      const fetchImpl = vi.fn();
      const { res } = fakeRes();
      const auth = createNeonAuth(env, fakeReq(), res, fetchImpl);
      expect(await auth.getSession()).toEqual({ data: null, error: null });
      expect(fetchImpl).not.toHaveBeenCalled();
    });

    it('con cookie reenvía token, Origin e IP de confianza y mapea el usuario', async () => {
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
});
