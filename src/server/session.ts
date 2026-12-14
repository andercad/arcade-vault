import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { SessionUser } from '../app/shared/models/session';
import type { DbFactory } from './db';
import { ensureProfile } from './profiles';
import type { DbClient } from './supabase';

/** Rutas que exigen sesión (paridad con `PROTECTED_ROUTES` de `proxy.ts`). */
export const PROTECTED_ROUTES: readonly string[] = ['/perfil'];

/** Fábrica del cliente de sesión de una petición; `null` si falta la configuración. */
export type SessionClientFactory = (req: Request, res: Response) => DbClient | null;

/**
 * Refresca la sesión (`getClaims` valida/renueva el token y fija cookies) y devuelve el
 * jugador, o `null` sin sesión. El nombre sale de `profiles` en Neon (`ensureProfile` lo crea
 * en la primera petición con sesión); si la BD falla, el jugador se llama `PLAYER`.
 */
export async function resolveSessionUser(
  supabase: DbClient,
  getDb: DbFactory,
): Promise<SessionUser | null> {
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) return null;
  const meta = (claims.user_metadata ?? {}) as Record<string, unknown>;
  const name = await usernameFor(getDb, claims.sub, meta, claims.email);
  const photo = meta['avatar_url'] ?? meta['picture'];
  const providers = (claims.app_metadata as { providers?: unknown } | undefined)?.providers;
  return {
    id: claims.sub,
    name,
    avatarUrl: typeof photo === 'string' && /^https:\/\//.test(photo) ? photo : null,
    hasPassword: Array.isArray(providers) && providers.includes('email'),
  };
}

async function usernameFor(
  getDb: DbFactory,
  userId: string,
  metadata: Record<string, unknown>,
  email: unknown,
): Promise<string> {
  const db = getDb();
  if (!db) return 'PLAYER';
  try {
    return await ensureProfile(db, userId, {
      metadata,
      email: typeof email === 'string' ? email : undefined,
    });
  } catch (error) {
    console.error('[session] Error al obtener el perfil:', error);
    return 'PLAYER';
  }
}

function isProtected(pathname: string): boolean {
  return PROTECTED_ROUTES.some((r) => pathname === r || pathname.startsWith(`${r}/`));
}

/** Estáticos (con extensión) y `/api/*` no pasan por el middleware de sesión. */
function skips(pathname: string): boolean {
  return pathname === '/api' || pathname.startsWith('/api/') || /\.[a-z0-9]+$/i.test(pathname);
}

/**
 * Middleware de sesión: deja `res.locals['user']` y redirige (302) a `/login` las rutas
 * protegidas sin sesión, conservando las cookies del refresco. El resto es público.
 */
export function createSessionMiddleware(
  createClient: SessionClientFactory,
  getDb: DbFactory,
): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (skips(req.path)) return next();
    try {
      const supabase = createClient(req, res);
      const user = supabase ? await resolveSessionUser(supabase, getDb) : null;
      res.locals['user'] = user;
      if (user) res.setHeader('Cache-Control', 'private, no-store');
      if (!user && isProtected(req.path)) {
        res.redirect(302, '/login');
        return;
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}
