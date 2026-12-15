import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import {
  DestroyRef,
  Injectable,
  PLATFORM_ID,
  afterNextRender,
  inject,
  signal,
} from '@angular/core';

/**
 * Estado de la conexión del navegador. En el servidor es siempre `true`. En el navegador parte de
 * `true` (como el HTML renderizado) y, tras el primer render, adopta `navigator.onLine` y sigue los
 * eventos `online`/`offline`; así no hay desajuste de hidratación.
 */
@Injectable({ providedIn: 'root' })
export class NetworkStatusService {
  // ========== Dependencies ==========
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);

  // ========== State ==========
  private readonly onlineState = signal(true);

  // ========== Computed ==========
  /** `true` con conexión. */
  readonly online = this.onlineState.asReadonly();

  // ========== Lifecycle ==========
  constructor() {
    if (!isPlatformBrowser(inject(PLATFORM_ID))) return;
    afterNextRender(() => this.watch());
  }

  // ========== Private methods ==========
  private watch(): void {
    const win = this.document.defaultView;
    if (!win) return;
    const goOnline = () => this.onlineState.set(true);
    const goOffline = () => this.onlineState.set(false);
    this.onlineState.set(win.navigator.onLine);
    win.addEventListener('online', goOnline);
    win.addEventListener('offline', goOffline);
    this.destroyRef.onDestroy(() => {
      win.removeEventListener('online', goOnline);
      win.removeEventListener('offline', goOffline);
    });
  }
}
