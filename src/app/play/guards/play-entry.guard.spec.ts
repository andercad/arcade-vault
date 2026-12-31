import { Location } from '@angular/common';
import { provideLocationMocks } from '@angular/common/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withRouterConfig } from '@angular/router';
import { PlayNavigation } from '@play/services';
import { playEntryGuard } from './play-entry.guard';

@Component({ template: '' })
class Page {}

describe('playEntryGuard', () => {
  let router: Router;
  let location: Location;
  let play: PlayNavigation;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(
          [
            { path: 'juegos/:id/jugar', component: Page, canActivate: [playEntryGuard] },
            { path: '**', component: Page },
          ],
          withRouterConfig({ canceledNavigationResolution: 'computed' }),
        ),
        provideLocationMocks(),
      ],
    });
    router = TestBed.inject(Router);
    location = TestBed.inject(Location);
    play = TestBed.inject(PlayNavigation);
    router.setUpLocationChangeListener();
  });

  /** Deja pasar el `setTimeout` del `popstate` y las navegaciones encadenadas. */
  const settle = () => new Promise((r) => setTimeout(r, 20));

  it('desde el detalle (botón JUGAR) entra y recuerda el origen', async () => {
    const entered = vi.spyOn(play, 'enteredFrom');
    await router.navigateByUrl('/juegos/snake');
    await router.navigateByUrl('/juegos/snake/jugar');
    expect(router.url).toBe('/juegos/snake/jugar');
    expect(entered).toHaveBeenCalledWith('/juegos/snake');
  });

  it('URL directa o recarga: va al detalle y no entra después', async () => {
    vi.spyOn(play, 'openedByOwnLink').mockReturnValue(false);
    await router.navigateByUrl('/juegos/snake/jugar');
    await settle();
    expect(router.url).toBe('/juegos/snake');
  });

  it('JUGAR antes de hidratar: pasa por el detalle y entra después', async () => {
    vi.spyOn(play, 'openedByOwnLink').mockReturnValue(true);
    const entered = vi.spyOn(play, 'enteredFrom');
    await router.navigateByUrl('/juegos/snake/jugar');
    await settle();
    expect(router.url).toBe('/juegos/snake/jugar');
    expect(entered).toHaveBeenCalledWith('/juegos/snake');
  });

  it('atrás hacia una partida cerrada: muestra el detalle', async () => {
    await router.navigateByUrl('/juegos/snake');
    await router.navigateByUrl('/juegos/snake/jugar');
    await router.navigateByUrl('/salon-de-la-fama');
    location.back();
    await settle();
    expect(router.url).toBe('/juegos/snake');
    expect(location.path()).toBe('/juegos/snake');
  });
});
