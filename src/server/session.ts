import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { SessionUser } from '../app/shared/models/session';
import type { DbFactory } from './db';
import { ensureProfile } from './profiles';
import type { AuthProvider, AuthProviderFactory, AuthUser } from './neon-auth';
import type { DbClient } from './supabase';

/** Rutas que exigen sesión (paridad con `PROTECTED_ROUTES` de `proxy.ts`). */
export const PROTECTED_ROUTES: readonly string[] = ['/perfil'];

/**
 * Fábrica del cliente de sesión de Supabase de una petición (`null` si falta la configuración).
 * Transitorio: la usan `auth-navigation`, `profile-api` y `scores-api` hasta los pasos 5 y 6.
 */
export type SessionClientFactory = (req: Request, res: Response) => DbClient | null;

/**
 * Devuelve el jugador de la sesión de Neon Auth, o `null` sin sesión (o si Neon Auth falla).
 * El nombre sale de `profiles` en Neon (`ensureProfile` lo crea en la primera petición con
 * sesión; si la BD falla, el jugador se llama `PLAYER`). `hasPassword` = cuenta `credential`.
 */
export async function resolveSessionUser(
  auth: AuthProvider,
  getDb: DbFactory,
): Promise<SessionUser | null> {
  const { data: user, error } = await auth.getSession();
  if (error) {
    if (error.status >= 500) console.error('[session] Neon Auth no disponible:', error.code);
    return null;
  }
  if (!user) return null;
  const [name, hasPassword] = await Promise.all([
    usernameFor(getDb, user),
    hasPasswordFor(getDb, user.id),
  ]);
  return {
    id: user.id,
    name,
    avatarUrl: user.image && /^https:\/\//.test(user.image) ? user.image : null,
    hasPassword,
  };
}

async function usernameFor(getDb: DbFactory, user: AuthUser): Promise<string> {
  const db = getDb();
  if (!db) return 'PLAYER';
  try {
    return await ensureProfile(db, user.id, { name: user.name, email: user.email });
  } catch (error) {
    console.error('[session] Error al obtener el perfil:', error);
    return 'PLAYER';
  }
}

/** La cuenta tiene identidad de email y contraseña (`providerId = 'credential'`). */
async function hasPasswordFor(getDb: DbFactory, userId: string): Promise<boolean> {
  const db = getDb();
  if (!db) return false;
  try {
    const rows = await db`
      select 1 from neon_auth.account
      where "userId" = ${userId} and "providerId" = 'credential' limit 1`;
    return rows.length > 0;
  } catch (error) {
    console.error('[session] Error al leer la identidad:', error);
    return false;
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
 * protegidas sin sesión, conservando la cookie renovada. El resto es público.
 */
export function createSessionMiddleware(
  authProvider: AuthProviderFactory,
  getDb: DbFactory,
): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (skips(req.path)) return next();
    try {
      const auth = authProvider(req, res);
      const user = auth ? await resolveSessionUser(auth, getDb) : null;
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
