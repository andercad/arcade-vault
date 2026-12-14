import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Db } from './db';
import type { AuthError, AuthProvider, AuthUser } from './neon-auth';
import { createSessionMiddleware, resolveSessionUser } from './session';

interface FakeOptions {
  user?: Partial<AuthUser> | null;
  /** Error de Neon Auth al pedir la sesión. */
  authError?: AuthError;
  /** Username ya guardado en `profiles`; `null`/ausente = no hay perfil y se crea. */
  username?: string | null;
  /** La cuenta tiene identidad `credential`. */
  credential?: boolean;
  /** Cookie que "renueva" `getSession` (para comprobar que el 302 la conserva). */
  refreshCookie?: string;
  /** La BD falla en cada consulta. */
  dbError?: boolean;
}

/** Proveedor falso: solo `getSession` (y `signOut`). */
function fakeAuth(options: FakeOptions, res?: express.Response): AuthProvider {
  return {
    getSession: () => {
      if (options.refreshCookie) res?.append('Set-Cookie', options.refreshCookie);
      if (options.authError) return Promise.resolve({ data: null, error: options.authError });
      const user = options.user
        ? { id: 'u1', email: '', name: '', image: null, emailVerified: true, ...options.user }
        : null;
      return Promise.resolve({ data: user, error: null });
    },
    signOut: () => Promise.resolve({ data: null, error: null }),
  } as unknown as AuthProvider;
}

/** Neon falso: `select` del perfil, `insert` perezoso (devuelve el username recibido) e identidad. */
function fakeDb(options: FakeOptions, created: unknown[][] = []): Db {
  const db = (strings: TemplateStringsArray, ...values: unknown[]): Promise<unknown[]> => {
    if (options.dbError) return Promise.reject(new Error('db down'));
    const sql = strings.join('?');
    if (sql.includes('neon_auth.account')) {
      return Promise.resolve(options.credential ? [{ '?column?': 1 }] : []);
    }
    if (sql.includes('select username')) {
      return Promise.resolve(options.username ? [{ username: options.username }] : []);
    }
    created.push(values);
    return Promise.resolve([{ username: values[1] }]);
  };
  return db as unknown as Db;
}

describe('resolveSessionUser', () => {
  it('null sin sesión', async () => {
    expect(await resolveSessionUser(fakeAuth({ user: null }), () => fakeDb({}))).toBeNull();
  });

  it('null si Neon Auth falla (y lo registra si es 5xx)', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const options: FakeOptions = { authError: { code: 'NETWORK_ERROR', status: 502 } };
    expect(await resolveSessionUser(fakeAuth(options), () => fakeDb(options))).toBeNull();
    expect(spy).toHaveBeenCalled();
    spy.mockClear();
    const denied: FakeOptions = { authError: { code: 'INVALID_ORIGIN', status: 403 } };
    expect(await resolveSessionUser(fakeAuth(denied), () => fakeDb(denied))).toBeNull();
    expect(spy).not.toHaveBeenCalled();
  });

  it('mapea usuario, perfil e identidad de contraseña', async () => {
    const options: FakeOptions = {
      user: { id: 'u1', image: 'https://img.test/a.png' },
      username: 'ANDER',
      credential: true,
    };
    const user = await resolveSessionUser(fakeAuth(options), () => fakeDb(options));
    expect(user).toEqual({
      id: 'u1',
      name: 'ANDER',
      avatarUrl: 'https://img.test/a.png',
      hasPassword: true,
    });
  });

  it('crea el perfil perezoso con el name de Neon Auth', async () => {
    const created: unknown[][] = [];
    const options: FakeOptions = {
      user: { id: 'u3', email: 'x@y.z', name: 'Nuevo' },
    };
    const user = await resolveSessionUser(fakeAuth(options), () => fakeDb(options, created));
    expect(user?.name).toBe('NUEVO');
    expect(created).toEqual([['u3', 'NUEVO']]);
  });

  it('PLAYER sin BD o si falla; avatar solo https; sin contraseña', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const options: FakeOptions = {
      user: { id: 'u2', image: 'http://img.test/a.png' },
      dbError: true,
      credential: true,
    };
    const expected = { id: 'u2', name: 'PLAYER', avatarUrl: null, hasPassword: false };
    expect(await resolveSessionUser(fakeAuth(options), () => fakeDb(options))).toEqual(expected);
    expect(await resolveSessionUser(fakeAuth(options), () => null)).toEqual(expected);
  });
});

describe('createSessionMiddleware', () => {
  let server: Server;
  let base: string;
  let options: FakeOptions;
  let configured = true;

  beforeAll(async () => {
    const app = express();
    app.use(
      createSessionMiddleware(
        (_req, res) => (configured ? fakeAuth(options, res) : null),
        () => fakeDb(options),
      ),
    );
    app.use((_req, res) => void res.json({ user: res.locals['user'] }));
    server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  beforeEach(() => {
    options = { user: null };
    configured = true;
  });

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  const get = (path: string) => fetch(`${base}${path}`, { redirect: 'manual' });

  it('/perfil sin sesión → 302 a /login conservando la cookie renovada', async () => {
    options = { user: null, refreshCookie: 'av_session=; Max-Age=0; Path=/' };
    const res = await get('/perfil');
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/login');
    expect(res.headers.get('set-cookie')).toContain('av_session=');
  });

  it('/perfil con sesión pasa y expone el usuario', async () => {
    options = { user: { id: 'u1' }, username: 'ANDER' };
    const res = await get('/perfil');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(((await res.json()) as { user: { name: string } }).user.name).toBe('ANDER');
  });

  it('ruta pública sin sesión pasa con user null', async () => {
    const res = await get('/juegos');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ user: null });
  });

  it('no actúa sobre /api ni sobre estáticos', async () => {
    options = { user: null };
    expect(await (await get('/api/x')).json()).toEqual({});
    expect(await (await get('/logo.svg')).json()).toEqual({});
  });

  it('sin configuración trata al jugador como invitado', async () => {
    configured = false;
    expect(await (await get('/')).json()).toEqual({ user: null });
    expect((await get('/perfil')).status).toBe(302);
  });
});
