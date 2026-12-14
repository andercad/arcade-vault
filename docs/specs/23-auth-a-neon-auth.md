# SPEC 23 — Autenticación a Neon Auth y retirada de Supabase

> **Estado:** ✅ Implementado
>
> **Depende de:** SPEC 22 (datos a Neon), SPEC 26 (auth Angular/BFF), SPEC 28 (producción = Angular), SPEC 29 (retirada de Next), SPEC 16, 17, 18, 19 y 20 (reglas de auth históricas)
>
> **Fecha:** 2026-12-14
>
> **Objetivo:** Sustituir Supabase Auth por Neon Auth detrás del BFF Express (email/contraseña, Google/GitHub, confirmación y recuperación) y eliminar toda dependencia de Supabase del código, el tooling y la documentación.

---

## Por qué existe esta spec

- Tras la SPEC 22 solo queda Supabase para identidad; esta spec cierra la migración.
- La versión anterior de esta spec asumía Next.js (`createNeonAuth` de `@neondatabase/auth/next/server`, Server Actions, `proxy.ts`). Next se retiró en la SPEC 29: la app es Angular con un BFF Express (`src/server/`), así que se reescribe.
- Los usuarios **no se portan**: se vuelven a registrar (no se pueden mover contraseñas ni identidades OAuth de forma fiable).
- Las puntuaciones históricas se conservan por `player_name`, sin dueño (`user_id` NULL).
- Neon Auth (Better Auth gestionado) guarda los usuarios en el esquema `neon_auth` de la misma BD y lo expone por HTTP en `NEON_AUTH_BASE_URL`.
- El SDK oficial de servidor solo trae adaptador para Next; para Express hay primitivas framework-agnósticas (`@neondatabase/auth/server`, beta: `createAuthServer`, `handleAuthProxyRequest`) y, como alternativa, la API HTTP directa. El paso 1 eligió la **API HTTP directa** (sin dependencia beta nueva): `fetch` a `NEON_AUTH_BASE_URL` con la cookie de sesión y `Origin` = `SITE_URL`.

## Alcance

**Dentro:**

- Capa de auth del BFF: sustituir `src/server/supabase.ts` por `src/server/neon-auth.ts`.
  - Expone un puerto `AuthProvider` pequeño: `getSession`, `signUp`, `signIn`, `signOut`, `sendVerificationOtp`, `verifyEmailOtp`, `requestPasswordResetOtp`, `resetPasswordWithOtp`, `changePassword`, `deleteUser` (API de plataforma de Neon), `socialSignInUrl`.
  - Reenvía las cookies de sesión de Neon Auth al navegador (varias `Set-Cookie` con `getSetCookie()`, nunca `headers.get('set-cookie')`).
  - Cookies `httpOnly`, `SameSite=Lax`, `Secure` en producción.
- Variable nueva `NEON_AUTH_BASE_URL` (solo servidor); se mantiene `SITE_URL`.
- Adaptar sin cambiar el contrato HTTP con Angular (mismos endpoints y mismo `SessionUser`):
  - `src/server/session.ts`: `resolveSessionUser` y `createSessionMiddleware`.
  - `src/server/auth-api.ts`: `GET /me`, `POST /sign-up`, `/sign-in`, `/sign-out`, `/verify-email`, `/resend-code`, `/forgot-password`, `/recovery` (`{ email, otp, password }`).
  - `src/server/auth-navigation.ts`: `/auth/oauth/:provider` y `/auth/callback`.
  - `src/server/profile-api.ts`: contraseña, username y borrar cuenta.
  - `src/server/profiles.ts`: pistas de `ensureProfile` (nombre, email, imagen del usuario de Neon Auth).
  - `src/server/scores-api.ts`: `user_id` del usuario de Neon Auth.
  - `src/lib/auth-errors.ts`: mapear códigos de error de Better Auth en lugar de los de Supabase.
- Páginas Angular: solo lo que cambie el flujo de Neon Auth.
  - Reset de contraseña por código (decidido): `src/app/auth/pages/reset-password-page/` pide email, código y contraseña nueva; ya no lee un parámetro de enlace.
  - Verificación de email por código (OTP): pantalla nueva en `src/app/auth/` tras el registro, con `POST /api/auth/verify-email` y reenvío (`/resend-code`).
  - La pantalla de código es un componente reutilizable por la verificación y el reset.
  - Sin cambios visuales ni de rutas.
- Google y GitHub con las apps OAuth reconfiguradas hacia Neon Auth; confirmación de email y recuperación con los correos de Neon Auth. Lo que Neon Auth no ofrezca se anota como recorte en Decisiones (lo confirma el paso 1).
- Login por **usuario o email**: usuario → email en servidor con SQL (`profiles` + `neon_auth."user"`), sin plugins. Creación perezosa de perfil (`ensureProfile`) como en la SPEC 22.
- Datos heredados (migración `docs/neon/migrations/0003_auth_neon.sql`):
  - `scores.user_id` pasa a nullable y sin FK; las puntuaciones antiguas quedan con `user_id` NULL.
  - `profiles` antiguos se vacían.
  - Permisos mínimos de `arcade_app` sobre `neon_auth` (solo `select` de las columnas necesarias).
