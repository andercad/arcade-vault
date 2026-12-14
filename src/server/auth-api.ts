import { Router, type Response } from 'express';
import {
  EMAIL_ERROR,
  OTP_ERROR,
  isValidEmail,
  isValidOtp,
  validatePassword,
  validateSignIn,
  validateSignUp,
} from '@/lib/auth-validation';
import {
  EMAIL_NOT_VERIFIED,
  GENERIC_ERROR,
  INVALID_CREDENTIALS,
  RATE_LIMIT_ERROR,
  otpError,
  signInError,
  signUpError,
} from '@/lib/auth-errors';
import type { DbFactory } from './db';
import type { AuthError, AuthProviderFactory } from './neon-auth';
import { resolveSessionUser } from './session';

/** Dependencias del router de auth; se inyectan para poder probarlo. */
export interface AuthDeps {
  /** Neon Auth (SPEC 23): proveedor de la petición; `null` si falta la configuración. */
  authProvider: AuthProviderFactory;
  /** Cliente de Neon (perfiles: usuario libre y usuario → email). */
  getDb: DbFactory;
}

/** Código HTTP de cada error de Neon Auth (Better Auth) conocido; el resto, 400. */
const STATUS_BY_CODE: Record<string, number> = {
  USER_ALREADY_EXISTS: 409,
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 409,
  INVALID_EMAIL_OR_PASSWORD: 401,
  INVALID_PASSWORD: 401,
  INVALID_EMAIL: 401,
  EMAIL_NOT_VERIFIED: 403,
  TOO_MANY_ATTEMPTS: 429,
};

/** Mensaje cuando no se puede enviar el correo con el código. */
const SEND_ERROR = 'No se pudo enviar el correo. Inténtalo de nuevo.';

/** Campo de texto del cuerpo JSON; vacío si no es una cadena. */
export function textField(body: unknown, name: string): string {
  const value = (body as Record<string, unknown> | null | undefined)?.[name];
  return typeof value === 'string' ? value.trim() : '';
}

/** Contraseña del cuerpo JSON (sin `trim`); vacía si no es una cadena. */
function passwordField(body: unknown): string {
  const value = (body as Record<string, unknown> | null | undefined)?.['password'];
  return typeof value === 'string' ? value : '';
}

function fail(res: Response, status: number, error: string, extra: object = {}): void {
  res.status(status).json({ error, ...extra });
}

/**
 * Responde a un error de Neon Auth: 429 con el aviso de límite, el mensaje conocido con su
 * código HTTP, o (si es desconocido) lo registra y da el genérico `fallback` con 500.
 */
function authFailure(
  res: Response,
  label: string,
  error: AuthError,
  message: string | null,
  fallback = GENERIC_ERROR,
): void {
  if (error.status === 429) return fail(res, 429, RATE_LIMIT_ERROR);
  if (message) return fail(res, STATUS_BY_CODE[error.code] ?? 400, message);
  console.error(`[auth] Error en ${label}:`, error);
  fail(res, 500, fallback);
}

/**
 * Email del usuario con ese username (`profiles` ⨝ `neon_auth."user"`); `null` si no existe.
 * Lanza si la BD falla.
 */
async function emailForUsername(deps: AuthDeps, username: string): Promise<string | null> {
  const db = deps.getDb();
  if (!db) throw new Error('DATABASE_URL no configurada');
  const rows = (await db`
    select u.email from profiles p
    join neon_auth."user" u on u.id = p.id
    where p.username = ${username.toUpperCase()}`) as { email: string }[];
  return rows[0]?.email ?? null;
}

