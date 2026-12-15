import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { DestroyRef, Injectable, PLATFORM_ID, inject, signal } from '@angular/core';

/**
 * Indica si el dispositivo tiene un puntero grueso (táctil), según `(pointer: coarse)`.
 * Es `false` en el servidor y si `matchMedia` no existe. En el navegador toma el valor al crearse
 * y sigue los cambios del media query. Solo se usa en el reproductor, que se renderiza en cliente,
 * por lo que no hay desajuste de hidratación.
 */
@Injectable({ providedIn: 'root' })
export class CoarsePointerService {
  // ========== Dependencies ==========
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);

  // ========== State ==========
  private readonly coarseState = signal(false);

  // ========== Computed ==========
  /** `true` con puntero táctil. */
  readonly coarse = this.coarseState.asReadonly();

  // ========== Lifecycle ==========
  constructor() {
    if (isPlatformBrowser(inject(PLATFORM_ID))) this.watch();
  }

  // ========== Private methods ==========
  private watch(): void {
    const query = this.document.defaultView?.matchMedia?.('(pointer: coarse)');
    if (!query) return;
    const update = (e: { matches: boolean }) => this.coarseState.set(e.matches);
    update(query);
    query.addEventListener('change', update);
    this.destroyRef.onDestroy(() => query.removeEventListener('change', update));
  }
}
