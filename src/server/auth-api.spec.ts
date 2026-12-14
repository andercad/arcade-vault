import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createAuthRouter } from './auth-api';
import type { Db } from './db';
import type { AuthError, AuthProvider, AuthResult, AuthUser } from './neon-auth';

const STRONG = 'Aa1!aaaa';
const ok: AuthResult<null> = { data: null, error: null };
const err = <T = null>(code: string, status = 400): AuthResult<T> => ({
  data: null,
  error: { code, status } as AuthError,
});

/** Estado configurable del Neon Auth y la BD falsos, más el registro de las llamadas. */
interface Fakes {
  user: Partial<AuthUser> | null;
  sessionFails: boolean;
  credential: boolean;
  profileTaken: boolean;
  lookupError: boolean;
  /** Email del usuario con ese username (`null` = no existe). */
  usernameEmail: string | null;
  dbNull: boolean;
  providerNull: boolean;
  sql: { text: string; values: unknown[] }[];
  signUp: AuthResult<{ hasSession: boolean }>;
  signIn: AuthResult<null>;
  verify: AuthResult<null>;
  resend: AuthResult<null>;
  forgot: AuthResult<null>;
  reset: AuthResult<null>;
  signOutCalled: number;
  signOutResult: AuthResult<null>;
  calls: Record<string, unknown[][]>;
}

const fresh = (): Fakes => ({
  user: null,
  sessionFails: false,
  credential: false,
  profileTaken: false,
  lookupError: false,
  usernameEmail: 'ana@vault.gg',
  dbNull: false,
  providerNull: false,
  sql: [],
  signUp: { data: { hasSession: false }, error: null },
  signIn: ok,
  verify: ok,
  resend: ok,
  forgot: ok,
  reset: ok,
  signOutCalled: 0,
  signOutResult: ok,
  calls: {},
});

