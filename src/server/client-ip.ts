import type { Request } from 'express';

/**
 * IP del jugador solo de cabeceras que fija el proxy de confianza (SPEC 20): primero
 * `x-vercel-forwarded-for`, luego `x-real-ip` y, si no, la ÚLTIMA entrada de
 * `x-forwarded-for` (la primera la controla el cliente). Sin ninguna → `null`.
 */
export function clientIp(req: Pick<Request, 'headers'>): string | null {
  const one = (name: string): string | undefined => {
    const v = req.headers[name];
    return (Array.isArray(v) ? v[0] : v)?.trim() || undefined;
  };
  const forwarded = one('x-forwarded-for')?.split(',');
  return (
    one('x-vercel-forwarded-for') ||
    one('x-real-ip') ||
    forwarded?.[forwarded.length - 1]?.trim() ||
    null
  );
}
