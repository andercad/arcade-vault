import { DOCUMENT } from '@angular/common';
import { ApplicationRef, PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SwUpdate } from '@angular/service-worker';
import { Observable, of, throwError } from 'rxjs';
import { DataPrefetchService } from './data-prefetch.service';
import { GamesService } from './games.service';
import { NetworkStatusService } from './network-status.service';
import { ScoresService } from './scores.service';

const GAMES = [{ id: 'snake' }, { id: 'tetris' }];

function setup(options: { enabled?: boolean; platform?: string; controlled?: boolean } = {}) {
  const { enabled = true, platform = 'browser', controlled = true } = options;
  const calls: string[] = [];
  const track = <T>(label: string, value: T): Observable<T> =>
    new Observable<T>((subscriber) => {
      calls.push(label);
      subscriber.next(value);
      subscriber.complete();
    });
  const online = signal(true);
  const games = {
    getGames: vi.fn(() => track('games', GAMES)),
    getGame: vi.fn((id: string) => track(`game:${id}`, {})),
    getTopScores: vi.fn((id: string, limit: number) => track(`scores:${id}:${limit}`, [])),
  };
  const scores = {
    getRecent: vi.fn(() => track('recent', [])),
    getTopToday: vi.fn(() => track('top-today', [])),
  };
  const listeners: (() => void)[] = [];
  const sw = {
    controller: controlled ? {} : null,
    addEventListener: vi.fn((_: string, fn: () => void) => listeners.push(fn)),
  };
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: platform },
      { provide: DOCUMENT, useValue: { defaultView: { navigator: { serviceWorker: sw } } } },
      { provide: SwUpdate, useValue: { isEnabled: enabled } },
      { provide: NetworkStatusService, useValue: { online } },
      { provide: GamesService, useValue: games },
      { provide: ScoresService, useValue: scores },
    ],
  });
  return {
    service: TestBed.inject(DataPrefetchService),
    calls,
    online,
    games,
    scores,
    sw,
    listeners,
  };
}

/** Deja correr `afterNextRender`, `whenStable` y la cadena de promesas. */
async function flush() {
  TestBed.tick();
  await TestBed.inject(ApplicationRef).whenStable();
  await new Promise((resolve) => setTimeout(resolve));
}

describe('DataPrefetchService', () => {
  it('warm() pide catálogo, actividad y, por juego, ficha y rankings (10 y 12), en secuencia', async () => {
    const { service, calls } = setup();
    await service.warm();
    expect(calls).toEqual([
      'games',
      'recent',
      'top-today',
      'game:snake',
      'scores:snake:10',
      'scores:snake:12',
      'game:tetris',
      'scores:tetris:10',
      'scores:tetris:12',
    ]);
  });

  it('warm() sin red no pide nada', async () => {
    const { service, calls, online } = setup();
    online.set(false);
    await service.warm();
    expect(calls).toEqual([]);
  });

  it('warm() se detiene si se pierde la red a mitad', async () => {
    const { service, calls, online, scores } = setup();
    scores.getRecent.mockImplementation(() => {
      online.set(false);
      return of([]);
    });
    await service.warm();
    expect(calls).toEqual(['games']);
  });

  it('warm() ignora los errores y sigue con el resto', async () => {
    const { service, calls, scores } = setup();
    scores.getRecent.mockReturnValue(throwError(() => new Error('x')));
    await service.warm();
    expect(calls).toContain('top-today');
    expect(calls).toContain('scores:tetris:12');
  });

  it('warm() si falla el catálogo no pide nada más', async () => {
    const { service, calls, games } = setup();
    games.getGames.mockReturnValue(throwError(() => new Error('x')) as never);
    await service.warm();
    expect(calls).toEqual([]);
  });

  it('start() con el SW controlando la página precalienta una vez', async () => {
    const { service, games } = setup();
    TestBed.runInInjectionContext(() => service.start());
    TestBed.runInInjectionContext(() => service.start());
    await flush();
    expect(games.getGames).toHaveBeenCalledOnce();
  });

  it('start() sin controlador espera a controllerchange', async () => {
    const { service, games, listeners, sw } = setup({ controlled: false });
    TestBed.runInInjectionContext(() => service.start());
    await flush();
    expect(sw.addEventListener).toHaveBeenCalledWith('controllerchange', expect.any(Function), {
      once: true,
    });
    expect(games.getGames).not.toHaveBeenCalled();
    listeners.forEach((fn) => fn());
    await flush();
    expect(games.getGames).toHaveBeenCalledOnce();
  });

  it('start() con el SW desactivado no hace nada', async () => {
    const { service, games } = setup({ enabled: false });
    TestBed.runInInjectionContext(() => service.start());
    await flush();
    expect(games.getGames).not.toHaveBeenCalled();
  });

  it('start() en el servidor no hace nada', async () => {
    const { service, games } = setup({ platform: 'server' });
    TestBed.runInInjectionContext(() => service.start());
    await flush();
    expect(games.getGames).not.toHaveBeenCalled();
  });
});
