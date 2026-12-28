import { isStandalone } from './standalone';

function fakeWindow(displayStandalone: boolean, navigatorStandalone?: boolean): Window {
  return {
    matchMedia: (query: string) => ({
      matches: displayStandalone && query === '(display-mode: standalone)',
    }),
    navigator: { standalone: navigatorStandalone },
  } as unknown as Window;
}

describe('isStandalone', () => {
  it('true con display-mode: standalone', () => {
    expect(isStandalone(fakeWindow(true))).toBe(true);
  });

  it('true con navigator.standalone (iOS)', () => {
    expect(isStandalone(fakeWindow(false, true))).toBe(true);
  });

  it('false en el navegador normal', () => {
    expect(isStandalone(fakeWindow(false))).toBe(false);
    expect(isStandalone(fakeWindow(false, false))).toBe(false);
  });

  it('false sin ventana o sin matchMedia', () => {
    expect(isStandalone(null)).toBe(false);
    expect(isStandalone(undefined)).toBe(false);
    expect(isStandalone({} as Window)).toBe(false);
  });
});
