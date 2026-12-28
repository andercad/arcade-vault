import { TestBed } from '@angular/core/testing';
import type { ControlsHelp } from '@/lib/game-engine';
import { ControlsHelpComponent } from './controls-help';

const HELP: ControlsHelp = {
  keyboard: [
    { input: '← →', action: 'Girar' },
    { input: 'P / Esc', action: 'Pausa' },
  ],
  touch: [{ input: 'Arrastra', action: 'Mover la pala' }],
};

/** jsdom puede no implementar `<dialog>` modal: se simula `open` y el evento `close`. */
function polyfillDialog(): void {
  const proto = HTMLDialogElement.prototype;
  proto.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  proto.close = function (this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
}

describe('ControlsHelpComponent', () => {
  beforeEach(polyfillDialog);

  function setup(coarse = false) {
    const fixture = TestBed.createComponent(ControlsHelpComponent);
    fixture.componentRef.setInput('help', HELP);
    fixture.componentRef.setInput('coarse', coarse);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const dialog = el.querySelector('dialog')!;
    const closed = vi.fn();
    fixture.componentInstance.closed.subscribe(closed);
    return { fixture, el, dialog, closed };
  }

  it('pinta título, listas Teclado y Táctil con <kbd> y acciones', () => {
    const { el, dialog } = setup();
    expect(dialog.getAttribute('aria-labelledby')).toBe('controls-help-title');
    expect(el.querySelector('#controls-help-title')?.textContent).toBe('CONTROLES');
    expect([...el.querySelectorAll('h3')].map((h) => h.textContent)).toEqual(['Teclado', 'Táctil']);
    const kbds = [...el.querySelectorAll('kbd')].map((k) => k.textContent);
    expect(kbds).toEqual(['← →', 'P / Esc', 'Arrastra']);
    expect(el.querySelectorAll('li')[2].textContent).toContain('Mover la pala');
  });

  it('con puntero táctil la lista Táctil va primero', () => {
    const { el } = setup(true);
    expect([...el.querySelectorAll('h3')].map((h) => h.textContent)).toEqual(['Táctil', 'Teclado']);
  });

  it('show() abre el diálogo y no lo reabre si ya está abierto', () => {
    const { fixture, dialog } = setup();
    const spy = vi.spyOn(dialog, 'showModal');
    fixture.componentInstance.show();
    fixture.componentInstance.show();
    expect(dialog.open).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('ENTENDIDO es un submit de form method=dialog con foco inicial', () => {
    const { el } = setup();
    const btn = el.querySelector<HTMLButtonElement>('form[method="dialog"] button')!;
    expect(btn.type).toBe('submit');
    expect(btn.textContent?.trim()).toBe('ENTENDIDO');
    expect(btn.hasAttribute('autofocus')).toBe(true);
  });

  it('al cerrarse (close) emite closed una vez', () => {
    const { fixture, closed } = setup();
    fixture.componentInstance.show();
    fixture.componentInstance.close();
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('close() con el diálogo cerrado no emite', () => {
    const { fixture, closed } = setup();
    fixture.componentInstance.close();
    expect(closed).not.toHaveBeenCalled();
  });

  describe('al entrar a pantalla completa', () => {
    afterEach(() => {
      delete (document as { fullscreenElement?: Element | null }).fullscreenElement;
    });

    function enterFullscreen(element: Element | null): void {
      Object.defineProperty(document, 'fullscreenElement', {
        configurable: true,
        get: () => element,
      });
      document.dispatchEvent(new Event('fullscreenchange'));
    }

    it('reabre el diálogo abierto sin emitir closed', async () => {
      const { fixture, dialog, closed } = setup();
      // Como en el navegador: el evento `close` llega diferido.
      dialog.close = () => {
        dialog.removeAttribute('open');
        queueMicrotask(() => dialog.dispatchEvent(new Event('close')));
      };
      fixture.componentInstance.show();
      const spy = vi.spyOn(dialog, 'showModal');
      enterFullscreen(document.body);
      await Promise.resolve();
      expect(spy).toHaveBeenCalledTimes(1);
      expect(dialog.open).toBe(true);
      expect(closed).not.toHaveBeenCalled();
    });

    it('con el diálogo cerrado no lo abre', () => {
      const { dialog } = setup();
      enterFullscreen(document.body);
      expect(dialog.open).toBe(false);
    });

    it('al salir de pantalla completa no lo reabre', () => {
      const { fixture, dialog } = setup();
      fixture.componentInstance.show();
      const spy = vi.spyOn(dialog, 'showModal');
      enterFullscreen(null);
      expect(spy).not.toHaveBeenCalled();
    });
  });

  it('Esc dentro del diálogo no llega a window', () => {
    const { fixture, dialog } = setup();
    fixture.componentInstance.show();
    const onWindow = vi.fn();
    window.addEventListener('keydown', onWindow);
    dialog.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true }),
    );
    window.removeEventListener('keydown', onWindow);
    expect(onWindow).not.toHaveBeenCalled();
  });
});
