import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Db } from './db';
import { createScoresRouter } from './scores-api';
import type { AuthProvider } from './neon-auth';

interface Fakes {
  userId: string | null;
  /** Filas de `games` para el id pedido. */
  games: unknown[] | Error;
  /** Filas de `profiles` del usuario (vacío = sin perfil: se crea). */
  profiles: { username: string }[];
  insertError: Error | null;
  /** Inserts de `scores`: valores interpolados. */
  inserted: unknown[][];
  /** Inserts de `profiles`: valores interpolados. */
  profilesCreated: unknown[][];
  sessionNull: boolean;
  sessionError: boolean;
  dbNull: boolean;
}

const fresh = (): Fakes => ({
  userId: 'u1',
  games: [{ id: 'snake' }],
  profiles: [{ username: 'ANDER' }],
  insertError: null,
  inserted: [],
  profilesCreated: [],
  sessionNull: false,
  sessionError: false,
  dbNull: false,
});

describe('createScoresRouter', () => {
  let server: Server;
  let base: string;
  let f: Fakes;
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);

  const auth = {
    getSession: () =>
      Promise.resolve(
        f.sessionError
          ? { data: null, error: { code: 'NETWORK_ERROR', status: 502 } }
          : {
              data: f.userId
                ? {
                    id: f.userId,
                    email: 'ander@x.y',
                    name: 'Ander',
                    image: null,
                    emailVerified: true,
                  }
                : null,
              error: null,
            },
      ),
  } as unknown as AuthProvider;

  const db = ((strings: TemplateStringsArray, ...values: unknown[]): Promise<unknown[]> => {
    const sql = strings.join('?').replace(/\s+/g, ' ').trim();
    if (sql.startsWith('select id from games')) {
      return f.games instanceof Error ? Promise.reject(f.games) : Promise.resolve(f.games);
    }
    if (sql.startsWith('select username from profiles')) return Promise.resolve(f.profiles);
    if (sql.startsWith('insert into profiles')) {
      f.profilesCreated.push(values);
      return Promise.resolve([{ username: values[1] }]);
    }
    if (sql.startsWith('insert into scores')) {
      // Simula el índice único parcial: solo se ignora el repetido si la SQL lo pide.
      if (
        sql.endsWith('on conflict (client_id) where client_id is not null do nothing') &&
        f.inserted.some((row) => row[4] === values[4])
      ) {
        return Promise.resolve([]);
      }
      f.inserted.push(values);
      return f.insertError ? Promise.reject(f.insertError) : Promise.resolve([]);
    }
    return Promise.reject(new Error(`SQL inesperado: ${sql}`));
  }) as unknown as Db;

  beforeAll(async () => {
    const app = express();
    app.use(
      '/api/scores',
      express.json(),
      createScoresRouter({
        authProvider: () => (f.sessionNull ? null : auth),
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

  const post = (body: unknown) =>
    fetch(`${base}/api/scores`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

  it('sin sesión → 401 y no inserta', async () => {
    f.userId = null;
    const res = await post({ gameId: 'snake', score: 50 });
    expect(res.status).toBe(401);
    expect(f.inserted).toEqual([]);
  });

  it('guarda con 201 y el nombre del perfil del servidor', async () => {
    const res = await post({ gameId: 'snake', score: 50 });
    expect(res.status).toBe(201);
    expect(f.inserted).toEqual([['snake', 'u1', 'ANDER', 50]]);
  });

  const clientId = '3f2b8c1e-9a4d-4e7b-8c2a-1d5f6e7a8b9c';

  it('con clientId válido inserta con ese identificador', async () => {
    const res = await post({ gameId: 'snake', score: 50, clientId });
    expect(res.status).toBe(201);
    expect(f.inserted).toEqual([['snake', 'u1', 'ANDER', 50, clientId]]);
  });

  it('clientId repetido → 201 sin segunda fila', async () => {
    await post({ gameId: 'snake', score: 50, clientId });
    const res = await post({ gameId: 'snake', score: 50, clientId });
    expect(res.status).toBe(201);
    expect(f.inserted).toHaveLength(1);
  });

  it.each([['abc'], [''], [`${clientId}x`], [7], [null]])(
    'clientId inválido %j → 400 y no inserta',
    async (invalid) => {
      const res = await post({ gameId: 'snake', score: 50, clientId: invalid });
      expect(res.status).toBe(400);
      expect(f.inserted).toEqual([]);
    },
  );

  it('sin clientId, dos envíos iguales insertan dos filas', async () => {
    await post({ gameId: 'snake', score: 50 });
    await post({ gameId: 'snake', score: 50 });
    expect(f.inserted).toEqual([
      ['snake', 'u1', 'ANDER', 50],
      ['snake', 'u1', 'ANDER', 50],
    ]);
  });

  it('ignora un player_name enviado por el cliente', async () => {
    await post({ gameId: 'snake', score: 50, player_name: 'HACKER', name: 'HACKER' });
    expect(f.inserted).toEqual([['snake', 'u1', 'ANDER', 50]]);
  });

  it('recorta score a 1.000.000', async () => {
    await post({ gameId: 'snake', score: 5_000_000 });
    expect(f.inserted).toEqual([['snake', 'u1', 'ANDER', 1_000_000]]);
  });

  it('score bajo el mínimo del juego → 400 y no inserta', async () => {
    const res = await post({ gameId: 'snake', score: 29 });
    expect(res.status).toBe(400);
    expect(f.inserted).toEqual([]);
  });

  it.each([['Snake'], ['a b'], [''], ['x'.repeat(41)], [7], [null]])(
    'gameId inválido %j → 400',
    async (gameId) => {
      const res = await post({ gameId, score: 50 });
      expect(res.status).toBe(400);
      expect(f.inserted).toEqual([]);
    },
  );

  it.each([[-1], [1.5], ['10'], [null], [Number.NaN]])('score inválido %j → 400', async (score) => {
    const res = await post({ gameId: 'snake', score });
    expect(res.status).toBe(400);
    expect(f.inserted).toEqual([]);
  });

  it('cuerpo vacío → 400', async () => {
    const res = await fetch(`${base}/api/scores`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
    });
    expect(res.status).toBe(400);
  });

  it('juego inexistente → 404', async () => {
    f.games = [];
    const res = await post({ gameId: 'nope', score: 50 });
    expect(res.status).toBe(404);
    expect(f.inserted).toEqual([]);
  });

  it('crea el perfil perezoso con el nombre del usuario de Neon Auth si no existe', async () => {
    f.profiles = [];
    const res = await post({ gameId: 'snake', score: 50 });
    expect(res.status).toBe(201);
    expect(f.profilesCreated).toEqual([['u1', 'ANDER']]);
    expect(f.inserted).toEqual([['snake', 'u1', 'ANDER', 50]]);
  });

  it('error de lectura del juego → 500 genérico y no inserta', async () => {
    f.games = new Error('db down');
    expect((await post({ gameId: 'snake', score: 50 })).status).toBe(500);
    expect(f.inserted).toEqual([]);
    expect(logged).toHaveBeenCalled();
  });

  it('fallo al insertar → 500 con { error }', async () => {
    f.insertError = new Error('check');
    const res = await post({ gameId: 'snake', score: 50 });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: expect.any(String) });
  });

  it('sin DATABASE_URL → 500', async () => {
    f.dbNull = true;
    expect((await post({ gameId: 'snake', score: 50 })).status).toBe(500);
  });

  it('sin configuración de Neon Auth → 500', async () => {
    f.sessionNull = true;
    expect((await post({ gameId: 'snake', score: 50 })).status).toBe(500);
  });

  it('Neon Auth caído al leer la sesión → 500 y no inserta', async () => {
    f.sessionError = true;
    expect((await post({ gameId: 'snake', score: 50 })).status).toBe(500);
    expect(f.inserted).toEqual([]);
  });

  it('user_id sale de la sesión, nunca del cuerpo', async () => {
    await post({ gameId: 'snake', score: 50, user_id: 'otro', userId: 'otro' });
    expect(f.inserted).toEqual([['snake', 'u1', 'ANDER', 50]]);
  });
});
