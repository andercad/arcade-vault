import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { GamesService, ScoresService } from '@shared/services';
import HomePageComponent from './home-page';

describe('HomePageComponent', () => {
  async function render(cuenta?: string): Promise<HTMLElement> {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: GamesService, useValue: { getGames: () => of([]) } },
        {
          provide: ScoresService,
          useValue: { getRecent: () => of([]), getTopToday: () => of([]) },
        },
      ],
    });
    const fixture = TestBed.createComponent(HomePageComponent);
    if (cuenta) fixture.componentRef.setInput('cuenta', cuenta);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('pinta el hero con el único h1 y los botones hacia biblioteca y login', async () => {
    const el = await render();
    expect(el.querySelectorAll('h1').length).toBe(1);
    expect(el.querySelector('.home-title')?.textContent).toContain('DE VUELTA');
    expect(el.querySelector('a.btn.pulse')?.getAttribute('href')).toBe('/juegos');
    expect(el.querySelector('a.magenta')?.getAttribute('href')).toBe('/login');
  });

  it('los elementos decorativos (siluetas y flecha de scroll) están ocultos', async () => {
    const el = await render();
    expect(el.querySelector('.home-silos')?.getAttribute('aria-hidden')).toBe('true');
    expect(el.querySelector('.hero-scroll')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('monta todas las secciones en orden', async () => {
    const el = await render();
    const tags = Array.from(el.querySelector('.home')!.children).map((c) =>
      c.tagName.toLowerCase(),
    );
    expect(tags).toEqual([
      'app-account-deleted-notice',
      'section',
      'app-features-section',
      'app-games-section',
      'app-stats-section',
      'app-activity-section',
      'app-pricing-section',
      'app-final-cta-section',
    ]);
  });

  it('sin ?cuenta=eliminada no muestra el aviso de cuenta borrada', async () => {
    const el = await render();
    expect(el.querySelector('app-account-deleted-notice [role="status"]')).toBeNull();
  });

  it('con ?cuenta=eliminada muestra el aviso', async () => {
    const el = await render('eliminada');
    expect(el.querySelector('app-account-deleted-notice [role="status"]')?.textContent).toContain(
      'Cuenta eliminada',
    );
  });
});
