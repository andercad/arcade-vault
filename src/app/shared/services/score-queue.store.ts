import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { DestroyRef, Injectable, PLATFORM_ID, inject, signal } from '@angular/core';
import { getGameDefinition } from '@/lib/game-registry';
import type { QueuedScore } from '@shared/models';
import { uuidV4 } from '@shared/utils';

const DB_NAME = 'arcade-vault';
const STORE = 'score-queue';
/** Clave de la SPEC 35; solo se lee para migrarla. */
const LEGACY_KEY = 'av_pending_score';
const MAX_ENTRIES = 20;
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Recibe las entradas válidas (de más antigua a más nueva) y devuelve las que quedan. */
type Change = (entries: QueuedScore[], store: IDBObjectStore) => QueuedScore[];

/**
 * Cola persistente de puntuaciones sin enviar (IndexedDB): máximo 20, caducan a los 7 días y del
 * invitado solo queda la última. Migra `av_pending_score` una vez. No hace nada en el servidor y
 * nunca lanza.
 */
@Injectable({ providedIn: 'root' })
export class ScoreQueueStore {
  // ========== Dependencies ==========
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly document = inject(DOCUMENT);

  // ========== State ==========
  private readonly countState = signal(0);
  private connection: Promise<IDBDatabase> | null = null;
  private migration: Promise<void> | null = null;

  // ========== Computed ==========
  /** Nº de puntuaciones en cola; se recalcula al operar y al enfocar la pestaña. */
  readonly count = this.countState.asReadonly();

  // ========== Lifecycle ==========
  constructor() {
    const win = this.document.defaultView;
    if (!this.browser || !win) return;
    const recount = () => void this.list();
    win.addEventListener('focus', recount);
    inject(DestroyRef).onDestroy(() => win.removeEventListener('focus', recount));
    recount();
  }

  // ========== Public methods ==========

  /**
   * Encola una partida terminada ahora. Con `ownerId: null` sustituye a la del invitado.
   * @returns `false` si la entrada no es válida o no se pudo persistir.
   */
  async add(
    entry: Pick<QueuedScore, 'clientId' | 'gameId' | 'gameTitle' | 'score' | 'ownerId'>,
  ): Promise<boolean> {
    const queued = this.parse({ ...entry, v: 1, endedAt: new Date().toISOString() });
    if (!this.browser || !queued) return false;
    try {
      await this.migrate();
      await this.transact(this.insert(queued));
      return true;
    } catch {
      return false;
    }
  }

  /** Entradas vigentes, de la más antigua a la más nueva; borra las inválidas y caducadas. */
  async list(): Promise<QueuedScore[]> {
    if (!this.browser) return [];
    try {
      await this.migrate();
      return await this.transact((entries) => entries);
    } catch {
      return [];
    }
  }

  /** Quita una entrada; si falla, se queda (el BFF ignora el reenvío). */
  async remove(clientId: string): Promise<void> {
    if (!this.browser) return;
    try {
      await this.migrate();
      await this.transact((entries, store) => {
        store.delete(clientId);
        return entries.filter((e) => e.clientId !== clientId);
      });
    } catch {
      // IndexedDB no disponible: nada que borrar
    }
  }

  // ========== Private methods ==========

  private insert(queued: QueuedScore): Change {
    return (entries, store) => {
      const replaced = (e: QueuedScore) =>
        e.clientId === queued.clientId || (queued.ownerId === null && e.ownerId === null);
      entries.filter(replaced).forEach((e) => store.delete(e.clientId));
      store.put(queued);
      const next = [...entries.filter((e) => !replaced(e)), queued].sort(byEndedAt);
      next
        .splice(0, Math.max(0, next.length - MAX_ENTRIES))
        .forEach((e) => store.delete(e.clientId));
      return next;
    };
  }

  /** Una sola transacción por operación: lee, depura, aplica el cambio y actualiza `count`. */
  private async transact(change: Change): Promise<QueuedScore[]> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE, 'readwrite');
      const store = transaction.objectStore(STORE);
      const request = store.getAll();
      let result: QueuedScore[] = [];
      request.onsuccess = () => {
        const valid: QueuedScore[] = [];
        for (const raw of request.result as unknown[]) {
          const entry = this.parse(raw);
          if (entry) valid.push(entry);
          else store.delete((raw as { clientId: IDBValidKey }).clientId);
        }
        result = change(valid.sort(byEndedAt), store);
      };
      transaction.oncomplete = () => {
        this.countState.set(result.length);
        resolve(result);
      };
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
  }

  private open(): Promise<IDBDatabase> {
    this.connection ??= new Promise<IDBDatabase>((resolve, reject) => {
      // si `indexedDB` no existe o lanza, la promesa se rechaza
      const request = this.document.defaultView!.indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(STORE, { keyPath: 'clientId' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }).catch((error: unknown) => {
      this.connection = null; // se reintenta en la siguiente operación
      throw error;
    });
    return this.connection;
  }

  private migrate(): Promise<void> {
    this.migration ??= this.migrateLegacy().catch(() => {
      this.migration = null; // la clave sigue ahí: se reintenta
    });
    return this.migration;
  }

  /** Pasa la pendiente del invitado (SPEC 35) a la cola y borra la clave. */
  private async migrateLegacy(): Promise<void> {
    const storage = this.document.defaultView?.sessionStorage;
    const raw = storage?.getItem(LEGACY_KEY) ?? null;
    if (raw === null) return;
    let legacy: unknown = null;
    try {
      legacy = JSON.parse(raw);
    } catch {
      // JSON roto: se descarta
    }
    if (typeof legacy === 'object' && legacy !== null) {
      const queued = this.parse({ ...legacy, clientId: uuidV4(), ownerId: null });
      if (queued) await this.transact(this.insert(queued));
    }
    storage?.removeItem(LEGACY_KEY);
  }

  /** Entrada válida y vigente, o `null`. */
  private parse(value: unknown): QueuedScore | null {
    if (typeof value !== 'object' || value === null) return null;
    const { v, clientId, gameId, gameTitle, score, endedAt, ownerId } = value as Record<
      string,
      unknown
    >;
    if (
      v !== 1 ||
      typeof clientId !== 'string' ||
      !UUID.test(clientId) ||
      typeof gameId !== 'string' ||
      !getGameDefinition(gameId) ||
      typeof gameTitle !== 'string' ||
      typeof score !== 'number' ||
      !Number.isInteger(score) ||
      score < 0 ||
      typeof endedAt !== 'string' ||
      !(Date.now() - Date.parse(endedAt) <= MAX_AGE_MS) || // `NaN` tampoco pasa
      !(ownerId === null || (typeof ownerId === 'string' && ownerId))
    ) {
      return null;
    }
    return { v, clientId, gameId, gameTitle, score, endedAt, ownerId };
  }
}

function byEndedAt(a: QueuedScore, b: QueuedScore): number {
  return Date.parse(a.endedAt) - Date.parse(b.endedAt);
}
