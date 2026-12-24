import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import type { Orientation } from '@/lib/game-engine';
import { DestroyRef, Injectable, PLATFORM_ID, inject, signal } from '@angular/core';

/** Orientación que se bloquea al entrar a pantalla completa. */
export type LockOrientation = Orientation;

/**
 * Espera máxima de `enter`: `requestFullscreen`/`lock` pueden quedarse sin resolver (Android, primera
 * entrada) y el reproductor no debe quedarse esperándolos.
 */
const ENTER_TIMEOUT_MS = 1500;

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
  /** Entrada en curso: las llamadas simultáneas (`keepOn` y el toque de empezar) la comparten. */
  private inflight: Promise<boolean> | null = null;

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
   * Una entrada ya en curso se reutiliza y la espera tiene tope (`ENTER_TIMEOUT_MS`): si el navegador
   * no responde, resuelve igualmente.
   * @param el Elemento que pasa a pantalla completa.
   * @param orientation Orientación a bloquear; si el navegador no puede, se ignora.
   */
  async enter(el: HTMLElement, orientation: LockOrientation): Promise<void> {
    await this.enterLocked(el, orientation);
  }

  /**
   * Mantiene `el` a pantalla completa mientras dure el reproductor: lo intenta ya y, como el
   * navegador exige un gesto, de nuevo en cada toque (`pointerup`) mientras no esté activa
   * (p. ej. tras salir con el gesto del sistema). En una PWA instalada, una vez concedido el
   * bloqueo de orientación no lo repite en cada toque (así SALIR no relanza el bloqueo del juego).
   * @param el Elemento que pasa a pantalla completa.
   * @param orientation Orientación a bloquear.
   * @returns Función que deja de escuchar (no sale de pantalla completa).
   */
  keepOn(el: HTMLElement, orientation: LockOrientation): () => void {
    let locked = false;
    const tryEnter = () => {
      if (locked || this.document.fullscreenElement) return;
      void this.enterLocked(el, orientation).then((granted) => (locked = granted));
    };
    tryEnter();
    this.document.addEventListener('pointerup', tryEnter, true);
    return () => this.document.removeEventListener('pointerup', tryEnter, true);
  }

  /**
   * Devuelve el móvil a vertical al salir del juego. Con pantalla completa o PWA instalada pide el
   * bloqueo `portrait` (solo se admite en esos modos). En la PWA lo deja puesto (sin `unlock`, que
   * devolvería el sensor y la app se quedaría en horizontal) hasta que otro juego bloquee el suyo.
   * En pestaña sale de pantalla completa y libera la orientación. Sin ninguno de los dos solo libera.
   */
  async exit(): Promise<void> {
    const fullscreen = !!this.document.fullscreenElement;
    const standalone = this.standalone();
    if (fullscreen || standalone) {
      try {
        await this.orientation()?.lock?.('portrait');
      } catch {
        // Sin soporte o rechazado: se sigue con la salida.
      }
    }
    if (fullscreen) {
      try {
        await this.document.exitFullscreen();
      } catch {
        // Ya había salido.
      }
    }
    if (standalone) return;
    try {
      this.orientation()?.unlock?.();
    } catch {
      // Ignorado.
    }
  }

  // ========== Private methods ==========
  /**
   * Entra según el modo (PWA: solo bloqueo; si falla o no hay PWA, pantalla completa + bloqueo).
   * @returns `true` si en la PWA el bloqueo se concedió sin pantalla completa.
   */
  private enterLocked(el: HTMLElement, orientation: LockOrientation): Promise<boolean> {
    if (this.inflight) return this.inflight;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), ENTER_TIMEOUT_MS);
    });
    const attempt = Promise.race([this.runEnter(el, orientation), timeout]).finally(() => {
      clearTimeout(timer);
      this.inflight = null;
    });
    this.inflight = attempt;
    return attempt;
  }

  private async runEnter(el: HTMLElement, orientation: LockOrientation): Promise<boolean> {
    // PWA instalada: sin barra del navegador basta con bloquear la orientación (y no sale el aviso
    // de pantalla completa). Si el navegador no lo permite sin pantalla completa, se pide.
    if (this.standalone()) {
      try {
        await this.orientation()?.lock?.(orientation);
        return true;
      } catch {
        // Cae a pantalla completa.
      }
    }
    try {
      await el.requestFullscreen();
    } catch {
      return false;
    }
    try {
      await this.orientation()?.lock?.(orientation);
    } catch {
      // Sin soporte o rechazado (iPad, escritorio): el juego sigue sin bloqueo.
    }
    return false;
  }

  private watch(): void {
    this.supportedState.set(!!this.document.fullscreenEnabled);
    const update = () => this.activeState.set(!!this.document.fullscreenElement);
    this.document.addEventListener('fullscreenchange', update);
    this.destroyRef.onDestroy(() => this.document.removeEventListener('fullscreenchange', update));
  }

  /** `true` si la app corre instalada como PWA (`display-mode: standalone`). */
  private standalone(): boolean {
    // Solo `standalone`: `display-mode: fullscreen` también coincide al usar la API Fullscreen.
    return !!this.document.defaultView?.matchMedia?.('(display-mode: standalone)').matches;
  }

  private orientation(): LockableOrientation | undefined {
    return this.document.defaultView?.screen?.orientation as LockableOrientation | undefined;
  }
}
