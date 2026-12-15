import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { DestroyRef, Injectable, PLATFORM_ID, inject, signal } from '@angular/core';

/** Orientación que se bloquea al entrar a pantalla completa. */
export type LockOrientation = 'landscape' | 'portrait';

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
    try {
      await el.requestFullscreen();
    } catch {
      return;
    }
    try {
      await this.orientation()?.lock?.(orientation);
    } catch {
      // Sin soporte o rechazado (iPad, escritorio): el juego sigue sin bloqueo.
    }
  }

  /** Sale de pantalla completa y libera la orientación; no hace nada si no hay elemento. */
  async exit(): Promise<void> {
    if (!this.document.fullscreenElement) return;
    try {
      this.orientation()?.unlock?.();
    } catch {
      // Ignorado.
    }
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

  private orientation(): LockableOrientation | undefined {
    return this.document.defaultView?.screen?.orientation as LockableOrientation | undefined;
  }
}
