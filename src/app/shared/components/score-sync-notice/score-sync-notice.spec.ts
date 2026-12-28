import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NavigationEnd, Router } from '@angular/router';
import { Subject } from 'rxjs';
import type { QueuedScore, ScoreSyncResult } from '@shared/models';
import { ScoreSyncService } from '@shared/services';
import { ScoreSyncNotice } from './score-sync-notice';

describe('ScoreSyncNotice', () => {
  const result = signal<ScoreSyncResult | null>(null);
  const retry = vi.fn();
  const dismiss = vi.fn();
  let events: Subject<unknown>;

  function render(url = '/') {
    events = new Subject();
    TestBed.configureTestingModule({
      providers: [
        { provide: ScoreSyncService, useValue: { result, retry, dismiss } },
        { provide: Router, useValue: { url, events } },
      ],
    });
    const fixture = TestBed.createComponent(ScoreSyncNotice);
    fixture.detectChanges();
    const navigate = (to: string) => {
      events.next(new NavigationEnd(1, to, to));
      fixture.detectChanges();
    };
    return { el: fixture.nativeElement as HTMLElement, navigate };
  }

  const entry = { gameId: 'asteroids', gameTitle: 'Asteroids', score: 12340 } as QueuedScore;
  const points = (12340).toLocaleString('es-ES');
  const ok = (n: number): ScoreSyncResult => ({
    saved: Array.from({ length: n }, (_, i) => ({ ...entry, clientId: `id-${i}` })),
    failed: [],
    retryable: false,
  });
  const ko = (n: number, retryable = true): ScoreSyncResult => ({
    saved: [],
    failed: Array<QueuedScore>(n).fill(entry),
    retryable,
  });
  const button = (el: HTMLElement, text: string) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent?.includes(text));
  const status = (el: HTMLElement) => el.querySelector('[role="status"]')!.textContent?.trim();
  const alert = (el: HTMLElement) => el.querySelector('[role="alert"]')?.textContent?.trim();

  beforeEach(() => {
    result.set(null);
    retry.mockReset();
    dismiss.mockReset();
  });

  it('sin resultado: región de estado vacía y sin botones', () => {
    const { el } = render();
    expect(status(el)).toBe('');
    expect(el.textContent?.trim()).toBe('');
    expect(el.querySelector('button')).toBeNull();
  });

  it('una guardada: puntos y juego en role=status', () => {
    result.set(ok(1));
    const { el } = render();
    expect(status(el)).toBe(`▸ ${points} PTS EN ASTEROIDS GUARDADOS`);
    expect(alert(el)).toBeUndefined();
    expect(button(el, 'REINTENTAR')).toBeUndefined();
  });

  it('varias guardadas: recuento', () => {
    result.set(ok(2));
    expect(status(render().el)).toBe('▸ 2 PUNTUACIONES GUARDADAS');
  });

  it('una guardada: sin desplegable', () => {
    result.set(ok(1));
    expect(render().el.querySelector('details')).toBeNull();
  });

  it('varias guardadas: desplegable cerrado con una línea por puntuación, en orden de envío', () => {
    result.set({
      saved: [
        { ...entry, clientId: 'a' },
        { ...entry, clientId: 'b', gameTitle: 'Snake', score: 90 },
      ],
      failed: [],
      retryable: false,
    });
    const { el } = render();
    const details = el.querySelector('details')!;
    expect(details.open).toBe(false);
    expect(details.querySelector('summary')!.textContent?.trim()).toBe('VER DETALLE');
    expect([...details.querySelectorAll('li')].map((li) => li.textContent?.trim())).toEqual([
      `${points} PTS EN ASTEROIDS`,
      '90 PTS EN SNAKE',
    ]);
  });

  it('el detalle queda fuera de role=status y la lista es enfocable y con nombre', () => {
    result.set(ok(20));
    const { el } = render();
    expect(el.querySelector('[role="status"] details')).toBeNull();
    expect(status(el)).toBe('▸ 20 PUNTUACIONES GUARDADAS');
    const list = el.querySelector('ul')!;
    expect(list.tabIndex).toBe(0);
    expect(list.getAttribute('aria-label')).toBe('Puntuaciones guardadas');
    expect(list.querySelectorAll('li')).toHaveLength(20);
  });

  it('solo errores: sin desplegable', () => {
    result.set(ko(3));
    expect(render().el.querySelector('details')).toBeNull();
  });

  it('error con reintento: role=alert y REINTENTAR llama a retry()', () => {
    result.set(ko(1));
    const { el } = render();
    expect(alert(el)).toBe(`NO SE PUDO GUARDAR TU PUNTUACIÓN: ${points} PTS EN ASTEROIDS`);
    button(el, 'REINTENTAR')!.click();
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('varios errores sin reintento', () => {
    result.set(ko(3, false));
    const { el } = render();
    expect(alert(el)).toBe('NO SE PUDIERON GUARDAR 3 PUNTUACIONES');
    expect(button(el, 'REINTENTAR')).toBeUndefined();
  });

  it('CERRAR llama a dismiss() y los botones son nativos y tabulables', () => {
    result.set(ko(1));
    const { el } = render();
    for (const b of el.querySelectorAll('button')) {
      expect(b.type).toBe('button');
      expect(b.tabIndex).toBe(0);
    }
    button(el, 'CERRAR')!.click();
    expect(dismiss).toHaveBeenCalledTimes(1);
  });

  it('no roba el foco', () => {
    result.set(ko(1));
    const { el } = render();
    expect(el.contains(document.activeElement)).toBe(false);
  });

  it('oculto en el reproductor; aparece al salir', () => {
    result.set(ok(1));
    const { el, navigate } = render('/juegos/snake/jugar');
    expect(el.textContent?.trim()).toBe('');
    navigate('/juegos/snake');
    expect(status(el)).toContain('GUARDADOS');
  });
});
