import { neon, type NeonQueryFunction } from '@neondatabase/serverless';

/** Cliente de Neon por HTTP (plantilla etiquetada: `` db`select … where id = ${id}` ``). */
export type Db = NeonQueryFunction<false, false>;

/** Devuelve el cliente, o `null` si falta `DATABASE_URL`. Inyectable para los tests. */
export type DbFactory = () => Db | null;

/**
 * Crea la fábrica del cliente de Neon. La cadena (rol `arcade_app`, _pooled_) se lee de
 * `readUrl` en la primera llamada y el cliente se reutiliza: sobre HTTP no mantiene conexión.
 */
export function createDbFactory(
  readUrl: () => string | undefined = () => process.env['DATABASE_URL'],
): DbFactory {
  let db: Db | null = null;
  return () => {
    if (db) return db;
    const url = readUrl();
    if (!url) return null;
    db = neon(url);
    return db;
  };
}
