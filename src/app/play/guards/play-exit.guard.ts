import { inject } from '@angular/core';
import { type CanDeactivateFn, Router } from '@angular/router';
import { PlayNavigation } from '@play/services';

/** Página que puede retener el atrás del navegador. */
export interface BackBlocker {
  /** `true` si hay partida y el atrás debe anularse (la página reacciona, p. ej. pausando). */
  blockBack(): boolean;
}

/**
 * Anula el atrás/adelante durante la partida (SPEC 40). Los enlaces y botones de la app, y la salida
 * de `PlayNavigation.leave`, pasan.
 */
export const playExitGuard: CanDeactivateFn<BackBlocker> = (page) => {
  const trigger = inject(Router).currentNavigation()?.trigger;
  if (trigger !== 'popstate' || inject(PlayNavigation).leaving) return true;
  return !page.blockBack();
};
