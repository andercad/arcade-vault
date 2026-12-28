# Runbook: producción (Neon + Neon Auth + Vercel)

Claude **no** escribe en prod: solo lee (Neon, rama `production`, por el MCP `neon-prod` con `readonly=true`, que Neon impone; el hook `neon-guard` bloquea `mcp__neon__*` fuera de `develop`; el rol `claude_reader` del apartado 8 es una alternativa por SQL). Todo lo demás lo haces tú en los paneles. Solo estructura + seeds (los usuarios y puntuaciones de prueba de dev no se migran).

Producción es **un único proyecto de Vercel** (Angular, SPEC 24-29). Raíz del repo = la app: _Root Directory_ `.`, preset **Other**, `vercel.json` (instalación con `npm ci`, salida `dist/arcade-vault/browser`, función `api/index.mjs`), _Production Branch_ `master`. El proyecto antiguo de Next sigue en Vercel solo para redirigir con 308 a Angular (su Git está desconectado y sin variables secretas); el 308 vive en la rama `master` anterior a la SPEC 29 y no se vuelve a desplegar.

Desde la **SPEC 23** la identidad es Neon Auth (Better Auth gestionado, esquema `neon_auth` en la misma BD) y Supabase ya no se usa. Los usuarios de Supabase **no se portan**: se vuelven a registrar.

Placeholders: `<PROD_URL>` (`https://arcade-vault-prod.vercel.app`, sin `/` final), `<PROD_HOST>` (la misma URL sin `https://`), `<NEON_AUTH_URL>` (Base URL de Neon Auth de la rama `production`, panel de Neon → Auth).

> Nunca pegues claves ni tokens en el repo, en este archivo ni en el chat con Claude. Los valores reales viven solo en los paneles de Vercel y Neon. Si alguno se expone, rótalo.

## 1. Base de datos (Neon, rama `production`)

Usar la rama `production` (la predeterminada) del proyecto de Neon. No tocar la rama `develop` (es la de dev).

1. **Esquema y rol**: en el SQL Editor de la rama `production`, ejecutar en orden, una sola vez:
   - `docs/neon/migrations/0001_schema.sql` (`games`, `scores`, `profiles`, vista `game_stats`, seed de los 5 juegos)
   - `docs/neon/migrations/0002_rol_app.sql` (rol `arcade_app`)
2. **Contraseña del rol**: `alter role arcade_app password '<PASSWORD>'` (valor largo y único, solo en el panel; nunca en el repo, en este archivo ni en el chat con Claude).
3. **Neon Auth** (apartado 2): habilitarlo antes de `0003`, porque crea el esquema `neon_auth` que la migración necesita.
4. **Auth heredada**: ejecutar `docs/neon/migrations/0003_auth_neon.sql` (SPEC 23). Quita la FK de `scores.user_id`, la deja nullable, pone `user_id` a NULL, **vacía `profiles`** y da a `arcade_app` el `select` mínimo sobre `neon_auth`. Una sola vez; el orden es parte de la migración (la FK se quita antes de vaciar `profiles` para no borrar `scores` en cascada).
5. **Puntuaciones existentes** (solo si prod ya tenía datos de la SPEC 22 o del volcado de Supabase): conservarlas por `player_name`, con `user_id` NULL.
   - Si prod ya estaba en Neon, `0003` ya las deja así: no hay que volcar nada.
   - Después, ejecutar `docs/neon/migrations/0004_fk_neon_auth_cascade.sql` (SPEC 36): borra huérfanos y crea `profiles_id_fkey`/`scores_user_id_fkey` con `on delete cascade` hacia `neon_auth."user"`, para que borrar un usuario en la consola de Neon borre su perfil y scores. Con el rol propietario, tras `0003`.
   - Si no, volcar de Supabase prod (SQL Editor, solo lectura) e importar en Neon dentro de `begin; … commit;`, **después** de `0003`: `select format('insert into scores (id, game_id, player_name, score, created_at) values (%L, %L, %L, %L, %L);', id, game_id, player_name, score, created_at) from public.scores;`