describe('createAuthRouter', () => {
  let server: Server;
  let base: string;
  let f: Fakes;
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);

  const record =
    <T>(name: string, result: () => T) =>
    (...args: unknown[]): Promise<T> => {
      (f.calls[name] ??= []).push(args);
      return Promise.resolve(result());
    };

  /** Neon Auth falso. */
  const authProvider: AuthProvider = {
    getSession: () =>
      f.sessionFails
        ? Promise.reject(new Error('boom'))
        : Promise.resolve({
            data: f.user
              ? { id: 'u1', email: '', name: '', image: null, emailVerified: true, ...f.user }
              : null,
            error: null,
          }),
    signUp: record('signUp', () => f.signUp),
    signIn: record('signIn', () => f.signIn),
    sendVerificationOtp: record('resend', () => f.resend),
    verifyEmailOtp: record('verify', () => f.verify),
    requestPasswordResetOtp: record('forgot', () => f.forgot),
    resetPasswordWithOtp: record('reset', () => f.reset),
    signOut: () => {
      f.signOutCalled++;
      return Promise.resolve(f.signOutResult);
    },
    // Perfil y OAuth no pasan por auth-api (los prueban profile-api y auth-navigation).
    changePassword: () => Promise.reject(new Error('no usado')),
    deleteUser: () => Promise.reject(new Error('no usado')),
    clearSession: () => undefined,
    socialSignInUrl: () => Promise.reject(new Error('no usado')),
    completeSocialSignIn: () => Promise.reject(new Error('no usado')),
  };

  /** Neon falso: perfil ANDER, usuario libre (sign-up) y username → email (sign-in). */
  const neonDb = ((strings: TemplateStringsArray, ...values: unknown[]): Promise<unknown[]> => {
    const text = strings.join('?').replace(/\s+/g, ' ').trim();
    f.sql.push({ text, values });
    if (f.lookupError) return Promise.reject(new Error('db down'));
    if (text.startsWith('select username from profiles'))
      return Promise.resolve([{ username: 'ANDER' }]);
    if (text.startsWith('select 1 from neon_auth.account')) {
      return Promise.resolve(f.credential ? [{ '?column?': 1 }] : []);
    }
    if (text.startsWith('select 1 from profiles')) {
      return Promise.resolve(f.profileTaken ? [{ '?column?': 1 }] : []);
    }
    if (text.startsWith('select u.email from profiles')) {
      return Promise.resolve(f.usernameEmail ? [{ email: f.usernameEmail }] : []);
    }
    return Promise.reject(new Error(`SQL inesperado: ${text}`));
  }) as unknown as Db;

  beforeAll(async () => {
    const app = express();
    app.use(
      '/api/auth',
      express.json(),
      createAuthRouter({
        authProvider: () => (f.providerNull ? null : authProvider),
        getDb: () => (f.dbNull ? null : neonDb),
      }),
    );
    server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  beforeEach(() => {
    f = fresh();
    logged.mockClear();
  });

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  const post = (path: string, body: unknown) =>
    fetch(`${base}/api/auth/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  const json = async (res: Response) => (await res.json()) as Record<string, unknown>;

  describe('GET /me', () => {
    it('sin sesión → { user: null } y no-store', async () => {
      const res = await fetch(`${base}/api/auth/me`);
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('private, no-store');
      expect(await json(res)).toEqual({ user: null });
    });

    it('con sesión → el usuario', async () => {
      f.user = { id: 'u1', name: 'Ander' };
      f.credential = true;
      f.profileTaken = true;
      const body = (await json(await fetch(`${base}/api/auth/me`))) as {
        user: { id: string; name: string; hasPassword: boolean };
      };
      expect(body.user).toMatchObject({ id: 'u1', name: 'ANDER', hasPassword: true });
    });

    it('sin configuración → { user: null }', async () => {
      f.providerNull = true;
      expect(await json(await fetch(`${base}/api/auth/me`))).toEqual({ user: null });
    });

    it('fallo de lectura → 500', async () => {
      f.sessionFails = true;
      expect((await fetch(`${base}/api/auth/me`)).status).toBe(500);
    });
  });

  describe('POST /sign-up', () => {
    const valid = { username: 'Ana_1', email: 'ana@vault.gg', password: STRONG };

    it('entrada inválida → 400 sin tocar Neon Auth', async () => {
      const res = await post('sign-up', { ...valid, password: 'abc' });
      expect(res.status).toBe(400);
      expect(f.calls['signUp']).toBeUndefined();
    });

    it('cuerpo sin objeto → 400', async () => {
      expect((await post('sign-up', null)).status).toBe(400);
    });

    it('usuario ocupado → 409', async () => {
      f.profileTaken = true;
      const res = await post('sign-up', valid);
      expect(res.status).toBe(409);
      expect(await json(res)).toEqual({ error: 'Ese usuario ya existe.' });
      expect(f.calls['signUp']).toBeUndefined();
    });

    it('comprueba el usuario en Neon en mayúsculas', async () => {
      await post('sign-up', valid);
      expect(f.sql[0]).toEqual({
        text: 'select 1 from profiles where username = ?',
        values: ['ANA_1'],
      });
    });

    it('error al comprobar el usuario → 500 genérico', async () => {
      f.lookupError = true;
      expect((await post('sign-up', valid)).status).toBe(500);
      expect(logged).toHaveBeenCalled();
    });

    it('sin DATABASE_URL o sin Neon Auth → 500 genérico', async () => {
      f.dbNull = true;
      expect((await post('sign-up', valid)).status).toBe(500);
      f.dbNull = false;
      f.providerNull = true;
      expect((await post('sign-up', valid)).status).toBe(500);
    });

    it('éxito sin sesión → 201 needsConfirmation, con el username como name', async () => {
      const res = await post('sign-up', valid);
      expect(res.status).toBe(201);
      expect(await json(res)).toEqual({ needsConfirmation: true, email: 'ana@vault.gg' });
      expect(f.calls['signUp']?.[0]).toEqual([
        { email: 'ana@vault.gg', password: STRONG, name: 'Ana_1' },
      ]);
    });

    it('éxito con sesión → needsConfirmation false', async () => {
      f.signUp = { data: { hasSession: true }, error: null };
      expect(await json(await post('sign-up', valid))).toMatchObject({ needsConfirmation: false });
    });

    it.each(['USER_ALREADY_EXISTS', 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL'])(
      '%s → 409 con mensaje claro',
      async (code) => {
        f.signUp = err(code, 422);
        const res = await post('sign-up', valid);
        expect(res.status).toBe(409);
        expect(await json(res)).toEqual({ error: 'Ese correo ya está registrado.' });
      },
    );

    it('contraseña débil según Neon Auth → 400', async () => {
      f.signUp = err('PASSWORD_TOO_SHORT');
      expect((await post('sign-up', valid)).status).toBe(400);
    });

    it('límite de peticiones → 429', async () => {
      f.signUp = err('RATE_LIMITED', 429);
      expect((await post('sign-up', valid)).status).toBe(429);
    });

    it('error desconocido → 500 genérico y se registra', async () => {
      f.signUp = err('BOOM', 500);
      const res = await post('sign-up', valid);
      expect(res.status).toBe(500);
      expect(JSON.stringify(await json(res))).not.toContain('BOOM');
      expect(logged).toHaveBeenCalled();
    });
  });

  describe('POST /sign-in', () => {
    it('entrada inválida → 400', async () => {
      expect((await post('sign-in', { identifier: '', password: 'x' })).status).toBe(400);
      expect((await post('sign-in', { identifier: 'ana@vault.gg', password: '' })).status).toBe(
        400,
      );
    });

    it('por email: no resuelve el usuario y entra → 204', async () => {
      const res = await post('sign-in', { identifier: 'ana@vault.gg', password: 'x' });
      expect(res.status).toBe(204);
      expect(f.calls['signIn']?.[0]).toEqual([{ email: 'ana@vault.gg', password: 'x' }]);
      expect(f.sql).toHaveLength(0);
    });

    it('por usuario: username → email por SQL (en mayúsculas)', async () => {
      const res = await post('sign-in', { identifier: 'Ana_1', password: 'x' });
      expect(res.status).toBe(204);
      expect(f.sql[0]?.values).toEqual(['ANA_1']);
      expect(f.calls['signIn']?.[0]).toEqual([{ email: 'ana@vault.gg', password: 'x' }]);
    });

    it('usuario inexistente y contraseña incorrecta dan el MISMO mensaje', async () => {
      f.usernameEmail = null;
      const missing = await post('sign-in', { identifier: 'nadie', password: 'x' });
      f.usernameEmail = 'ana@vault.gg';
      f.signIn = err('INVALID_EMAIL_OR_PASSWORD', 401);
      const wrong = await post('sign-in', { identifier: 'Ana_1', password: 'mala' });
      expect(missing.status).toBe(401);
      expect(wrong.status).toBe(401);
      expect(await json(missing)).toEqual(await json(wrong));
    });

    it('email sin verificar → 403 con needsVerification y el email resuelto', async () => {
      f.signIn = err('EMAIL_NOT_VERIFIED', 403);
      const res = await post('sign-in', { identifier: 'Ana_1', password: 'x' });
      expect(res.status).toBe(403);
      expect(await json(res)).toEqual({
        error: 'Confirma tu email antes de entrar.',
        needsVerification: true,
        email: 'ana@vault.gg',
      });
    });

    it('límite de intentos → 429', async () => {
      f.signIn = err('RATE_LIMITED', 429);
      expect((await post('sign-in', { identifier: 'ana@vault.gg', password: 'x' })).status).toBe(
        429,
      );
    });

    it('error desconocido → 500 genérico y se registra', async () => {
      f.signIn = err('BOOM', 500);
      const res = await post('sign-in', { identifier: 'ana@vault.gg', password: 'x' });
      expect(res.status).toBe(500);
      expect(logged).toHaveBeenCalled();
    });

    it('fallo de Neon al resolver el usuario → 500 genérico', async () => {
      f.lookupError = true;
      expect((await post('sign-in', { identifier: 'Ana_1', password: 'x' })).status).toBe(500);
    });

    it('sin DATABASE_URL al resolver el usuario → 500 genérico', async () => {
      f.dbNull = true;
      expect((await post('sign-in', { identifier: 'Ana_1', password: 'x' })).status).toBe(500);
    });

    it('sin Neon Auth → 500 genérico', async () => {
      f.providerNull = true;
      expect((await post('sign-in', { identifier: 'ana@vault.gg', password: 'x' })).status).toBe(
        500,
      );
    });
  });

  describe('POST /sign-out', () => {
    it('cierra la sesión → 204', async () => {
      expect((await post('sign-out', {})).status).toBe(204);
      expect(f.signOutCalled).toBe(1);
    });

    it('sin configuración también responde 204', async () => {
      f.providerNull = true;
      expect((await post('sign-out', {})).status).toBe(204);
    });

    it('si Neon Auth falla responde 204 y lo registra', async () => {
      f.signOutResult = err('BOOM', 502);
      expect((await post('sign-out', {})).status).toBe(204);
      expect(logged).toHaveBeenCalled();
    });
  });

  describe('POST /verify-email', () => {
    const body = { email: 'ana@vault.gg', otp: '123456' };

    it('email o código con formato inválido → 400 sin llamar', async () => {
      expect((await post('verify-email', { ...body, email: 'x' })).status).toBe(400);
      expect((await post('verify-email', { ...body, otp: '12345' })).status).toBe(400);
      expect((await post('verify-email', { ...body, otp: '12345a' })).status).toBe(400);
      expect(f.calls['verify']).toBeUndefined();
    });

    it('código válido → 204', async () => {
      const res = await post('verify-email', body);
      expect(res.status).toBe(204);
      expect(f.calls['verify']?.[0]).toEqual(['ana@vault.gg', '123456']);
    });

    it.each(['INVALID_OTP', 'OTP_EXPIRED'])('%s → 400 «código no válido»', async (code) => {
      f.verify = err(code);
      const res = await post('verify-email', body);
      expect(res.status).toBe(400);
      expect(String((await json(res))['error'])).toContain('código');
    });

    it('demasiados intentos → 429', async () => {
      f.verify = err('TOO_MANY_ATTEMPTS', 403);
      expect((await post('verify-email', body)).status).toBe(429);
    });

    it('error desconocido → 500 genérico', async () => {
      f.verify = err('BOOM', 500);
      expect((await post('verify-email', body)).status).toBe(500);
      expect(logged).toHaveBeenCalled();
    });

    it('sin configuración → 500', async () => {
      f.providerNull = true;
      expect((await post('verify-email', body)).status).toBe(500);
    });
  });

  describe('POST /resend-code', () => {
    it('correo inválido → 400', async () => {
      expect((await post('resend-code', { email: 'x' })).status).toBe(400);
      expect(f.calls['resend']).toBeUndefined();
    });

    it('correo válido → 204', async () => {
      expect((await post('resend-code', { email: 'ana@vault.gg' })).status).toBe(204);
      expect(f.calls['resend']?.[0]).toEqual(['ana@vault.gg']);
    });

    it('límite → 429; error desconocido → 500 con mensaje de envío', async () => {
      f.resend = err('RATE_LIMITED', 429);
      expect((await post('resend-code', { email: 'ana@vault.gg' })).status).toBe(429);
      f.resend = err('BOOM', 500);
      const res = await post('resend-code', { email: 'ana@vault.gg' });
      expect(res.status).toBe(500);
      expect(await json(res)).toEqual({
        error: 'No se pudo enviar el correo. Inténtalo de nuevo.',
      });
    });

    it('sin configuración → 500', async () => {
      f.providerNull = true;
      expect((await post('resend-code', { email: 'ana@vault.gg' })).status).toBe(500);
    });
  });

  describe('POST /forgot-password', () => {
    it('correo inválido → 400', async () => {
      expect((await post('forgot-password', { email: 'nope' })).status).toBe(400);
      expect(f.calls['forgot']).toBeUndefined();
    });

    it('204 exista o no la cuenta (Neon Auth responde igual)', async () => {
      expect((await post('forgot-password', { email: 'ana@vault.gg' })).status).toBe(204);
      expect((await post('forgot-password', { email: 'nadie@vault.gg' })).status).toBe(204);
      expect(f.calls['forgot']).toHaveLength(2);
    });

    it('límite → 429; error desconocido → 500 y se registra', async () => {
      f.forgot = err('RATE_LIMITED', 429);
      expect((await post('forgot-password', { email: 'ana@vault.gg' })).status).toBe(429);
      f.forgot = err('BOOM', 500);
      expect((await post('forgot-password', { email: 'ana@vault.gg' })).status).toBe(500);
      expect(logged).toHaveBeenCalled();
    });

    it('sin configuración → 500', async () => {
      f.providerNull = true;
      expect((await post('forgot-password', { email: 'ana@vault.gg' })).status).toBe(500);
    });
  });

  describe('POST /recovery', () => {
    const body = { email: 'ana@vault.gg', otp: '123456', password: STRONG };

    it('email, código o contraseña débil → 400 sin consumir el código', async () => {
      expect((await post('recovery', { ...body, email: 'x' })).status).toBe(400);
      expect((await post('recovery', { ...body, otp: '1' })).status).toBe(400);
      expect((await post('recovery', { ...body, password: 'abc' })).status).toBe(400);
      expect(f.calls['reset']).toBeUndefined();
    });

    it('canjea el código y fija la contraseña → 204', async () => {
      expect((await post('recovery', body)).status).toBe(204);
      expect(f.calls['reset']?.[0]).toEqual(['ana@vault.gg', '123456', STRONG]);
    });

    it('código incorrecto, caducado o reusado → 400 «código no válido»', async () => {
      f.reset = err('INVALID_OTP');
      const res = await post('recovery', body);
      expect(res.status).toBe(400);
      expect(String((await json(res))['error'])).toContain('código');
    });

    it('límite → 429; error desconocido → 500 genérico', async () => {
      f.reset = err('RATE_LIMITED', 429);
      expect((await post('recovery', body)).status).toBe(429);
      f.reset = err('BOOM', 500);
      expect((await post('recovery', body)).status).toBe(500);
      expect(logged).toHaveBeenCalled();
    });

    it('sin configuración → 500 genérico', async () => {
      f.providerNull = true;
      expect((await post('recovery', body)).status).toBe(500);
    });
  });
});
