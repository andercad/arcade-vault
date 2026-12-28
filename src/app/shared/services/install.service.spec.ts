import { DOCUMENT } from '@angular/common';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { InstallState } from '@shared/models';
import { InstallPromptStore } from './install-prompt.store';
import { InstallService } from './install.service';

const NOW = new Date('2026-12-28T12:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;
const DESKTOP = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15';

const FIREFOX_ANDROID = 'Mozilla/5.0 (Android 14; Mobile; rv:143.0) Gecko/143.0 Firefox/143.0';
const FXIOS =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) FxiOS/143.0 Mobile/15E148 Safari/605.1.15';
const firefox = (os: string, version = 143) =>
  `Mozilla/5.0 (${os}; rv:${version}.0) Gecko/20100101 Firefox/${version}.0`;
const WINDOWS = 'Windows NT 10.0; Win64; x64';

interface Options {
  state?: Partial<InstallState>;
  userAgent?: string;
  maxTouchPoints?: number;
  standalone?: boolean;
  minimalUi?: boolean;
  platform?: 'browser' | 'server';
  watch?: boolean;
}

function setup({
  state,
  userAgent = DESKTOP,
  maxTouchPoints = 0,
  standalone = false,
  minimalUi = false,
  platform = 'browser',
  watch = true,
}: Options = {}) {
  const win = Object.assign(new EventTarget(), {
    navigator: { userAgent, maxTouchPoints },
    matchMedia: (query: string) => ({
      matches: query.includes('minimal-ui') ? minimalUi : standalone,
    }),
  });
  const store = {
    read: vi.fn((): InstallState => ({
      v: 1,
      played: true,
      dismissals: 0,
      lastDismissedAt: null,
      ...state,
    })),
    write: vi.fn<(value: InstallState) => void>(),
  };
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: platform },
      { provide: DOCUMENT, useValue: { defaultView: win } },
      { provide: InstallPromptStore, useValue: store },
    ],
  });
  const service = TestBed.inject(InstallService);
  if (watch) service.watch();
  return { service, win, store };
}

function promptEvent(outcome: 'accepted' | 'dismissed' = 'accepted') {
  return Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
    prompt: vi.fn(async () => undefined),
    userChoice: Promise.resolve({ outcome }),
  });
}

const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();

