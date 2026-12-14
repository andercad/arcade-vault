import { Router, type Request, type Response } from 'express';
import type { GameRow, ScoreDbRow, StatsRow } from '@/lib/db-types';
import { toGame, type AccentColor } from '@/lib/games';
import { formatScoreDate, timeAgo } from '@/lib/score-format';
import type { ScoreRow } from '@/lib/scores';
import type { Db, DbFactory } from './db';

type Handler = (db: Db, req: Request, res: Response) => Promise<void>;

const GAME_ID = /^[a-z0-9-]{1,40}$/;
const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 12;
const RECENT_LIMIT = 8;
const TOP_TODAY_LIMIT = 5;
const DAY_MS = 24 * 60 * 60 * 1000;

function fail(res: Response, status: number, error: string): void {
  res.status(status).json({ error });
}

/** `limit` entero 1-12 (defecto 10); `null` si está fuera de rango o no es numérico. */
function parseLimit(raw: unknown): number | null {
  if (raw === undefined) return DEFAULT_LIMIT;
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return n >= 1 && n <= MAX_LIMIT ? n : null;
}

/** `created_at` del driver (`Date`) o ISO → ISO, que es lo que esperan `score-format`. */
function toIso(value: Date | string): string {
  return new Date(value).toISOString();
}

/**
 * Rutas `/api/*` del BFF: solo lectura sobre Neon con el rol `arcade_app`, sin sesión.
 * Errores: 400 entrada inválida, 404 no existe, 500 lectura (o falta `DATABASE_URL`).
 */
export function createApiRouter(getDb: DbFactory): Router {
  const router = Router();

  /** Envuelve un handler: sin cliente o con excepción → 500 `read_failed`. */
  const read =
    (handler: Handler) =>
    async (req: Request, res: Response): Promise<void> => {
      const db = getDb();
      if (!db) return fail(res, 500, 'read_failed');
      try {
        await handler(db, req, res);
      } catch {
        if (!res.headersSent) fail(res, 500, 'read_failed');
      }
    };

  // GET /api/games → Game[] por sort_order.
  router.get(
    '/games',
    read(async (db, _req, res) => {
      const [games, stats] = await Promise.all([
        db`select * from games order by sort_order` as unknown as Promise<GameRow[]>,
        db`select game_id, best, plays from game_stats` as unknown as Promise<StatsRow[]>,
      ]);
      const byId = new Map(stats.map((s) => [s.game_id, s]));
      res.json(games.map((g) => toGame(g, byId.get(g.id))));
    }),
  );

  // GET /api/games/:id/scores?limit=N → ScoreRow[] (score desc, created_at asc, rank consecutivo).
  router.get(
    '/games/:id/scores',
    read(async (db, req, res) => {
      const id = req.params['id'] as string;
      if (!GAME_ID.test(id)) return fail(res, 404, 'not_found');
      const limit = parseLimit(req.query['limit']);
      if (limit === null) return fail(res, 400, 'invalid_limit');
      const [game, scores] = await Promise.all([
        db`select id from games where id = ${id}` as unknown as Promise<Pick<GameRow, 'id'>[]>,
        db`select player_name, score, created_at from scores
           where game_id = ${id}
           order by score desc, created_at asc
           limit ${limit}` as unknown as Promise<
          Pick<ScoreDbRow, 'player_name' | 'score' | 'created_at'>[]
        >,
      ]);
      if (game.length === 0) return fail(res, 404, 'not_found');
      const rows: ScoreRow[] = scores.map((r, i) => ({
        rank: i + 1,
        name: r.player_name,
        score: r.score,
        date: formatScoreDate(toIso(r.created_at)),
      }));
      res.json(rows);
    }),
  );

  // GET /api/games/:id → Game (con best/plays de game_stats).
  router.get(
    '/games/:id',
    read(async (db, req, res) => {
      const id = req.params['id'] as string;
      if (!GAME_ID.test(id)) return fail(res, 404, 'not_found');
      const [game, stats] = await Promise.all([
        db`select * from games where id = ${id}` as unknown as Promise<GameRow[]>,
        db`select game_id, best, plays from game_stats where game_id = ${id}` as unknown as Promise<
          StatsRow[]
        >,
      ]);
      if (game.length === 0) return fail(res, 404, 'not_found');
      res.json(toGame(game[0], stats[0]));
    }),
  );

  // GET /api/scores/recent → últimas 8 puntuaciones con `ago` calculado en servidor.
  router.get(
    '/scores/recent',
    read(async (db, _req, res) => {
      const rows = (await db`
        select s.player_name, s.score, s.created_at, s.game_id, g.title, g.color
        from scores s left join games g on g.id = s.game_id
        order by s.created_at desc
        limit ${RECENT_LIMIT}`) as unknown as (Pick<
        ScoreDbRow,
        'player_name' | 'score' | 'created_at' | 'game_id'
      > &
        Partial<Pick<GameRow, 'title' | 'color'>>)[];
      res.json(
        rows.map((r) => ({
          player: r.player_name,
          gameTitle: r.title ?? r.game_id.toUpperCase(),
          color: (r.color ?? 'cyan') as AccentColor,
          score: r.score,
          ago: timeAgo(toIso(r.created_at)),
        })),
      );
    }),
  );

  // GET /api/scores/top-today → top 5 de las últimas 24 h.
  router.get(
    '/scores/top-today',
    read(async (db, _req, res) => {
      const since = new Date(Date.now() - DAY_MS).toISOString();
      const rows = (await db`
        select player_name, score from scores
        where created_at >= ${since}
        order by score desc, created_at asc
        limit ${TOP_TODAY_LIMIT}`) as unknown as Pick<ScoreDbRow, 'player_name' | 'score'>[];
      res.json(rows.map((r) => ({ player: r.player_name, score: r.score })));
    }),
  );

  // Cualquier otra ruta /api/* no existe (no debe caer en el handler de Angular).
  router.use((_req, res) => fail(res, 404, 'not_found'));

  return router;
}
