import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import type { InstallState } from '@shared/models';

const KEY = 'av_install_prompt';

/**
 * Estado del aviso de instalación (`localStorage`, sin datos personales). No hace nada en el
 * servidor y nunca lanza: si el storage falla, actúa como si no hubiera nada guardado.
 */
@Injectable({ providedIn: 'root' })
export class InstallPromptStore {
  // ========== Dependencies ==========
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly document = inject(DOCUMENT);

  // ========== Public methods ==========

  /** Devuelve lo guardado, o el estado inicial si no hay o no es válido. */
  read(): InstallState {
    const initial: InstallState = { v: 1, played: false, dismissals: 0, lastDismissedAt: null };
    try {
      const value: unknown = JSON.parse(this.storage()?.getItem(KEY) ?? 'null');
      if (typeof value !== 'object' || value === null) return initial;
      const { v, played, dismissals, lastDismissedAt } = value as Record<string, unknown>;
      if (
        v !== 1 ||
        typeof played !== 'boolean' ||
        typeof dismissals !== 'number' ||
        !Number.isInteger(dismissals) ||
        dismissals < 0 ||
        !(
          lastDismissedAt === null ||
          (typeof lastDismissedAt === 'string' && !Number.isNaN(Date.parse(lastDismissedAt)))
        )
      ) {
        return initial;
      }
      return { v, played, dismissals, lastDismissedAt };
    } catch {
      return initial;
    }
  }

  /** Guarda el estado. */
  write(state: InstallState): void {
    try {
      this.storage()?.setItem(KEY, JSON.stringify(state));
    } catch {
      // storage lleno o bloqueado: el estado dura lo que la sesión
    }
  }

  // ========== Private methods ==========

  private storage(): Storage | null {
    return this.browser ? (this.document.defaultView?.localStorage ?? null) : null;
  }
}
