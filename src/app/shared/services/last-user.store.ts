import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import type { LastUser } from '@shared/models';

const KEY = 'av_last_user';

/**
 * Último usuario verificado (`localStorage`, solo id y username). No hace nada en el servidor y
 * nunca lanza: si el storage falla, actúa como si no hubiera usuario recordado.
 */
@Injectable({ providedIn: 'root' })
export class LastUserStore {
  // ========== Dependencies ==========
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly document = inject(DOCUMENT);

  // ========== Public methods ==========

  /** Devuelve el usuario recordado, o `null` si no hay o no es válido. */
  read(): LastUser | null {
    try {
      const value: unknown = JSON.parse(this.storage()?.getItem(KEY) ?? 'null');
      if (typeof value !== 'object' || value === null) return null;
      const { v, id, name } = value as Record<string, unknown>;
      if (v !== 1 || typeof id !== 'string' || !id || typeof name !== 'string' || !name) {
        return null;
      }
      return { v, id, name };
    } catch {
      return null;
    }
  }

  /** Recuerda al usuario; descarta cualquier otro campo que traiga el objeto. */
  write({ id, name }: Pick<LastUser, 'id' | 'name'>): void {
    const user: LastUser = { v: 1, id, name };
    try {
      this.storage()?.setItem(KEY, JSON.stringify(user));
    } catch {
      // storage lleno o bloqueado: no habrá sesión offline
    }
  }

  /** Olvida al usuario. */
  clear(): void {
    try {
      this.storage()?.removeItem(KEY);
    } catch {
      // sin acceso al storage: nada que borrar
    }
  }

  // ========== Private methods ==========

  private storage(): Storage | null {
    return this.browser ? (this.document.defaultView?.localStorage ?? null) : null;
  }
}