- Reglas conservadas:
  - Contraseña ≥8 con minúscula, mayúscula, dígito y símbolo (`validatePassword`), aplicada en el BFF.
  - Username `^[A-Z0-9_]{3,10}$` único.
  - Origen fijo `SITE_URL` (SPEC 20) y CSRF por `Origin` en `POST`/`PATCH`/`DELETE` de `/api/*`.
  - IP fiable hacia Neon Auth si lo permite.
  - Borrar cuenta borra sus `scores` y `profiles`.
  - El invitado juega sin guardar.
- Retirada de Supabase:
  - Dependencias `@supabase/ssr` y `@supabase/supabase-js`.
  - `src/server/supabase.ts` (y su spec) y `src/lib/supabase/`.
  - `docs/supabase/migrations/`.
  - Variables `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` y `SUPABASE_SECRET_KEY` de `.env`, `.env.example` y Vercel.
  - MCP de Supabase en `.mcp.json` y permisos de `.claude/settings*.json`.
  - `docs/references/deploy/prod-setup.sql` y `verify-prod.sql`.
  - Menciones activas de Supabase en agentes y skills de `.claude/` (`security-auditor`, `add-game`, `game-jam`, `skin-designer`, `game-performance-booster`) y en comentarios de código.
- Tooling:
  - `docs/scripts/check-secret-client.mjs` y `npm run check:secret-client` se **adaptan**: fallan si `dist/arcade-vault/browser` contiene `NEON_API_KEY`, `RESEND_API_KEY` o `DATABASE_URL`. Se elimina la parte de `authClient`/`adminClient`.
  - `security-auditor` (`.claude/agents/security-auditor.md`, `.claude/rules/security-auditor.md`) y `docs/references/security/` reescritos para Neon (rol `arcade_app`, BFF, Neon Auth, cookies de sesión).
- Docs: `CLAUDE.md`, `README.md`, `docs/references/deploy/prod-runbook.md` (Neon Auth en prod, OAuth, variables en Vercel), `docs/references/deploy/staging-angular-runbook.md` si cita Supabase.

**Fuera (specs futuras):**

- Migrar usuarios con contraseña o identidades OAuth existentes.
- Rate limit propio, CAPTCHA, CSP/HSTS.
- Plugin de username de Better Auth o cualquier extensión de Neon Auth no gestionada.
- Roles o permisos, MFA, magic link.
- Reasignar puntuaciones antiguas a quien recupere el mismo username.
- Rediseño de pantallas de auth (la deuda de contraste de la SPEC 25 sigue diferida).

---

## Diseño de clases

Piezas (SOLID; el BFF depende del puerto, no del SDK):

| Pieza                           | Responsabilidad                                                                                         | Depende de                    |
| ------------------------------- | ------------------------------------------------------------------------------------------------------- | ----------------------------- |
| `src/server/neon-auth.ts`       | Puerto `AuthProvider` + implementación contra Neon Auth; propaga cookies; traduce errores a `AuthError` | `NeonAuthEnv`, `client-ip.ts` |
| `src/server/client-ip.ts`       | `clientIp(req)` (hoy en `supabase.ts`), sin cambios de política                                         | –                             |
| `src/server/session.ts`         | Resuelve `SessionUser` (`getSession` + `profiles`) y middleware de rutas protegidas                     | `AuthProvider`, `DbFactory`   |
| `src/server/auth-api.ts`        | Sign-up/in/out, forgot, recovery, `me`; resuelve usuario → email por SQL                                | `AuthProvider`, `DbFactory`   |
| `src/server/auth-navigation.ts` | Inicio OAuth y callback                                                                                 | `AuthProvider`, `siteUrl`     |
| `src/server/profile-api.ts`     | Username, contraseña y borrado de cuenta                                                                | `AuthProvider`, `DbFactory`   |
| `src/server.ts`                 | Cableado: lee `process.env`, crea `AuthProvider` por petición e inyecta                                 | todo lo anterior              |

Reglas:

- Los módulos no leen `process.env`; los inyecta `src/server.ts`.
- Los routers reciben `authProvider: (req, res) => AuthProvider | null` y `getDb`, como hoy reciben los clientes de Supabase; se prueban con un `AuthProvider` falso.
- `AuthProvider` devuelve `{ data, error }` con `error: { code, status }` normalizado; `src/lib/auth-errors.ts` mapea esos códigos a mensajes.
- Sin capas extra: no hay repositorio ni servicio intermedio entre el router y el puerto.

## Modelo de datos