6. **Puntuaciones sin duplicados** (SPEC 32): ejecutar `docs/neon/migrations/0005_scores_client_id.sql` (añade `scores.client_id` y su índice único parcial), con el rol propietario y **antes** de desplegar el código de la SPEC 32: sin la columna, `POST /api/scores` con `clientId` responde 500.
7. **Verificar**: ejecutar `docs/references/deploy/neon-verify.sql` y comprobar:
   - `games` = 5; `profiles` = 0 hasta que alguien se registre; `scores` = las heredadas, todas con `user_id` NULL.
   - `scores.user_id` nullable y sin `scores_user_id_fkey`.
   - `arcade_app` no puede borrar `games`, modificar `scores.score`, leer `neon_auth.account.password` ni escribir en `neon_auth`.

Si hay usuarios en Supabase prod: Supabase prod no se borra hasta cerrar la SPEC 23 en prod y queda como respaldo; no se lee desde la app.

## 2. Neon Auth (panel de Neon, rama `production`, a mano)

Claude no toca prod: todo esto lo haces tú.

1. **Habilitar Neon Auth** en la rama `production` y copiar la **Base URL** (`<NEON_AUTH_URL>`, termina en `/<base de datos>/auth`).
2. **Orígenes de confianza** (`trusted_origins`): añadir `<PROD_URL>`. Es el valor de `SITE_URL`, el `Origin` que envía el BFF; sin él, Neon Auth responde `INVALID_ORIGIN`.
   - **Desactivar "Allow Localhost"** (Settings → Better Auth): viene activo por defecto para desarrollo y en prod permitiría peticiones de auth con `Origin` `localhost` (lo recomienda la checklist de producción de Neon).
   - Quitar `http://localhost:4200/` de `trusted_origins` en prod si estuviera.
3. **Email**:
   - Verificación de email **obligatoria por código (`otp`)**, con envío al registrarse y sesión automática tras verificar.
   - `revoke_sessions_on_password_reset` activo.
   - Proveedor de correo compartido de Neon (`auth@mail.myneon.app`; el remitente dice "Neon Auth"). Está pensado para desarrollo y **tiene límite de envíos**: aceptable para el curso; con tráfico real hace falta SMTP propio y dominio verificado (spec futura).
4. **Google** (app OAuth propia de Google Cloud Console): en Neon Auth → proveedores, tipo `standard` con client id y secret (pegados por ti en el panel); en Google Cloud añadir a "URI de redirección autorizadas" la **URL de callback que muestra Neon Auth**.
5. **GitHub** (OAuth App propia por entorno): crearla en GitHub con la **URL de callback que muestra Neon Auth**, y pegar client id y secret en el panel de Neon.
6. **Límites de Neon Auth**: no hay nada que configurar. Verificado en `develop`: tras 9 logins fallidos seguidos desde la misma IP responde 429 con `x-retry-after`, y el BFF lo muestra como "Demasiados intentos".
7. **API key de plataforma** para borrar cuentas (Neon Auth no expone el borrado por HTTP): crear una key de **ámbito mínimo** (solo este proyecto) y apuntar `NEON_PROJECT_ID` y el id de la rama `production` (`NEON_BRANCH_ID`).
8. **Aviso a los usuarios**: Supabase no se migra; quien tuviera cuenta debe registrarse de nuevo (con el mismo username si sigue libre; las puntuaciones antiguas conservan su `player_name`, pero ya no tienen dueño). Publicar el aviso antes del corte.

## 3. Vercel: proyecto y variables de entorno

Ajustes (Settings → Build and Deployment): preset **Other**, _Root Directory_ `.`, Node 22.x o superior; el resto (`installCommand`, `buildCommand`, `outputDirectory`, función y cabeceras) lo fija `vercel.json`. Settings → Environments → Production → _Production Branch_ = `master`.

