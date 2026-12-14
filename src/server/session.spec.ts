import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Db } from './db';
import { createSessionMiddleware, resolveSessionUser } from './session';
import type { DbClient } from './supabase';

interface FakeOptions {
  claims?: Record<string, unknown> | null;
  /** Username ya guardado en `profiles`; `null`/ausente = no hay perfil y se crea. */
  username?: string | null;
  /** Cookie que "refresca" `getClaims` (para comprobar que el 302 la conserva). */
  refreshCookie?: string;
  /** La BD falla en cada consulta. */
  dbError?: boolean;
}

/** Cliente de sesión falso: solo `getClaims`. */
function fakeClient(options: FakeOptions, res?: express.Response): DbClient {
  return {
    auth: {
      getClaims: () => {
        if (options.refreshCookie) res?.append('Set-Cookie', options.refreshCookie);
        return Promise.resolve({ data: options.claims ? { claims: options.claims } : null });
      },
    },
  } as unknown as DbClient;
}

/** Neon falso: `select` del perfil y `insert` perezoso (devuelve el username recibido). */
function fakeDb(options: FakeOptions, created: unknown[][] = []): Db {
  const db = (strings: TemplateStringsArray, ...values: unknown[]): Promise<unknown[]> => {
    if (options.dbError) return Promise.reject(new Error('db down'));
    const sql = strings.join('?');
    if (sql.includes('select username')) {
      return Promise.resolve(options.username ? [{ username: options.username }] : []);
    }
    created.push(values);
    return Promise.resolve([{ username: values[1] }]);
  };
  return db as unknown as Db;
}

describe('resolveSessionUser', () => {
  it('null sin claims', async () => {
    expect(await resolveSessionUser(fakeClient({ claims: null }), () => fakeDb({}))).toBeNull();
  });

  it('mapea claims y perfil', async () => {
    const options: FakeOptions = {
      claims: {
        sub: 'u1',
        user_metadata: { avatar_url: 'https://img.test/a.png' },
        app_metadata: { providers: ['email', 'google'] },
      },
      username: 'ANDER',
    };
    const user = await resolveSessionUser(fakeClient(options), () => fakeDb(options));
    expect(user).toEqual({
      id: 'u1',
      name: 'ANDER',
      avatarUrl: 'https://img.test/a.png',
      hasPassword: true,
    });
  });

  it('crea el perfil perezoso con el username de user_metadata', async () => {
    const created: unknown[][] = [];
    const options: FakeOptions = {
      claims: { sub: 'u3', email: 'x@y.z', user_metadata: { username: 'Nuevo' } },
    };
    const user = await resolveSessionUser(fakeClient(options), () => fakeDb(options, created));
    expect(user?.name).toBe('NUEVO');
    expect(created).toEqual([['u3', 'NUEVO']]);
  });

  it('PLAYER sin BD o si falla; avatar solo https y sin identidad email', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const options: FakeOptions = {
      claims: {
        sub: 'u2',
        user_metadata: { picture: 'http://img.test/a.png' },
        app_metadata: { providers: ['github'] },
      },
      dbError: true,
    };
    const expected = { id: 'u2', name: 'PLAYER', avatarUrl: null, hasPassword: false };
    expect(await resolveSessionUser(fakeClient(options), () => fakeDb(options))).toEqual(expected);
    expect(await resolveSessionUser(fakeClient(options), () => null)).toEqual(expected);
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
        (_req, res) => (configured ? fakeClient(options, res) : null),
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
    options = { claims: null };
    configured = true;
  });

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  const get = (path: string) => fetch(`${base}${path}`, { redirect: 'manual' });

  it('/perfil sin sesión → 302 a /login conservando las cookies del refresco', async () => {
    options = { claims: null, refreshCookie: 'sb=1; Path=/' };
    const res = await get('/perfil');
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/login');
    expect(res.headers.get('set-cookie')).toContain('sb=1');
  });

  it('/perfil con sesión pasa y expone el usuario', async () => {
    options = { claims: { sub: 'u1' }, username: 'ANDER' };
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
    options = { claims: null };
    expect(await (await get('/api/x')).json()).toEqual({});
    expect(await (await get('/logo.svg')).json()).toEqual({});
  });

  it('sin configuración trata al jugador como invitado', async () => {
    configured = false;
    expect(await (await get('/')).json()).toEqual({ user: null });
    expect((await get('/perfil')).status).toBe(302);
  });
});