```sql
-- docs/neon/migrations/0003_auth_neon.sql  (dev: rama develop vía MCP; prod: a mano con el runbook)
alter table scores drop constraint scores_user_id_fkey;      -- antes de vaciar profiles: evita el cascade a scores
alter table scores alter column user_id drop not null;
update scores set user_id = null;                            -- ids de Supabase: ya no apuntan a nadie
truncate profiles;                                           -- los usuarios se re-registran
-- profiles.id y scores.user_id ya son uuid, como neon_auth."user".id (confirmado en el paso 1): sin cambio de tipo
-- sin FK a neon_auth (esquema gestionado por Neon)
grant select (id, email, image) on neon_auth."user" to arcade_app;
grant select ("userId", "providerId") on neon_auth.account to arcade_app;   -- hasPassword: providerId = 'credential'
```

- El orden importa: `truncate profiles cascade` con la FK activa vaciaría también `scores`.
- `DELETE /api/profile` sigue borrando `scores where user_id = $1` y `profiles` en una transacción **antes** de pedir a Neon Auth que borre al usuario; el `user_id` sale siempre de la sesión.
- Variables: se añaden `NEON_AUTH_BASE_URL`, `NEON_API_KEY`, `NEON_PROJECT_ID` y `NEON_BRANCH_ID` (solo servidor, `.env` y plantilla `.env.example`); se eliminan las tres `SUPABASE_*`.

---

## Plan de implementación

1. **Spike de Neon Auth y decisión de recortes.**
   - **Acciones:**
     - Habilitar Neon Auth en la rama `develop` del proyecto Neon (MCP de Neon, siempre con `branch_id` explícito; prod no se toca).
     - Con `npx ctx7@latest docs` y el MCP de Neon, confirmar y anotar en Decisiones:
       - Tipo del id de `neon_auth."user"` y columnas de `neon_auth."user"` y `neon_auth.account`.
       - Estrategia de adaptador para Express: primitivas de `@neondatabase/auth/server` o API HTTP directa.
       - Endpoints y cuerpos de sign-up, sign-in, sign-out, get-session, solicitud y canje de reset, cambio de contraseña (con la actual) y borrado de usuario.
       - Parámetro del enlace de reset y URL de callback de la confirmación de email.
       - Flujo OAuth (inicio, callback, verificador de sesión) para Google y GitHub.
       - Política de contraseña de Neon Auth (el BFF impone la regla completa).
       - `trusted origins` y cabeceras de IP.
     - Actualizar esta spec con los valores confirmados y los recortes.
     - Registrar un usuario de prueba con `curl` contra `NEON_AUTH_BASE_URL`.
   - **Verificaciones:**
     - Decisiones refleja cada valor confirmado y cada recorte.
     - El usuario de prueba aparece en `neon_auth."user"` (SQL por MCP de Neon, rama `develop`).
     - `localhost` está permitido en dev y un origen ajeno da `INVALID_ORIGIN`; `SITE_URL` de prod se añade a los orígenes de confianza al configurar prod.

2. **Migración de datos heredados.**
   - **Acciones:**
     - Crear `docs/neon/migrations/0003_auth_neon.sql` según el modelo de datos (ids `uuid`, sin cambio de tipo).
     - Aplicarla en la rama `develop` (MCP de Neon, `branch_id` explícito).
     - Actualizar `docs/references/deploy/neon-verify.sql` con las comprobaciones nuevas.
   - **Verificaciones:**
     - El conteo de `scores` es igual antes y después.
     - Todas las filas de `scores` antiguas tienen `user_id` NULL y siguen en los rankings.
     - `profiles` está vacía.
     - `arcade_app` puede `select` en `neon_auth."user"` y no `update`/`delete`.
   - Nota: desde este paso hasta el 3 la app de dev no puede resolver perfiles (sesiones de Supabase); es aceptable en `develop`.

3. **Capa de auth del BFF y sesión.**
   - **Acciones:**
     - Instalar la dependencia elegida en el paso 1 y crear `src/server/neon-auth.ts` y `src/server/client-ip.ts`, con JSDoc y `.spec.ts`.
     - Adaptar `src/server/session.ts` (`getSession` + `ensureProfile`; `hasPassword` y `avatarUrl` del usuario de Neon Auth), `src/server/profiles.ts` (pistas) y `GET /api/auth/me` y `POST /api/auth/sign-out`.
     - Cablear `src/server.ts` con `NEON_AUTH_*` y añadirlas a `.env` y `.env.example`.
   - **Verificaciones:**
     - `ng test --watch=false` en verde para `neon-auth`, `session`, `profiles` y `auth-api` (`me`, `sign-out`).
     - Sin sesión, `/perfil` responde 302 a `/login` y el resto de rutas sigue público.
     - Con la sesión del usuario de prueba, `GET /api/auth/me` devuelve `{ user: { id, name, avatarUrl, hasPassword } }` y el nav muestra avatar + username.
     - "Cerrar sesión" borra las cookies.