Variables solo en entorno **Production** (desmarcar Preview y Development). Todas son de servidor, sin prefijo público:

| Variable             | Valor                                                                                      |
| -------------------- | ------------------------------------------------------------------------------------------ |
| `DATABASE_URL`       | cadena _pooled_ del rol `arcade_app` de Neon `production` (SPEC 22); marcar **Sensitive**  |
| `NEON_AUTH_BASE_URL` | `<NEON_AUTH_URL>` de la rama `production` (SPEC 23)                                        |
| `NEON_API_KEY`       | key de plataforma de ámbito mínimo (apartado 2.6); marcar **Sensitive**                    |
| `NEON_PROJECT_ID`    | id del proyecto de Neon                                                                    |
| `NEON_BRANCH_ID`     | id de la rama `production`                                                                 |
| `SITE_URL`           | `<PROD_URL>`, sin `/` final (fija el `Origin` de CSRF y de Neon Auth); obligatoria         |
| `NG_ALLOWED_HOSTS`   | `<PROD_HOST>`                                                                              |
| `RESEND_API_KEY`     | clave de Resend de prod; marcar **Sensitive**                                              |
| `CONTACT_TO_EMAIL`   | destinatario del formulario de contacto                                                    |
| `CONTACT_FROM_EMAIL` | remitente (dominio verificado en Resend)                                                   |

Eliminar de Vercel `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` y `SUPABASE_SECRET_KEY` (ya no se leen).

Tras cambiar variables: **Redeploy** (el despliegue anterior conserva las antiguas). La IP del jugador se lee de `x-vercel-forwarded-for`/`x-real-ip`/última entrada de `x-forwarded-for` (`clientIp()` en `src/server/client-ip.ts`) y se reenvía a Neon Auth; en otros hostings habría que revisarla.

## 4. Comprobar la app

- `/` y `/juegos` listan 5 juegos.
- Jugar como invitado: al terminar solo sale "INICIA SESIÓN PARA GUARDAR TU PUNTUACIÓN"; con sesión, guardar y ver la puntuación en el ranking.
- Crear cuenta → llega el correo con el código de 6 dígitos → verificar → sesión.
- Las puntuaciones antiguas siguen en los rankings con su `player_name`.

## 5. Verificación de solo lectura (Claude)

| Comprobación                | Cómo                                                                   | Esperado                                                                                                 |
| --------------------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Acceso público              | `curl -s -o /dev/null -w "%{http_code}" <PROD_URL>/`                   | 200                                                                                                      |
| Datos de prod               | `curl <PROD_URL>/api/games/snake`                                      | `best` y `plays` coherentes con el ranking                                                               |
| Cabeceras en HTML           | `curl -sI <PROD_URL>/`                                                 | `x-content-type-options`, `x-frame-options`, `referrer-policy`; **sin** `x-robots-tag` ni `x-powered-by` |
| Cabeceras en API y estático | igual sobre `/api/games` y `/games/snake/fruits.png`                   | las tres cabeceras, una vez cada una                                                                     |
| 404 real                    | `curl -s -o /dev/null -w "%{http_code}" <PROD_URL>/ruta-inexistente`   | 404                                                                                                      |
| `/perfil` sin sesión        | `curl -sI <PROD_URL>/perfil`                                           | 302 a `/login`                                                                                           |
| Sesión anónima              | `curl <PROD_URL>/api/auth/me`                                          | `{"user":null}`                                                                                          |
| Navegador sin BD            | Playwright como invitado: Network en las 6 pantallas y los 5 juegos    | solo `/api/*` y `/auth/*`, nunca `neon.tech` ni `neonauth`                                               |
| Secretos fuera del JS       | `npm run check:secret-client` tras `npm run build`                     | OK (`NEON_API_KEY`, `RESEND_API_KEY`, `DATABASE_URL`)                                                    |
| Datos y permisos (Neon)     | `neon-verify.sql` en Neon `production`                                 | coincide con la línea base de ese archivo                                                                |

