import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { InstallState } from '@shared/models';
import { InstallPromptStore } from './install-prompt.store';

const KEY = 'av_install_prompt';
const INITIAL: InstallState = { v: 1, played: false, dismissals: 0, lastDismissedAt: null };
const SAVED: InstallState = {
  v: 1,
  played: true,
  dismissals: 2,
  lastDismissedAt: '2026-12-01T10:00:00.000Z',
};

function setup(platform: 'browser' | 'server' = 'browser'): InstallPromptStore {
  TestBed.configureTestingModule({ providers: [{ provide: PLATFORM_ID, useValue: platform }] });
  return TestBed.inject(InstallPromptStore);
}

describe('InstallPromptStore', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('escribe y lee', () => {
    const store = setup();
    store.write(SAVED);
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual(SAVED);
    expect(store.read()).toEqual(SAVED);
  });

  const invalid: [string, string | null][] = [
    ['nada guardado', null],
    ['JSON roto', '{no-json'],
    ['no objeto', '42'],
    ['versión distinta', JSON.stringify({ ...SAVED, v: 2 })],
    ['played no booleano', JSON.stringify({ ...SAVED, played: 'sí' })],
    ['dismissals no numérico', JSON.stringify({ ...SAVED, dismissals: '2' })],
    ['dismissals negativo', JSON.stringify({ ...SAVED, dismissals: -1 })],
    ['dismissals decimal', JSON.stringify({ ...SAVED, dismissals: 1.5 })],
    ['fecha ilegible', JSON.stringify({ ...SAVED, lastDismissedAt: 'ayer' })],
    ['fecha no texto', JSON.stringify({ ...SAVED, lastDismissedAt: 5 })],
  ];
  it.each(invalid)('%s → estado inicial', (_name, raw) => {
    const store = setup();
    if (raw !== null) localStorage.setItem(KEY, raw);
    expect(store.read()).toEqual(INITIAL);
  });

  it('en servidor no toca localStorage', () => {
    const store = setup('server');
    const set = vi.spyOn(Storage.prototype, 'setItem');
    const get = vi.spyOn(Storage.prototype, 'getItem');
    store.write(SAVED);
    expect(store.read()).toEqual(INITIAL);
    expect(set).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
  });

  it('si localStorage lanza, no propaga la excepción', () => {
    const store = setup();
    const fail = () => {
      throw new Error('denied');
    };
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(fail);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(fail);
    expect(() => store.write(SAVED)).not.toThrow();
    expect(store.read()).toEqual(INITIAL);
  });
});
