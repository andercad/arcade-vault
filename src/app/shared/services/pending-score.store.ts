import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import { getGameDefinition } from '@/lib/game-registry';
import type { PendingScore } from '@shared/models/pending-score';

const KEY = 'av_pending_score';

/**
 * Almacén de la puntuación pendiente del invitado (`sessionStorage`, una sola, la última).
 * No hace nada en el servidor y nunca lanza: si el storage falla, actúa como si no hubiera pendiente.
 */
@Injectable({ providedIn: 'root' })
export class PendingScoreStore {
  // ========== Dependencies ==========
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly document = inject(DOCUMENT);

  // ========== Public methods ==========

  /** Guarda la puntuación, sustituyendo la anterior. */
  save(entry: Pick<PendingScore, 'gameId' | 'gameTitle' | 'score'>): void {
    const pending: PendingScore = { v: 1, ...entry, endedAt: new Date().toISOString() };
    try {
      this.storage()?.setItem(KEY, JSON.stringify(pending));
    } catch {
      // storage lleno o bloqueado: se pierde la pendiente, sin romper el juego
    }
  }

  /** Devuelve la pendiente válida o `null`; una inválida se borra. */
  read(): PendingScore | null {
    let raw: string | null = null;
    try {
      raw = this.storage()?.getItem(KEY) ?? null;
    } catch {
      return null;
    }
    if (raw === null) return null;
    const pending = this.parse(raw);
    if (!pending) this.clear();
    return pending;
  }

  /** Borra la pendiente. */
  clear(): void {
    try {
      this.storage()?.removeItem(KEY);
    } catch {
      // sin acceso al storage: nada que borrar
    }
  }

  // ========== Private methods ==========

  private storage(): Storage | null {
    return this.browser ? (this.document.defaultView?.sessionStorage ?? null) : null;
  }

  private parse(raw: string): PendingScore | null {
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch {
      return null;
    }
    if (typeof value !== 'object' || value === null) return null;
    const p = value as Record<string, unknown>;
    if (
      p['v'] !== 1 ||
      typeof p['gameId'] !== 'string' ||
      typeof p['gameTitle'] !== 'string' ||
      typeof p['endedAt'] !== 'string' ||
      typeof p['score'] !== 'number' ||
      !Number.isInteger(p['score']) ||
      p['score'] < 0 ||
      !getGameDefinition(p['gameId'])
    ) {
      return null;
    }
    return {
      v: 1,
      gameId: p['gameId'],
      gameTitle: p['gameTitle'],
      score: p['score'],
      endedAt: p['endedAt'],
    };
  }
}