4. **Registro, login y recuperación por email.**
   - **Acciones:**
     - Reescribir `POST /api/auth/sign-up`, `/sign-in`, `/forgot-password` y `/recovery` en `src/server/auth-api.ts`:
       - `validatePassword` en servidor.
       - Usuario libre en `profiles` antes de registrar.
       - Usuario → email por SQL (`profiles` + `neon_auth."user"`) con el mismo mensaje que "contraseña mala" si no existe.
       - `/forgot-password { email }` → `POST /email-otp/request-password-reset` (204 exista o no la cuenta).
       - `/recovery { email, otp, password }` → `POST /email-otp/reset-password`, con `validatePassword` antes de llamar.
     - Añadir `POST /api/auth/verify-email { email, otp }` (→ `POST /email-otp/verify-email`, abre sesión) y `POST /api/auth/resend-code { email }` (→ `POST /email-otp/send-verification-otp`, tipo `email-verification`).
     - Mapear los códigos de Better Auth en `src/lib/auth-errors.ts` (usuario duplicado, credenciales, email sin verificar, contraseña débil/igual, límite de peticiones).
     - Reescribir `src/app/auth/pages/reset-password-page/` para el reset por código: email, código y contraseña nueva.
     - Crear el componente de código en `src/app/auth/components/` (reutilizado por registro y reset): etiqueta, `autocomplete="one-time-code"`, foco al abrir, error anunciado, reenvío, teclado, objetivo táctil, con `.spec.ts`.
   - **Verificaciones:**
     - Registro → correo con código → verificación → sesión; login sin verificar → mensaje claro.
     - Login por usuario y por email; credenciales malas → mismo mensaje para usuario inexistente y contraseña errónea.
     - Contraseña débil rechazada con 400 en servidor.
     - Reset completo por código; código incorrecto, caducado (10 min) o reusado → mensaje de código no válido; login con la contraseña vieja falla.
     - Usuario o email duplicado → 409 con mensaje claro.
     - `ng test --watch=false` en verde para `auth-api` y `auth-errors`.

5. **Google y GitHub.**
   - **Acciones:**
     - Google (dev): usa la app OAuth propia ya creada en Google Cloud Console.
       - Sustituye en Neon Auth las credenciales compartidas (`shared`) por las propias.
       - Añade la URL de callback de Neon Auth a las "URI de redirección autorizadas" de esa app.
       - El client id y el secret los pega el usuario en el panel de Neon, nunca en el chat ni en el repo.
     - GitHub (dev): el usuario crea una OAuth App con la URL de callback que muestra Neon Auth y pega client id y secret en el panel de Neon (nunca en el chat ni en el repo).
     - Reescribir `GET /auth/oauth/:provider` y `GET /auth/callback` en `src/server/auth-navigation.ts` según el flujo confirmado en el paso 1.
     - Mantener los destinos: éxito → `/`; fallo → `/login?error=oauth`; enlace de confirmación abierto sin sesión pendiente → `/login?confirmed=1` (si Neon Auth no lo necesita, se anota como recorte).
   - **Verificaciones:**
     - Login con cada proveedor crea usuario y `profiles` con username saneado (`sanitizeUsername`).
     - Un fallo del proveedor redirige a `/login?error=oauth`.
     - Volver a entrar reutiliza la cuenta.
     - `ng test --watch=false` en verde para `auth-navigation`.

6. **Perfil y puntuaciones.**
   - **Acciones:**
     - `src/server/profile-api.ts`:
       - Cambiar contraseña: pide la actual, solo identidad email, cierra otras sesiones si Neon Auth lo permite.
       - Eliminar cuenta: borra en Neon primero, después el usuario en Neon Auth por la API de plataforma (`NEON_API_KEY`) y limpia la sesión.
       - Cambiar username: sin cambios funcionales, `user_id` de la sesión de Neon Auth.
     - `src/server/scores-api.ts`: `POST /api/scores` guarda `user_id` del usuario de Neon Auth.
   - **Verificaciones:**
     - Contraseña actual incorrecta → 401 con mensaje; cambio correcto permite login con la nueva.
     - Eliminar con username mal escrito → 400.
     - Con el username correcto se borran `scores`, `profiles` y el usuario en `neon_auth."user"`, y la respuesta lleva a `/?cuenta=eliminada`.
     - Repetir un borrado a medias (Neon limpio, Auth no) se completa sin error.
     - Una partida nueva con sesión inserta `user_id` no nulo; sin sesión → 401.
     - `ng test --watch=false` en verde para `profile-api` y `scores-api`.

