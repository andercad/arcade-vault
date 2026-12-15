/**
 * Puntuación mínima para guardar una partida, por juego (≈ una o dos acciones de puntuar:
 * una línea, un asteroide grande, 5 ladrillos, 3 frutas, 5 filas). Compartido por cliente y BFF.
 */
export const MIN_SCORE: Readonly<Record<string, number>> = {
  asteroids: 300,
  tetris: 200,
  arkanoid: 100,
  snake: 30,
  frogger: 90,
};

/** Mínimo de un juego; los desconocidos exigen al menos 1 punto. */
export function minScoreFor(gameId: string): number {
  return MIN_SCORE[gameId] ?? 1;
}
