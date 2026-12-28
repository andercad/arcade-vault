import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { QueuedScore } from '@shared/models';
import { ScoreQueueStore } from './score-queue.store';

const LEGACY_KEY = 'av_pending_score';
const NOW = new Date('2026-06-15T12:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;

/** IndexedDB en memoria: solo lo que usa el almacén (un store, getAll/put/delete). */
class FakeIndexedDb {
  readonly rows = new Map<unknown, unknown>();
  readonly created: { name: string; keyPath: string }[] = [];
  failOpen = false;
  abortWrites = false;

  open(): object {
    const request: Record<string, unknown> & {
      onupgradeneeded?: () => void;
      onsuccess?: () => void;
      onerror?: () => void;
    } = {};
    const db = {
      createObjectStore: (name: string, options: { keyPath: string }) =>
        this.created.push({ name, keyPath: options.keyPath }),
      transaction: () => this.transaction(),
    };
    queueMicrotask(() => {
      if (this.failOpen) {
        request['error'] = new Error('open');
        request.onerror?.();
        return;
      }
      request['result'] = db;
      if (!this.created.length) request.onupgradeneeded?.();
      request.onsuccess?.();
    });
    return request;
  }

  private transaction(): object {
    const writes: (() => void)[] = [];
    const request: { result?: unknown[]; onsuccess?: () => void } = {};
    const transaction: {
      error: Error | null;
      oncomplete?: () => void;
      onerror?: () => void;
      onabort?: () => void;
      objectStore: () => object;
    } = {
      error: null,
      objectStore: () => ({
        getAll: () => request,
        put: (value: QueuedScore) => writes.push(() => this.rows.set(value.clientId, value)),
        delete: (key: unknown) => writes.push(() => this.rows.delete(key)),
      }),
    };
    queueMicrotask(() => {
      request.result = structuredClone([...this.rows.values()]);
      request.onsuccess?.();
      if (this.abortWrites && writes.length) {
        transaction.error = new Error('quota');
        transaction.onabort?.();
        return;
      }
      writes.forEach((write) => write());
      transaction.oncomplete?.();
    });
    return transaction;
  }
}

let idb: FakeIndexedDb;

function install(value: unknown): void {
  Object.defineProperty(document.defaultView, 'indexedDB', { configurable: true, value });
}

function setup(platform: 'browser' | 'server' = 'browser'): ScoreQueueStore {
  TestBed.configureTestingModule({ providers: [{ provide: PLATFORM_ID, useValue: platform }] });
  return TestBed.inject(ScoreQueueStore);
}

function entry(overrides: Partial<QueuedScore> = {}) {
  return {
    clientId: crypto.randomUUID() as string,
    gameId: 'snake',
    gameTitle: 'Snake',
    score: 120,
    ownerId: 'u1' as string | null,
    ...overrides,
  };
}

function stored(overrides: Record<string, unknown> = {}) {
  const row = { v: 1, ...entry(), endedAt: NOW.toISOString(), ...overrides };
  idb.rows.set(row.clientId, row);
  return row;
}

function legacy(value: unknown): void {
  sessionStorage.setItem(LEGACY_KEY, typeof value === 'string' ? value : JSON.stringify(value));
}

const PENDING = {
  v: 1,
  gameId: 'tetris',
  gameTitle: 'Tetris',
  score: 7,
  endedAt: NOW.toISOString(),
};

describe('ScoreQueueStore', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    sessionStorage.clear();
    idb = new FakeIndexedDb();
    install(idb);
  });

  afterEach(() => {
    // Sin aislamiento entre ficheros: una clave antigua sobrante haría fallar a otros specs.
    sessionStorage.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
    Reflect.deleteProperty(document.defaultView!, 'indexedDB');
  });

  it('añade con versión y fecha, lista, cuenta y borra', async () => {
    const store = setup();
    const item = entry();
    expect(await store.add(item)).toBe(true);
    expect(await store.list()).toEqual([{ v: 1, ...item, endedAt: NOW.toISOString() }]);
    expect(store.count()).toBe(1);
    expect(idb.created).toEqual([{ name: 'score-queue', keyPath: 'clientId' }]);

    await store.remove(item.clientId);
    expect(await store.list()).toEqual([]);
    expect(store.count()).toBe(0);
  });

  it('lista de la más antigua a la más nueva', async () => {
    stored({ score: 2, endedAt: new Date(NOW.getTime() - DAY).toISOString() });
    stored({ score: 1, endedAt: new Date(NOW.getTime() - 2 * DAY).toISOString() });
    expect((await setup().list()).map((e) => e.score)).toEqual([1, 2]);
  });

  it('repetir clientId no duplica', async () => {
    const store = setup();
    const item = entry();
    await store.add(item);
    await store.add(item);
    expect(store.count()).toBe(1);
  });

  it('al añadir la 21.ª borra la más antigua', async () => {
    const store = setup();
    for (let score = 0; score <= 20; score++) {
      vi.setSystemTime(NOW.getTime() + score);
      await store.add(entry({ score }));
    }
    const list = await store.list();
    expect(list).toHaveLength(20);
    expect(list[0].score).toBe(1);
    expect(store.count()).toBe(20);
    expect(idb.rows.size).toBe(20);
  });

  it('la del invitado sustituye a la anterior del invitado y respeta las de usuarios', async () => {
    const store = setup();
    await store.add(entry({ ownerId: null, score: 1 }));
    await store.add(entry({ ownerId: 'u1', score: 2 }));
    await store.add(entry({ ownerId: 'u1', score: 3 }));
    await store.add(entry({ ownerId: null, score: 4 }));
    expect((await store.list()).map((e) => e.score).sort()).toEqual([2, 3, 4]);
  });

  it('a los 7 días justos sigue; pasados, se borra', async () => {
    const limit = stored({ endedAt: new Date(NOW.getTime() - 7 * DAY).toISOString() });
    stored({ endedAt: new Date(NOW.getTime() - 7 * DAY - 1).toISOString() });
    expect((await setup().list()).map((e) => e.clientId)).toEqual([limit.clientId]);
    expect(idb.rows.size).toBe(1);
  });

  const invalid: [string, Record<string, unknown>][] = [
    ['versión distinta', { v: 2 }],
    ['clientId no UUID', { clientId: 'abc' }],
    ['juego inexistente', { gameId: 'nope' }],
    ['id heredado de Object', { gameId: 'toString' }],
    ['sin título', { gameTitle: undefined }],
    ['score negativo', { score: -1 }],
    ['score decimal', { score: 1.5 }],
    ['score no numérico', { score: '10' }],
    ['fecha rota', { endedAt: 'x' }],
    ['dueño vacío', { ownerId: '' }],
    ['dueño no string', { ownerId: 3 }],
  ];
  it.each(invalid)('%s → se descarta y se borra', async (_name, overrides) => {
    stored(overrides);
    const store = setup();
    expect(await store.list()).toEqual([]);
    expect(idb.rows.size).toBe(0);
  });

  it('no encola una entrada inválida', async () => {
    const store = setup();
    expect(await store.add(entry({ score: -1 }))).toBe(false);
    expect(idb.rows.size).toBe(0);
  });

  it('recuenta al enfocar la pestaña', async () => {
    const store = setup();
    await store.list();
    stored();
    document.defaultView!.dispatchEvent(new Event('focus'));
    await vi.waitFor(() => expect(store.count()).toBe(1));
  });

  it('migra av_pending_score una sola vez, como invitado, y borra la clave', async () => {
    legacy(PENDING);
    const store = setup();
    const list = await store.list();
    expect(list).toEqual([{ ...PENDING, clientId: list[0].clientId, ownerId: null }]);
    expect(sessionStorage.getItem(LEGACY_KEY)).toBeNull();
    expect((await store.list()).map((e) => e.clientId)).toEqual([list[0].clientId]);
    expect(store.count()).toBe(1);
  });

  const badLegacy: [string, unknown][] = [
    ['JSON roto', '{no-json'],
    ['no objeto', '42'],
    ['versión distinta', { ...PENDING, v: 2 }],
    ['caducada', { ...PENDING, endedAt: '2026-01-01T00:00:00.000Z' }],
  ];
  it.each(badLegacy)('pendiente antigua %s → no se migra y se borra', async (_name, value) => {
    legacy(value);
    expect(await setup().list()).toEqual([]);
    expect(sessionStorage.getItem(LEGACY_KEY)).toBeNull();
  });

  it('si la migración no puede escribir, conserva la clave y reintenta', async () => {
    legacy(PENDING);
    idb.abortWrites = true;
    const store = setup();
    expect(await store.list()).toEqual([]);
    expect(sessionStorage.getItem(LEGACY_KEY)).not.toBeNull();

    idb.abortWrites = false;
    expect(await store.list()).toHaveLength(1);
    expect(sessionStorage.getItem(LEGACY_KEY)).toBeNull();
  });

  it('transacción abortada (cuota) → add false', async () => {
    const store = setup();
    idb.abortWrites = true;
    expect(await store.add(entry())).toBe(false);
    expect(store.count()).toBe(0);
  });

  it('si no se puede abrir, no lanza y reintenta después', async () => {
    idb.failOpen = true;
    const store = setup();
    expect(await store.add(entry())).toBe(false);
    expect(await store.list()).toEqual([]);
    await expect(store.remove('x')).resolves.toBeUndefined();

    idb.failOpen = false;
    expect(await store.add(entry())).toBe(true);
  });

  const unavailable: [string, unknown][] = [
    ['no existe', undefined],
    [
      'lanza',
      {
        open: () => {
          throw new Error('denied');
        },
      },
    ],
  ];
  it.each(unavailable)('IndexedDB %s → add false', async (_name, value) => {
    install(value);
    const store = setup();
    expect(await store.add(entry())).toBe(false);
    expect(store.count()).toBe(0);
  });

  it('en servidor no hace nada', async () => {
    legacy(PENDING);
    const open = vi.spyOn(idb, 'open');
    const store = setup('server');
    expect(await store.add(entry())).toBe(false);
    expect(await store.list()).toEqual([]);
    await store.remove('x');
    expect(store.count()).toBe(0);
    expect(open).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(LEGACY_KEY)).not.toBeNull();
  });
});
