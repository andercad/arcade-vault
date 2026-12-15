import { DOCUMENT } from '@angular/common';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { CoarsePointerService } from './coarse-pointer';

/** `matchMedia` falso con `change` observable. */
function fakeWindow(matches: boolean) {
  const listeners = new Set<(e: { matches: boolean }) => void>();
  const query = {
    matches,
    addEventListener: vi.fn((_: string, fn: (e: { matches: boolean }) => void) => {
      listeners.add(fn);
    }),
    removeEventListener: vi.fn((_: string, fn: (e: { matches: boolean }) => void) => {
      listeners.delete(fn);
    }),
  };
  return {
    matchMedia: vi.fn(() => query),
    change: (value: boolean) => listeners.forEach((fn) => fn({ matches: value })),
    count: () => listeners.size,
  };
}

function setup(matches: boolean, platform = 'browser', win: object | null = fakeWindow(matches)) {
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: platform },
      { provide: DOCUMENT, useValue: { defaultView: win } },
    ],
  });
  return { win, service: TestBed.inject(CoarsePointerService) };
}

describe('CoarsePointerService', () => {
  it('en el servidor es false y no consulta matchMedia', () => {
    const { win, service } = setup(true, 'server');
    expect(service.coarse()).toBe(false);
    expect((win as ReturnType<typeof fakeWindow>).matchMedia).not.toHaveBeenCalled();
  });

  it('toma el valor inicial de (pointer: coarse)', () => {
    const { win, service } = setup(true);
    expect(service.coarse()).toBe(true);
    expect((win as ReturnType<typeof fakeWindow>).matchMedia).toHaveBeenCalledWith(
      '(pointer: coarse)',
    );
    TestBed.resetTestingModule();
    expect(setup(false).service.coarse()).toBe(false);
  });

  it('se actualiza con el evento change', () => {
    const { win, service } = setup(false);
    const fake = win as ReturnType<typeof fakeWindow>;
    fake.change(true);
    expect(service.coarse()).toBe(true);
    fake.change(false);
    expect(service.coarse()).toBe(false);
  });

  it('quita el listener al destruirse', () => {
    const { win } = setup(true);
    const fake = win as ReturnType<typeof fakeWindow>;
    expect(fake.count()).toBe(1);
    TestBed.resetTestingModule();
    expect(fake.count()).toBe(0);
  });

  it('sin ventana o sin matchMedia es false', () => {
    expect(setup(true, 'browser', null).service.coarse()).toBe(false);
    TestBed.resetTestingModule();
    expect(setup(true, 'browser', {}).service.coarse()).toBe(false);
  });
});
