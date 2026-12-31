import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';

/** Sufijo del meta viewport que impide el zoom. */
const NO_ZOOM = ', maximum-scale=1, user-scalable=no';

/**
 * Bloquea el zoom del navegador mientras dura la partida (SPEC 40). Excepción consciente a
 * WCAG 1.4.4, limitada al reproductor.
 */
@Injectable({ providedIn: 'root' })
export class ZoomLock {
  // ========== Dependencies ==========
  private readonly document = inject(DOCUMENT);

  // ========== Public methods ==========
  /**
   * Restringe el meta viewport (también reinicia un zoom previo) y cancela el pellizco de iOS,
   * que ignora `user-scalable`.
   * @returns Función que lo deshace y restaura el viewport original.
   */
  lock(): () => void {
    const meta = this.document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    const original = meta?.content ?? '';
    if (meta) meta.content = original + NO_ZOOM;
    const block = (event: Event) => event.preventDefault();
    this.document.addEventListener('gesturestart', block, { passive: false });
    return () => {
      if (meta) meta.content = original;
      this.document.removeEventListener('gesturestart', block);
    };
  }
}
