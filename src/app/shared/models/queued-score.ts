/** Puntuación en cola (IndexedDB), pendiente de enviar al servidor. */
export interface QueuedScore {
  v: 1;
  /** UUID de la partida; el BFF ignora repetidos. */
  clientId: string;
  gameId: string;
  gameTitle: string;
  score: number;
  /** Fin de la partida (ISO). */
  endedAt: string;
  /** Usuario dueño; `null` = invitado. */
  ownerId: string | null;
}

/** Resultado de un envío de la cola. */
export interface ScoreSyncResult {
  saved: QueuedScore[];
  failed: QueuedScore[];
  /** `true` si las fallidas pueden reintentarse. */
  retryable: boolean;
}
