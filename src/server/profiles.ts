import type { Db } from './db';

/** Datos del usuario de Supabase Auth con los que derivar su username inicial. */
export interface ProfileHints {
  /** `user_metadata` de los claims (registro: `username`; OAuth: `user_name`, `full_name`…). */
  metadata?: Record<string, unknown>;
  /** Email de los claims; su parte local es el último recurso. */
  email?: string;
}

/** Intentos máximos de sufijo numérico antes de rendirse (colisiones de `username`). */
const MAX_ATTEMPTS = 50;
const MAX_LENGTH = 10;
const FALLBACK = 'PLAYER';
/** Claves de `user_metadata` por orden de preferencia (paridad con el trigger `0010`). */
const METADATA_KEYS = ['username', 'user_name', 'preferred_username', 'full_name', 'name'];

/**
 * Base del username: quita acentos, pasa a mayúsculas, deja `[A-Z0-9_]` y recorta a 10.
 * Si quedan menos de 3 caracteres devuelve `PLAYER`. No añade sufijo.
 */
export function sanitizeUsername(raw: string): string {
  const base = raw
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9_]/g, '')
    .slice(0, MAX_LENGTH);
  return base.length < 3 ? FALLBACK : base;
}

/** Candidato `n` de una base: la base misma para `n = 1`, después `base` recortada + `n`. */
function candidate(base: string, n: number): string {
  if (n === 1) return base;
  const suffix = String(n);
  return base.slice(0, MAX_LENGTH - suffix.length) + suffix;
}

function rawName(hints: ProfileHints): string {
  for (const key of METADATA_KEYS) {
    const value = hints.metadata?.[key];
    if (typeof value === 'string' && value) return value;
  }
  return (hints.email ?? '').split('@')[0] ?? '';
}

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === '23505';
}

async function findUsername(db: Db, userId: string): Promise<string | null> {
  const rows = (await db`select username from profiles where id = ${userId}`) as {
    username: string;
  }[];
  return rows[0]?.username ?? null;
}

/**
 * Devuelve el username del usuario, creando su fila en `profiles` si no existe (sustituye al
 * trigger `on_auth_user_created`). Idempotente y segura ante peticiones simultáneas: el
 * insert usa `on conflict (id) do nothing` y un choque de `username` (`23505`) reintenta con
 * el siguiente sufijo. Lanza si la BD falla o se agotan los intentos.
 */
export async function ensureProfile(db: Db, userId: string, hints: ProfileHints): Promise<string> {
  const existing = await findUsername(db, userId);
  if (existing) return existing;

  const base = sanitizeUsername(rawName(hints));
  for (let n = 1; n <= MAX_ATTEMPTS; n++) {
    const name = candidate(base, n);
    try {
      const rows = (await db`
        insert into profiles (id, username) values (${userId}, ${name})
        on conflict (id) do nothing
        returning username`) as { username: string }[];
      if (rows[0]) return rows[0].username;
      // Otra petición creó el perfil entre medias.
      const created = await findUsername(db, userId);
      if (created) return created;
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
    }
  }
  throw new Error('No se pudo asignar un username libre.');
}
