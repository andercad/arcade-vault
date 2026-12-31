import { inject } from '@angular/core';
import { type CanActivateFn, RedirectCommand, Router } from '@angular/router';
import { PlayNavigation } from '@play/services';

/**
 * Al reproductor solo se entra navegando dentro de la app (SPEC 40). El historial (atrás/adelante),
 * la recarga y la URL directa van al detalle del juego. Excepción: JUGAR pulsado antes de hidratar
 * pasa por el detalle y entra después.
 */
export const playEntryGuard: CanActivateFn = (route, state) => {
  const router = inject(Router);
  const play = inject(PlayNavigation);
  const navigation = router.currentNavigation();
  const toDetail = new RedirectCommand(
    router.createUrlTree(['/juegos', route.paramMap.get('id')]),
    { replaceUrl: true },
  );
  if (!router.navigated) {
    if (play.openedByOwnLink()) play.enterAfterRedirect(state.url);
    return toDetail;
  }
  if (navigation?.trigger === 'popstate') return toDetail;
  play.enteredFrom(navigation?.previousNavigation?.finalUrl?.toString() ?? null);
  return true;
};
