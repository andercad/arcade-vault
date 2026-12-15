import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import type { Orientation } from '@/lib/game-engine';
import { DestroyRef, Injectable, PLATFORM_ID, inject, signal } from '@angular/core';

/** Orientación que se bloquea al entrar a pantalla completa. */
export type LockOrientation = Orientation;

/** `ScreenOrientation` con `lock`/`unlock`, que `lib.dom` no declara. */
interface LockableOrientation {
  lock?: (orientation: LockOrientation) => Promise<void>;
  unlock?: () => void;
}

/**
 * Pantalla completa de un elemento con bloqueo opcional de orientación.
 * `supported` y `active` son `false` en el servidor. `active` sigue el evento `fullscreenchange`,
 * por lo que también refleja la salida con Esc o con el gesto del sistema.
 * Los fallos de `requestFullscreen` y del bloqueo de orientación se ignoran.
 */
@Injectable({ providedIn: 'root' })
export class FullscreenService {
  // ========== Dependencies ==========
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);

  // ========== State ==========
  private readonly supportedState = signal(false);
  private readonly activeState = signal(false);

  // ========== Computed ==========
  /** `true` si el navegador permite pantalla completa (`document.fullscreenEnabled`). */
  readonly supported = this.supportedState.asReadonly();
  /** `true` mientras hay un elemento a pantalla completa. */
  readonly active = this.activeState.asReadonly();

  // ========== Lifecycle ==========
  constructor() {
    if (isPlatformBrowser(inject(PLATFORM_ID))) this.watch();
  }

  // ========== Public methods ==========
  /**
   * Pone `el` a pantalla completa y bloquea la orientación. Requiere un gesto del usuario.
   * @param el Elemento que pasa a pantalla completa.
   * @param orientation Orientación a bloquear; si el navegador no puede, se ignora.
   */
  async enter(el: HTMLElement, orientation: LockOrientation): Promise<void> {
    // PWA instalada: ya no hay barra del navegador, y evitamos su aviso de pantalla completa.
    if (!this.standalone()) {
      try {
        await el.requestFullscreen();
      } catch {
        return;
      }
    }
    try {
      await this.orientation()?.lock?.(orientation);
    } catch {
      // Sin soporte o rechazado (iPad, escritorio): el juego sigue sin bloqueo.
    }
  }

  /**
   * Mantiene `el` a pantalla completa mientras dure el reproductor: lo intenta ya y, como el
   * navegador exige un gesto, de nuevo en cada toque (`pointerup`) mientras no esté activa
   * (p. ej. tras salir con el gesto del sistema).
   * @param el Elemento que pasa a pantalla completa.
   * @param orientation Orientación a bloquear.
   * @returns Función que deja de escuchar (no sale de pantalla completa).
   */
  keepOn(el: HTMLElement, orientation: LockOrientation): () => void {
    const tryEnter = () => {
      if (!this.document.fullscreenElement) void this.enter(el, orientation);
    };
    tryEnter();
    if (this.standalone()) return () => undefined; // el bloqueo de orientación ya está puesto
    this.document.addEventListener('pointerup', tryEnter, true);
    return () => this.document.removeEventListener('pointerup', tryEnter, true);
  }

  /** Sale de pantalla completa y libera la orientación; no hace nada si no hay elemento. */
  async exit(): Promise<void> {
    try {
      this.orientation()?.unlock?.();
    } catch {
      // Ignorado.
    }
    if (!this.document.fullscreenElement) return;
    try {
      await this.document.exitFullscreen();
    } catch {
      // Ya había salido.
    }
  }

  // ========== Private methods ==========
  private watch(): void {
    this.supportedState.set(!!this.document.fullscreenEnabled);
    const update = () => this.activeState.set(!!this.document.fullscreenElement);
    this.document.addEventListener('fullscreenchange', update);
    this.destroyRef.onDestroy(() => this.document.removeEventListener('fullscreenchange', update));
  }

  /** `true` si la app corre instalada como PWA (`display-mode: standalone`/`fullscreen`). */
  private standalone(): boolean {
    const win = this.document.defaultView;
    return (
      !!win?.matchMedia?.('(display-mode: standalone)').matches ||
      !!win?.matchMedia?.('(display-mode: fullscreen)').matches
    );
  }

  private orientation(): LockableOrientation | undefined {
    return this.document.defaultView?.screen?.orientation as LockableOrientation | undefined;
  }
}
