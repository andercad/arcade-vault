import type { Request, Response } from 'express';
import { clientIp } from './client-ip';

/** Configuración de Neon Auth; la inyecta `server.ts` (los módulos no leen `process.env`). */
export interface NeonAuthEnv {
  /** `NEON_AUTH_BASE_URL` (Better Auth gestionado). */
  baseUrl: string;
  /** Origen público fijo (`SITE_URL`); se envía como `Origin` (SPEC 20). */
  siteUrl: string;
  /** `Secure` en la cookie de sesión del BFF. */
  secureCookies: boolean;
  /**
   * API de plataforma de Neon (`NEON_API_KEY`, `NEON_PROJECT_ID`, `NEON_BRANCH_ID`): solo para
   * borrar usuarios, que Neon Auth no expone por HTTP. `undefined` si falta alguna variable.
   */
  platform?: { apiKey: string; projectId: string; branchId: string };
}

/** Error normalizado de Neon Auth (`code` de Better Auth, o `NETWORK_ERROR`/`UNKNOWN_ERROR`). */
export interface AuthError {
  code: string;
  status: number;
}

/** Resultado de una operación: `error` nulo si todo fue bien. */
export type AuthResult<T> = { data: T; error: null } | { data: null; error: AuthError };

/** Usuario de Neon Auth (`neon_auth."user"`). */
export interface AuthUser {
  id: string;
  email: string;
  name: string;
  /** URL de la foto (OAuth) sin validar; `null` si no hay. */
  image: string | null;
  emailVerified: boolean;
}

/**
 * Puerto de autenticación de una petición. El BFF depende de él y no del adaptador HTTP; se
 * prueba con un falso. Crece con cada paso de la SPEC 23.
 */
export interface AuthProvider {
  /** Usuario de la sesión de las cookies; `data: null` sin sesión o con sesión caducada. */
  getSession(): Promise<AuthResult<AuthUser | null>>;
  /**
   * Crea la cuenta (`name` = username elegido). Con verificación por código no abre sesión
   * (`hasSession: false`) y Neon Auth envía el código.
   */
  signUp(input: {
    email: string;
    password: string;
    name: string;
  }): Promise<AuthResult<{ hasSession: boolean }>>;
  /** Inicia sesión con email y contraseña y deja la cookie del BFF. */
  signIn(input: { email: string; password: string }): Promise<AuthResult<null>>;
  /** Reenvía el código de verificación de email. */
  sendVerificationOtp(email: string): Promise<AuthResult<null>>;
  /** Verifica el email con el código y abre sesión. */
  verifyEmailOtp(email: string, otp: string): Promise<AuthResult<null>>;
  /** Envía el código de recuperación (Neon Auth responde igual exista o no la cuenta). */
  requestPasswordResetOtp(email: string): Promise<AuthResult<null>>;
  /** Canjea el código y fija la contraseña nueva; no abre sesión. */
  resetPasswordWithOtp(email: string, otp: string, password: string): Promise<AuthResult<null>>;
  /**
   * Cambia la contraseña verificando la actual (`INVALID_PASSWORD` si no coincide) y cierra
   * las sesiones de otros dispositivos; la sesión actual sigue abierta.
   */
  changePassword(input: { current: string; password: string }): Promise<AuthResult<null>>;
  /**
   * Borra el usuario de Neon Auth por la API de plataforma (no hay endpoint HTTP de Neon Auth).
   * Idempotente: un usuario que ya no existe (404) cuenta como éxito. Sin `platform` en la
   * configuración devuelve `PLATFORM_NOT_CONFIGURED`.
   */
  deleteUser(userId: string): Promise<AuthResult<null>>;
  /** Cierra la sesión en Neon Auth y borra siempre la cookie del BFF. */
  signOut(): Promise<AuthResult<null>>;
  /** Borra solo la cookie de sesión del BFF, sin llamar a Neon Auth (usuario ya borrado). */
  clearSession(): void;
  /**
   * Inicia OAuth: devuelve la URL de Neon Auth a la que redirigir y guarda el reto de sesión
   * en la cookie `av_oauth`. Al terminar, Neon Auth vuelve a `${siteUrl}/auth/callback`.
   */
  socialSignInUrl(provider: SocialProvider): Promise<AuthResult<{ url: string }>>;
  /** Canjea el verificador del callback (con el reto de `av_oauth`) por la sesión del BFF. */
  completeSocialSignIn(verifier: string): Promise<AuthResult<null>>;
}

