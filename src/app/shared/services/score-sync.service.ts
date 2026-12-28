import { isPlatformBrowser } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  Injectable,
  PLATFORM_ID,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import type { QueuedScore, ScoreSyncResult } from '@shared/models';
import { isPlayerUrl } from '@shared/utils';
import { NetworkStatusService } from './network-status.service';
import { ScoreQueueStore } from './score-queue.store';
import { ScoresService } from './scores.service';
import { SessionService } from './session.service';

/** Estados que no se arreglan reintentando: la entrada se descarta. */
const REJECTED_STATUSES: readonly number[] = [400, 404];

/**
 * Envía la cola de puntuaciones (SPEC 32) al arrancar, al volver la red y al iniciar sesión: solo
 * las del usuario actual y la del invitado, en serie y una vez. Si canjea la del invitado, lleva al
 * Salón de la fama. Expone el resultado para el aviso.
 */
@Injectable({ providedIn: 'root' })
export class ScoreSyncService {
  // ========== Dependencies ==========
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly queue = inject(ScoreQueueStore);
  private readonly session = inject(SessionService);
  private readonly scores = inject(ScoresService);
  private readonly network = inject(NetworkStatusService);
  private readonly router = inject(Router);

  // ========== State ==========
  private readonly resultState = signal<ScoreSyncResult | null>(null);
  private inFlight = false;

  // ========== Computed ==========
  /** Resultado del último envío, o `null` si no hay nada que mostrar. */
  readonly result = this.resultState.asReadonly();
  private readonly userId = computed(() => this.session.user()?.id);

  // ========== Public methods ==========

  /** Vigila red y sesión. Llamar una vez, en contexto de inyección (initializer). */
  watch(): void {
    if (!this.browser) return;
    let wasOnline = true;
    effect(() => {
      const online = this.network.online();
      const reconnected = online && !wasOnline;
      wasOnline = online;
      const ready = !this.session.loading() && !!this.userId();
      if (reconnected) untracked(() => void this.resync());
      else if (online && ready) untracked(() => void this.flush());
    });
  }

  /** Reenvía la cola tras un error recuperable. */
  retry(): void {
    this.resultState.set(null);
    void this.flush();
  }

  /** Oculta el resultado. */
  dismiss(): void {
    this.resultState.set(null);
  }

  // ========== Private methods ==========

  /** Al volver la red la sesión puede haber caducado: se relee antes de enviar. */
  private async resync(): Promise<void> {
    await (this.session.loading() ? this.session.whenLoaded() : this.session.refresh());
    await this.flush();
  }

  private async flush(): Promise<void> {
    const ownerId = this.userId();
    if (this.inFlight || !ownerId || !this.network.online()) return;
    this.inFlight = true;
    try {
      await this.send(ownerId);
    } finally {
      this.inFlight = false;
    }
    // Cambio de usuario durante el envío: su disparo se ignoró por `inFlight`.
    const current = this.userId();
    if (current && current !== ownerId) await this.flush();
  }

  private async send(ownerId: string): Promise<void> {
    const entries = (await this.queue.list()).filter(
      (e) => e.ownerId === null || e.ownerId === ownerId,
    );
    const saved: QueuedScore[] = [];
    const failed: QueuedScore[] = [];
    let retryable = false;
    for (const entry of entries) {
      // con otra sesión el servidor atribuiría la puntuación a quien no es
      if (this.userId() !== ownerId || !this.network.online()) break;
      const error = await this.post(entry);
      (error === null ? saved : failed).push(entry);
      if (error !== null && !REJECTED_STATUSES.includes(error)) {
        retryable = true;
        break;
      }
      await this.queue.remove(entry.clientId);
    }
    this.publish({ saved, failed, retryable });
  }

  /** `null` si se guardó; si no, el estado HTTP (0 sin respuesta). */
  private post({ gameId, score, clientId }: QueuedScore): Promise<number | null> {
    return firstValueFrom(this.scores.submitScore(gameId, score, clientId)).then(
      () => null,
      (error: unknown) => (error instanceof HttpErrorResponse ? error.status : 0),
    );
  }

  private publish(result: ScoreSyncResult): void {
    const sent = [...result.saved, ...result.failed];
    if (!sent.length) return;
    this.resultState.set(result);
    const guest = sent.find((e) => e.ownerId === null);
    if (guest && !isPlayerUrl(this.router.url)) {
      void this.router.navigateByUrl(`/salon-de-la-fama?juego=${guest.gameId}`);
    }
  }
}
