import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { AppUpdateService } from '@shared/services/app-update.service';
import { UpdateNotice } from './update-notice';

@Component({ template: '' })
class Blank {}

function setup(ready: boolean) {
  const updateReady = signal(ready);
  const reload = vi.fn().mockResolvedValue(undefined);
  TestBed.configureTestingModule({
    providers: [
      { provide: AppUpdateService, useValue: { updateReady, reload } },
      provideRouter([
        { path: 'juegos/:id/jugar', component: Blank },
        { path: '**', component: Blank },
      ]),
    ],
  });
  const fixture = TestBed.createComponent(UpdateNotice);
  fixture.detectChanges();
  return {
    fixture,
    updateReady,
    reload,
    router: TestBed.inject(Router),
    el: fixture.nativeElement as HTMLElement,
  };
}

describe('UpdateNotice', () => {
  it('sin versión nueva solo está la región de estado vacía', () => {
    const { el } = setup(false);
    expect(el.getAttribute('role')).toBe('status');
    expect(el.textContent?.trim()).toBe('');
  });

  it('con versión nueva muestra el aviso y un botón RECARGAR que llama a reload()', () => {
    const { el, reload } = setup(true);
    expect(el.textContent).toContain('NUEVA VERSIÓN DISPONIBLE');
    const button = el.querySelector('button') as HTMLButtonElement;
    expect(button.type).toBe('button');
    expect(button.textContent?.trim()).toBe('RECARGAR');
    button.click();
    expect(reload).toHaveBeenCalledOnce();
  });

  it('no roba el foco al aparecer', () => {
    const { fixture, updateReady } = setup(false);
    updateReady.set(true);
    fixture.detectChanges();
    expect(document.activeElement).not.toBe(fixture.nativeElement.querySelector('button'));
  });

  it('se oculta en /juegos/:id/jugar y reaparece al salir', async () => {
    const { fixture, router, el } = setup(true);
    await router.navigateByUrl('/juegos/snake/jugar');
    fixture.detectChanges();
    expect(el.textContent?.trim()).toBe('');
    await router.navigateByUrl('/juegos/snake');
    fixture.detectChanges();
    expect(el.textContent).toContain('NUEVA VERSIÓN DISPONIBLE');
  });

  it('también se oculta en el reproductor con query', async () => {
    const { fixture, router, el } = setup(true);
    await router.navigateByUrl('/juegos/tetris/jugar?x=1');
    fixture.detectChanges();
    expect(el.textContent?.trim()).toBe('');
  });
});
