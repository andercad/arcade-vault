import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { DestroyRef, Injectable, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import type { BeforeInstallPromptEvent, InstallMode, InstallState } from '@shared/models';
import { isStandalone } from '@shared/utils';
import { InstallPromptStore } from './install-prompt.store';

const MAX_DISMISSALS = 3;
const SNOOZE_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Instalación de la PWA: captura `beforeinstallprompt`/`appinstalled` y decide cómo y cuándo
 * ofrecerla. En el servidor no ofrece nada.
 */
@Injectable({ providedIn: 'root' })
export class InstallService {
  // ========== Dependencies ==========
  private readonly store = inject(InstallPromptStore);
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  // ========== State ==========
  private readonly promptEvent = signal<BeforeInstallPromptEvent | null>(null);
  private readonly installed = signal(this.browser && isStandalone(this.document.defaultView));
  private readonly ios = this.browser && this.isIos();
  private readonly state = signal<InstallState>(this.store.read());
  private watching = false;

  // ========== Computed ==========
  /** Forma de instalar disponible; `null` si no se puede o ya está instalada. */
  readonly mode = computed<InstallMode>(() => {
    if (this.installed()) return null;
    if (this.promptEvent()) return 'prompt';
    return this.ios ? 'ios' : null;
  });

  /**
   * `true` si toca mostrar el aviso: instalable, con una partida terminada, menos de 3 rechazos y
   * al menos 30 días desde el último.
   */
  readonly shouldOffer = computed(() => {
    const { played, dismissals, lastDismissedAt } = this.state();
    if (!this.mode() || !played || dismissals >= MAX_DISMISSALS) return false;
    if (dismissals === 0) return true;
    return lastDismissedAt !== null && Date.now() - Date.parse(lastDismissedAt) >= SNOOZE_MS;
  });

  // ========== Public methods ==========
  /** Empieza a escuchar los eventos de instalación. Llamarlo al arrancar; repetirlo no hace nada. */
  watch(): void {
    const win = this.document.defaultView;
    if (!this.browser || !win || this.watching) return;
    this.watching = true;
    const onPrompt = (event: Event) => {
      event.preventDefault();
      this.promptEvent.set(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      this.promptEvent.set(null);
      this.installed.set(true);
    };
    win.addEventListener('beforeinstallprompt', onPrompt);
    win.addEventListener('appinstalled', onInstalled);
    this.destroyRef.onDestroy(() => {
      win.removeEventListener('beforeinstallprompt', onPrompt);
      win.removeEventListener('appinstalled', onInstalled);
    });
  }

  /**
   * Abre el diálogo nativo; solo desde un clic. El evento capturado se descarta. No cuenta el
   * rechazo: quien deba contarlo llama a `dismiss()`.
   * @returns La elección del usuario, o `null` si no había diálogo que abrir o falló.
   */
  async install(): Promise<'accepted' | 'dismissed' | null> {
    const event = this.promptEvent();
    if (!event) return null;
    this.promptEvent.set(null);
    try {
      await event.prompt();
      return (await event.userChoice).outcome;
    } catch {
      return null;
    }
  }

  /** Cuenta un rechazo: el aviso no vuelve hasta pasados 30 días. */
  dismiss(): void {
    this.save({
      dismissals: this.state().dismissals + 1,
      lastDismissedAt: new Date().toISOString(),
    });
  }

  /** Anota que se ha terminado una partida. */
  markPlayed(): void {
    if (!this.state().played) this.save({ played: true });
  }

  // ========== Private methods ==========
  private save(changes: Partial<InstallState>): void {
    this.state.update((state) => ({ ...state, ...changes }));
    this.store.write(this.state());
  }

  /** iPhone o iPad, incluido el iPad que se identifica como Mac. */
  private isIos(): boolean {
    const navigator = this.document.defaultView?.navigator;
    if (!navigator) return false;
    const { userAgent, maxTouchPoints } = navigator;
    return /iPhone|iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
  }
}
