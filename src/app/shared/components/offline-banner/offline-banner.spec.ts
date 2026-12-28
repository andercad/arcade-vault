import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NetworkStatusService, ScoreQueueStore } from '@shared/services';
import { OfflineBanner } from './offline-banner';

function setup(initial: boolean) {
  const online = signal(initial);
  const count = signal(0);
  TestBed.configureTestingModule({
    providers: [
      { provide: NetworkStatusService, useValue: { online } },
      { provide: ScoreQueueStore, useValue: { count } },
    ],
  });
  const fixture = TestBed.createComponent(OfflineBanner);
  fixture.detectChanges();
  return { fixture, online, count, el: fixture.nativeElement as HTMLElement };
}

describe('OfflineBanner', () => {
  it('online: región de estado vacía, sin texto', () => {
    const { el } = setup(true);
    expect(el.getAttribute('role')).toBe('status');
    expect(el.textContent?.trim()).toBe('');
  });

  it('offline: muestra SIN CONEXIÓN dentro de la región role="status"', () => {
    const { el } = setup(false);
    expect(el.getAttribute('role')).toBe('status');
    expect(el.textContent).toContain('SIN CONEXIÓN');
  });

  it('sin cola: texto de datos guardados, sin contador', () => {
    const { el } = setup(false);
    expect(el.textContent).toContain('SE MUESTRAN LOS ÚLTIMOS DATOS GUARDADOS');
    expect(el.textContent).not.toContain('PENDIENTE');
  });

  it('con cola: contador en singular y plural dentro del mismo role="status"', () => {
    const { fixture, count, el } = setup(false);
    count.set(1);
    fixture.detectChanges();
    expect(el.textContent?.trim()).toBe('SIN CONEXIÓN · 1 PUNTUACIÓN PENDIENTE');
    count.set(3);
    fixture.detectChanges();
    expect(el.textContent?.trim()).toBe('SIN CONEXIÓN · 3 PUNTUACIONES PENDIENTES');
    expect(el.querySelectorAll('[role="status"]').length).toBe(0);
  });

  it('online con cola: no muestra nada', () => {
    const { fixture, count, el } = setup(true);
    count.set(2);
    fixture.detectChanges();
    expect(el.textContent?.trim()).toBe('');
  });

  it('reacciona al cambio de red', () => {
    const { fixture, online, el } = setup(true);
    online.set(false);
    fixture.detectChanges();
    expect(el.textContent).toContain('SIN CONEXIÓN');
    online.set(true);
    fixture.detectChanges();
    expect(el.textContent?.trim()).toBe('');
  });
});