7. **Retirada de Supabase.**
   - **Acciones:**
     - Quitar `@supabase/ssr` y `@supabase/supabase-js` (`npm uninstall`), `src/server/supabase.ts` y su spec, `src/lib/supabase/`, `docs/supabase/` y las variables `SUPABASE_*`.
     - Quitar el MCP de Supabase de `.mcp.json` y los permisos de `.claude/settings*.json`.
     - Adaptar `docs/scripts/check-secret-client.mjs` y su descripción en `package.json`.
     - Borrar `docs/references/deploy/prod-setup.sql` y `verify-prod.sql`.
     - Limpiar menciones activas en `.claude/agents/`, `.claude/skills/add-game/`, `eslint.config.js`, `.gitignore` y comentarios de `src/`.
   - **Verificaciones:**
     - `grep -ri supabase` (sin `node_modules`, `dist`, `coverage`, `.angular`) solo da resultados en `docs/specs/` históricas y `docs/references/` de contexto.
     - `npm install`, `ng build`, `ng test --watch=false` y `ng lint` sin errores.
     - La app arranca (`npm start`) y compila sin variables `SUPABASE_*`.
     - `npm run check:secret-client` pasa tras `npm run build`.

8. **Docs, agente de seguridad y cierre.**
   - **Acciones:**
     - Reescribir `security-auditor` (agente y regla) y `docs/references/security/security-checklist.md` para Neon (rol `arcade_app`, BFF, cookies de sesión de Neon Auth).
     - Actualizar `docs/references/deploy/prod-runbook.md`:
       - Crear Neon Auth en prod (a mano).
       - Proveedores OAuth y URLs de callback.
       - Variables en Vercel (`NEON_AUTH_*`).
       - Migración `0003` a mano.
       - Aviso a usuarios de que deben re-registrarse.
     - Actualizar `CLAUDE.md` y `README.md` (Supabase → Neon Auth, variables, MCP, comandos).
     - Pasar Estado a Implementado.
   - **Verificaciones:**
     - Los docs mencionan la SPEC 23 y no describen Supabase como activo.
     - Todos los criterios de aceptación marcados.
     - `ng build && ng test --watch=false && ng lint` en verde.
     - Lanzar `security-auditor` (toca auth y datos) tras confirmación del usuario.

Un commit por paso (`23-auth-a-neon-auth: Paso N`).

---

## Plan de tests

Cada pieza lleva su `.spec.ts` en el mismo paso; los routers se prueban con un `AuthProvider` falso y la plantilla Neon falsa ya existente.

| Pieza                | Casos y límites                                                                                                                                                                                                      |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `neon-auth.ts`       | Varias `Set-Cookie` reenviadas intactas (con `Expires`); error HTTP → `AuthError` normalizado; fallo de red; `Origin` = `siteUrl`; IP solo de cabeceras de confianza                                                 |
| `client-ip.ts`       | Orden `x-vercel-forwarded-for` → `x-real-ip` → última de `x-forwarded-for`; sin cabeceras → `null`                                                                                                                   |
| `session.ts`         | Sin sesión → `null`; con sesión crea perfil perezoso; BD caída → `PLAYER`; `/perfil` sin sesión → 302; `/api/*` y estáticos no pasan por el middleware                                                               |
| `profiles.ts`        | Pistas de Neon Auth (nombre, email, imagen); colisión de username → sufijo; agotar intentos lanza                                                                                                                    |
| `auth-api.ts`        | Cada endpoint: validación 400, duplicado 409, credenciales 401 sin enumerar, límite 429, error inesperado 500 genérico, forgot idéntico exista o no la cuenta, `verify-email` con código válido, inválido y caducado |
| `auth-navigation.ts` | Proveedor no permitido, error del proveedor, éxito, enlace sin sesión pendiente                                                                                                                                      |
| `profile-api.ts`     | Sin sesión 401; cuenta sin contraseña 400; contraseña igual/débil/no coincide; borrado idempotente; 23505 → 409                                                                                                      |
| `scores-api.ts`      | `user_id` de la sesión, nunca del cuerpo; 401 sin sesión; `score` > 1.000.000 rechazado                                                                                                                              |
| `auth-errors.ts`     | Cada código de Better Auth conocido → mensaje; desconocido → `null`                                                                                                                                                  |
| Reset page (Angular) | Lee el parámetro nuevo; sin parámetro → mensaje de enlace inválido                                                                                                                                                   |

## Criterios de aceptación

