import { DOCUMENT, Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { NavigationCancel, NavigationEnd, Router } from '@angular/router';
import { Subject } from 'rxjs';
import { PlayNavigation } from './play-navigation';

describe('PlayNavigation', () => {
  const events = new Subject<unknown>();
  const router = {
    events,
    navigate: vi.fn(async () => true),
    navigateByUrl: vi.fn(async () => true),
  };
  const location = { back: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  function setup(doc?: object) {
    TestBed.configureTestingModule({
      providers: [
        { provide: Router, useValue: router },
        { provide: Location, useValue: location },
        ...(doc ? [{ provide: DOCUMENT, useValue: doc }] : []),
      ],
    });
    return TestBed.inject(PlayNavigation);
  }

  it('entrada desde el detalle: SALIR vuelve atrás, una sola vez', () => {
    const play = setup();
    play.enteredFrom('/juegos/snake');
    play.leave('snake');
    play.leave('snake');
    expect(location.back).toHaveBeenCalledTimes(1);
    expect(router.navigate).not.toHaveBeenCalled();
    expect(play.leaving).toBe(true);
  });

  it.each([new NavigationEnd(1, '/', '/'), new NavigationCancel(1, '/', '')])(
    'el permiso caduca al acabar la navegación',
    (event) => {
      const play = setup();
      play.enteredFrom('/juegos/snake');
      play.leave('snake');
      events.next(event);
      expect(play.leaving).toBe(false);
    },
  );

  it.each([null, '/salon-de-la-fama', '/juegos/tetris'])(
    'entrada desde %s: va al detalle reemplazando el reproductor',
    (from) => {
      const play = setup();
      play.enteredFrom(from);
      play.leave('snake');
      expect(location.back).not.toHaveBeenCalled();
      expect(router.navigate).toHaveBeenCalledWith(['/juegos', 'snake'], { replaceUrl: true });
      expect(play.leaving).toBe(false);
    },
  );

  const doc = (type: string | undefined, referrer: string) => ({
    referrer,
    defaultView: {
      location: { origin: 'https://av.test' },
      performance: { getEntriesByType: () => (type ? [{ type }] : []) },
    },
    querySelectorAll: () => [],
  });

  it.each([
    ['navigate', 'https://av.test/juegos/snake', true],
    ['navigate', '', false],
    ['navigate', 'https://av.test.evil.example/', false],
    ['reload', 'https://av.test/juegos/snake', false],
    ['back_forward', 'https://av.test/juegos/snake', false],
    [undefined, 'https://av.test/juegos/snake', false],
  ])('carga %s con referrer "%s" → enlace propio: %s', (type, referrer, expected) => {
    expect(setup(doc(type, referrer)).openedByOwnLink()).toBe(expected);
  });

  it('entra tras la redirección, una sola vez', () => {
    setup().enterAfterRedirect('/juegos/snake/jugar');
    expect(router.navigateByUrl).not.toHaveBeenCalled();
    events.next(new NavigationEnd(2, '/juegos/snake', '/juegos/snake'));
    events.next(new NavigationEnd(3, '/', '/'));
    expect(router.navigateByUrl).toHaveBeenCalledExactlyOnceWith('/juegos/snake/jugar');
  });
});
