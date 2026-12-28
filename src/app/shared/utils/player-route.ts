/** `/juegos/:id/jugar`: allí un aviso o una navegación interrumpirían la partida. */
const PLAYER_ROUTE = /^\/juegos\/[^/?#]+\/jugar(?:[/?#]|$)/;

/** `true` si la URL (relativa) es la del reproductor. */
export function isPlayerUrl(url: string): boolean {
  return PLAYER_ROUTE.test(url);
}