- [x] No queda `@supabase/*` en `package.json` ni imports de `lib/supabase/` o `server/supabase` en `src/`.
- [x] Registro con confirmación por email, login por email y por usuario, y recuperación de contraseña funcionan de punta a punta.
- [x] Login con Google y con GitHub crea cuenta y perfil; si algún proveedor se recorta, consta en Decisiones.
- [x] `/perfil` sin sesión redirige (302) a `/login`; el resto de rutas siguen públicas y el invitado puede jugar sin guardar.
- [x] Contraseña débil se rechaza en servidor (≥8, minúscula, mayúscula, dígito, símbolo).
- [x] Cambiar contraseña exige la actual correcta; eliminar cuenta borra `scores`, `profiles` y el usuario de Neon Auth.
- [x] Las puntuaciones antiguas siguen visibles con su `player_name` y `user_id` NULL; las nuevas llevan `user_id`.
- [x] La app arranca y compila sin variables `SUPABASE_*`.
- [x] `NEON_API_KEY`, `DATABASE_URL` y `RESEND_API_KEY` no aparecen en `dist/arcade-vault/browser` (`npm run check:secret-client`).
- [x] Los endpoints `/api/auth/*`, `/api/profile/*` y `SessionUser` mantienen su contrato; Angular solo cambia en el parámetro del reset.
- [x] Accesibilidad (WCAG-2.2-AA): login, registro, olvido y reset conservan etiquetas, foco, anuncio de errores y teclado; sin regresiones frente a la SPEC 25 (deuda de contraste diferida).
- [x] `security-auditor`, checklist, `CLAUDE.md`, `README.md` y runbook describen Neon, sin Supabase activo.
- [x] `ng build && ng test --watch=false && ng lint` en verde (cobertura ≥80 % fuera de `src/lib/**`).

---

## Resultados del spike (paso 1, 2026-12-14, rama `develop`)

Confirmado contra Neon Auth de `develop` (proyecto `weathered-rice-34600788`, MCP de Neon y `curl` a `NEON_AUTH_BASE_URL`):

- **Base URL:** `https://ep-curly-glitter-bh43j7qa.neonauth.c-10.eu-central-1.aws.neon.tech/neondb/auth` (Better Auth; JWKS en `/.well-known/jwks.json`). Neon Auth ya estaba habilitado en `develop`.
- **Tipo de id:** `uuid` en `neon_auth."user".id`, `account."userId"` y `session."userId"`. `profiles.id` y `scores.user_id` ya son `uuid`: la migración no cambia de tipo.
- **Columnas para `arcade_app`:**
  - `neon_auth."user"`: `id`, `email`, `name`, `image`, `emailVerified`.
  - `neon_auth.account`: `userId`, `providerId` (`credential` = tiene contraseña).
- **Endpoints HTTP verificados** (cuerpo JSON, cabecera `Origin` obligatoria):
  - `POST /sign-up/email` `{ email, password, name }` → 200 con `token: null` (sin sesión hasta verificar) y envía el código.
  - `POST /sign-in/email` → 200 con cookie; sin verificar → `EMAIL_NOT_VERIFIED`.
  - `POST /email-otp/send-verification-otp` `{ email, type: "email-verification" }` → `{ success }` (reenvío).
  - `POST /email-otp/verify-email` `{ email, otp }` → 200, `emailVerified: true` y sesión automática; código malo → `INVALID_OTP`.
  - `POST /email-otp/request-password-reset` `{ email }` → `{ success }` (código de 6 dígitos, caduca en 10 min).
  - `POST /email-otp/reset-password` `{ email, otp, password }` → `{ success }`; la contraseña vieja deja de funcionar.
  - `GET /get-session` con la cookie → `{ session, user }`.
  - `POST /change-password` `{ currentPassword, newPassword, revokeOtherSessions }` → 200.
  - `POST /sign-out` → `{ success: true }`.
  - `POST /request-password-reset` `{ email, redirectTo }` (reset por enlace, no se usa): el correo trae un enlace de 1 hora.
  - `POST /sign-in/social` `{ provider, callbackURL, errorCallbackURL }` → `{ url, redirect }` (URL `…/auth/sign-in/social/init?token=…` de Neon Auth).
- **Cookie de Neon Auth:** `__Secure-neon-auth.session_token`, `HttpOnly; Secure; SameSite=None; Partitioned`. El BFF no la reenvía tal cual: guarda el token en su propia cookie (`httpOnly`, `SameSite=Lax`) y lo reenvía a Neon Auth en cada llamada.
- **Códigos de error de Better Auth:** `PASSWORD_TOO_SHORT`, `USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL`, `INVALID_EMAIL_OR_PASSWORD`, `INVALID_PASSWORD` (contraseña actual mala), `INVALID_ORIGIN`, `PROVIDER_NOT_SUPPORTED`.
- **Política de contraseña de Neon Auth:** solo longitud mínima; la regla completa (minúscula, mayúscula, dígito, símbolo) la impone el BFF.
- **Origen:** `localhost` está permitido (`allow_localhost`), `trusted_origins` está vacío; un origen no permitido da `INVALID_ORIGIN`. Prod necesita `SITE_URL` en los orígenes de confianza.
- **Configuración final de `develop`:**
  - Verificación de email obligatoria por `otp`, con envío al registrarse y sesión automática tras verificar.
  - Google y GitHub: proveedores `standard` (apps OAuth propias; secretos solo en el panel de Neon).
  - Email: proveedor compartido (`auth@mail.myneon.app`, nombre "Neon Auth" en el correo salvo cambio de marca).
  - `revoke_sessions_on_password_reset: true`.
  - Plugin `organization` activo (sin uso).

