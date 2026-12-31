import { DOCUMENT, Location } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationCancel, NavigationEnd, NavigationError, Router } from '@angular/router';
import { filter, take } from 'rxjs';

/**
 * Entrada y salida del reproductor (SPEC 40): recuerda desde dónde se entró para que SALIR no deje
 * el juego en el historial ni duplique el detalle.
 */
@Injectable({ providedIn: 'root' })
export class PlayNavigation {
  // ========== Dependencies ==========
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly document = inject(DOCUMENT);

  // ========== State ==========
  /** URL desde la que se entró al reproductor. */
  private entryUrl: string | null = null;
  private leavingState = false;

  // ========== Computed ==========
  /** `true` mientras `leave` está volviendo atrás: ese `popstate` no se bloquea. */
  get leaving(): boolean {
    return this.leavingState;
  }

  // ========== Lifecycle ==========
  constructor() {
    this.router.events
      .pipe(
        filter(
          (e) =>
            e instanceof NavigationEnd ||
            e instanceof NavigationCancel ||
            e instanceof NavigationError,
        ),
        takeUntilDestroyed(),
      )
      .subscribe(() => (this.leavingState = false));
  }

  // ========== Public methods ==========
  /** Guarda la URL desde la que se entra al reproductor. */
  enteredFrom(url: string | null): void {
    this.entryUrl = url;
  }

  /**
   * Sale de la partida hacia el detalle del juego. Si se entró desde él, vuelve atrás (no lo duplica
   * en el historial); si no, navega reemplazando la entrada del reproductor. Repetirlo mientras se
   * está saliendo no hace nada.
   * @param gameId Id del juego.
   */
  leave(gameId: string): void {
    if (this.leavingState) return;
    if (this.entryUrl?.split(/[?#]/)[0] === `/juegos/${gameId}`) {
      this.leavingState = true;
      this.location.back();
      return;
    }
    void this.router.navigate(['/juegos', gameId], { replaceUrl: true });
  }

  /**
   * `true` si este documento se cargó al seguir un enlace de la propia web (JUGAR pulsado antes de
   * hidratar): no vale para recargas, URL escritas ni historial.
   */
  openedByOwnLink(): boolean {
    const win = this.document.defaultView;
    const [entry] = (win?.performance.getEntriesByType?.('navigation') ?? []) as {
      type?: string;
    }[];
    if (entry?.type !== 'navigate') return false;
    return this.document.referrer.startsWith(`${win!.location.origin}/`);
  }

  /**
   * Entra en `url` por el router cuando termine la navegación en curso (la redirección al detalle),
   * de modo que quede una entrada anterior en el mismo documento y el atrás se pueda bloquear.
   * @param url URL del reproductor.
   */
  enterAfterRedirect(url: string): void {
    this.router.events
      .pipe(
        filter((e) => e instanceof NavigationEnd),
        take(1),
      )
      .subscribe(() => void this.router.navigateByUrl(url));
  }
}
