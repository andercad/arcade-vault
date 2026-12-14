import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NetworkStatusService } from '@shared/services/network-status.service';
import { OfflineBanner } from './offline-banner';

function setup(initial: boolean) {
  const online = signal(initial);
  TestBed.configureTestingModule({
    providers: [{ provide: NetworkStatusService, useValue: { online } }],
  });
  const fixture = TestBed.createComponent(OfflineBanner);
  fixture.detectChanges();
  return { fixture, online, el: fixture.nativeElement as HTMLElement };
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
