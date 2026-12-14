import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { PendingScoreService } from '@shared/services/pending-score.service';
import { formatScore } from '@shared/utils/format';

/**
 * Aviso del canje de la puntuación del invitado (SPEC 35): «guardada» (`role="status"`) o error
 * (`role="alert"`) con «REINTENTAR» si reintentar puede funcionar, y «CERRAR». No pinta nada
 * si no hay resultado.
 * @example
 * ```html
 * <app-pending-score-notice />
 * ```
 */
@Component({
  selector: 'app-pending-score-notice',
  templateUrl: './pending-score-notice.html',
  styleUrl: './pending-score-notice.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PendingScoreNoticeComponent {
  // ========== Dependencies ==========
  private readonly pendingScore = inject(PendingScoreService);

  // ========== Computed ==========
  protected readonly result = this.pendingScore.result;
  /** `12.340 PTS EN ASTEROIDS` */
  protected readonly summary = computed(() => {
    const r = this.result();
    return r ? `${formatScore(r.score)} PTS EN ${r.gameTitle.toUpperCase()}` : '';
  });

  // ========== Public methods ==========
  protected retry(): void {
    this.pendingScore.retry();
  }

  protected dismiss(): void {
    this.pendingScore.dismiss();
  }
}
