import { Location } from '@angular/common';
import { provideLocationMocks } from '@angular/common/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { GuardsCheckEnd, provideRouter, Router, withRouterConfig } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { PlayNavigation } from '@play/services';
import { type BackBlocker, playExitGuard } from './play-exit.guard';

let playing = true;
const blockBack = vi.fn(() => playing);

@Component({ template: '' })
class Game implements BackBlocker {
  blockBack = blockBack;
}

@Component({ selector: 'app-page-stub', template: '' })
class Page {}

describe('playExitGuard', () => {
  let router: Router;
  let location: Location;
  /** Destinos a los que los guards dejaron navegar. */
  let allowed: string[];

  beforeEach(async () => {
    playing = true;
    blockBack.mockClear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter(
          [
            { path: 'juegos/:id/jugar', component: Game, canDeactivate: [playExitGuard] },
            { path: '**', component: Page },
          ],
          withRouterConfig({ canceledNavigationResolution: 'computed' }),
        ),
        provideLocationMocks(),
      ],
    });
    router = TestBed.inject(Router);
    location = TestBed.inject(Location);
    router.setUpLocationChangeListener();
    await RouterTestingHarness.create();
    await router.navigateByUrl('/juegos');
    await router.navigateByUrl('/juegos/snake');
    await router.navigateByUrl('/juegos/snake/jugar');
    allowed = [];
    router.events.subscribe((e) => {
      if (e instanceof GuardsCheckEnd && e.shouldActivate) allowed.push(e.urlAfterRedirects);
    });
  });

  const settle = () => new Promise((r) => setTimeout(r, 20));
  const back = async () => {
    location.back();
    await settle();
  };

  it('atrás repetido no sale, avisa a la página y conserva el historial', async () => {
    for (let i = 0; i < 3; i++) await back();
    expect(router.url).toBe('/juegos/snake/jugar');
    expect(location.path()).toBe('/juegos/snake/jugar');
    expect(blockBack).toHaveBeenCalledTimes(3);
    // La restauración del historial puede navegar, pero nunca fuera del reproductor.
    expect(allowed.filter((url) => url !== '/juegos/snake/jugar')).toEqual([]);
  });

  it('sin partida (carga, error o 404) el atrás sale', async () => {
    playing = false;
    await back();
    expect(router.url).toBe('/juegos/snake');
  });

  it('los enlaces de la app salen', async () => {
    await router.navigateByUrl('/salon-de-la-fama', { replaceUrl: true });
    expect(router.url).toBe('/salon-de-la-fama');
    expect(blockBack).not.toHaveBeenCalled();
  });

  it('SALIR vuelve al detalle sin duplicarlo y el siguiente atrás no entra al juego', async () => {
    const play = TestBed.inject(PlayNavigation);
    play.enteredFrom('/juegos/snake');
    play.leave('snake');
    await settle();
    expect(router.url).toBe('/juegos/snake');
    expect(blockBack).not.toHaveBeenCalled();
    await back();
    expect(router.url).toBe('/juegos');
  });
});
