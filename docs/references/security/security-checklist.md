## Checklist de seguridad básico

Desde la SPEC 23 la identidad es **Neon Auth** (Better Auth gestionado) detrás del BFF Express y los datos viven en **Neon**. Supabase se retiró: los controles de RLS, policies, `SECURITY DEFINER` y advisors de Supabase ya no aplican (quedan en las SPEC 16-20 como histórico).

### Datos (Neon, SPEC 22 y 23)

- [x] Sin RLS ni triggers: la frontera de seguridad es el BFF (usuario = sesión, `game_id` validado, username propio; nunca ids del cuerpo) + el rol `arcade_app` con permisos mínimos (`docs/neon/migrations/0002_rol_app.sql`: no borra `games` ni modifica `scores.score`; `update` solo de `scores.player_name` y `profiles.username`)
- [x] `arcade_app` sobre `neon_auth` (SPEC 23, `0003_auth_neon.sql`): solo `select` de `"user"(id, email, image)` y `account("userId", "providerId")`; sin `password`, sin escritura
- [x] `DATABASE_URL` (cadena _pooled_ de `arcade_app`) solo en servidor; vigilada por `npm run check:secret-client`
- [x] `scores.user_id` nullable y sin FK (`0003`): las puntuaciones heredadas quedan con `user_id` NULL; las nuevas llevan el `user_id` de la sesión
- [x] Verificación en `docs/references/deploy/neon-verify.sql`

### Autenticación (Neon Auth, SPEC 23)

- [x] Contraseña ≥8 con minúscula, mayúscula, dígito y símbolo: Neon Auth solo exige longitud, así que `validatePassword` se aplica en el BFF (registro, recuperación y cambio de contraseña)
- [x] Verificación de email obligatoria por código (`otp`, 6 dígitos, 10 min); sin sesión hasta verificar
- [x] Recuperación de contraseña por código (`email-otp/reset-password`); `revoke_sessions_on_password_reset` activo; `forgot-password` responde igual exista o no la cuenta
- [x] Login por usuario o email sin enumerar: usuario inexistente y contraseña errónea dan el mismo mensaje
- [x] Cambio de contraseña con re-autenticación (SPEC 19/23): exige la actual (`change-password` de Neon Auth), solo identidad email, `revokeOtherSessions: true`
- [x] Borrado de cuenta (SPEC 19/23): id de la sesión (nunca del cliente), confirmación por username; borra `scores` y `profiles` en Neon primero y después el usuario por la API de plataforma de Neon (`NEON_API_KEY`); idempotente
- [x] `NEON_API_KEY` solo en servidor y de ámbito mínimo; vigilada por `npm run check:secret-client`
- [x] Cookies de sesión del BFF (`av_session`, `av_oauth`): `httpOnly`, `SameSite=Lax`, `Secure` en producción; el token de Better Auth no llega al JS del navegador; el navegador nunca habla con Neon Auth
- [x] Cookies upstream de Neon (`Set-Cookie` múltiples) leídas con `getSetCookie()`, nunca `headers.get('set-cookie')`
- [x] OAuth (Google/GitHub, apps propias): reto en `av_oauth` de un solo uso, destinos fijos (`/`, `/login?error=oauth`), sin open redirect
- [x] IP del jugador de cabecera fiable (SPEC 20): `clientIp()` usa `x-vercel-forwarded-for`, `x-real-ip` o la **última** entrada de `x-forwarded-for` (la primera es falsificable); se reenvía a Neon Auth como `X-Forwarded-For`
- [x] Origen fijo (SPEC 20): `SITE_URL` (obligatoria en prod; en dev `http://localhost:4200`), nunca `Origin`/`Host`; es el `Origin` que el BFF envía a Neon Auth y debe estar en sus orígenes de confianza (`trusted_origins`) en prod
- [ ] Enumeración de cuentas en `sign-up` ("Ese usuario ya existe", "Ese correo ya está registrado") — **riesgo aceptado (SPEC 20)**: UX clara, sin datos sensibles; `sign-in` y `forgot-password` no enumeran. Mejora futura: mensajes genéricos
- [x] Límite de intentos de login (SPEC 23): Neon Auth responde 429 con `x-retry-after` tras ~9 fallos seguidos por IP (probado en `develop`); el BFF lo mapea por `status` a `RATE_LIMIT_ERROR`. Corrige la limitación de Supabase (SPEC 19), que no devolvía 429 en el login con contraseña
- [ ] Contraseñas filtradas (HIBP): Neon Auth no ofrece el plugin; posible comprobación propia en el BFF con la API _k-anonymity_ de Pwned Passwords — mejora futura
- [ ] Límite propio del contacto y del reenvío de código, CAPTCHA — **fuera de alcance (SPEC 26)**

### App Angular y BFF (SPEC 17, 18, 26)

- [x] Headers de seguridad (SPEC 17): los ponen `src/server.ts` y `vercel.json` (`X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`); `x-powered-by` desactivado
- [x] CSRF (SPEC 26): `POST`/`PATCH`/`DELETE` de `/api/*` exigen `Origin` = `SITE_URL` (403) y `Content-Type: application/json` (415)
- [x] Insert en `scores` solo con sesión (SPEC 18): `POST /api/scores` da 401 sin sesión; `player_name` lo pone el servidor desde `profiles`; `user_id` de la sesión; `score` recortado a 1.000.000
- [x] Perfil: id siempre de la sesión; borrado con confirmación por username; username `^[A-Z0-9_]{3,10}$` único
- [x] Secretos fuera del bundle: `npm run check:secret-client` falla si `dist/arcade-vault/browser` contiene `NEON_API_KEY`, `RESEND_API_KEY` o `DATABASE_URL`
- [x] `/perfil` sin sesión → 302 a `/login` (`PROTECTED_ROUTES` en `src/server/session.ts`)
- [ ] CSP y HSTS — **fuera de alcance (SPEC 26)**: spec de seguridad futura

Ej:

```ts
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
];

// En vercel.json (estáticos) y en src/server.ts (SSR y API)
```

### Comprobaciones manuales (paneles de Neon y Vercel)

- [ ] Neon Auth en prod: **"Allow Localhost" desactivado** y sin `localhost` en `trusted_origins`
- [ ] Neon Auth de cada rama: verificación de email por `otp`, `trusted_origins` con `SITE_URL` en prod, proveedores Google y GitHub `standard` con sus callbacks, `revoke_sessions_on_password_reset`
- [ ] Vercel (Production): `DATABASE_URL`, `NEON_API_KEY` y `RESEND_API_KEY` como _Sensitive_; `SITE_URL` sin `/` final; `NEON_AUTH_BASE_URL`, `NEON_PROJECT_ID` y `NEON_BRANCH_ID` de la rama `production`
- [ ] `NEON_API_KEY` de prod con ámbito mínimo (solo el proyecto)