Recortes y decisiones que se derivan:

- **Borrado de cuenta:** `POST /delete-user` devuelve **404**; Neon Auth no lo expone por HTTP.
  - Decidido: API de plataforma de Neon (`DELETE …/branches/{id}/auth/users/{user_id}`) con `NEON_API_KEY`, `NEON_PROJECT_ID` y `NEON_BRANCH_ID` solo en el servidor.
  - Razón: no da permiso de escritura sobre `neon_auth` a `arcade_app` y el endpoint es oficial.
  - La key va en `.env` y en Vercel (en prod, una key de ámbito mínimo creada a mano); nunca en el bundle (`check:secret-client` la vigila).
- **Google:** se usa la app OAuth propia (ya existe en Google Cloud Console) en lugar de las credenciales compartidas de Neon. Mismas reglas de secretos que GitHub; falta añadir la URI de callback de Neon Auth a la app.
- **GitHub:** se añade (decidido). No está habilitado (`PROVIDER_NOT_SUPPORTED`) y no hay credenciales compartidas, así que requiere una app OAuth de GitHub propia por entorno.
  - El usuario crea la app y pega el client id y el secret **él mismo en el panel de Neon**; nunca se pasan por el chat.
  - La URL de callback es la que muestra Neon Auth al añadir el proveedor.
- **Confirmación por email: código (`otp`), decidido.**
  - Razones frente a `link`:
    - Con el proveedor compartido de Neon, `link` falla con `INVALID_EMAIL_VERIFICATION_METHOD`; exigiría SMTP propio y un dominio verificado, que el proyecto no tiene ni va a comprar.
    - Los escáneres de correo (Hotmail/Outlook) pueden gastar el enlace y el usuario que lo abre en otro dispositivo acaba sin sesión.
    - El código funciona igual en cualquier dispositivo y el móvil lo autorrellena (`one-time-code`).
  - Verificado de punta a punta con un correo real: registro → código de 6 dígitos → `verify-email` → sesión.
  - Consecuencia: pantalla de código en `src/app/auth/` (alcance, con accesibilidad y tests) y endpoints `verify-email` y `resend-code` en el BFF.
- **Recuperación de contraseña: por código, decidido.**
  - Verificado de punta a punta: `email-otp/request-password-reset` → código → `email-otp/reset-password` → login con la nueva y la vieja rechazada.
  - Coherente con el registro y reutiliza el componente de código; no depende de redirecciones ni de un parámetro de enlace.
  - El reset por enlace (`/request-password-reset`) funciona pero no se usa.
- **SMTP propio (Resend/Gmail):** descartado. Sin dominio verificado, Resend solo entrega al correo de la cuenta; el proveedor compartido de Neon entrega a cualquiera. Una marca propia en el correo queda para una spec futura.
- **Adaptador:** API HTTP directa desde el BFF (sin `@neondatabase/auth/server`, que es beta).
- **Sin `NEON_AUTH_COOKIE_SECRET` (paso 3):** el token de sesión ya viene firmado por Better Auth y el BFF no cachea la sesión, así que ese secreto (propio del SDK de Next) no se usa. El BFF guarda el token en su cookie `av_session`.

- **Flujo OAuth (paso 5), leído del SDK `@neondatabase/auth` 0.7 y probado el inicio con `curl`:**
  - `POST /sign-in/social` `{ provider, callbackURL, errorCallbackURL }` → `{ url }` y dos `Set-Cookie` de reto (`__Secure-neon-auth.session_challenge` y la grafía antigua `session_challange`, 10 min).
  - El BFF guarda el reto en su cookie `av_oauth` (`httpOnly`, `SameSite=Lax`) y redirige a `url`.
  - Tras el proveedor, Neon Auth vuelve a `callbackURL` con `?neon_auth_session_verifier=<v>`.
  - El BFF hace `GET /get-session?neon_auth_session_verifier=<v>` con las dos cookies de reto y recibe el token de sesión; borra `av_oauth` (un solo uso).
  - Fallo del proveedor → `errorCallbackURL` (`/auth/callback?error=oauth`) → `/login?error=oauth`.
- **Recorte: sin `/login?confirmed=1`.** La confirmación de email es por código, no por enlace; el callback solo atiende OAuth.

Pendiente de confirmar al implementar (no bloquea el paso 1):

- Cabeceras de IP que Neon Auth acepta: paso 3 (si no las acepta, se anota como recorte).
- Límite de intentos y de reenvío del OTP: paso 4.

---

## Decisiones

- **Sí:** Neon Auth gestionado.
  - Razón: misma BD y menos código propio de emails, OAuth y reset que Auth.js/Better Auth autoalojado.
