import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PendingScoreStore } from './pending-score.store';

const KEY = 'av_pending_score';
const ENTRY = { gameId: 'snake', gameTitle: 'Snake', score: 120 };

function setup(platform: 'browser' | 'server' = 'browser'): PendingScoreStore {
  TestBed.configureTestingModule({ providers: [{ provide: PLATFORM_ID, useValue: platform }] });
  return TestBed.inject(PendingScoreStore);
}

describe('PendingScoreStore', () => {
  beforeEach(() => sessionStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('guarda y lee la pendiente con versión y fecha', () => {
    const store = setup();
    store.save(ENTRY);
    const read = store.read();
    expect(read).toMatchObject({ v: 1, ...ENTRY });
    expect(Number.isNaN(Date.parse(read!.endedAt))).toBe(false);
  });

  it('una nueva sustituye a la anterior', () => {
    const store = setup();
    store.save(ENTRY);
    store.save({ gameId: 'tetris', gameTitle: 'Tetris', score: 5 });
    expect(store.read()).toMatchObject({ gameId: 'tetris', score: 5 });
  });

  it('clear borra la pendiente', () => {
    const store = setup();
    store.save(ENTRY);
    store.clear();
    expect(store.read()).toBeNull();
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it('sin nada guardado devuelve null', () => {
    expect(setup().read()).toBeNull();
  });

  const invalid: [string, unknown | string][] = [
    ['JSON roto', '{no-json'],
    ['no objeto', '42'],
    ['versión distinta', { v: 2, ...ENTRY, endedAt: 'x' }],
    ['juego inexistente', { v: 1, ...ENTRY, gameId: 'nope', endedAt: 'x' }],
    ['id heredado de Object', { v: 1, ...ENTRY, gameId: 'toString', endedAt: 'x' }],
    ['score negativo', { v: 1, ...ENTRY, score: -1, endedAt: 'x' }],
    ['score decimal', { v: 1, ...ENTRY, score: 1.5, endedAt: 'x' }],
    ['score no numérico', { v: 1, ...ENTRY, score: '10', endedAt: 'x' }],
    ['sin título', { v: 1, gameId: 'snake', score: 1, endedAt: 'x' }],
  ];
  it.each(invalid)('%s → null y clave borrada', (_name, value) => {
    const store = setup();
    sessionStorage.setItem(KEY, typeof value === 'string' ? value : JSON.stringify(value));
    expect(store.read()).toBeNull();
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it('en servidor no toca sessionStorage', () => {
    const store = setup('server');
    const set = vi.spyOn(Storage.prototype, 'setItem');
    const get = vi.spyOn(Storage.prototype, 'getItem');
    store.save(ENTRY);
    expect(store.read()).toBeNull();
    store.clear();
    expect(set).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
  });

  it('si sessionStorage lanza, no propaga la excepción', () => {
    const store = setup();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(() => store.save(ENTRY)).not.toThrow();
    expect(store.read()).toBeNull();
    expect(() => store.clear()).not.toThrow();
  });
});
