import { Router, type Request, type Response } from 'express';
import {
  EMAIL_ERROR,
  isValidEmail,
  validatePassword,
  validateSignIn,
  validateSignUp,
} from '@/lib/auth-validation';
import {
  GENERIC_ERROR,
  INVALID_CREDENTIALS,
  signInError,
  signUpError,
  updatePasswordError,
} from '@/lib/auth-errors';
import type { DbFactory } from './db';
import type { AuthProviderFactory } from './neon-auth';
import { resolveSessionUser } from './session';
import type { DbClient } from './supabase';

/** Dependencias del router de auth; los clientes se inyectan para poder probarlo. */
export interface AuthDeps {
  /** Neon Auth (SPEC 23): sesión de la petición; `me` y `sign-out` ya lo usan (pasos 3-4). */
  authProvider: AuthProviderFactory;
  /** Transitorio hasta el paso 4: cliente con la sesión de las cookies de la petición (clave publicable). */
  sessionClient: (req: Request, res: Response) => DbClient | null;
  /** Clave secreta + IP del jugador: SOLO para `auth.*` de sign-up/sign-in (SPEC 17). */
  authClient: (req: Request, res: Response) => DbClient;
  /** Clave secreta sin sesión: solo `auth.admin.getUserById` (usuario → email). */
  adminClient: () => DbClient;
  /** Cliente de Neon (perfiles: usuario libre y usuario → id). */
  getDb: DbFactory;
  /** Origen público fijo (`SITE_URL`); nunca se deriva de `Origin`/`Host`. */
  siteUrl: string;
}

/** Código HTTP de cada error de Auth conocido. */
const STATUS_BY_CODE: Record<string, number> = {
  user_already_exists: 409,
  email_exists: 409,
  weak_password: 400,
  over_request_rate_limit: 429,
  over_email_send_rate_limit: 429,
  email_not_confirmed: 401,
  invalid_credentials: 401,
  same_password: 400,
};

/** Enlace de recuperación inválido, caducado o ya usado. */
const INVALID_LINK =
  'El enlace no es válido o ha caducado. Pide uno nuevo desde el inicio de sesión.';

/** Campo de texto del cuerpo JSON; vacío si no es una cadena. */
export function textField(body: unknown, name: string): string {
  const value = (body as Record<string, unknown> | null | undefined)?.[name];
  return typeof value === 'string' ? value.trim() : '';
}

function fail(res: Response, status: number, error: string): void {
  res.status(status).json({ error });
}

/** Responde con el mensaje conocido de un error de Auth, o registra y da el genérico. */
function authFailure(
  res: Response,
  label: string,
  error: { code?: string },
  message: string | null,
): void {
  if (message) return fail(res, STATUS_BY_CODE[error.code ?? ''] ?? 400, message);
  console.error(`[auth] Error en ${label}:`, error);
  fail(res, 500, GENERIC_ERROR);
}

/**
 * Email del usuario con ese username: id en Neon (`profiles`) y email en Supabase Auth.
 * `null` si no existe (perfil o usuario de Auth). Lanza si la BD o Auth fallan.
 */
async function emailForUsername(deps: AuthDeps, username: string): Promise<string | null> {
  const db = deps.getDb();
  if (!db) throw new Error('DATABASE_URL no configurada');
  const rows = (await db`select id from profiles where username = ${username.toUpperCase()}`) as {
    id: string;
  }[];
  const id = rows[0]?.id;
  if (!id) return null;

  const { data, error } = await deps.adminClient().auth.admin.getUserById(id);
  if (error) {
    if (error.code === 'user_not_found') return null;
    throw error;
  }
  return data.user?.email ?? null;
}

