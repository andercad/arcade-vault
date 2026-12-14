import { Router } from 'express';
import type { AuthProviderFactory, SocialProvider } from './neon-auth';

/** Dependencias de las rutas de navegación de auth. */
export interface AuthNavigationDeps {
  /** Proveedor de auth de la petición (la cookie `av_oauth` guarda el reto de OAuth). */
  authProvider: AuthProviderFactory;
}

const PROVIDERS: readonly string[] = ['google', 'github'];

/**
 * Rutas de navegación de auth montadas en `/auth` (no son rutas de Angular): inicio de OAuth y
 * destino del callback. Neon Auth vuelve a `/auth/callback?neon_auth_session_verifier=…`; el BFF
 * lo canjea por la sesión con el reto guardado en `av_oauth`. Todo fallo termina en
 * `/login?error=oauth`. La confirmación de email es por código (SPEC 23), así que ya no hay
 * enlace de confirmación ni destino `?confirmed=1`.
 */
export function createAuthNavigationRouter(deps: AuthNavigationDeps): Router {
  const router = Router();
  const failure = '/login?error=oauth';

  // GET /auth/oauth/:provider → 302 al proveedor (guarda el reto de sesión en la cookie)
  router.get('/oauth/:provider', async (req, res) => {
    const provider = req.params['provider'];
    if (typeof provider !== 'string' || !PROVIDERS.includes(provider)) {
      return res.redirect(302, failure);
    }
    try {
      const auth = deps.authProvider(req, res);
      if (!auth) return res.redirect(302, failure);
      const { data, error } = await auth.socialSignInUrl(provider as SocialProvider);
      if (error) {
        console.error('[auth] socialSignInUrl:', error.code);
        return res.redirect(302, failure);
      }
      res.redirect(302, data.url);
    } catch (error) {
      console.error('[auth] socialSignInUrl:', error);
      res.redirect(302, failure);
    }
  });

  // GET /auth/callback?neon_auth_session_verifier=… → canjea el verificador por sesión
  router.get('/callback', async (req, res) => {
    const verifier = req.query['neon_auth_session_verifier'];
    // Neon Auth manda ?error=… si el proveedor falla o el usuario cancela.
    if (typeof verifier !== 'string' || !verifier || req.query['error']) {
      return res.redirect(302, failure);
    }
    try {
      const auth = deps.authProvider(req, res);
      if (!auth) return res.redirect(302, failure);
      const { error } = await auth.completeSocialSignIn(verifier);
      if (error) {
        console.error('[auth] completeSocialSignIn:', error.code);
        return res.redirect(302, failure);
      }
      res.redirect(302, '/');
    } catch (error) {
      console.error('[auth] completeSocialSignIn:', error);
      res.redirect(302, failure);
    }
  });

  return router;
}