/** Proveedores OAuth admitidos. */
export type SocialProvider = 'google' | 'github';

/** Fábrica del proveedor de una petición; `null` si falta la configuración. */
export type AuthProviderFactory = (req: Request, res: Response) => AuthProvider | null;

/** Cookie de sesión del BFF: guarda el token de Neon Auth; el navegador no lo lee. */
export const SESSION_COOKIE = 'av_session';

/** Cookie del BFF con el reto de OAuth (vive solo lo que dura el flujo). */
export const OAUTH_COOKIE = 'av_oauth';
/** Nombres con los que Neon Auth emite el reto de OAuth (el segundo es la grafía antigua). */
const CHALLENGE_COOKIES = [
  '__Secure-neon-auth.session_challenge',
  '__Secure-neon-auth.session_challange',
];
/** Vigencia por defecto del reto de OAuth (Neon Auth: 10 min). */
const CHALLENGE_MAX_AGE = 600;
/** Valor admitido del verificador de OAuth. */
const VERIFIER_PATTERN = /^[A-Za-z0-9._~-]{1,512}$/;

/** Nombres con los que Neon Auth emite el token de sesión (con y sin prefijo `__Secure-`). */
const UPSTREAM_COOKIES = ['__Secure-neon-auth.session_token', 'neon-auth.session_token'];
/** Nombre con el que se reenvía a Neon Auth (HTTPS). */
const UPSTREAM_COOKIE = UPSTREAM_COOKIES[0];
/** Vigencia si Neon Auth no indica `Max-Age` ni `Expires`. */
const DEFAULT_MAX_AGE = 7 * 24 * 60 * 60;
/** Valor admitido del token: el que emite Better Auth (firmado y codificado en URL). */
const TOKEN_PATTERN = /^[A-Za-z0-9._~%+=-]{1,2048}$/;

type FetchLike = typeof fetch;

interface UpstreamCookie {
  name: string;
  value: string;
  /** Segundos de vigencia; `undefined` si no se indicó. */
  maxAge?: number;
}

/** Lee una cookie de la cabecera `Cookie` de la petición. */
function readCookie(req: Pick<Request, 'headers'>, name: string): string | null {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}

/** Descompone una línea `Set-Cookie`; `Max-Age` manda sobre `Expires`. */
function parseSetCookie(line: string, now = Date.now()): UpstreamCookie | null {
  const [pair = '', ...attributes] = line.split(';');
  const eq = pair.indexOf('=');
  if (eq <= 0) return null;
  const cookie: UpstreamCookie = {
    name: pair.slice(0, eq).trim(),
    value: pair.slice(eq + 1).trim(),
  };
  for (const attribute of attributes) {
    const at = attribute.indexOf('=');
    const key = (at < 0 ? attribute : attribute.slice(0, at)).trim().toLowerCase();
    const value = at < 0 ? '' : attribute.slice(at + 1).trim();
    if (key === 'max-age' && /^-?\d+$/.test(value)) {
      cookie.maxAge = Number(value);
    } else if (key === 'expires' && cookie.maxAge === undefined) {
      const time = Date.parse(value);
      if (!Number.isNaN(time)) cookie.maxAge = Math.floor((time - now) / 1000);
    }
  }
  return cookie;
}

/** Adaptador de Neon Auth por HTTP directo (sin SDK; ver SPEC 23, paso 1). */
class NeonAuthHttp implements AuthProvider {
  constructor(
    private readonly env: NeonAuthEnv,
    private readonly req: Request,
    private readonly res: Response,
    private readonly fetchImpl: FetchLike,
  ) {}

  // ========== Public methods ==========

  async getSession(): Promise<AuthResult<AuthUser | null>> {
    if (!this.token()) return { data: null, error: null };
    const { json, error } = await this.call('GET', '/get-session');
    if (error) return { data: null, error };
    const user = (json as { user?: Record<string, unknown> } | null)?.user;
    if (!user || typeof user['id'] !== 'string') {
      // Token caducado o revocado: se descarta la cookie.
      this.writeSession('', 0);
      return { data: null, error: null };
    }
    return {
      data: {
        id: user['id'],
        email: typeof user['email'] === 'string' ? user['email'] : '',
        name: typeof user['name'] === 'string' ? user['name'] : '',
        image: typeof user['image'] === 'string' && user['image'] ? user['image'] : null,
        emailVerified: user['emailVerified'] === true,
      },
      error: null,
    };
  }