## 6. Smoke manual de escrituras (tú)

Claude no escribe en prod. Usa una cuenta de prueba y bórrala al terminar:

| Prueba                     | Cómo                                                                                                    |
| -------------------------- | ------------------------------------------------------------------------------------------------------- |
| Crear cuenta               | `/login` → crear cuenta; llega el correo con el código; escribirlo en la pantalla de código → sesión    |
| Reenviar código            | "Reenviar código" en la pantalla de código; llega uno nuevo                                             |
| Login por email y usuario  | iniciar sesión con el email; cerrar sesión e iniciar con el username                                    |
| Google y GitHub            | "Continuar con …"; vuelve a `/` con sesión y se crea el perfil con el username saneado                  |
| Recuperar contraseña       | "¿Olvidaste tu contraseña?" → email, código y contraseña nueva en `/auth/reset-password`; login con la nueva; la vieja falla |
| Guardar puntuación         | con sesión, jugar y terminar; aparece en el leaderboard y en el Salón de la fama                        |
| `/perfil`                  | cambiar username y cambiar contraseña (pide la actual)                                                  |
| Contacto                   | enviar el formulario de `/about`; llega al `CONTACT_TO_EMAIL`                                           |
| Borrar la cuenta de prueba | `/perfil` → Zona peligrosa → Eliminar cuenta; vuelve a `/?cuenta=eliminada`                             |
| Cascada                    | en Neon: `select count(*) from profiles where username = '<USERNAME>'` y `select count(*) from neon_auth."user" where email = '<EMAIL>'` → 0 (y `scores` con ese `user_id` → 0) |

## 7. Vuelta atrás

Next ya no existe en el repo (queda en el historial de git). Si un despliegue de Angular falla: Vercel → Deployments → último despliegue bueno → _Instant Rollback_. Si el fallo está en el código, `git revert` del commit en `master` y redeploy. Un 308 cacheado en la URL antigua de Next no afecta al rollback de Angular.

El corte de la SPEC 23 no se deshace con un rollback: el despliegue anterior usaba sesiones de Supabase, y `0003` vació `profiles` y puso `user_id` a NULL. Antes del corte, exportar `profiles` y `scores` de Neon (`select * …`) si se quisiera poder volver.

## 8. Acceso de solo lectura para Claude (opcional)

Rol propio `claude_reader` en la rama `production` de Neon, solo `SELECT` en `public`, sin acceso a `neon_auth`. Ejecutar en el SQL Editor de la rama `production` como propietario. **No guardar la contraseña en el repo**: solo en env / `.claude/settings.local.json` (gitignored).

```sql
-- 1. Rol de login con su propia contraseña, solo lectura
create role claude_reader with
  login
  password 'CAMBIAR_POR_PASSWORD_LARGA_Y_UNICA'
  nosuperuser nocreatedb nocreaterole noreplication nobypassrls
  connection limit 3;

-- 2. Solo SELECT en public
grant usage on schema public to claude_reader;
grant select on all tables in schema public to claude_reader;
alter default privileges in schema public grant select on tables to claude_reader;

-- 3. Config de solo lectura
alter role claude_reader set default_transaction_read_only = on;
alter role claude_reader set statement_timeout = '15s';
alter role claude_reader set idle_in_transaction_session_timeout = '30s';
alter role claude_reader set search_path = public;
```

Verificación (conectado como `claude_reader`, cadena _pooled_ de la rama `production`):

```sql
select count(*) from public.scores;                 -- OK
insert into public.games(id) values ('x');          -- debe fallar
select count(*) from neon_auth."user";              -- debe fallar (permission denied)
```

- Rotar: `alter role claude_reader password 'nueva';` · Bloquear: `alter role claude_reader nologin;` · Borrar: `drop role claude_reader;`
