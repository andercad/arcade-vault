/**
 * Indica si la app corre instalada: `display-mode: standalone` o `navigator.standalone` (iOS).
 * @param win Ventana del navegador; sin ella (servidor) devuelve `false`.
 */
export function isStandalone(win: Window | null | undefined): boolean {
  // Solo `standalone`: `display-mode: fullscreen` también coincide al usar la API Fullscreen.
  if (win?.matchMedia?.('(display-mode: standalone)').matches) return true;
  const navigator = win?.navigator as (Navigator & { standalone?: boolean }) | undefined;
  return navigator?.standalone === true;
}
