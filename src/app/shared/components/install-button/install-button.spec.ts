import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { InstallMode } from '@shared/models';
import { InstallService } from '@shared/services';
import { InstallButton } from './install-button';

function setup(initial: InstallMode) {
  const mode = signal(initial);
  const install = vi.fn().mockResolvedValue('dismissed');
  const dismiss = vi.fn();
  TestBed.configureTestingModule({
    providers: [{ provide: InstallService, useValue: { mode, install, dismiss } }],
  });
  const fixture = TestBed.createComponent(InstallButton);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const button = () => el.querySelector('button');
  const help = () => el.querySelector<HTMLElement>('.help');
  const click = () => {
    button()!.click();
    fixture.detectChanges();
  };
  return { fixture, el, mode, install, dismiss, button, help, click };
}

describe('InstallButton', () => {
  it('sin mode no pinta nada', () => {
    const { el } = setup(null);
    expect(el.children).toHaveLength(0);
    expect(el.textContent).toBe('');
  });

  it('prompt: llama a install y cancelar no cuenta rechazo', async () => {
    const { fixture, button, help, click, install, dismiss } = setup('prompt');
    expect(button()!.type).toBe('button');
    expect(button()!.textContent?.trim()).toBe('Instalar app');
    expect(button()!.hasAttribute('aria-expanded')).toBe(false);
    expect(help()).toBeNull();
    click();
    await fixture.whenStable();
    expect(install).toHaveBeenCalledOnce();
    expect(dismiss).not.toHaveBeenCalled();
  });

  it.each([
    ['ios', 'AÑADIR A PANTALLA DE INICIO'],
    ['firefox-android', 'ABRE EL MENÚ ⋮'],
    ['firefox-windows', 'AÑADIR A LA BARRA DE TAREAS'],
  ] as const)('%s: despliega y pliega las instrucciones sin llamar a install', (mode, steps) => {
    const { button, help, click, install } = setup(mode);
    expect(button()!.getAttribute('aria-expanded')).toBe('false');
    expect(button()!.getAttribute('aria-controls')).toBe(help()!.id);
    expect(help()!.hidden).toBe(true);
    click();
    expect(button()!.getAttribute('aria-expanded')).toBe('true');
    expect(help()!.hidden).toBe(false);
    expect(help()!.textContent).toContain(steps);
    click();
    expect(button()!.getAttribute('aria-expanded')).toBe('false');
    expect(help()!.hidden).toBe(true);
    expect(install).not.toHaveBeenCalled();
  });

  it('cada instancia usa un id propio', () => {
    const { help } = setup('ios');
    const other = TestBed.createComponent(InstallButton);
    other.detectChanges();
    expect((other.nativeElement as HTMLElement).querySelector('.help')!.id).not.toBe(help()!.id);
  });

  it('desaparece cuando deja de poder instalarse', () => {
    const { fixture, mode, button } = setup('prompt');
    mode.set(null);
    fixture.detectChanges();
    expect(button()).toBeNull();
  });
});
