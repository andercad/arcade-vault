import { DOCUMENT } from '@angular/common';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FullscreenService } from './fullscreen';

interface FakeOptions {
  enabled?: boolean;
  lock?: unknown;
  unlock?: unknown;
}

/** `document` falso con `fullscreenchange` observable. */
function fakeDocument({ enabled = true, lock, unlock }: FakeOptions = {}) {
  const byType = new Map<string, Set<() => void>>();
  const set = (type: string) => byType.get(type) ?? byType.set(type, new Set()).get(type)!;
  const doc = {
    fullscreenEnabled: enabled,
    fullscreenElement: null as unknown,
    exitFullscreen: vi.fn(async () => {
      doc.fullscreenElement = null;
      fire();
    }),
    addEventListener: vi.fn((type: string, fn: () => void) => set(type).add(fn)),
    removeEventListener: vi.fn((type: string, fn: () => void) => set(type).delete(fn)),
    defaultView: { screen: { orientation: { lock, unlock } } },
  };
  const fire = (type = 'fullscreenchange') => [...set(type)].forEach((fn) => fn());
  return { doc, fire, count: (type = 'fullscreenchange') => set(type).size };
}

function fakeElement(doc: { fullscreenElement: unknown }, fire: () => void, reject = false) {
  const el = {
    requestFullscreen: vi.fn(async () => {
      if (reject) throw new Error('denied');
      doc.fullscreenElement = el;
      fire();
    }),
  };
  return el as unknown as HTMLElement & typeof el;
}

function setup(options: FakeOptions = {}, platform = 'browser') {
  const fake = fakeDocument(options);
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: platform },
      { provide: DOCUMENT, useValue: fake.doc },
    ],
  });
  return { ...fake, service: TestBed.inject(FullscreenService) };
}