describe('InstallService', () => {
  beforeEach(() => vi.useFakeTimers({ now: NOW }));
  afterEach(() => vi.useRealTimers());

  it('captura beforeinstallprompt con preventDefault y ofrece el diálogo', () => {
    const { service, win } = setup();
    expect(service.mode()).toBeNull();
    expect(service.shouldOffer()).toBe(false);
    const event = promptEvent();
    win.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(service.mode()).toBe('prompt');
    expect(service.shouldOffer()).toBe(true);
  });

  it('sin watch no captura; llamarlo dos veces escucha una sola vez', () => {
    const { service, win } = setup({ watch: false });
    win.dispatchEvent(promptEvent());
    expect(service.mode()).toBeNull();
    const add = vi.spyOn(win, 'addEventListener');
    service.watch();
    service.watch();
    expect(add).toHaveBeenCalledTimes(2);
  });

  it('deja de escuchar al destruirse', () => {
    const { win } = setup();
    const remove = vi.spyOn(win, 'removeEventListener');
    TestBed.resetTestingModule();
    expect(remove).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['sin partida no', { played: false }, false],
    ['a los 29 días no', { dismissals: 1, lastDismissedAt: daysAgo(29) }, false],
    ['a los 30 días sí', { dismissals: 1, lastDismissedAt: daysAgo(30) }, true],
    ['con 2 rechazos antiguos sí', { dismissals: 2, lastDismissedAt: daysAgo(31) }, true],
    ['con 3 rechazos nunca', { dismissals: 3, lastDismissedAt: daysAgo(365) }, false],
    ['con rechazos sin fecha no', { dismissals: 1, lastDismissedAt: null }, false],
  ] as [string, Partial<InstallState>, boolean][])('%s', (_name, state, expected) => {
    const { service, win } = setup({ state });
    win.dispatchEvent(promptEvent());
    expect(service.shouldOffer()).toBe(expected);
  });

  it('markPlayed guarda una sola vez y activa la oferta', () => {
    const { service, win, store } = setup({ state: { played: false } });
    win.dispatchEvent(promptEvent());
    expect(service.shouldOffer()).toBe(false);
    service.markPlayed();
    service.markPlayed();
    expect(service.shouldOffer()).toBe(true);
    expect(store.write).toHaveBeenCalledTimes(1);
    expect(store.write).toHaveBeenCalledWith(expect.objectContaining({ played: true }));
  });

  it('dismiss suma un rechazo con fecha y retira la oferta', () => {
    const { service, win, store } = setup();
    win.dispatchEvent(promptEvent());
    service.dismiss();
    expect(service.shouldOffer()).toBe(false);
    expect(service.mode()).toBe('prompt');
    expect(store.write).toHaveBeenCalledWith({
      v: 1,
      played: true,
      dismissals: 1,
      lastDismissedAt: NOW.toISOString(),
    });
  });

  it('instalada: mode null aunque llegue el evento, también en iOS', () => {
    const { service, win } = setup({ standalone: true, userAgent: IPHONE });
    win.dispatchEvent(promptEvent());
    expect(service.mode()).toBeNull();
    expect(service.shouldOffer()).toBe(false);
  });

  it.each([
    ['iPhone', IPHONE, 5, 'ios'],
    ['iPad identificado como Mac', MAC, 5, 'ios'],
    ['iPad', 'Mozilla/5.0 (iPad; CPU OS 12_0 like Mac OS X)', 5, 'ios'],
    ['Mac', MAC, 0, null],
    ['otro navegador sin evento', DESKTOP, 0, null],
    ['Firefox de iOS', FXIOS, 5, 'ios'],
    ['Firefox Android', FIREFOX_ANDROID, 5, 'firefox-android'],
    ['Firefox 143 Windows', firefox(WINDOWS), 0, 'firefox-windows'],
    ['Firefox 150 Windows', firefox(WINDOWS, 150), 0, 'firefox-windows'],
    ['Firefox 142 Windows', firefox(WINDOWS, 142), 0, null],
    ['Firefox Mac', firefox('Macintosh; Intel Mac OS X 10.15'), 0, null],
    ['Firefox Linux', firefox('X11; Linux x86_64'), 0, null],
  ] as const)('%s → %s', (_name, userAgent, maxTouchPoints, expected) => {
    expect(setup({ userAgent, maxTouchPoints }).service.mode()).toBe(expected);
  });

  it('minimal-ui cuenta como instalada en Firefox', () => {
    const { service } = setup({ userAgent: firefox(WINDOWS), minimalUi: true });
    expect(service.mode()).toBeNull();
  });

  it('minimal-ui no cuenta como instalada fuera de Firefox', () => {
    const { service, win } = setup({ minimalUi: true });
    win.dispatchEvent(promptEvent());
    expect(service.mode()).toBe('prompt');
  });

  it('el evento de instalación tiene prioridad sobre las instrucciones', () => {
    const { service, win } = setup({ userAgent: FIREFOX_ANDROID });
    win.dispatchEvent(promptEvent());
    expect(service.mode()).toBe('prompt');
  });

  it('en el servidor no ofrece nada', () => {
    const { service, win } = setup({ platform: 'server', userAgent: IPHONE });
    win.dispatchEvent(promptEvent());
    expect(service.mode()).toBeNull();
    expect(service.shouldOffer()).toBe(false);
  });

  it.each(['accepted', 'dismissed'] as const)(
    'install devuelve %s, usa el evento una vez y no cuenta rechazo',
    async (outcome) => {
      const { service, win, store } = setup();
      const event = promptEvent(outcome);
      win.dispatchEvent(event);
      await expect(service.install()).resolves.toBe(outcome);
      await expect(service.install()).resolves.toBeNull();
      expect(event.prompt).toHaveBeenCalledTimes(1);
      expect(service.mode()).toBeNull();
      expect(store.write).not.toHaveBeenCalled();
    },
  );

  it('install devuelve null si el diálogo falla', async () => {
    const { service, win } = setup();
    const event = promptEvent();
    event.prompt.mockRejectedValue(new Error('NotAllowedError'));
    win.dispatchEvent(event);
    await expect(service.install()).resolves.toBeNull();
  });

  it('appinstalled retira el aviso y la opción', () => {
    const { service, win } = setup();
    win.dispatchEvent(promptEvent());
    win.dispatchEvent(new Event('appinstalled'));
    expect(service.mode()).toBeNull();
    expect(service.shouldOffer()).toBe(false);
  });
});
