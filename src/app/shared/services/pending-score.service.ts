import { HttpErrorResponse } from '@angular/common/http';
import { isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, effect, inject, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import type { PendingScore, PendingScoreResult } from '@shared/models/pending-score';
import { PendingScoreStore } from './pending-score.store';
import { ScoresService } from './scores.service';
import { SessionService } from './session.service';

/**
 * Canjea la puntuación que el invitado dejó pendiente en cuanto hay sesión: la envía a
 * `POST /api/scores` una sola vez y lleva al Salón de la fama. Expone el resultado para el aviso.
 */
@Injectable({ providedIn: 'root' })
export class PendingScoreService {
  // ========== Dependencies ==========
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly store = inject(PendingScoreStore);
  private readonly session = inject(SessionService);
  private readonly scores = inject(ScoresService);
  private readonly router = inject(Router);

  // ========== State ==========
  private readonly resultState = signal<PendingScoreResult | null>(null);
  private inFlight = false;

  // ========== Computed ==========
  /** Resultado del último canje, o `null` si no hay nada que mostrar. */
  readonly result = this.resultState.asReadonly();

  // ========== Public methods ==========

  /** Vigila sesión + pendiente. Llamar una vez, en contexto de inyección (initializer). */
  watch(): void {
    if (!this.browser) return;
    effect(() => {
      if (this.session.loading() || !this.session.user()) return;
      untracked(() => this.redeem());
    });
  }

  /** Reenvía la pendiente tras un error recuperable. */
  retry(): void {
    this.resultState.set(null);
    this.redeem();
  }

  /** Oculta el resultado. */
  dismiss(): void {
    this.resultState.set(null);
  }

  // ========== Private methods ==========

  private redeem(): void {
    if (this.inFlight) return;
    const pending = this.store.read();
    if (!pending) return;
    this.inFlight = true;
    this.scores.submitScore(pending.gameId, pending.score).subscribe({
      next: () => this.finish(pending, 'saved'),
      error: (err: unknown) => {
        const status = err instanceof HttpErrorResponse ? err.status : 0;
        // 400/404 no se arreglan reintentando: se descarta; el resto conserva la pendiente.
        this.finish(pending, 'error', status !== 400 && status !== 404);
      },
    });
  }

  private finish(pending: PendingScore, status: 'saved' | 'error', retryable = false): void {
    if (status === 'saved' || !retryable) this.store.clear();
    this.inFlight = false;
    this.resultState.set({
      gameId: pending.gameId,
      gameTitle: pending.gameTitle,
      score: pending.score,
      status,
      ...(status === 'error' ? { retryable } : {}),
    });
    void this.router.navigateByUrl(`/salon-de-la-fama?juego=${pending.gameId}`);
  }
}
