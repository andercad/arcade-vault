import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { DestroyRef, Injectable, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import type {
  BeforeInstallPromptEvent,
  InstallMode,
  InstallState,
  ManualInstallMode,
} from '@shared/models';
import { isStandalone } from '@shared/utils';
import { InstallPromptStore } from './install-prompt.store';

const MAX_DISMISSALS = 3;
const SNOOZE_MS = 30 * 24 * 60 * 60 * 1000;
/** Primera versión de Firefox para Windows con apps web. */
const FIREFOX_WINDOWS_MIN = 143;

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
  private readonly installed = signal(this.browser && this.isInstalled());
  private readonly manual = this.browser ? this.manualMode() : null;
  private readonly state = signal<InstallState>(this.store.read());
  private watching = false;

  // ========== Computed ==========
  /** Forma de instalar disponible; `null` si no se puede o ya está instalada. */
  readonly mode = computed<InstallMode>(() => {
    if (this.installed()) return null;
    if (this.promptEvent()) return 'prompt';
    return this.manual;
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

  /** Firefox instalado abre con `minimal-ui`; en otros navegadores eso no es estar instalada. */
  private isInstalled(): boolean {
    const win = this.document.defaultView;
    if (isStandalone(win)) return true;
    return (
      /Firefox\//.test(win?.navigator?.userAgent ?? '') &&
      !!win?.matchMedia?.('(display-mode: minimal-ui)').matches
    );
  }

  /** Navegador que instala sin diálogo, según el agente de usuario; `null` en el resto. */
  private manualMode(): ManualInstallMode | null {
    const navigator = this.document.defaultView?.navigator;
    if (!navigator) return null;
    const { userAgent, maxTouchPoints } = navigator;
    // El iPad puede identificarse como Mac. Firefox de iOS es `FxiOS` y cae aquí.
    if (/iPhone|iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)) {
      return 'ios';
    }
    const firefox = /Firefox\/(\d+)/.exec(userAgent);
    if (!firefox) return null;
    if (/Android/.test(userAgent)) return 'firefox-android';
    const windows = /Windows/.test(userAgent) && Number(firefox[1]) >= FIREFOX_WINDOWS_MIN;
    return windows ? 'firefox-windows' : null;
  }
}