- **No:** Auth.js/Better Auth propio.
  - Razón: más mantenimiento (correos, reset, OAuth) para un proyecto de curso.
- **Sí:** integrar Neon Auth en el BFF Express (el navegador sigue hablando solo con `/api/*` y `/auth/*`).
  - Razón: conserva cookies `httpOnly`, CSRF por `Origin` y el contrato con Angular; el SDK de Next ya no aplica.
- **Sí:** el adaptador (primitivas `@neondatabase/auth/server` o HTTP directo) se decide en el paso 1 y queda tras el puerto `AuthProvider`.
  - Razón: las primitivas son beta; el puerto aísla el cambio.
- **Sí:** los usuarios se re-registran.
  - Razón: no hay forma fiable de portar hashes ni identidades OAuth.
- **Sí:** `scores` antiguas sin dueño (`user_id` NULL).
  - Razón: conserva el ranking sin inventar propiedad; reasignación posible en spec futura.
- **Sí:** quitar la FK de `scores` **antes** de vaciar `profiles`.
  - Razón: con la FK `on delete cascade`, vaciar `profiles` borraría las puntuaciones.
- **Sí:** `profiles` propia y usuario → email por SQL en servidor.
  - Razón: Neon Auth gestionado puede no traer plugin de username; evita depender de él.
- **Sí:** `arcade_app` con `select` solo de las columnas necesarias de `neon_auth`.
  - Razón: mínimo privilegio; sin escritura en el esquema gestionado.
- **Sí:** anotar recortes tras el spike (paso 1) en vez de asumir capacidades.
  - Razón: la doc de Neon Auth puede variar; mejor confirmar antes de reescribir endpoints.
- **Sí:** conservar reglas de SPEC 16-20 (contraseña, username, origen fijo, invitado no guarda).
  - Razón: la migración no debe cambiar el producto.
- **Sí:** adaptar `check-secret-client` en lugar de borrarlo.
  - Razón: sigue protegiendo los secretos del bundle; solo cambian los nombres.
- **No:** rate limit propio ni CAPTCHA.
  - Razón: mismo criterio que SPEC 19/20; dependemos de lo que ofrezca Neon Auth.
- **Sí:** retirar Supabase por completo, incluido MCP y agente de seguridad adaptado.
  - Razón: evitar dos proveedores y documentación contradictoria.
- **Sí:** Claude no toca prod: Neon Auth, OAuth y migración `0003` en prod van a mano con el runbook.
  - Razón: regla vigente (lectura sola en prod).

---

## Riesgos

| Riesgo                                                                                            | Mitigación                                                                                            |
| ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Neon Auth no ofrece alguna función (cambio de contraseña con la actual, borrado, GitHub, límites) | Paso 1 lo confirma antes de tocar endpoints; recortes documentados                                    |
| Primitivas de servidor en beta o sin adaptador Express estable                                    | Puerto `AuthProvider`; alternativa por HTTP directo                                                   |
| Cookies de sesión corruptas al reenviar `Set-Cookie`                                              | `getSetCookie()` y test con `Expires`                                                                 |
| Cuerpo JSON reprocesado rompe firmas upstream en rutas proxy                                      | Si se usa proxy, `express.raw` solo en ese montaje; el resto sigue con `express.json()`               |
| Usuarios existentes pierden acceso                                                                | Aviso en runbook y en la web (proyecto de curso); sin datos sensibles perdidos                        |
| Un usuario nuevo toma un username que ya aparece en puntuaciones antiguas                         | Aceptado: las antiguas conservan `player_name`; no hay dueño                                          |
| Tipo del id de usuario distinto al esperado (uuid vs text)                                        | Paso 1 lo fija; la migración ajusta `profiles.id` y `scores.user_id`                                  |
| Borrado parcial (Neon sí, Auth no)                                                                | Orden Neon primero; reintento seguro; `ensureProfile` recrea el perfil si el usuario sigue existiendo |
| Callbacks OAuth y orígenes de confianza mal configurados en prod                                  | Runbook con lista exacta; probar en staging antes del merge                                           |
| `SITE_URL` desalineada con los orígenes de confianza de Neon Auth                                 | Mismo valor; verificación manual                                                                      |
| Dev inutilizable entre los pasos 2 y 3                                                            | Aceptado en `develop`; el paso 3 sigue al 2 sin pausas largas                                         |
| Pérdida de controles de seguridad de SPEC 17/20 al borrar Supabase                                | Paso 8 reescribe checklist y `security-auditor`; auditoría final                                      |

---

## Qué **no** entra en esta spec

- Migrar usuarios o identidades OAuth existentes.
- MFA, magic link, roles.
- Rate limit propio, CAPTCHA, CSP/HSTS.
- Reasignar puntuaciones antiguas.
- Rediseño de las pantallas de auth.

Cada uno, si llega, va en su propia spec.
