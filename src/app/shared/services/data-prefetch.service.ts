import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { ApplicationRef, Injectable, PLATFORM_ID, afterNextRender, inject } from '@angular/core';
import { SwUpdate } from '@angular/service-worker';
import { firstValueFrom, type Observable } from 'rxjs';
import { GamesService } from './games.service';
import { NetworkStatusService } from './network-status.service';
import { ScoresService } from './scores.service';

/**
 * `limit` de los rankings que piden el detalle de juego (10) y el Salón de la fama (12). Deben
 * coincidir con ellos: la caché del SW distingue las URLs por su query.
 */
const SCORE_LIMITS = [10, 12];

/**
 * Precalienta en segundo plano la caché de datos del service worker (`dataGroups`, SPEC 31). Las
 * pantallas con datos llegan por SSR y el cliente hidrata desde la _transfer cache_ sin pedir nada,
 * así que sin esto el SW no tendría qué servir sin red. Pide las lecturas públicas una vez por
 * carga, en secuencia, cuando la app es estable y el SW controla la página. No hace nada si el SW
 * está desactivado (dev, SSR) ni sin red; los errores se ignoran.
 */
@Injectable({ providedIn: 'root' })
export class DataPrefetchService {
  // ========== Dependencies ==========
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly document = inject(DOCUMENT);
  private readonly appRef = inject(ApplicationRef);
  private readonly swUpdate = inject(SwUpdate);
  private readonly network = inject(NetworkStatusService);
  private readonly games = inject(GamesService);
  private readonly scores = inject(ScoresService);

  // ========== State ==========
  private started = false;

  // ========== Public methods ==========

  /** Programa el precalentado. Llamar una vez, en contexto de inyección (initializer). */
  start(): void {
    if (this.started || !this.browser || !this.swUpdate.isEnabled) return;
    this.started = true;
    afterNextRender(() => {
      void this.appRef
        .whenStable()
        .then(() => this.whenControlled())
        .then(() => this.warm());
    });
  }

  /** Pide el catálogo, la actividad y, por juego, su ficha y sus rankings. */
  async warm(): Promise<void> {
    if (!this.network.online()) return;
    const catalog = await this.attempt(this.games.getGames());
    if (!catalog) return;
    const requests: Observable<unknown>[] = [
      this.scores.getRecent(),
      this.scores.getTopToday(),
      ...catalog.flatMap((game) => [
        this.games.getGame(game.id),
        ...SCORE_LIMITS.map((limit) => this.games.getTopScores(game.id, limit)),
      ]),
    ];
    for (const request of requests) {
      if (!this.network.online()) return;
      await this.attempt(request);
    }
  }

  // ========== Private methods ==========

  /** En la primera visita el SW aún no controla la página: espera a que la reclame. */
  private whenControlled(): Promise<void> {
    const sw = this.document.defaultView?.navigator.serviceWorker;
    if (!sw || sw.controller) return Promise.resolve();
    return new Promise((resolve) =>
      sw.addEventListener('controllerchange', () => resolve(), { once: true }),
    );
  }

  private async attempt<T>(request: Observable<T>): Promise<T | null> {
    try {
      return await firstValueFrom(request);
    } catch {
      return null;
    }
  }
}
