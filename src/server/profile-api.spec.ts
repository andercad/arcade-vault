import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Db } from './db';
import { createProfileRouter } from './profile-api';
import type { DbClient } from './supabase';

type Err = { code?: string; message?: string } | null;

interface Fakes {
  user: { id: string; email?: string; app_metadata?: { providers?: string[] } } | null;
  /** Filas de `update profiles … returning username` dentro de la transacción. */
  updated: { username: string }[];
  /** Filas de `select username from profiles` (vacío = sin perfil). */
  profileRows: { username: string }[];
  /** Error que lanza la transacción o la lectura de Neon (p. ej. `{ code: '23505' }`). */
  dbError: Err;
  dbNull: boolean;
  verify: { error: Err };
  updateUser: { error: Err };
  signOutOthers: { error: Err };
  deleteUser: { error: Err };
  calls: {
    /** Consultas de cada transacción, en orden (SQL normalizado + valores). */
    tx: { text: string; values: unknown[] }[][];
    /** Orden de las operaciones entre Neon y Supabase. */
    order: string[];
    verify: unknown[];
    updateUser: unknown[];
    signOut: unknown[];
    deleted: string[];
  };
  authClientUsed: number;
  sessionNull: boolean;
}

const fresh = (): Fakes => ({
  user: { id: 'u1', email: 'ana@vault.gg', app_metadata: { providers: ['email'] } },
  updated: [{ username: 'NUEVO' }],
  profileRows: [{ username: 'ANA' }],
  dbError: null,
  dbNull: false,
  verify: { error: null },
  updateUser: { error: null },
  signOutOthers: { error: null },
  deleteUser: { error: null },
  calls: { tx: [], order: [], verify: [], updateUser: [], signOut: [], deleted: [] },
  authClientUsed: 0,
  sessionNull: false,
});

