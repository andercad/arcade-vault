import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { PendingScoreResult } from '@shared/models/pending-score';
import { PendingScoreService } from '@shared/services/pending-score.service';
import { PendingScoreNoticeComponent } from './pending-score-notice';

describe('PendingScoreNoticeComponent', () => {
  const result = signal<PendingScoreResult | null>(null);
  const retry = vi.fn();
  const dismiss = vi.fn();

  function render(): HTMLElement {
    TestBed.configureTestingModule({
      providers: [{ provide: PendingScoreService, useValue: { result, retry, dismiss } }],
    });
    const fixture = TestBed.createComponent(PendingScoreNoticeComponent);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  const base = { gameId: 'asteroids', gameTitle: 'Asteroids', score: 12340 };
  const points = (12340).toLocaleString('es-ES');
  const button = (el: HTMLElement, text: string) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent?.includes(text));

  beforeEach(() => {
    result.set(null);
    retry.mockReset();
    dismiss.mockReset();
  });

  it('sin resultado no pinta nada', () => {
    const el = render();
    expect(el.querySelector('.pending-notice')).toBeNull();
    expect(el.textContent?.trim()).toBe('');
  });

  it('guardada: role=status con puntos y juego', () => {
    result.set({ ...base, status: 'saved' });
    const el = render();
    const notice = el.querySelector('[role="status"]')!;
    expect(notice.textContent).toContain(`▸ ${points} PTS EN ASTEROIDS GUARDADOS`);
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(button(el, 'REINTENTAR')).toBeUndefined();
  });

  it('error con reintento: role=alert y REINTENTAR llama a retry()', () => {
    result.set({ ...base, status: 'error', retryable: true });
    const el = render();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('NO SE PUDO GUARDAR');
    button(el, 'REINTENTAR')!.click();
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('error sin reintento: no hay botón REINTENTAR', () => {
    result.set({ ...base, status: 'error', retryable: false });
    const el = render();
    expect(el.querySelector('[role="alert"]')).toBeTruthy();
    expect(button(el, 'REINTENTAR')).toBeUndefined();
  });

  it.each([
    ['guardada', { ...base, status: 'saved' } as PendingScoreResult],
    ['error', { ...base, status: 'error', retryable: true } as PendingScoreResult],
  ])('CERRAR (%s) llama a dismiss()', (_name, value) => {
    result.set(value);
    const el = render();
    button(el, 'CERRAR')!.click();
    expect(dismiss).toHaveBeenCalledTimes(1);
  });

  it('los botones son <button type="button"> alcanzables con teclado', () => {
    result.set({ ...base, status: 'error', retryable: true });
    const buttons = [...render().querySelectorAll('button')];
    expect(buttons).toHaveLength(2);
    for (const b of buttons) {
      expect(b.type).toBe('button');
      expect(b.tabIndex).toBe(0);
    }
  });
});
