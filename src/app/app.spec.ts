import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { App } from './app';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter([]), provideServiceWorker('ngsw-worker.js', { enabled: false })],
    }).compileComponents();
  });

  it('crea la app', () => {
    expect(TestBed.createComponent(App).componentInstance).toBeTruthy();
  });

  it('pinta fondo, nav, main y footer', () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.av-bg')).toBeTruthy();
    expect(el.querySelector('.av-noise')).toBeTruthy();
    expect(el.querySelector('app-nav nav.av-nav .logo-text')?.textContent).toContain('VAULT');
    expect(el.querySelector('app-offline-banner[role="status"]')).toBeTruthy();
    expect(el.querySelector('app-update-notice[role="status"]')).toBeTruthy();
    expect(el.querySelector('app-score-sync-notice')).toBeTruthy();
    expect(el.querySelector('app-install-notice[role="status"]')).toBeTruthy();
    expect(el.querySelector('footer app-install-button')).toBeTruthy();
    expect(el.querySelector('main.av-main')).toBeTruthy();
    expect(el.querySelector('footer')?.textContent).toContain('ARCADE VAULT');
  });
});
