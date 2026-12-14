/** Puntuación de una partida de invitado, guardada en `sessionStorage` hasta que inicie sesión. */
export interface PendingScore {
  /** Versión del formato; otra versión se descarta al leer. */
  v: 1;
  gameId: string;
  gameTitle: string;
  /** Entero ≥ 0. */
  score: number;
  /** Fecha ISO del fin de la partida. */
  endedAt: string;
}

/** Resultado (en memoria) del canje de la puntuación pendiente. */
export interface PendingScoreResult {
  gameId: string;
  gameTitle: string;
  score: number;
  status: 'saved' | 'error';
  /** Solo con `error`: `true` si reintentar puede funcionar (401, 5xx, red). */
  retryable?: boolean;
}
