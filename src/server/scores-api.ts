import { Router, type Request, type Response } from 'express';
import { GENERIC_ERROR } from '@/lib/auth-errors';
import type { DbFactory } from './db';
import { ensureProfile } from './profiles';
import type { SessionClientFactory } from './session';

/** Dependencias del router de puntuaciones; el cliente se inyecta para poder probarlo. */
export interface ScoresDeps {
  /** Cliente con la sesión de las cookies de la petición: solo identifica al jugador. */
  sessionClient: SessionClientFactory;
  /** Cliente de Neon (`games`, `profiles`, `scores`). */
  getDb: DbFactory;
}

const GAME_ID = /^[a-z0-9-]{1,40}$/;
/** La BD admite 0 a 1.000.000 (CHECK); lo que lo supera se recorta. */
const MAX_SCORE = 1_000_000;

function fail(res: Response, status: number, error: string): void {
  res.status(status).json({ error });
}

/**
 * `POST /api/scores { gameId, score }`: guarda la puntuación del jugador con sesión.
 * `user_id` sale de la sesión y `player_name` de `profiles.username` en Neon (se crea si
 * falta); si el cuerpo trae un nombre, se ignora. Respuestas: 201, 400
 * entrada inválida, 401 sin sesión, 404 juego inexistente, 500 fallo de lectura/escritura.
 */
export function createScoresRouter(deps: ScoresDeps): Router {
  const router = Router();

  router.post('/', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const gameId = body['gameId'];
    const score = body['score'];

    try {
      const supabase = deps.sessionClient(req, res);
      if (!supabase) return fail(res, 500, GENERIC_ERROR);

      const { data: auth } = await supabase.auth.getUser();
      const userId = auth?.user?.id;
      if (!userId) return fail(res, 401, 'Inicia sesión para guardar tu puntuación.');

      if (typeof gameId !== 'string' || !GAME_ID.test(gameId)) {
        return fail(res, 400, 'Juego no válido.');
      }
      if (typeof score !== 'number' || !Number.isInteger(score) || score < 0) {
        return fail(res, 400, 'Puntuación no válida.');
      }

      const db = deps.getDb();
      if (!db) return fail(res, 500, GENERIC_ERROR);

      const games = (await db`select id from games where id = ${gameId}`) as { id: string }[];
      if (games.length === 0) return fail(res, 404, 'El juego no existe.');

      const user = auth?.user;
      const username = await ensureProfile(db, userId, {
        // Transitorio hasta el paso 6 (sesión de Neon Auth): el username del registro.
        name: user?.user_metadata?.['username'] as string | undefined,
        email: user?.email,
      });
      await db`
        insert into scores (game_id, user_id, player_name, score)
        values (${gameId}, ${userId}, ${username}, ${Math.min(score, MAX_SCORE)})`;
      res.status(201).end();
    } catch (error) {
      console.error('[scores] Error inesperado:', error);
      if (!res.headersSent) fail(res, 500, GENERIC_ERROR);
    }
  });

  return router;
}
