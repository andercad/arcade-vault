import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map, type Observable } from 'rxjs';
import type { RecentScoreView, TopTodayRow } from '@shared/models';

/** Actividad de puntuaciones a través del BFF (`/api/scores/*`); el navegador no habla con Neon. */
@Injectable({ providedIn: 'root' })
export class ScoresService {
  // ========== Dependencies ==========
  private readonly http = inject(HttpClient);

  // ========== HTTP ==========

  /** Últimas 8 puntuaciones; `ago` ya viene calculado en servidor. */
  getRecent(): Observable<RecentScoreView[]> {
    return this.http.get<RecentScoreView[]>('/api/scores/recent');
  }

  /** Top 5 de las últimas 24 h. */
  getTopToday(): Observable<TopTodayRow[]> {
    return this.http.get<TopTodayRow[]>('/api/scores/top-today');
  }

  /**
   * Guarda la puntuación del jugador con sesión. El servidor pone el nombre y recorta a
   * 1.000.000; falla con 401 sin sesión. `clientId` identifica la partida: repetido no duplica.
   */
  submitScore(gameId: string, score: number, clientId: string): Observable<void> {
    return this.http.post('/api/scores', { gameId, score, clientId }).pipe(map(() => undefined));
  }
}
