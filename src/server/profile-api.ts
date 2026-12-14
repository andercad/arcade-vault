import { Router, type Request, type Response } from 'express';
import {
  PASSWORD_ERROR,
  USERNAME_ERROR,
  USERNAME_RE,
  validatePassword,
} from '@/lib/auth-validation';
import {
  CURRENT_PASSWORD_ERROR,
  GENERIC_ERROR,
  RATE_LIMIT_ERROR,
  SAME_PASSWORD_ERROR,
  changePasswordError,
} from '@/lib/auth-errors';
import type { DbFactory } from './db';
import type { AuthProvider, AuthProviderFactory, AuthUser } from './neon-auth';
import { hasPasswordFor } from './session';

/** Dependencias del router de perfil; se inyectan para poder probarlo. */
export interface ProfileDeps {
  /** Neon Auth de la petición (sesión, cambio de contraseña y borrado del usuario). */
  authProvider: AuthProviderFactory;
  /** Cliente de Neon (`profiles` y `scores`). */
  getDb: DbFactory;
}

const NO_SESSION = 'Inicia sesión para continuar.';
const USERNAME_TAKEN = 'Ese usuario ya existe.';
const USERNAME_FAILED = 'No se pudo cambiar el usuario. Inténtalo de nuevo.';

function fail(res: Response, status: number, error: string): void {
  res.status(status).json({ error });
}

/** Campo de texto del cuerpo JSON sin recortar; vacío si no es una cadena. */
function rawField(body: unknown, name: string): string {
  const value = (body as Record<string, unknown> | null | undefined)?.[name];
  return typeof value === 'string' ? value : '';
}

/**
 * Rutas `/api/profile/*`. El usuario sale SIEMPRE de la sesión de Neon Auth (cookie del BFF),
 * nunca del cuerpo.
 * - `PATCH /username { username }` → 200 `{ name }` | 400 | 401 | 409
 * - `POST /password { current, password, repeat }` → 204 | 400 | 401 | 429 | 500
 * - `DELETE / { confirm }` → 204 | 400 | 401
 */
export function createProfileRouter(deps: ProfileDeps): Router {
  const router = Router();

  /** Usuario de la sesión o responde 401 (500 si falta la config o Neon Auth cae) y da `null`. */
  async function currentUser(
    req: Request,
    res: Response,
  ): Promise<{ auth: AuthProvider; user: AuthUser } | null> {
    const auth = deps.authProvider(req, res);
    if (!auth) {
      fail(res, 500, GENERIC_ERROR);
      return null;
    }
    const { data: user, error } = await auth.getSession();
    if (error) {
      console.error('[perfil] Neon Auth no disponible:', error.code);
      fail(res, 500, GENERIC_ERROR);
      return null;
    }
    if (!user) {
      fail(res, 401, NO_SESSION);
      return null;
    }
    return { auth, user };
  }

  router.patch('/username', async (req, res) => {
    try {
      const ctx = await currentUser(req, res);
      if (!ctx) return;
      const name = rawField(req.body, 'username').trim();
      if (!USERNAME_RE.test(name)) return fail(res, 400, USERNAME_ERROR);

      const db = deps.getDb();
      if (!db) return fail(res, 500, USERNAME_FAILED);
      const username = name.toUpperCase();
      const id = ctx.user.id;

      // Una sola transacción: si el índice único rechaza el nombre, `scores` no cambia.
      const [updated] = (await db.transaction([
        db`update profiles set username = ${username} where id = ${id} returning username`,
        db`update scores set player_name = ${username} where user_id = ${id}`,
      ])) as [{ username: string }[], unknown];
      if (!updated[0]) return fail(res, 500, USERNAME_FAILED);
      res.json({ name: updated[0].username });
    } catch (error) {
      // 23505: el índice único profiles_username_key rechaza el duplicado.
      if ((error as { code?: string } | null)?.code === '23505') {
        return fail(res, 409, USERNAME_TAKEN);
      }
      console.error('[perfil] Error al cambiar el usuario:', error);
      fail(res, 500, USERNAME_FAILED);
    }
  });

  router.post('/password', async (req, res) => {
    try {
      const ctx = await currentUser(req, res);
      if (!ctx) return;
      const { auth, user } = ctx;

      // Solo las cuentas con identidad de email tienen contraseña.
      const db = deps.getDb();
      if (!db || !(await hasPasswordFor(deps.getDb, user.id))) {
        return fail(res, 400, GENERIC_ERROR);
      }

      const current = rawField(req.body, 'current');
      const password = rawField(req.body, 'password');
      const repeat = rawField(req.body, 'repeat');
      if (!current) return fail(res, 400, CURRENT_PASSWORD_ERROR);
      if (validatePassword(password)) return fail(res, 400, PASSWORD_ERROR);
      if (password !== repeat) return fail(res, 400, 'Las contraseñas no coinciden.');
      if (password === current) return fail(res, 400, SAME_PASSWORD_ERROR);

      // Neon Auth verifica la actual y cierra las sesiones de otros dispositivos.
      const { error } = await auth.changePassword({ current, password });
      if (error) {
        if (error.status === 429) return fail(res, 429, RATE_LIMIT_ERROR);
        const known = changePasswordError(error.code);
        if (known) return fail(res, error.code === 'INVALID_PASSWORD' ? 401 : 400, known);
        console.error('[perfil] Error al cambiar la contraseña:', error);
        return fail(res, 500, GENERIC_ERROR);
      }
      res.status(204).end();
    } catch (error) {
      console.error('[perfil] Error al cambiar la contraseña:', error);
      fail(res, 500, GENERIC_ERROR);
    }
  });

  router.delete('/', async (req, res) => {
    try {
      const ctx = await currentUser(req, res);
      if (!ctx) return;
      const confirm = rawField(req.body, 'confirm').trim().toUpperCase();

      const db = deps.getDb();
      if (!db) return fail(res, 500, GENERIC_ERROR);
      const id = ctx.user.id;

      const rows = (await db`select username from profiles where id = ${id}`) as {
        username: string;
      }[];
      // Sin perfil = reintento tras un borrado a medias (Neon ya limpio, Neon Auth no):
      // basta con una confirmación no vacía.
      const profile = rows[0];
      if (!confirm || (profile && confirm !== profile.username)) {
        return fail(res, 400, 'El usuario no coincide.');
      }

      // Primero Neon (idempotente); si Neon Auth falla, repetir la petición funciona.
      await db.transaction([
        db`delete from scores where user_id = ${id}`,
        db`delete from profiles where id = ${id}`,
      ]);
      const { error: deleteError } = await ctx.auth.deleteUser(id);
      if (deleteError) {
        console.error('[perfil] Error al eliminar la cuenta:', deleteError);
        return fail(res, 500, GENERIC_ERROR);
      }

      // El usuario ya no existe: solo limpia la cookie de esta sesión.
      ctx.auth.clearSession();
      res.status(204).end();
    } catch (error) {
      console.error('[perfil] Error al eliminar la cuenta:', error);
      fail(res, 500, GENERIC_ERROR);
    }
  });

  return router;
}
