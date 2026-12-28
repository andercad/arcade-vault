import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import type { InstallMode, ScoreSyncResult } from '@shared/models';
import {
  AppUpdateService,
  InstallService,
  NetworkStatusService,
  ScoreSyncService,
} from '@shared/services';
import { InstallNotice } from './install-notice';

@Component({ template: '' })
class Blank {}

function setup(
  initialMode: InstallMode = 'prompt',
  outcome: 'accepted' | 'dismissed' = 'accepted',
) {
  const shouldOffer = signal(true);
  const mode = signal(initialMode);
  const online = signal(true);
  const updateReady = signal(false);
  const result = signal<ScoreSyncResult | null>(null);
  const install = vi.fn().mockResolvedValue(outcome);
  const dismiss = vi.fn(() => shouldOffer.set(false));
  TestBed.configureTestingModule({
    providers: [
      { provide: InstallService, useValue: { shouldOffer, mode, install, dismiss } },
      { provide: NetworkStatusService, useValue: { online } },
      { provide: AppUpdateService, useValue: { updateReady } },
      { provide: ScoreSyncService, useValue: { result } },
      provideRouter([{ path: '**', component: Blank }]),
    ],
  });
  const fixture = TestBed.createComponent(InstallNotice);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const button = (text: string) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);
  const text = () => el.textContent?.trim();
  return {
    fixture,
    el,
    button,
    text,
    shouldOffer,
    online,
    updateReady,
    result,
    install,
    dismiss,
    router: TestBed.inject(Router),
  };
}

describe('InstallNotice', () => {
  it('sin oferta solo está la región de estado vacía', () => {
    const { el, shouldOffer, fixture, text } = setup();
    shouldOffer.set(false);
    fixture.detectChanges();
    expect(el.getAttribute('role')).toBe('status');
    expect(text()).toBe('');
  });

  it('prompt: texto y botones nativos INSTALAR y AHORA NO, sin robar el foco', () => {
    const { el, button, text } = setup('prompt');
    expect(text()).toContain('INSTALA ARCADE VAULT · JUEGA A PANTALLA COMPLETA Y SIN CONEXIÓN');
    expect(button('INSTALAR')?.type).toBe('button');
    expect(button('AHORA NO')?.type).toBe('button');
    expect(el.contains(document.activeElement)).toBe(false);
  });

  it.each([
    ['ios', 'PULSA COMPARTIR Y LUEGO «AÑADIR A PANTALLA DE INICIO»'],
    ['firefox-android', 'ABRE EL MENÚ ⋮ Y PULSA «AÑADIR A PANTALLA DE INICIO»'],
    [
      'firefox-windows',
      'PULSA EL ICONO DE APP WEB EN LA BARRA DE DIRECCIONES Y «AÑADIR A LA BARRA DE TAREAS»',
    ],
  ] as const)('%s: instrucciones y AHORA NO, sin INSTALAR', (mode, steps) => {
    const { button, text } = setup(mode);
    expect(text()).toContain(steps);
    expect(button('INSTALAR')).toBeUndefined();
    expect(button('AHORA NO')).toBeDefined();
  });

  it('AHORA NO cuenta un rechazo y retira el aviso', () => {
    const { button, dismiss, install, fixture, text } = setup();
    button('AHORA NO')!.click();
    fixture.detectChanges();
    expect(dismiss).toHaveBeenCalledOnce();
    expect(install).not.toHaveBeenCalled();
    expect(text()).toBe('');
  });

  it.each([
    ['accepted', 0],
    ['dismissed', 1],
  ] as const)('INSTALAR con %s llama %i veces a dismiss()', async (outcome, times) => {
    const { button, install, dismiss, fixture } = setup('prompt', outcome);
    button('INSTALAR')!.click();
    await fixture.whenStable();
    expect(install).toHaveBeenCalledOnce();
    expect(dismiss).toHaveBeenCalledTimes(times);
  });

  it('oculto en el reproductor; aparece al salir', async () => {
    const { router, fixture, text } = setup();
    await router.navigateByUrl('/juegos/snake/jugar');
    fixture.detectChanges();
    expect(text()).toBe('');
    await router.navigateByUrl('/juegos/snake');
    fixture.detectChanges();
    expect(text()).toContain('INSTALA ARCADE VAULT');
  });

  it.each([
    ['sin conexión', (s: ReturnType<typeof setup>) => s.online.set(false)],
    ['aviso de versión nueva', (s: ReturnType<typeof setup>) => s.updateReady.set(true)],
    [
      'aviso de puntuaciones',
      (s: ReturnType<typeof setup>) => s.result.set({ saved: [], failed: [], retryable: false }),
    ],
  ])('espera si hay %s', (_name, show) => {
    const s = setup();
    show(s);
    s.fixture.detectChanges();
    expect(s.text()).toBe('');
  });
});
