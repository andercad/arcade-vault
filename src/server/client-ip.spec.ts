import { clientIp } from './client-ip';

const req = (headers: Record<string, string | string[]>, remoteAddress?: string) => ({
  headers,
  socket: { remoteAddress },
});

describe('clientIp fuera de Vercel', () => {
  beforeEach(() => vi.stubEnv('VERCEL', ''));
  afterEach(() => vi.unstubAllEnvs());

  it('ignora cabeceras falsificables y usa la IP del socket', () => {
    expect(
      clientIp(req({ 'x-vercel-forwarded-for': '1.1.1.1', 'x-forwarded-for': '3.3.3.3' }, '::1')),
    ).toBe('::1');
  });

  it('devuelve null sin socket', () => {
    expect(clientIp({ headers: { 'x-real-ip': '2.2.2.2' } })).toBeNull();
  });
});

describe('clientIp', () => {
  beforeEach(() => vi.stubEnv('VERCEL', '1'));
  afterEach(() => vi.unstubAllEnvs());

  it('prefiere x-vercel-forwarded-for', () => {
    expect(
      clientIp(
        req({
          'x-vercel-forwarded-for': ' 1.1.1.1 ',
          'x-real-ip': '2.2.2.2',
          'x-forwarded-for': '3.3.3.3',
        }),
      ),
    ).toBe('1.1.1.1');
  });

  it('usa x-real-ip si no hay la de Vercel', () => {
    expect(clientIp(req({ 'x-real-ip': '2.2.2.2', 'x-forwarded-for': '3.3.3.3' }))).toBe('2.2.2.2');
  });

  it('usa la ÚLTIMA entrada de x-forwarded-for (la primera es falsificable)', () => {
    expect(clientIp(req({ 'x-forwarded-for': '9.9.9.9, 8.8.8.8 , 3.3.3.3' }))).toBe('3.3.3.3');
  });

  it('devuelve null sin cabeceras', () => {
    expect(clientIp(req({}))).toBeNull();
  });

  it('ignora cabeceras vacías', () => {
    expect(clientIp(req({ 'x-vercel-forwarded-for': '  ', 'x-real-ip': '2.2.2.2' }))).toBe(
      '2.2.2.2',
    );
  });
});
