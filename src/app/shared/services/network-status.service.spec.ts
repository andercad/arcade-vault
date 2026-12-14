import { DOCUMENT } from '@angular/common';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NetworkStatusService } from './network-status.service';

/** Ventana mínima con `navigator.onLine` y listeners observables. */
function fakeWindow(onLine: boolean) {
  const listeners = new Map<string, Set<() => void>>();
  return {
    navigator: { onLine },
    addEventListener: vi.fn((type: string, fn: () => void) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    }),
    removeEventListener: vi.fn((type: string, fn: () => void) => listeners.get(type)?.delete(fn)),
    emit: (type: string) => listeners.get(type)?.forEach((fn) => fn()),
    count: (type: string) => listeners.get(type)?.size ?? 0,
  };
}

function setup(onLine: boolean, platform = 'browser') {
  const win = fakeWindow(onLine);
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: platform },
      { provide: DOCUMENT, useValue: { defaultView: win } },
    ],
  });
  const service = TestBed.inject(NetworkStatusService);
  TestBed.tick();
  return { win, service };
}

describe('NetworkStatusService', () => {
  it('en el servidor siempre está online y no escucha eventos', () => {
    const { win, service } = setup(false, 'server');
    expect(service.online()).toBe(true);
    expect(win.addEventListener).not.toHaveBeenCalled();
  });

  it('en el navegador toma el valor inicial de navigator.onLine', () => {
    expect(setup(true).service.online()).toBe(true);
    TestBed.resetTestingModule();
    expect(setup(false).service.online()).toBe(false);
  });

  it('los eventos offline y online cambian la señal', () => {
    const { win, service } = setup(true);
    win.emit('offline');
    expect(service.online()).toBe(false);
    win.emit('online');
    expect(service.online()).toBe(true);
  });

  it('quita los listeners al destruirse', () => {
    const { win } = setup(true);
    expect(win.count('online')).toBe(1);
    expect(win.count('offline')).toBe(1);
    TestBed.resetTestingModule();
    expect(win.count('online')).toBe(0);
    expect(win.count('offline')).toBe(0);
  });

  it('sin ventana no falla y queda online', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: DOCUMENT, useValue: { defaultView: null } }],
    });
    const service = TestBed.inject(NetworkStatusService);
    expect(() => TestBed.tick()).not.toThrow();
    expect(service.online()).toBe(true);
  });
});