describe('createProfileRouter', () => {
  let server: Server;
  let base: string;
  let f: Fakes;
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);

  const sessionClient = {
    auth: {
      getUser: () => Promise.resolve({ data: { user: f.user } }),
      signOut: (arg: unknown) => {
        f.calls.signOut.push(['session', arg]);
        return Promise.resolve({ error: null });
      },
    },
  } as unknown as DbClient;

  const authClient = {
    auth: {
      signInWithPassword: (arg: unknown) => {
        f.calls.verify.push(arg);
        return Promise.resolve(f.verify);
      },
      updateUser: (arg: unknown) => {
        f.calls.updateUser.push(arg);
        return Promise.resolve(f.updateUser);
      },
      signOut: (arg: unknown) => {
        f.calls.signOut.push(['auth', arg]);
        return Promise.resolve(f.signOutOthers);
      },
    },
  } as unknown as DbClient;

  const adminClient = {
    auth: {
      admin: {
        deleteUser: (id: string) => {
          f.calls.order.push('supabase');
          f.calls.deleted.push(id);
          return Promise.resolve(f.deleteUser);
        },
      },
    },
  } as unknown as DbClient;

  /** Neon falso: la plantilla etiquetada devuelve la consulta; `transaction` las registra. */
  const db = Object.assign(
    (strings: TemplateStringsArray, ...values: unknown[]) => {
      const text = strings.join('?').replace(/\s+/g, ' ').trim();
      if (text.startsWith('select username from profiles')) {
        return f.dbError ? Promise.reject(f.dbError) : Promise.resolve(f.profileRows);
      }
      return { text, values };
    },
    {
      transaction: (queries: { text: string; values: unknown[] }[]) => {
        f.calls.order.push('neon');
        f.calls.tx.push(queries);
        if (f.dbError) return Promise.reject(f.dbError);
        return Promise.resolve([f.updated, []]);
      },
    },
  ) as unknown as Db;

  beforeAll(async () => {
    const app = express();
    app.use(
      '/api/profile',
      express.json(),
      createProfileRouter({
        sessionClient: () => (f.sessionNull ? null : sessionClient),
        authClient: () => {
          f.authClientUsed++;
          return authClient;
        },
        adminClient: () => adminClient,
        getDb: () => (f.dbNull ? null : db),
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

  const call = (method: string, path: string, body: unknown) =>
    fetch(`${base}/api/profile${path}`, {
      method,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  const errorOf = async (res: Response) => ((await res.json()) as { error: string }).error;

  describe('PATCH /username', () => {
    it('sin sesión → 401', async () => {
      f.user = null;
      expect((await call('PATCH', '/username', { username: 'Nuevo' })).status).toBe(401);
      expect(f.calls.tx).toEqual([]);
    });

    it('cambia el usuario en mayúsculas con el id de la sesión y sincroniza scores', async () => {
      const res = await call('PATCH', '/username', {
        username: ' nuevo ',
        id: 'otro',
        userId: 'x',
      });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ name: 'NUEVO' });
      expect(f.calls.tx).toEqual([
        [
          {
            text: 'update profiles set username = ? where id = ? returning username',
            values: ['NUEVO', 'u1'],
          },
          { text: 'update scores set player_name = ? where user_id = ?', values: ['NUEVO', 'u1'] },
        ],
      ]);
    });

    it.each([[''], ['ab'], ['demasiadolargo'], ['con espacio'], ['ñandú']])(
      'usuario inválido %j → 400',
      async (username) => {
        const res = await call('PATCH', '/username', { username });
        expect(res.status).toBe(400);
        expect(f.calls.tx).toEqual([]);
      },
    );

    it('duplicado (23505) → 409 "Ese usuario ya existe."', async () => {
      f.dbError = { code: '23505' };
      const res = await call('PATCH', '/username', { username: 'Nuevo' });
      expect(res.status).toBe(409);
      expect(await errorOf(res)).toBe('Ese usuario ya existe.');
    });

    it('otro error o sin fila de perfil → 500', async () => {
      f.dbError = { code: 'XX' };
      expect((await call('PATCH', '/username', { username: 'Nuevo' })).status).toBe(500);
      expect(logged).toHaveBeenCalled();
      f = { ...fresh(), updated: [] };
      expect((await call('PATCH', '/username', { username: 'Nuevo' })).status).toBe(500);
    });

    it('sin DATABASE_URL → 500', async () => {
      f.dbNull = true;
      expect((await call('PATCH', '/username', { username: 'Nuevo' })).status).toBe(500);
    });
  });

  describe('POST /password', () => {
    const body = { current: 'Actual1!x', password: 'Nueva2@yz', repeat: 'Nueva2@yz' };

    it('sin sesión → 401', async () => {
      f.user = null;
      expect((await call('POST', '/password', body)).status).toBe(401);
      expect(f.authClientUsed).toBe(0);
    });

    it('cuenta sin identidad email (OAuth) → 400 sin tocar auth', async () => {
      f.user = { id: 'u1', email: 'a@b.co', app_metadata: { providers: ['google'] } };
      expect((await call('POST', '/password', body)).status).toBe(400);
      expect(f.authClientUsed).toBe(0);
    });

    it('verifica la actual, cambia la contraseña y cierra las demás sesiones', async () => {
      const res = await call('POST', '/password', body);
      expect(res.status).toBe(204);
      expect(f.calls.verify).toEqual([{ email: 'ana@vault.gg', password: 'Actual1!x' }]);
      expect(f.calls.updateUser).toEqual([{ password: 'Nueva2@yz' }]);
      expect(f.calls.signOut).toEqual([['auth', { scope: 'others' }]]);
    });

    it.each([
      ['sin actual', { ...body, current: '' }, 'La contraseña actual no es correcta.'],
      ['débil', { ...body, password: 'abc', repeat: 'abc' }, 'La contraseña debe tener'],
      ['repetición distinta', { ...body, repeat: 'Otra3#abc' }, 'Las contraseñas no coinciden.'],
      [
        'igual a la actual',
        { current: 'Nueva2@yz', password: 'Nueva2@yz', repeat: 'Nueva2@yz' },
        'distinta de la anterior',
      ],
    ])('%s → 400 sin verificar', async (_name, payload, message) => {
      const res = await call('POST', '/password', payload);
      expect(res.status).toBe(400);
      expect(await errorOf(res)).toContain(message);
      expect(f.calls.verify).toEqual([]);
    });

    it('contraseña actual errónea → 401 y no cambia nada', async () => {
      f.verify = { error: { code: 'invalid_credentials' } };
      const res = await call('POST', '/password', body);
      expect(res.status).toBe(401);
      expect(await errorOf(res)).toBe('La contraseña actual no es correcta.');
      expect(f.calls.updateUser).toEqual([]);
    });

    it('límite de intentos al verificar → 429', async () => {
      f.verify = { error: { code: 'over_request_rate_limit' } };
      expect((await call('POST', '/password', body)).status).toBe(429);
    });

    it('same_password y weak_password de Auth → 400', async () => {
      f.updateUser = { error: { code: 'same_password' } };
      expect((await call('POST', '/password', body)).status).toBe(400);
      f.updateUser = { error: { code: 'weak_password' } };
      expect((await call('POST', '/password', body)).status).toBe(400);
    });

    it('error desconocido → 500 genérico y se registra', async () => {
      f.updateUser = { error: { code: 'raro' } };
      expect((await call('POST', '/password', body)).status).toBe(500);
      expect(logged).toHaveBeenCalled();
    });

    it('si falla cerrar las otras sesiones, el cambio sigue siendo 204', async () => {
      f.signOutOthers = { error: { message: 'x' } };
      expect((await call('POST', '/password', body)).status).toBe(204);
      expect(logged).toHaveBeenCalled();
    });
  });

  describe('DELETE /', () => {
    it('sin sesión → 401 y no borra', async () => {
      f.user = null;
      expect((await call('DELETE', '/', { confirm: 'ANA' })).status).toBe(401);
      expect(f.calls.deleted).toEqual([]);
    });

    it('confirmación que no coincide o vacía → 400 y no borra', async () => {
      for (const confirm of ['OTRO', '', undefined]) {
        const res = await call('DELETE', '/', { confirm });
        expect(res.status).toBe(400);
        expect(await errorOf(res)).toBe('El usuario no coincide.');
      }
      expect(f.calls.deleted).toEqual([]);
    });

    it('borra scores y perfil en Neon y luego el usuario de Supabase (id de la sesión)', async () => {
      const res = await call('DELETE', '/', { confirm: ' ana ', id: 'otro', userId: 'otro' });
      expect(res.status).toBe(204);
      expect(f.calls.tx).toEqual([
        [
          { text: 'delete from scores where user_id = ?', values: ['u1'] },
          { text: 'delete from profiles where id = ?', values: ['u1'] },
        ],
      ]);
      expect(f.calls.deleted).toEqual(['u1']);
      expect(f.calls.order).toEqual(['neon', 'supabase']);
      expect(f.calls.signOut).toEqual([['session', { scope: 'local' }]]);
    });

    it('reintento sin perfil (Neon ya borrado): completa el borrado en Supabase', async () => {
      f.profileRows = [];
      const res = await call('DELETE', '/', { confirm: 'ANA' });
      expect(res.status).toBe(204);
      expect(f.calls.deleted).toEqual(['u1']);
    });

    it('sin perfil y sin confirmación → 400 y no borra', async () => {
      f.profileRows = [];
      expect((await call('DELETE', '/', { confirm: '' })).status).toBe(400);
      expect(f.calls.deleted).toEqual([]);
    });

    it('error de Neon (lectura o borrado) → 500 y no toca Supabase', async () => {
      f.dbError = { message: 'x' };
      expect((await call('DELETE', '/', { confirm: 'ANA' })).status).toBe(500);
      expect(f.calls.deleted).toEqual([]);
    });

    it('sin DATABASE_URL → 500 y no borra', async () => {
      f.dbNull = true;
      expect((await call('DELETE', '/', { confirm: 'ANA' })).status).toBe(500);
      expect(f.calls.deleted).toEqual([]);
    });

    it('fallo del borrado en Supabase → 500, no cierra sesión y se puede reintentar', async () => {
      f.deleteUser = { error: { message: 'x' } };
      expect((await call('DELETE', '/', { confirm: 'ANA' })).status).toBe(500);
      expect(f.calls.signOut).toEqual([]);
      expect(f.calls.order).toEqual(['neon', 'supabase']);

      f.deleteUser = { error: null };
      f.profileRows = [];
      expect((await call('DELETE', '/', { confirm: 'ANA' })).status).toBe(204);
    });
  });

  it('sin configuración de Supabase → 500', async () => {
    f.sessionNull = true;
    expect((await call('PATCH', '/username', { username: 'Nuevo' })).status).toBe(500);
  });
});
