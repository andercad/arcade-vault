import { Router, type Request, type Response } from 'express';
import { GENERIC_ERROR } from '@/lib/auth-errors';
import { minScoreFor } from '@/lib/min-score';
import type { DbFactory } from './db';
import { ensureProfile } from './profiles';
import type { AuthProviderFactory } from './neon-auth';

/** Dependencias del router de puntuaciones; el cliente se inyecta para poder probarlo. */
export interface ScoresDeps {
  /** Neon Auth de la petición: solo identifica al jugador. */
  authProvider: AuthProviderFactory;
  /** Cliente de Neon (`games`, `profiles`, `scores`). */
  getDb: DbFactory;
}

const GAME_ID = /^[a-z0-9-]{1,40}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** La BD admite 0 a 1.000.000 (CHECK); lo que lo supera se recorta. */
const MAX_SCORE = 1_000_000;

function fail(res: Response, status: number, error: string): void {
  res.status(status).json({ error });
}

/**
 * `POST /api/scores { gameId, score, clientId? }`: guarda la puntuación del jugador con sesión.
 * `user_id` sale de la sesión de Neon Auth y `player_name` de `profiles.username` en Neon (se crea si
 * falta); si el cuerpo trae un nombre, se ignora. `clientId` (UUID de la partida) hace idempotente el
 * envío: repetido no inserta y responde igual. Respuestas: 201, 400
 * entrada inválida, 401 sin sesión, 404 juego inexistente, 500 fallo de lectura/escritura.
 */
export function createScoresRouter(deps: ScoresDeps): Router {
  const router = Router();

  router.post('/', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const gameId = body['gameId'];
    const score = body['score'];
    const clientId = body['clientId'];

    try {
      const auth = deps.authProvider(req, res);
      if (!auth) return fail(res, 500, GENERIC_ERROR);

      const { data: user, error } = await auth.getSession();
      if (error) return fail(res, 500, GENERIC_ERROR);
      if (!user) return fail(res, 401, 'Inicia sesión para guardar tu puntuación.');
      const userId = user.id;

      if (typeof gameId !== 'string' || !GAME_ID.test(gameId)) {
        return fail(res, 400, 'Juego no válido.');
      }
      if (typeof score !== 'number' || !Number.isInteger(score) || score < 1) {
        return fail(res, 400, 'Puntuación no válida.');
      }
      if (clientId !== undefined && (typeof clientId !== 'string' || !UUID.test(clientId))) {
        return fail(res, 400, 'Identificador de partida no válido.');
      }

      const db = deps.getDb();
      if (!db) return fail(res, 500, GENERIC_ERROR);

      const games = (await db`select id from games where id = ${gameId}`) as { id: string }[];
      if (games.length === 0) return fail(res, 404, 'El juego no existe.');
      if (score < minScoreFor(gameId)) return fail(res, 400, 'Puntuación demasiado baja.');

      const username = await ensureProfile(db, userId, { name: user.name, email: user.email });
      const points = Math.min(score, MAX_SCORE);
      // Sin clientId no se nombra la columna: el guardado sigue funcionando sin la migración 0005.
      if (clientId === undefined) {
        await db`
          insert into scores (game_id, user_id, player_name, score)
          values (${gameId}, ${userId}, ${username}, ${points})`;
      } else {
        await db`
          insert into scores (game_id, user_id, player_name, score, client_id)
          values (${gameId}, ${userId}, ${username}, ${points}, ${clientId})
          on conflict (client_id) where client_id is not null do nothing`;
      }
      res.status(201).end();
    } catch (error) {
      console.error('[scores] Error inesperado:', error);
      if (!res.headersSent) fail(res, 500, GENERIC_ERROR);
    }
  });

  return router;
}
