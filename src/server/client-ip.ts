import type { Request } from 'express';

/**
 * IP del jugador. Tras Vercel (`process.env.VERCEL`) solo de cabeceras que fija el proxy de
 * confianza (SPEC 20): primero `x-vercel-forwarded-for`, luego `x-real-ip` y, si no, la ÚLTIMA
 * entrada de `x-forwarded-for` (la primera la controla el cliente). Fuera de Vercel esas
 * cabeceras son falsificables: se usa la IP del socket. Sin ninguna → `null`.
 */
export function clientIp(
  req: Pick<Request, 'headers'> & { socket?: { remoteAddress?: string } },
): string | null {
  if (!process.env['VERCEL']) {
    return req.socket?.remoteAddress?.trim() || null;
  }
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
