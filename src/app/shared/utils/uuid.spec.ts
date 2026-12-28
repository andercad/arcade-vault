import { uuidV4 } from './uuid';

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('uuidV4', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('usa crypto.randomUUID si existe', () => {
    const randomUUID = vi.fn(() => '11111111-1111-4111-8111-111111111111');
    vi.stubGlobal('crypto', { randomUUID });
    expect(uuidV4()).toBe('11111111-1111-4111-8111-111111111111');
    expect(randomUUID).toHaveBeenCalledTimes(1);
  });

  it.each([0x00, 0xff])('sin randomUUID fija versión y variante (bytes a %i)', (value) => {
    vi.stubGlobal('crypto', { getRandomValues: (a: Uint8Array) => a.fill(value) });
    expect(uuidV4()).toMatch(V4);
  });

  it('sin randomUUID genera valores distintos', () => {
    const real = crypto;
    vi.stubGlobal('crypto', {
      getRandomValues: (a: Uint8Array<ArrayBuffer>) => real.getRandomValues(a),
    });
    const ids = new Set(Array.from({ length: 50 }, () => uuidV4()));
    expect(ids.size).toBe(50);
  });
});