/** Rutas `/api/auth/*` del BFF. La sesión vive en cookies `httpOnly`, nunca en el navegador. */
export function createAuthRouter(deps: AuthDeps): Router {
  const router = Router();

  // GET /api/auth/me → { user: SessionUser | null }
  router.get('/me', async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    try {
      const auth = deps.authProvider(req, res);
      res.json({ user: auth ? await resolveSessionUser(auth, deps.getDb) : null });
    } catch {
      fail(res, 500, 'read_failed');
    }
  });

  // POST /api/auth/sign-up { username, email, password } → 201 { needsConfirmation, email }
  router.post('/sign-up', async (req, res) => {
    const username = textField(req.body, 'username');
    const email = textField(req.body, 'email');
    const rawPassword = (req.body as Record<string, unknown> | undefined)?.['password'];
    const password = typeof rawPassword === 'string' ? rawPassword : '';

    const invalid = validateSignUp({ username, email, password });
    if (invalid) return fail(res, 400, invalid);

    try {
      // Comprueba en Neon que el usuario esté libre.
      const db = deps.getDb();
      if (!db) return fail(res, 500, GENERIC_ERROR);
      const taken = await db`select 1 from profiles where username = ${username.toUpperCase()}`;
      if (taken.length > 0) return fail(res, 409, 'Ese usuario ya existe.');

      const { data, error } = await deps.authClient(req, res).auth.signUp({
        email,
        password,
        options: { data: { username }, emailRedirectTo: `${deps.siteUrl}/auth/callback` },
      });
      if (error) return authFailure(res, 'signUp', error, signUpError(error.code));

      // Con confirmación activa, un correo ya registrado no da error: devuelve un usuario
      // sin identidades.
      if (data.user && data.user.identities?.length === 0) {
        return fail(res, 409, 'Ese correo ya está registrado.');
      }
      res.status(201).json({ needsConfirmation: !data.session, email });
    } catch (error) {
      console.error('[auth] Error en signUp:', error);
      fail(res, 500, GENERIC_ERROR);
    }
  });

  // POST /api/auth/sign-in { identifier, password } → 204
  router.post('/sign-in', async (req, res) => {
    const identifier = textField(req.body, 'identifier');
    const rawPassword = (req.body as Record<string, unknown> | undefined)?.['password'];
    const password = typeof rawPassword === 'string' ? rawPassword : '';

    const invalid = validateSignIn({ identifier, password });
    if (invalid) return fail(res, 400, invalid);

    try {
      let email = identifier;
      if (!identifier.includes('@')) {
        const resolved = await emailForUsername(deps, identifier);
        // Usuario inexistente: mismo mensaje que contraseña mala (no enumerar).
        if (!resolved) return fail(res, 401, INVALID_CREDENTIALS);
        email = resolved;
      }

      const { error } = await deps
        .authClient(req, res)
        .auth.signInWithPassword({ email, password });
      if (error) return authFailure(res, 'signIn', error, signInError(error.code));
      res.status(204).end();
    } catch (error) {
      console.error('[auth] Error en signIn:', error);
      fail(res, 500, GENERIC_ERROR);
    }
  });

  // POST /api/auth/sign-out → 204 (borra las cookies de sesión)
  router.post('/sign-out', async (req, res) => {
    try {
      const { error } = (await deps.authProvider(req, res)?.signOut()) ?? { error: null };
      // La cookie del BFF ya está borrada; el fallo de Neon Auth solo se registra.
      if (error) console.error('[auth] Error en signOut:', error);
      res.status(204).end();
    } catch (error) {
      console.error('[auth] Error en signOut:', error);
      fail(res, 500, GENERIC_ERROR);
    }
  });

  // POST /api/auth/forgot-password { email } → 204 (igual exista o no la cuenta)
  router.post('/forgot-password', async (req, res) => {
    const email = textField(req.body, 'email');
    if (!isValidEmail(email)) return fail(res, 400, EMAIL_ERROR);
    try {
      // Cliente con cookies: el verificador PKCE queda en el navegador que lo pide y
      // `/api/auth/recovery` lo necesita para canjear el código.
      const supabase = deps.sessionClient(req, res);
      if (!supabase) return fail(res, 500, GENERIC_ERROR);
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${deps.siteUrl}/auth/reset-password`,
      });
      if (error) {
        if (
          error.code === 'over_email_send_rate_limit' ||
          error.code === 'over_request_rate_limit'
        ) {
          return authFailure(res, 'resetPasswordForEmail', error, signUpError(error.code));
        }
        console.error('[auth] Error en resetPasswordForEmail:', error);
        return fail(res, 500, 'No se pudo enviar el correo. Inténtalo de nuevo.');
      }
      res.status(204).end();
    } catch (error) {
      console.error('[auth] Error en resetPasswordForEmail:', error);
      fail(res, 500, 'No se pudo enviar el correo. Inténtalo de nuevo.');
    }
  });

  // POST /api/auth/recovery { code, password } → 204 (canjea el código y fija la contraseña)
  router.post('/recovery', async (req, res) => {
    const code = textField(req.body, 'code');
    const rawPassword = (req.body as Record<string, unknown> | undefined)?.['password'];
    const password = typeof rawPassword === 'string' ? rawPassword : '';
    if (!code) return fail(res, 400, INVALID_LINK);
    const weak = validatePassword(password);
    if (weak) return fail(res, 400, weak);

    try {
      const supabase = deps.sessionClient(req, res);
      if (!supabase) return fail(res, 500, GENERIC_ERROR);
      const exchange = await supabase.auth.exchangeCodeForSession(code);
      if (exchange.error) {
        console.error('[auth] exchangeCodeForSession (recovery):', exchange.error.message);
        return fail(res, 400, INVALID_LINK);
      }
      const { error } = await supabase.auth.updateUser({ password });
      if (error) {
        return authFailure(res, 'updateUser (recovery)', error, updatePasswordError(error.code));
      }
      res.status(204).end();
    } catch (error) {
      console.error('[auth] Error en recovery:', error);
      fail(res, 500, GENERIC_ERROR);
    }
  });

  return router;
}
