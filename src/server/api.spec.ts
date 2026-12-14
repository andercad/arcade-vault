import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createApiRouter } from './api';
import type { Db } from './db';

/** Consulta registrada por el cliente falso: SQL normalizado y valores interpolados. */
interface Call {
  sql: string;
  values: unknown[];
}

/** Respuesta programada: filas, o un `Error` para simular un fallo de BD. */
type Reply = unknown[] | Error;

/**
 * Cliente Neon falso: plantilla etiquetada que responde con la primera regla cuyo patrón
 * case con el SQL (espacios colapsados) y registra cada llamada.
 */
function fakeDb(rules: [RegExp, Reply][], calls: Call[]): Db {
  const db = (strings: TemplateStringsArray, ...values: unknown[]): Promise<unknown[]> => {
    const sql = strings.join('?').replace(/\s+/g, ' ').trim();
    calls.push({ sql, values });
    const rule = rules.find(([pattern]) => pattern.test(sql));
    const reply = rule?.[1] ?? [];
    return reply instanceof Error ? Promise.reject(reply) : Promise.resolve(reply);
  };
  return db as unknown as Db;
}

describe('createApiRouter', () => {
  let server: Server;
  let base: string;
  let db: Db | null;
  let calls: Call[];

  const gameRow = {
    id: 'snake',
    title: 'SNAKE',
    short: 's',
    long: 'l',
    cat: 'ARCADE',
    cover: '/c.png',
    color: 'green',
    sort_order: 1,
  };

  async function get(path: string): Promise<{ status: number; body: unknown }> {
    const res = await fetch(base + path);
    return { status: res.status, body: await res.json() };
  }

  function use(...rules: [RegExp, Reply][]): void {
    db = fakeDb(rules, calls);
  }

  const boom = new Error('db down');

  beforeEach(async () => {
    calls = [];
    db = null;
    const app = express();
    app.use(
      '/api',
      createApiRouter(() => db),
    );
    server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(() => new Promise<void>((resolve) => server.close(() => resolve())));

  describe('GET /api/games', () => {
    it('200 con los juegos y sus estadísticas', async () => {
      use(
        [/from games order by sort_order/, [gameRow]],
        [/from game_stats/, [{ game_id: 'snake', best: 99, plays: 7 }]],
      );
      const { status, body } = await get('/api/games');
      expect(status).toBe(200);
      expect(body).toEqual([
        {
          id: 'snake',
          title: 'SNAKE',
          short: 's',
          long: 'l',
          cat: 'ARCADE',
          cover: '/c.png',
          color: 'green',
          best: 99,
          plays: 7,
        },
      ]);
    });

    it('best y plays a 0 si no hay estadísticas', async () => {
      use([/from games order by sort_order/, [gameRow]]);
      const { body } = await get('/api/games');
      expect(body).toMatchObject([{ best: 0, plays: 0 }]);
    });

    it('500 si falla la BD', async () => {
      use([/from games/, boom]);
      expect((await get('/api/games')).status).toBe(500);
    });

    it('500 si no hay cliente (sin DATABASE_URL)', async () => {
      const { status, body } = await get('/api/games');
      expect(status).toBe(500);
      expect(body).toEqual({ error: 'read_failed' });
    });
  });

  describe('GET /api/games/:id', () => {
    it('200 con el juego y sus estadísticas', async () => {
      use(
        [/from games where id/, [gameRow]],
        [/from game_stats where game_id/, [{ game_id: 'snake', best: 5, plays: 2 }]],
      );
      const { status, body } = await get('/api/games/snake');
      expect(status).toBe(200);
      expect(body).toMatchObject({ id: 'snake', best: 5, plays: 2 });
      expect(calls.every((c) => c.values[0] === 'snake')).toBe(true);
    });

    it('404 con id no válido (sin consultar)', async () => {
      use();
      expect((await get('/api/games/XX!')).status).toBe(404);
      expect(calls).toEqual([]);
    });

    it('404 si no existe', async () => {
      use();
      expect((await get('/api/games/nope')).status).toBe(404);
    });

    it('500 si falla la BD', async () => {
      use([/from games where id/, boom]);
      expect((await get('/api/games/snake')).status).toBe(500);
    });
  });

  describe('GET /api/games/:id/scores', () => {
    const scoreRows = [
      { player_name: 'ANA', score: 30, created_at: new Date('2026-01-05T10:00:00Z') },
      { player_name: 'BOB', score: 20, created_at: '2026-01-06T10:00:00Z' },
    ];

    function ok(): void {
      use([/select id from games/, [{ id: 'snake' }]], [/from scores/, scoreRows]);
    }

    function scoresCall(): Call {
      return calls.find((c) => c.sql.includes('from scores')) as Call;
    }

    it('200 con rank consecutivo y fecha formateada (Date o ISO)', async () => {
      ok();
      const { status, body } = await get('/api/games/snake/scores');
      expect(status).toBe(200);
      expect(body).toEqual([
        { rank: 1, name: 'ANA', score: 30, date: '05/01/2026' },
        { rank: 2, name: 'BOB', score: 20, date: '06/01/2026' },
      ]);
    });

    it('ordena por score desc y created_at asc', async () => {
      ok();
      await get('/api/games/snake/scores');
      expect(scoresCall().sql).toContain('order by score desc, created_at asc');
      expect(scoresCall().values[0]).toBe('snake');
    });

    it('limit por defecto 10', async () => {
      ok();
      await get('/api/games/snake/scores');
      expect(scoresCall().values).toEqual(['snake', 10]);
    });

    it.each(['1', '12'])('acepta limit=%s', async (limit) => {
      ok();
      const { status } = await get(`/api/games/snake/scores?limit=${limit}`);
      expect(status).toBe(200);
      expect(scoresCall().values[1]).toBe(Number(limit));
    });

    it.each(['0', '13', '99', '-1', 'abc', '1.5', ''])('400 con limit=%s', async (limit) => {
      ok();
      expect((await get(`/api/games/snake/scores?limit=${limit}`)).status).toBe(400);
    });

    it('404 con id no válido', async () => {
      ok();
      expect((await get('/api/games/XX!/scores')).status).toBe(404);
    });

    it('404 si el juego no existe', async () => {
      use([/from scores/, []]);
      expect((await get('/api/games/nope/scores')).status).toBe(404);
    });

    it('500 si falla la BD', async () => {
      use([/select id from games/, [{ id: 'snake' }]], [/from scores/, boom]);
      expect((await get('/api/games/snake/scores')).status).toBe(500);
    });
  });

  describe('GET /api/scores/recent', () => {
    it('200 con ago calculado en servidor y título/color del juego', async () => {
      const created_at = new Date(Date.now() - 5 * 60_000);
      use([
        /from scores s left join games g/,
        [
          {
            game_id: 'snake',
            player_name: 'ANA',
            score: 10,
            created_at,
            title: 'SNAKE',
            color: 'green',
          },
          { game_id: 'ghost', player_name: 'BOB', score: 5, created_at, title: null, color: null },
        ],
      ]);
      const { status, body } = await get('/api/scores/recent');
      expect(status).toBe(200);
      expect(body).toEqual([
        { player: 'ANA', gameTitle: 'SNAKE', color: 'green', score: 10, ago: 'hace 5 min' },
        { player: 'BOB', gameTitle: 'GHOST', color: 'cyan', score: 5, ago: 'hace 5 min' },
      ]);
      expect(calls[0].values).toEqual([8]);
    });

    it('500 si falla la BD', async () => {
      use([/from scores/, boom]);
      expect((await get('/api/scores/recent')).status).toBe(500);
    });
  });

  describe('GET /api/scores/top-today', () => {
    it('200 con top 5 de las últimas 24 h', async () => {
      use([/from scores/, [{ player_name: 'ANA', score: 10 }]]);
      const before = Date.now();
      const { status, body } = await get('/api/scores/top-today');
      expect(status).toBe(200);
      expect(body).toEqual([{ player: 'ANA', score: 10 }]);
      const [since, limit] = calls[0].values as [string, number];
      expect(limit).toBe(5);
      expect(Math.abs(before - 24 * 3600_000 - new Date(since).getTime())).toBeLessThan(5000);
    });

    it('500 si falla la BD', async () => {
      use([/from scores/, boom]);
      expect((await get('/api/scores/top-today')).status).toBe(500);
    });
  });

  it('cualquier otra /api/* → 404 JSON', async () => {
    use();
    const { status, body } = await get('/api/nada');
    expect(status).toBe(404);
    expect(body).toEqual({ error: 'not_found' });
  });
});