describe('FullscreenService', () => {
  it('supported sale de document.fullscreenEnabled', () => {
    expect(setup({ enabled: true }).service.supported()).toBe(true);
    TestBed.resetTestingModule();
    expect(setup({ enabled: false }).service.supported()).toBe(false);
  });

  it('en el servidor supported y active son false y no escucha eventos', () => {
    const { service, doc } = setup({}, 'server');
    expect(service.supported()).toBe(false);
    expect(service.active()).toBe(false);
    expect(doc.addEventListener).not.toHaveBeenCalled();
  });

  it('active sigue fullscreenchange', () => {
    const { service, doc, fire } = setup();
    expect(service.active()).toBe(false);
    doc.fullscreenElement = {};
    fire();
    expect(service.active()).toBe(true);
    doc.fullscreenElement = null;
    fire();
    expect(service.active()).toBe(false);
  });

  it('enter llama a requestFullscreen y a lock con la orientación', async () => {
    const lock = vi.fn(async () => undefined);
    const { service, doc, fire } = setup({ lock });
    const el = fakeElement(doc, fire);
    await service.enter(el, 'landscape');
    expect(el.requestFullscreen).toHaveBeenCalled();
    expect(lock).toHaveBeenCalledWith('landscape');
    expect(service.active()).toBe(true);
  });

  it('si requestFullscreen rechaza, active sigue false y no bloquea', async () => {
    const lock = vi.fn(async () => undefined);
    const { service, doc, fire } = setup({ lock });
    await expect(service.enter(fakeElement(doc, fire, true), 'portrait')).resolves.toBeUndefined();
    expect(service.active()).toBe(false);
    expect(lock).not.toHaveBeenCalled();
  });

  it('un lock inexistente o que rechaza no lanza', async () => {
    const a = setup({});
    await expect(a.service.enter(fakeElement(a.doc, a.fire), 'portrait')).resolves.toBeUndefined();
    TestBed.resetTestingModule();
    const b = setup({ lock: vi.fn(async () => Promise.reject(new Error('nope'))) });
    await expect(b.service.enter(fakeElement(b.doc, b.fire), 'portrait')).resolves.toBeUndefined();
    expect(b.service.active()).toBe(true);
  });

  describe('entrada colgada o simultánea', () => {
    it('comparte la entrada en curso: dos llamadas, un requestFullscreen', async () => {
      const { service, doc, fire } = setup({ lock: vi.fn(async () => undefined) });
      const el = fakeElement(doc, fire);
      await Promise.all([service.enter(el, 'landscape'), service.enter(el, 'landscape')]);
      expect(el.requestFullscreen).toHaveBeenCalledTimes(1);
    });

    it('enter resuelve tras el tope aunque requestFullscreen no responda', async () => {
      vi.useFakeTimers();
      try {
        const { service, doc, fire } = setup();
        const el = fakeElement(doc, fire);
        el.requestFullscreen.mockImplementation(() => new Promise<void>(() => undefined));
        let done = false;
        void service.enter(el, 'landscape').then(() => (done = true));
        await vi.advanceTimersByTimeAsync(1000);
        expect(done).toBe(false);
        await vi.advanceTimersByTimeAsync(600);
        expect(done).toBe(true);
      } finally {
        vi.useRealTimers();
      }
    });

    it('tras el tope se puede volver a intentar', async () => {
      vi.useFakeTimers();
      try {
        const { service, doc, fire } = setup();
        const el = fakeElement(doc, fire);
        el.requestFullscreen.mockImplementation(() => new Promise<void>(() => undefined));
        void service.enter(el, 'landscape');
        await vi.advanceTimersByTimeAsync(2000);
        void service.enter(el, 'landscape');
        expect(el.requestFullscreen).toHaveBeenCalledTimes(2);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  it('exit llama a exitFullscreen y unlock', async () => {
    const unlock = vi.fn();
    const { service, doc, fire } = setup({ unlock });
    await service.enter(fakeElement(doc, fire), 'landscape');
    await service.exit();
    expect(unlock).toHaveBeenCalled();
    expect(doc.exitFullscreen).toHaveBeenCalled();
    expect(service.active()).toBe(false);
  });

  it('exit vuelve a vertical antes de salir y liberar', async () => {
    const order: string[] = [];
    const lock = vi.fn(async (o: string) => void order.push(`lock:${o}`));
    const unlock = vi.fn(() => order.push('unlock'));
    const { service, doc, fire } = setup({ lock, unlock });
    await service.enter(fakeElement(doc, fire), 'landscape');
    order.length = 0;
    doc.exitFullscreen.mockImplementationOnce(async () => {
      order.push('exitFullscreen');
      doc.fullscreenElement = null;
      fire();
    });
    await service.exit();
    expect(order).toEqual(['lock:portrait', 'exitFullscreen', 'unlock']);
  });

  it('exit sin fullscreenElement solo libera la orientación', async () => {
    const unlock = vi.fn();
    const { service, doc } = setup({ unlock });
    await service.exit();
    expect(doc.exitFullscreen).not.toHaveBeenCalled();
    expect(unlock).toHaveBeenCalled();
  });

  describe('PWA instalada (standalone)', () => {
    function standaloneSetup(lock: ReturnType<typeof vi.fn> = vi.fn(async () => undefined)) {
      const s = setup({ lock });
      (s.doc.defaultView as unknown as { matchMedia: unknown }).matchMedia = (q: string) => ({
        matches: q.includes('standalone'),
      });
      return { ...s, lock };
    }

    it('enter solo bloquea la orientación, sin pantalla completa', async () => {
      const { service, doc, fire, lock } = standaloneSetup();
      const el = fakeElement(doc, fire);
      await service.enter(el, 'landscape');
      expect(el.requestFullscreen).not.toHaveBeenCalled();
      expect(lock).toHaveBeenCalledWith('landscape');
    });

    it('si el bloqueo falla sin pantalla completa, cae a pantalla completa', async () => {
      const lock = vi
        .fn<() => Promise<void>>()
        .mockRejectedValueOnce(new Error('needs fullscreen'))
        .mockResolvedValue(undefined);
      const { service, doc, fire } = standaloneSetup(lock);
      const el = fakeElement(doc, fire);
      await service.enter(el, 'landscape');
      expect(el.requestFullscreen).toHaveBeenCalled();
      expect(lock).toHaveBeenCalledTimes(2);
    });

    it('exit bloquea vertical y no libera la orientación', async () => {
      const unlock = vi.fn();
      const lock = vi.fn(async () => undefined);
      const s = setup({ lock, unlock });
      (s.doc.defaultView as unknown as { matchMedia: unknown }).matchMedia = () => ({
        matches: true,
      });
      await s.service.exit();
      expect(lock).toHaveBeenCalledWith('portrait');
      expect(unlock).not.toHaveBeenCalled();
      expect(s.doc.exitFullscreen).not.toHaveBeenCalled();
    });

    it('exit con lock que rechaza no lanza ni libera', async () => {
      const unlock = vi.fn();
      const s = setup({ lock: vi.fn(async () => Promise.reject(new Error('nope'))), unlock });
      (s.doc.defaultView as unknown as { matchMedia: unknown }).matchMedia = () => ({
        matches: true,
      });
      await expect(s.service.exit()).resolves.toBeUndefined();
      expect(unlock).not.toHaveBeenCalled();
    });

    it('keepOn no vuelve a bloquear en pointerup tras un bloqueo concedido', async () => {
      const { service, doc, fire, lock } = standaloneSetup();
      service.keepOn(fakeElement(doc, fire), 'landscape');
      await Promise.resolve();
      await Promise.resolve();
      expect(lock).toHaveBeenCalledTimes(1);
      fire('pointerup');
      fire('pointerup');
      expect(lock).toHaveBeenCalledTimes(1);
    });

    it('keepOn reintenta en pointerup si el bloqueo falló', async () => {
      const lock = vi.fn().mockRejectedValue(new Error('denied'));
      const { service, doc, fire } = standaloneSetup(lock);
      const el = fakeElement(doc, fire, true);
      service.keepOn(el, 'landscape');
      await new Promise((r) => setTimeout(r));
      expect(lock).toHaveBeenCalledTimes(1);
      fire('pointerup');
      await new Promise((r) => setTimeout(r));
      expect(lock).toHaveBeenCalledTimes(2);
      expect(el.requestFullscreen).toHaveBeenCalledTimes(2);
    });
  });

  describe('keepOn', () => {
    it('intenta entrar ya y de nuevo en cada pointerup mientras no esté a pantalla completa', async () => {
      const { service, doc, fire } = setup();
      const el = fakeElement(doc, fire, true);
      service.keepOn(el, 'portrait');
      expect(el.requestFullscreen).toHaveBeenCalledTimes(1);
      await new Promise((r) => setTimeout(r));
      fire('pointerup');
      expect(el.requestFullscreen).toHaveBeenCalledTimes(2);
    });

    it('con pantalla completa activa un toque no vuelve a pedirla', async () => {
      const lock = vi.fn(async () => undefined);
      const { service, doc, fire } = setup({ lock });
      const el = fakeElement(doc, fire);
      service.keepOn(el, 'landscape');
      await Promise.resolve();
      await Promise.resolve();
      expect(lock).toHaveBeenCalledWith('landscape');
      fire('pointerup');
      expect(el.requestFullscreen).toHaveBeenCalledTimes(1);
    });

    it('la función devuelta deja de escuchar y no sale de pantalla completa', () => {
      const { service, doc, fire, count } = setup();
      const stop = service.keepOn(fakeElement(doc, fire, true), 'portrait');
      expect(count('pointerup')).toBe(1);
      stop();
      expect(count('pointerup')).toBe(0);
      expect(doc.exitFullscreen).not.toHaveBeenCalled();
    });
  });

  it('quita el listener al destruirse', () => {
    const { count } = setup();
    expect(count()).toBe(1);
    TestBed.resetTestingModule();
    expect(count()).toBe(0);
  });
});