  async signUp(input: {
    email: string;
    password: string;
    name: string;
  }): Promise<AuthResult<{ hasSession: boolean }>> {
    const { json, error } = await this.call('POST', '/sign-up/email', input);
    if (error) return { data: null, error };
    const token = (json as { token?: unknown } | null)?.token;
    return { data: { hasSession: typeof token === 'string' && token !== '' }, error: null };
  }

  signIn(input: { email: string; password: string }): Promise<AuthResult<null>> {
    return this.post('/sign-in/email', input);
  }

  sendVerificationOtp(email: string): Promise<AuthResult<null>> {
    return this.post('/email-otp/send-verification-otp', { email, type: 'email-verification' });
  }

  verifyEmailOtp(email: string, otp: string): Promise<AuthResult<null>> {
    return this.post('/email-otp/verify-email', { email, otp });
  }

  requestPasswordResetOtp(email: string): Promise<AuthResult<null>> {
    return this.post('/email-otp/request-password-reset', { email });
  }

  resetPasswordWithOtp(email: string, otp: string, password: string): Promise<AuthResult<null>> {
    return this.post('/email-otp/reset-password', { email, otp, password });
  }

  changePassword(input: { current: string; password: string }): Promise<AuthResult<null>> {
    return this.post('/change-password', {
      currentPassword: input.current,
      newPassword: input.password,
      revokeOtherSessions: true,
    });
  }

  async deleteUser(userId: string): Promise<AuthResult<null>> {
    const platform = this.env.platform;
    if (!platform) return { data: null, error: { code: 'PLATFORM_NOT_CONFIGURED', status: 500 } };
    const url =
      `https://console.neon.tech/api/v2/projects/${encodeURIComponent(platform.projectId)}` +
      `/branches/${encodeURIComponent(platform.branchId)}/auth/users/${encodeURIComponent(userId)}`;
    let response: globalThis.Response;
    try {
      response = await this.fetchImpl(url, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${platform.apiKey}` },
      });
    } catch {
      return { data: null, error: { code: 'NETWORK_ERROR', status: 502 } };
    }
    // 404: el usuario ya no existe (reintento de un borrado a medias).
    if (response.ok || response.status === 404) return { data: null, error: null };
    return { data: null, error: { code: 'UNKNOWN_ERROR', status: response.status } };
  }

  clearSession(): void {
    this.writeSession('', 0);
  }

  async signOut(): Promise<AuthResult<null>> {
    if (!this.token()) return { data: null, error: null };
    const { error } = await this.call('POST', '/sign-out', {});
    this.writeSession('', 0);
    return error ? { data: null, error } : { data: null, error: null };
  }

  async socialSignInUrl(provider: SocialProvider): Promise<AuthResult<{ url: string }>> {
    const callback = `${this.env.siteUrl}/auth/callback`;
    const { json, error } = await this.call('POST', '/sign-in/social', {
      provider,
      callbackURL: callback,
      errorCallbackURL: `${callback}?error=oauth`,
    });
    if (error) return { data: null, error };
    const url = (json as { url?: unknown } | null)?.url;
    if (typeof url !== 'string' || !url.startsWith('https://')) {
      return { data: null, error: { code: 'UNKNOWN_ERROR', status: 502 } };
    }
    return { data: { url }, error: null };
  }

  async completeSocialSignIn(verifier: string): Promise<AuthResult<null>> {
    const challenge = readCookie(this.req, OAUTH_COOKIE);
    const valid = challenge !== null && TOKEN_PATTERN.test(challenge);
    if (!VERIFIER_PATTERN.test(verifier) || !valid) {
      return { data: null, error: { code: 'INVALID_OAUTH_STATE', status: 400 } };
    }
    // El reto es de un solo uso: se borra pase lo que pase.
    this.writeCookie(OAUTH_COOKIE, '', 0);
    const extra = CHALLENGE_COOKIES.map((name) => `${name}=${challenge}`).join('; ');
    const query = `?neon_auth_session_verifier=${encodeURIComponent(verifier)}`;
    const { json, error } = await this.call('GET', `/get-session${query}`, undefined, extra);
    if (error) return { data: null, error };
    const id = (json as { user?: { id?: unknown } } | null)?.user?.id;
    if (typeof id !== 'string') {
      return { data: null, error: { code: 'INVALID_OAUTH_STATE', status: 400 } };
    }
    return { data: null, error: null };
  }

  // ========== Private methods ==========

  /** POST que solo interesa por su éxito o error. */
  private async post(path: string, body: unknown): Promise<AuthResult<null>> {
    const { error } = await this.call('POST', path, body);
    return error ? { data: null, error } : { data: null, error: null };
  }

  /** Token de la cookie del BFF, solo si tiene la forma que emite Better Auth. */
  private token(): string | null {
    const value = readCookie(this.req, SESSION_COOKIE);
    return value && TOKEN_PATTERN.test(value) ? value : null;
  }

  /** Llama a Neon Auth con la sesión, `Origin` fijo e IP del jugador; sincroniza la cookie. */
  private async call(
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
    extraCookies?: string,
  ): Promise<{ json: unknown; error: AuthError | null }> {
    const headers: Record<string, string> = { Origin: this.env.siteUrl };
    const token = this.token();
    const cookies = [token ? `${UPSTREAM_COOKIE}=${token}` : '', extraCookies ?? ''].filter(
      Boolean,
    );
    if (cookies.length) headers['Cookie'] = cookies.join('; ');
    const ip = clientIp(this.req);
    if (ip) headers['X-Forwarded-For'] = ip;
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    let response: globalThis.Response;
    try {
      response = await this.fetchImpl(`${this.env.baseUrl}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      return { json: null, error: { code: 'NETWORK_ERROR', status: 502 } };
    }

    this.syncCookie(response);
    const json: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const code = (json as { code?: unknown } | null)?.code;
      return {
        json,
        error: { code: typeof code === 'string' ? code : 'UNKNOWN_ERROR', status: response.status },
      };
    }
    return { json, error: null };
  }

