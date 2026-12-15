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
  const listeners = new Set<() => void>();
  const doc = {
    fullscreenEnabled: enabled,
    fullscreenElement: null as unknown,
    exitFullscreen: vi.fn(async () => {
      doc.fullscreenElement = null;
      fire();
    }),
    addEventListener: vi.fn((_: string, fn: () => void) => listeners.add(fn)),
    removeEventListener: vi.fn((_: string, fn: () => void) => listeners.delete(fn)),
    defaultView: { screen: { orientation: { lock, unlock } } },
  };
  const fire = () => listeners.forEach((fn) => fn());
  return { doc, fire, count: () => listeners.size };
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

  it('exit llama a exitFullscreen y unlock', async () => {
    const unlock = vi.fn();
    const { service, doc, fire } = setup({ unlock });
    await service.enter(fakeElement(doc, fire), 'landscape');
    await service.exit();
    expect(unlock).toHaveBeenCalled();
    expect(doc.exitFullscreen).toHaveBeenCalled();
    expect(service.active()).toBe(false);
  });

  it('exit sin fullscreenElement no llama a nada', async () => {
    const unlock = vi.fn();
    const { service, doc } = setup({ unlock });
    await service.exit();
    expect(doc.exitFullscreen).not.toHaveBeenCalled();
    expect(unlock).not.toHaveBeenCalled();
  });

  it('quita el listener al destruirse', () => {
    const { count } = setup();
    expect(count()).toBe(1);
    TestBed.resetTestingModule();
    expect(count()).toBe(0);
  });
});
