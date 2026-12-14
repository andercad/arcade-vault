import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Db } from './db';
import type { AuthError, AuthProvider, AuthResult } from './neon-auth';
import { createProfileRouter } from './profile-api';

const ok: AuthResult<null> = { data: null, error: null };
const failWith = (code: string, status = 400): AuthResult<null> => ({
  data: null,
  error: { code, status } as AuthError,
});

interface Fakes {
  user: { id: string; email: string } | null;
  /** Fallo de `getSession` (Neon Auth caído). */
  sessionError: boolean;
  /** Filas de `update profiles … returning username` dentro de la transacción. */
  updated: { username: string }[];
  /** Filas de `select username from profiles` (vacío = sin perfil). */
  profileRows: { username: string }[];
  /** La cuenta tiene identidad `credential` en `neon_auth.account`. */
  credential: boolean;
  /** Error que lanza la transacción o la lectura de Neon (p. ej. `{ code: '23505' }`). */
  dbError: { code?: string; message?: string } | null;
  dbNull: boolean;
  changePassword: AuthResult<null>;
  deleteUser: AuthResult<null>;
  calls: {
    /** Consultas de cada transacción, en orden (SQL normalizado + valores). */
    tx: { text: string; values: unknown[] }[][];
    /** Orden de las operaciones entre Neon y Neon Auth. */
    order: string[];
    changePassword: unknown[];
    deleted: string[];
    cleared: number;
  };
  authNull: boolean;
}

const fresh = (): Fakes => ({
  user: { id: 'u1', email: 'ana@vault.gg' },
  sessionError: false,
  updated: [{ username: 'NUEVO' }],
  profileRows: [{ username: 'ANA' }],
  credential: true,
  dbError: null,
  dbNull: false,
  changePassword: ok,
  deleteUser: ok,
  calls: { tx: [], order: [], changePassword: [], deleted: [], cleared: 0 },
  authNull: false,
});

describe('createProfileRouter', () => {
  let server: Server;
  let base: string;
  let f: Fakes;
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);

  /** Neon Auth falso. */
  const auth = {
    getSession: () =>
      Promise.resolve(
        f.sessionError
          ? { data: null, error: { code: 'NETWORK_ERROR', status: 502 } }
          : {
              data: f.user && { ...f.user, name: 'ANA', image: null, emailVerified: true },
              error: null,
            },
      ),
    changePassword: (input: unknown) => {
      f.calls.changePassword.push(input);
      return Promise.resolve(f.changePassword);
    },
    deleteUser: (id: string) => {
      f.calls.order.push('auth');
      f.calls.deleted.push(id);
      return Promise.resolve(f.deleteUser);
    },
    clearSession: () => {
      f.calls.cleared++;
    },
  } as unknown as AuthProvider;

  /** Neon falso: la plantilla etiquetada devuelve la consulta; `transaction` las registra. */
  const db = Object.assign(
    (strings: TemplateStringsArray, ...values: unknown[]) => {
      const text = strings.join('?').replace(/\s+/g, ' ').trim();
      if (text.startsWith('select username from profiles')) {
        return f.dbError ? Promise.reject(f.dbError) : Promise.resolve(f.profileRows);
      }
      if (text.startsWith('select 1 from neon_auth.account')) {
        return Promise.resolve(f.credential ? [{ '?column?': 1 }] : []);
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
        authProvider: () => (f.authNull ? null : auth),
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
      expect(f.calls.changePassword).toEqual([]);
    });

    it('cuenta sin contraseña (OAuth) → 400 sin tocar Neon Auth', async () => {
      f.credential = false;
      expect((await call('POST', '/password', body)).status).toBe(400);
      expect(f.calls.changePassword).toEqual([]);
    });

    it('cambia la contraseña verificando la actual', async () => {
      const res = await call('POST', '/password', body);
      expect(res.status).toBe(204);
      expect(f.calls.changePassword).toEqual([{ current: 'Actual1!x', password: 'Nueva2@yz' }]);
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
    ])('%s → 400 sin llamar a Neon Auth', async (_name, payload, message) => {
      const res = await call('POST', '/password', payload);
      expect(res.status).toBe(400);
      expect(await errorOf(res)).toContain(message);
      expect(f.calls.changePassword).toEqual([]);
    });

    it('contraseña actual errónea (INVALID_PASSWORD) → 401', async () => {
      f.changePassword = failWith('INVALID_PASSWORD');
      const res = await call('POST', '/password', body);
      expect(res.status).toBe(401);
      expect(await errorOf(res)).toBe('La contraseña actual no es correcta.');
    });

    it('límite de peticiones (429) → 429', async () => {
      f.changePassword = failWith('RATE_LIMIT', 429);
      expect((await call('POST', '/password', body)).status).toBe(429);
    });

    it('contraseña corta para Neon Auth → 400', async () => {
      f.changePassword = failWith('PASSWORD_TOO_SHORT');
      expect((await call('POST', '/password', body)).status).toBe(400);
    });

    it('error desconocido → 500 genérico y se registra', async () => {
      f.changePassword = failWith('RARO', 500);
      expect((await call('POST', '/password', body)).status).toBe(500);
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

    it('borra scores y perfil en Neon y luego el usuario de Neon Auth (id de la sesión)', async () => {
      const res = await call('DELETE', '/', { confirm: ' ana ', id: 'otro', userId: 'otro' });
      expect(res.status).toBe(204);
      expect(f.calls.tx).toEqual([
        [
          { text: 'delete from scores where user_id = ?', values: ['u1'] },
          { text: 'delete from profiles where id = ?', values: ['u1'] },
        ],
      ]);
      expect(f.calls.deleted).toEqual(['u1']);
      expect(f.calls.order).toEqual(['neon', 'auth']);
      expect(f.calls.cleared).toBe(1);
    });

    it('reintento sin perfil (Neon ya borrado): completa el borrado en Neon Auth', async () => {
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

    it('error de Neon (lectura o borrado) → 500 y no toca Neon Auth', async () => {
      f.dbError = { message: 'x' };
      expect((await call('DELETE', '/', { confirm: 'ANA' })).status).toBe(500);
      expect(f.calls.deleted).toEqual([]);
    });

    it('sin DATABASE_URL → 500 y no borra', async () => {
      f.dbNull = true;
      expect((await call('DELETE', '/', { confirm: 'ANA' })).status).toBe(500);
      expect(f.calls.deleted).toEqual([]);
    });

    it('fallo del borrado en Neon Auth → 500, no cierra sesión y se puede reintentar', async () => {
      f.deleteUser = failWith('UNKNOWN_ERROR', 500);
      expect((await call('DELETE', '/', { confirm: 'ANA' })).status).toBe(500);
      expect(f.calls.cleared).toBe(0);
      expect(f.calls.order).toEqual(['neon', 'auth']);

      f.deleteUser = ok;
      f.profileRows = [];
      expect((await call('DELETE', '/', { confirm: 'ANA' })).status).toBe(204);
    });
  });

  it('sin configuración de Neon Auth → 500', async () => {
    f.authNull = true;
    expect((await call('PATCH', '/username', { username: 'Nuevo' })).status).toBe(500);
  });

  it('Neon Auth caído al leer la sesión → 500 y se registra', async () => {
    f.sessionError = true;
    expect((await call('PATCH', '/username', { username: 'Nuevo' })).status).toBe(500);
    expect(logged).toHaveBeenCalled();
  });
});