  /** Traslada el token de sesión emitido (o renovado) por Neon Auth a la cookie del BFF. */
  private syncCookie(response: globalThis.Response): void {
    // `getSetCookie()` mantiene cada cookie por separado; `get('set-cookie')` las uniría con
    // comas y rompería las fechas de `Expires`.
    for (const line of response.headers.getSetCookie()) {
      const cookie = parseSetCookie(line);
      if (!cookie) continue;
      if (UPSTREAM_COOKIES.includes(cookie.name)) {
        this.writeSession(cookie.value, cookie.maxAge ?? DEFAULT_MAX_AGE);
      } else if (cookie.name === CHALLENGE_COOKIES[0] && TOKEN_PATTERN.test(cookie.value)) {
        this.writeCookie(OAUTH_COOKIE, cookie.value, cookie.maxAge ?? CHALLENGE_MAX_AGE);
      }
    }
  }

  /** Escribe la cookie del BFF (`httpOnly`, `SameSite=Lax`); valor vacío o `maxAge ≤ 0` la borra. */
  private writeSession(value: string, maxAge: number): void {
    this.writeCookie(SESSION_COOKIE, value, maxAge);
  }

  /** Escribe una cookie propia del BFF (`httpOnly`, `SameSite=Lax`); vacía o `maxAge ≤ 0` la borra. */
  private writeCookie(name: string, value: string, maxAge: number): void {
    const clear = !value || maxAge <= 0;
    const parts = [
      `${name}=${clear ? '' : value}`,
      'Path=/',
      `Max-Age=${clear ? 0 : Math.floor(maxAge)}`,
      'HttpOnly',
      'SameSite=Lax',
    ];
    if (this.env.secureCookies) parts.push('Secure');
    this.res.append('Set-Cookie', parts.join('; '));
  }
}

/**
 * Crea el proveedor de Neon Auth de una petición. Guarda el token de sesión en la cookie
 * `av_session` (`httpOnly`, `SameSite=Lax`, `Secure` en producción) y lo reenvía a Neon Auth
 * en cada llamada; el navegador nunca habla con Neon Auth. `fetchImpl` es inyectable para tests.
 */
export function createNeonAuth(
  env: NeonAuthEnv,
  req: Request,
  res: Response,
  fetchImpl: FetchLike = fetch,
): AuthProvider {
  return new NeonAuthHttp(
    { ...env, baseUrl: env.baseUrl.replace(/\/+$/, '') },
    req,
    res,
    fetchImpl,
  );
}
