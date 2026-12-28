import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter, map, startWith } from 'rxjs';
import type { QueuedScore } from '@shared/models';
import { ScoreSyncService } from '@shared/services';
import { formatScore, isPlayerUrl } from '@shared/utils';

/** `12.340 PTS EN SNAKE` */
function describeScore({ score, gameTitle }: QueuedScore): string {
  return `${formatScore(score)} PTS EN ${gameTitle.toUpperCase()}`;
}

/**
 * Aviso no modal del envío de la cola (SPEC 32): guardadas (`role="status"`) y errores
 * (`role="alert"`) con «REINTENTAR» si puede funcionar, y «CERRAR». Con 2 o más guardadas, «VER
 * DETALLE» despliega juego y puntos de cada una. No roba el foco y se oculta en el reproductor
 * (aparece al salir).
 * @example
 * ```html
 * <app-score-sync-notice />
 * ```
 */
@Component({
  selector: 'app-score-sync-notice',
  templateUrl: './score-sync-notice.html',
  styleUrl: './score-sync-notice.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ScoreSyncNotice {
  // ========== Dependencies ==========
  private readonly sync = inject(ScoreSyncService);
  private readonly router = inject(Router);

  // ========== State ==========
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
      startWith(this.router.url),
    ),
    { initialValue: this.router.url },
  );

  // ========== Computed ==========
  /** Resultado a pintar; `null` en el reproductor. */
  protected readonly result = computed(() => (isPlayerUrl(this.url()) ? null : this.sync.result()));
  protected readonly savedText = computed(() => {
    const saved = this.result()?.saved ?? [];
    if (!saved.length) return '';
    return saved.length === 1
      ? `▸ ${describeScore(saved[0])} GUARDADOS`
      : `▸ ${saved.length} PUNTUACIONES GUARDADAS`;
  });
  /** Una línea por guardada, en orden de envío; vacío con menos de 2 (el recuento ya la describe). */
  protected readonly savedDetails = computed(() => {
    const saved = this.result()?.saved ?? [];
    if (saved.length < 2) return [];
    return saved.map((entry) => ({ id: entry.clientId, text: describeScore(entry) }));
  });
  protected readonly failedText = computed(() => {
    const failed = this.result()?.failed ?? [];
    if (!failed.length) return '';
    return failed.length === 1
      ? `NO SE PUDO GUARDAR TU PUNTUACIÓN: ${describeScore(failed[0])}`
      : `NO SE PUDIERON GUARDAR ${failed.length} PUNTUACIONES`;
  });

  // ========== Public methods ==========
  protected retry(): void {
    this.sync.retry();
  }

  protected dismiss(): void {
    this.sync.dismiss();
  }
}
