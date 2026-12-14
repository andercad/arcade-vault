import { createServerClient, parseCookieHeader, serializeCookieHeader } from '@supabase/ssr';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Request, Response } from 'express';
import type { Database } from '@/lib/supabase/database.types';
import { clientIp } from './client-ip';

/** Configuración de Supabase; la inyecta `server.ts` (los módulos no leen `process.env`). */
export interface SupabaseEnv {
  url: string;
  publishableKey: string;
  secretKey?: string;
  /** `Secure` en las cookies de sesión. */
  secureCookies: boolean;
}

/** Cliente tipado con el esquema de la BD. */
export type DbClient = SupabaseClient<Database>;

/** Métodos de cookies de `@supabase/ssr`: leen de `req` y escriben `Set-Cookie` en `res`. */
function cookieMethods(env: SupabaseEnv, req: Request, res: Response) {
  return {
    getAll: () => parseCookieHeader(req.headers.cookie ?? ''),
    setAll: (
      cookies: { name: string; value: string; options?: Record<string, unknown> }[],
      headers?: Record<string, string>,
    ) => {
      for (const { name, value, options } of cookies) {
        res.append(
          'Set-Cookie',
          serializeCookieHeader(name, value, {
            ...options,
            httpOnly: true,
            sameSite: 'lax',
            secure: env.secureCookies,
            path: '/',
          }),
        );
      }
      for (const [key, v] of Object.entries(headers ?? {})) res.setHeader(key, v);
    },
  };
}

/** Cliente con la clave publicable y la sesión de las cookies de la petición (RLS aplica). */
export function createSessionClient(env: SupabaseEnv, req: Request, res: Response): DbClient {
  return createServerClient<Database>(env.url, env.publishableKey, {
    cookies: cookieMethods(env, req, res),
  }) as unknown as DbClient;
}

/**
 * Cliente con la clave secreta + `sb-forwarded-for` (IP del jugador) SOLO para `auth.*` en
 * sign-up/sign-in (SPEC 17). Salta RLS: nunca para `.from()`/`.rpc()` de datos.
 */
export function createAuthActionClient(env: SupabaseEnv, req: Request, res: Response): DbClient {
  if (!env.secretKey) throw new Error('Falta SUPABASE_SECRET_KEY en el entorno del servidor.');
  const ip = clientIp(req);
  return createServerClient<Database>(env.url, env.secretKey, {
    cookies: cookieMethods(env, req, res),
    global: ip ? { headers: { 'sb-forwarded-for': ip } } : undefined,
  }) as unknown as DbClient;
}

/**
 * Cliente con la clave secreta y sin sesión. Solo `auth.admin.getUserById` (usuario → email)
 * y `auth.admin.deleteUser`.
 */
export function createAdminClient(env: SupabaseEnv): DbClient {
  if (!env.secretKey) throw new Error('Falta SUPABASE_SECRET_KEY en el entorno del servidor.');
  return createClient<Database>(env.url, env.secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
