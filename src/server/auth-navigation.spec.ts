import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createAuthNavigationRouter } from './auth-navigation';
import type { AuthError, AuthProvider, AuthResult } from './neon-auth';

describe('createAuthNavigationRouter', () => {
  let server: Server;
  let base: string;
  let start: AuthResult<{ url: string }>;
  let complete: AuthResult<null>;
  let providers: string[];
  let verifiers: string[];
  let noProvider: boolean;
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);

  const auth = {
    socialSignInUrl: (provider: string) => {
      providers.push(provider);
      return Promise.resolve(start);
    },
    completeSocialSignIn: (verifier: string) => {
      verifiers.push(verifier);
      return Promise.resolve(complete);
    },
  } as unknown as AuthProvider;

  const fail: AuthError = { code: 'INVALID_OAUTH_STATE', status: 400 };

  beforeAll(async () => {
    const app = express();
    app.use(
      '/auth',
      createAuthNavigationRouter({ authProvider: () => (noProvider ? null : auth) }),
    );
    server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  beforeEach(() => {
    start = { data: { url: 'https://neon.test/auth/sign-in/social/init?token=t' }, error: null };
    complete = { data: null, error: null };
    providers = [];
    verifiers = [];
    noProvider = false;
    logged.mockClear();
  });

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  const get = async (path: string) => {
    const res = await fetch(`${base}${path}`, { redirect: 'manual' });
    return { status: res.status, location: res.headers.get('location') };
  };

  describe('GET /auth/oauth/:provider', () => {
    it.each(['google', 'github'])('%s → 302 a la URL de Neon Auth', async (provider) => {
      const res = await get(`/auth/oauth/${provider}`);
      expect(res).toEqual({
        status: 302,
        location: 'https://neon.test/auth/sign-in/social/init?token=t',
      });
      expect(providers).toEqual([provider]);
    });

    it('proveedor no permitido → /login?error=oauth sin llamar a Neon Auth', async () => {
      const res = await get('/auth/oauth/facebook');
      expect(res).toEqual({ status: 302, location: '/login?error=oauth' });
      expect(providers).toEqual([]);
    });

    it('error de Neon Auth → /login?error=oauth', async () => {
      start = { data: null, error: { code: 'PROVIDER_NOT_SUPPORTED', status: 400 } };
      expect(await get('/auth/oauth/github')).toEqual({
        status: 302,
        location: '/login?error=oauth',
      });
      expect(logged).toHaveBeenCalled();
    });

    it('sin configuración de auth → /login?error=oauth', async () => {
      noProvider = true;
      expect(await get('/auth/oauth/google')).toEqual({
        status: 302,
        location: '/login?error=oauth',
      });
    });

    it('excepción inesperada → /login?error=oauth', async () => {
      start = undefined as unknown as AuthResult<{ url: string }>;
      expect(await get('/auth/oauth/google')).toEqual({
        status: 302,
        location: '/login?error=oauth',
      });
    });
  });

  describe('GET /auth/callback', () => {
    it('verificador válido → sesión y 302 a /', async () => {
      const res = await get('/auth/callback?neon_auth_session_verifier=abc123');
      expect(res).toEqual({ status: 302, location: '/' });
      expect(verifiers).toEqual(['abc123']);
    });

    it('sin verificador → /login?error=oauth', async () => {
      expect(await get('/auth/callback')).toEqual({ status: 302, location: '/login?error=oauth' });
      expect(verifiers).toEqual([]);
    });

    it('error del proveedor (?error=) → /login?error=oauth', async () => {
      const res = await get('/auth/callback?error=oauth');
      expect(res).toEqual({ status: 302, location: '/login?error=oauth' });
      expect(verifiers).toEqual([]);
    });

    it('verificador con error=… presente no se canjea', async () => {
      const res = await get('/auth/callback?neon_auth_session_verifier=abc&error=access_denied');
      expect(res.location).toBe('/login?error=oauth');
      expect(verifiers).toEqual([]);
    });

    it('canje fallido (sin reto o verificador caducado) → /login?error=oauth', async () => {
      complete = { data: null, error: fail };
      const res = await get('/auth/callback?neon_auth_session_verifier=abc');
      expect(res).toEqual({ status: 302, location: '/login?error=oauth' });
      expect(logged).toHaveBeenCalled();
    });

    it('sin configuración de auth → /login?error=oauth', async () => {
      noProvider = true;
      const res = await get('/auth/callback?neon_auth_session_verifier=abc');
      expect(res.location).toBe('/login?error=oauth');
    });

    it('excepción inesperada → /login?error=oauth', async () => {
      complete = undefined as unknown as AuthResult<null>;
      const res = await get('/auth/callback?neon_auth_session_verifier=abc');
      expect(res.location).toBe('/login?error=oauth');
    });
  });
});
