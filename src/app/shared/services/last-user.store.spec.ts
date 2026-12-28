import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LastUserStore } from './last-user.store';

const KEY = 'av_last_user';
const USER = { id: 'u1', name: 'ANDER' };

function setup(platform: 'browser' | 'server' = 'browser'): LastUserStore {
  TestBed.configureTestingModule({ providers: [{ provide: PLATFORM_ID, useValue: platform }] });
  return TestBed.inject(LastUserStore);
}

describe('LastUserStore', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('escribe solo v, id y name, y los lee', () => {
    const store = setup();
    const full = { ...USER, avatarUrl: 'x', hasPassword: true };
    store.write(full);
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({ v: 1, ...USER });
    expect(store.read()).toEqual({ v: 1, ...USER });
  });

  it('clear lo borra', () => {
    const store = setup();
    store.write(USER);
    store.clear();
    expect(store.read()).toBeNull();
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  const invalid: [string, string | null][] = [
    ['nada guardado', null],
    ['JSON roto', '{no-json'],
    ['no objeto', '42'],
    ['versión distinta', JSON.stringify({ v: 2, ...USER })],
    ['sin id', JSON.stringify({ v: 1, name: 'ANDER' })],
    ['id vacío', JSON.stringify({ v: 1, id: '', name: 'ANDER' })],
    ['sin nombre', JSON.stringify({ v: 1, id: 'u1' })],
  ];
  it.each(invalid)('%s → null', (_name, raw) => {
    const store = setup();
    if (raw !== null) localStorage.setItem(KEY, raw);
    expect(store.read()).toBeNull();
  });

  it('en servidor no toca localStorage', () => {
    const store = setup('server');
    const set = vi.spyOn(Storage.prototype, 'setItem');
    const get = vi.spyOn(Storage.prototype, 'getItem');
    const remove = vi.spyOn(Storage.prototype, 'removeItem');
    store.write(USER);
    expect(store.read()).toBeNull();
    store.clear();
    expect(set).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it('si localStorage lanza, no propaga la excepción', () => {
    const store = setup();
    const fail = () => {
      throw new Error('denied');
    };
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(fail);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(fail);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(fail);
    expect(() => store.write(USER)).not.toThrow();
    expect(store.read()).toBeNull();
    expect(() => store.clear()).not.toThrow();
  });
});