/** Rutas `/api/auth/*` del BFF. La sesión vive en una cookie `httpOnly`, nunca en el navegador. */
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
    const password = passwordField(req.body);

    const invalid = validateSignUp({ username, email, password });
    if (invalid) return fail(res, 400, invalid);

    try {
      const auth = deps.authProvider(req, res);
      const db = deps.getDb();
      if (!auth || !db) return fail(res, 500, GENERIC_ERROR);
      const taken = await db`select 1 from profiles where username = ${username.toUpperCase()}`;
      if (taken.length > 0) return fail(res, 409, 'Ese usuario ya existe.');

      // `name` = username: `ensureProfile` lo usa al crear el perfil tras verificar el email.
      const { data, error } = await auth.signUp({ email, password, name: username });
      if (error) return authFailure(res, 'signUp', error, signUpError(error.code));
      res.status(201).json({ needsConfirmation: !data.hasSession, email });
    } catch (error) {
      console.error('[auth] Error en signUp:', error);
      fail(res, 500, GENERIC_ERROR);
    }
  });

  // POST /api/auth/sign-in { identifier, password } → 204
  // Email sin verificar → 403 { error, needsVerification: true, email } para abrir la pantalla de código.
  router.post('/sign-in', async (req, res) => {
    const identifier = textField(req.body, 'identifier');
    const password = passwordField(req.body);

    const invalid = validateSignIn({ identifier, password });
    if (invalid) return fail(res, 400, invalid);

    try {
      const auth = deps.authProvider(req, res);
      if (!auth) return fail(res, 500, GENERIC_ERROR);
      let email = identifier;
      if (!identifier.includes('@')) {
        const resolved = await emailForUsername(deps, identifier);
        // Usuario inexistente: mismo mensaje que contraseña mala (no enumerar).
        if (!resolved) return fail(res, 401, INVALID_CREDENTIALS);
        email = resolved;
      }

      const { error } = await auth.signIn({ email, password });
      if (error?.code === 'EMAIL_NOT_VERIFIED') {
        // Better Auth comprueba la contraseña antes que la verificación: solo llega aquí quien
        // la conoce, así que devolver el email no enumera cuentas.
        return fail(res, 403, EMAIL_NOT_VERIFIED, { needsVerification: true, email });
      }
      if (error) return authFailure(res, 'signIn', error, signInError(error.code));
      res.status(204).end();
    } catch (error) {
      console.error('[auth] Error en signIn:', error);
      fail(res, 500, GENERIC_ERROR);
    }
  });

  // POST /api/auth/sign-out → 204 (borra la cookie de sesión)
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

  // POST /api/auth/verify-email { email, otp } → 204 (verifica el email y abre sesión)
  router.post('/verify-email', async (req, res) => {
    const email = textField(req.body, 'email');
    const otp = textField(req.body, 'otp');
    if (!isValidEmail(email)) return fail(res, 400, EMAIL_ERROR);
    if (!isValidOtp(otp)) return fail(res, 400, OTP_ERROR);

    try {
      const auth = deps.authProvider(req, res);
      if (!auth) return fail(res, 500, GENERIC_ERROR);
      const { error } = await auth.verifyEmailOtp(email, otp);
      if (error) return authFailure(res, 'verifyEmail', error, otpError(error.code));
      res.status(204).end();
    } catch (error) {
      console.error('[auth] Error en verifyEmail:', error);
      fail(res, 500, GENERIC_ERROR);
    }
  });

  // POST /api/auth/resend-code { email } → 204 (reenvía el código de verificación)
  router.post('/resend-code', async (req, res) => {
    const email = textField(req.body, 'email');
    if (!isValidEmail(email)) return fail(res, 400, EMAIL_ERROR);
    try {
      const auth = deps.authProvider(req, res);
      if (!auth) return fail(res, 500, SEND_ERROR);
      const { error } = await auth.sendVerificationOtp(email);
      if (error) return authFailure(res, 'sendVerificationOtp', error, null, SEND_ERROR);
      res.status(204).end();
    } catch (error) {
      console.error('[auth] Error en sendVerificationOtp:', error);
      fail(res, 500, SEND_ERROR);
    }
  });

  // POST /api/auth/forgot-password { email } → 204 (igual exista o no la cuenta)
  router.post('/forgot-password', async (req, res) => {
    const email = textField(req.body, 'email');
    if (!isValidEmail(email)) return fail(res, 400, EMAIL_ERROR);
    try {
      const auth = deps.authProvider(req, res);
      if (!auth) return fail(res, 500, SEND_ERROR);
      const { error } = await auth.requestPasswordResetOtp(email);
      if (error) return authFailure(res, 'requestPasswordResetOtp', error, null, SEND_ERROR);
      res.status(204).end();
    } catch (error) {
      console.error('[auth] Error en requestPasswordResetOtp:', error);
      fail(res, 500, SEND_ERROR);
    }
  });

  // POST /api/auth/recovery { email, otp, password } → 204 (canjea el código y fija la contraseña)
  router.post('/recovery', async (req, res) => {
    const email = textField(req.body, 'email');
    const otp = textField(req.body, 'otp');
    const password = passwordField(req.body);
    if (!isValidEmail(email)) return fail(res, 400, EMAIL_ERROR);
    if (!isValidOtp(otp)) return fail(res, 400, OTP_ERROR);
    const weak = validatePassword(password);
    if (weak) return fail(res, 400, weak);

    try {
      const auth = deps.authProvider(req, res);
      if (!auth) return fail(res, 500, GENERIC_ERROR);
      const { error } = await auth.resetPasswordWithOtp(email, otp, password);
      if (error) return authFailure(res, 'resetPassword', error, otpError(error.code));
      res.status(204).end();
    } catch (error) {
      console.error('[auth] Error en recovery:', error);
      fail(res, 500, GENERIC_ERROR);
    }
  });

  return router;
}
