# Runbook: producción (Neon + Supabase Auth + Vercel)

Claude **no** escribe en prod: solo lee (Supabase con el rol `claude_reader`, apartado 8; Neon con un acceso de solo lectura a la rama `production`). Todo lo demás lo haces tú en los paneles. Solo estructura + seeds (los usuarios y puntuaciones de prueba de dev no se migran).

Producción es **un único proyecto de Vercel** (Angular, SPEC 24-29) conectado a Supabase prod. Raíz del repo = la app: _Root Directory_ `.`, preset **Other**, `vercel.json` (instalación con `npm ci`, salida `dist/arcade-vault/browser`, función `api/index.mjs`), _Production Branch_ `master`. El proyecto antiguo de Next sigue en Vercel solo para redirigir con 308 a Angular (su Git está desconectado y sin variables secretas); el 308 vive en la rama `master` anterior a la SPEC 29 y no se vuelve a desplegar.

Placeholders: `<PROD_REF>` (Project Settings → General → Reference ID), `<PROD_URL>` (`https://arkade-vault-eight.vercel.app`, sin `/` final), `<PROD_HOST>` (la misma URL sin `https://`).

> Nunca pegues claves ni tokens en el repo, en este archivo ni en el chat con Claude. Los valores reales viven solo en los paneles de Vercel y Supabase. Si alguno se expone, rótalo.

## 1. Base de datos (SQL Editor de prod)

1. Opcional, comprobar que prod está vacío: `select count(*) from information_schema.tables where table_schema = 'public';` → debe dar 0.
2. Copiar **todo** `docs/references/deploy/prod-setup.sql`, pegarlo en SQL Editor y ejecutar. Una sola vez (si se repite, falla porque las tablas ya existen).
3. Ejecutar `docs/references/deploy/verify-prod.sql` y comparar con la línea base de abajo.

El script equivale a las migraciones 0001-0012 consolidadas. No deja historial de migraciones en prod: los cambios futuros se aplican pegando el SQL nuevo en el SQL Editor.

### Migraciones 0013 y 0014

`prod-setup.sql` (0001-0012) **no** las incluye. Pegar a mano, en orden, `docs/supabase/migrations/0013_scores_solo_usuarios.sql` (SPEC 18: solo con sesión se guarda puntuación; **borra de forma irreversible** las puntuaciones con `user_id is null`, exportarlas antes si se quieren conservar: `select * from public.scores where user_id is null;`) y `0014_sync_player_name.sql`. Después, `verify-prod.sql` debe mostrar la policy `scores insert usuario` (y no `scores insert anónimo`) y la función `sync_scores_player_name`.

### Datos en Neon (SPEC 22)

Desde la SPEC 22 `games`, `scores` y `profiles` viven en Neon; Supabase prod conserva solo Auth. Las migraciones 0001-0014 de arriba y `prod-setup.sql` quedan como histórico y como **origen del volcado**. Claude no tiene acceso a prod: todo a mano.

1. **Proyecto Neon**: usar la rama `production` (la predeterminada) del proyecto de Neon. No tocar la rama `develop` (es la de dev).
2. **Esquema y rol**: en el SQL Editor de la rama `production`, ejecutar en orden `docs/neon/migrations/0001_schema.sql` y `docs/neon/migrations/0002_rol_app.sql`. Una sola vez.
3. **Contraseña del rol**: `alter role arcade_app password '<PASSWORD>'` (valor largo y único, solo en el panel; nunca en el repo, en este archivo ni en el chat con Claude).
4. **Congelar escrituras**: antes del volcado, desplegar o avisar para que nadie guarde puntuaciones ni cree cuentas hasta el cambio de `DATABASE_URL`.
5. **Volcar de Supabase prod** (SQL Editor, solo lectura) `profiles` y `scores`, y generar los `insert`s (`games` ya viene del seed de `0001`): conservar `id`, `created_at` y `user_id`; `profiles` primero. Ejemplo: `select format('insert into profiles (id, username, created_at) values (%L, %L, %L);', id, username, created_at) from public.profiles;` y análogo para `scores (id, game_id, user_id, player_name, score, created_at)`.
6. **Importar** esos `insert`s en Neon `production` dentro de una transacción (`begin; … commit;`).
7. **Verificar**: ejecutar `docs/references/deploy/neon-verify.sql` y comprobar que los conteos de `games`, `profiles` y `scores` coinciden con los de Supabase prod y que el rol `arcade_app` no puede borrar `games` ni modificar `scores.score`.
8. **Vercel**: añadir `DATABASE_URL` (cadena _pooled_ del rol `arcade_app` de la rama `production`; marcar **Sensitive**; solo entorno **Production**) y hacer **Redeploy**.
9. **Comprobar**: `curl <PROD_URL>/api/games` (5 juegos), `curl "<PROD_URL>/api/games/snake/scores?limit=12"` igual que antes del corte, y el smoke de escrituras del apartado 6.

Si falla: restaurar la `DATABASE_URL` anterior no sirve (Supabase ya no se lee); usar _Instant Rollback_ del apartado 7 al último despliegue previo a la SPEC 22. Supabase prod no se borra hasta cerrar la SPEC 23 y queda como respaldo de datos.

## 2. Auth (panel prod → Authentication)

- **Providers → Email**: "Confirm email" ON; longitud mínima 8 y requisitos minúscula + mayúscula + dígito + símbolo.
- **Providers → Google / GitHub**: client id/secret; en Google Cloud y GitHub añadir el callback `https://<PROD_REF>.supabase.co/auth/v1/callback`.
- **URL Configuration**: **Site URL** = `<PROD_URL>` (los emails de confirmación y recuperación la usan). **Redirect URLs**: solo `<PROD_URL>/auth/callback` y `<PROD_URL>/auth/reset-password`. Las de la URL antigua de Next se quitan al cerrar la SPEC 29.
- **Rate Limits**: sign-ups y sign-ins 10 por 5 min.
- **IP Address Forwarding**: ON.
- **SMTP**: configurar uno propio (p. ej. Resend); el de Supabase por defecto casi no envía emails.

## 3. Vercel: proyecto y variables de entorno

Ajustes (Settings → Build and Deployment): preset **Other**, _Root Directory_ `.`, Node 22.x o superior; el resto (`installCommand`, `buildCommand`, `outputDirectory`, función y cabeceras) lo fija `vercel.json`. Settings → Environments → Production → _Production Branch_ = `master`.

Variables solo en entorno **Production** (desmarcar Preview y Development). Todas son de servidor, sin prefijo público:

| Variable                   | Valor                                                                                     |
| -------------------------- | ----------------------------------------------------------------------------------------- |
| `SUPABASE_URL`             | `https://<PROD_REF>.supabase.co`                                                          |
| `SUPABASE_PUBLISHABLE_KEY` | clave publicable de prod (Settings → API Keys)                                            |
| `SUPABASE_SECRET_KEY`      | clave secreta de prod; marcar **Sensitive**                                               |
| `DATABASE_URL`             | cadena _pooled_ del rol `arcade_app` de Neon `production` (SPEC 22); marcar **Sensitive** |
| `SITE_URL`                 | `<PROD_URL>`, sin `/` final (fija el `Origin` de CSRF y las redirecciones); obligatoria   |
| `NG_ALLOWED_HOSTS`         | `<PROD_HOST>`                                                                             |
| `RESEND_API_KEY`           | clave de Resend de prod; marcar **Sensitive**                                             |
| `CONTACT_TO_EMAIL`         | destinatario del formulario de contacto                                                   |
| `CONTACT_FROM_EMAIL`       | remitente (dominio verificado en Resend)                                                  |

Tras cambiar variables: **Redeploy** (el despliegue anterior conserva las antiguas). La IP del jugador se lee de `x-vercel-forwarded-for`/`x-real-ip`/última entrada de `x-forwarded-for` (`clientIp()` en `src/server/supabase.ts`); en otros hostings habría que revisarla.

## 4. Comprobar la app

- `/` y `/juegos` listan 5 juegos.
- Jugar como invitado: al terminar solo sale "INICIA SESIÓN PARA GUARDAR TU PUNTUACIÓN"; con sesión, guardar y ver la puntuación en el ranking.
- Crear cuenta → llega el email de confirmación → login.
- Panel prod → Advisors: solo debe quedar "Leaked password protection" (requiere Pro).

## 5. Verificación de solo lectura (Claude)

| Comprobación                | Cómo                                                                     | Esperado                                                                                     |
| --------------------------- | ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| Acceso público              | `curl -s -o /dev/null -w "%{http_code}" <PROD_URL>/`                     | 200                                                                                          |
| Datos de prod               | `curl <PROD_URL>/api/games/snake`                                        | `best` y `plays` coherentes con el ranking                                                   |
| Cabeceras en HTML           | `curl -sI <PROD_URL>/`                                                   | `x-content-type-options`, `x-frame-options`, `referrer-policy`; **sin** `x-robots-tag` ni `x-powered-by` |
| Cabeceras en API y estático | igual sobre `/api/games` y `/games/snake/fruits.png`                     | las tres cabeceras, una vez cada una                                                         |
| 404 real                    | `curl -s -o /dev/null -w "%{http_code}" <PROD_URL>/ruta-inexistente`     | 404                                                                                          |
| `/perfil` sin sesión        | `curl -sI <PROD_URL>/perfil`                                             | 302 a `/login`                                                                               |
| Navegador sin BD            | Playwright como invitado: Network en las 6 pantallas y los 5 juegos      | solo `/api/*` y `/auth/*`, nunca `supabase.co` ni `neon.tech`                                               |
| Secretos fuera del JS       | `npm run check:secret-client` tras `npm run build`                       | OK                                                                                           |
| Esquema Auth (Supabase)     | `verify-prod.sql` (rol `claude_reader`)                                  | coincide con la línea base                                                                   |
| Datos (Neon)                | `neon-verify.sql` en Neon `production`                                   | coincide con la línea base                                                                   |

## 6. Smoke manual de escrituras (tú)

Claude no escribe en prod. Usa una cuenta de prueba y bórrala al terminar:

| Prueba                     | Cómo                                                                               |
| -------------------------- | ---------------------------------------------------------------------------------- |
| Crear cuenta               | `/login` → crear cuenta; llega el email de confirmación con enlace a `<PROD_URL>`  |
| Login por email y usuario  | iniciar sesión con el email; cerrar sesión e iniciar con el username               |
| Google y GitHub            | "Continuar con …"; vuelve a `/` con sesión                                         |
| Recuperar contraseña       | "¿Olvidaste tu contraseña?"; el email lleva a `/auth/reset-password`; cambiarla    |
| Guardar puntuación         | con sesión, jugar y terminar; aparece en el leaderboard y en el Salón de la fama   |
| `/perfil`                  | cambiar username y cambiar contraseña (pide la actual)                             |
| Contacto                   | enviar el formulario de `/about`; llega al `CONTACT_TO_EMAIL`                      |
| Borrar la cuenta de prueba | `/perfil` → Zona peligrosa → Eliminar cuenta; vuelve a `/?cuenta=eliminada`        |
| Cascada                    | `select count(*) from public.profiles where username = '<USERNAME>'` y lo mismo en `scores` (por `player_name`) → 0 |

## 7. Vuelta atrás

Next ya no existe en el repo (queda en el historial de git). Si un despliegue de Angular falla: Vercel → Deployments → último despliegue bueno → _Instant Rollback_. Si el fallo está en el código, `git revert` del commit en `master` y redeploy. Un 308 cacheado en la URL antigua de Next no afecta al rollback de Angular.

## 8. Acceso de solo lectura para Claude (opcional, pooler)

Usuario propio `claude_reader` (contraseña distinta a la de `postgres`) miembro del grupo `prod_readonly`. Solo `SELECT` en `public`; sin acceso a `auth.*`. Ejecutar en el SQL Editor de prod como `postgres`. **No guardar la contraseña en el repo**: solo en env / `.claude/settings.local.json` (gitignored).

```sql
-- 1. Rol de grupo (solo permisos, sin login)
create role prod_readonly nologin;
grant usage on schema public to prod_readonly;
grant select on all tables in schema public to prod_readonly;
alter default privileges for role postgres in schema public
  grant select on tables to prod_readonly;

-- 2. Usuario de login con su propia contraseña
create role claude_reader with
  login inherit
  password 'CAMBIAR_POR_PASSWORD_LARGA_Y_UNICA'
  nosuperuser nocreatedb nocreaterole noreplication
  bypassrls
  connection limit 3;
grant prod_readonly to claude_reader;

-- 3. Config de solo lectura (en el usuario, no se hereda del grupo)
alter role claude_reader set default_transaction_read_only = on;
alter role claude_reader set statement_timeout = '15s';
alter role claude_reader set idle_in_transaction_session_timeout = '30s';
alter role claude_reader set search_path = public;

-- 4. Sin escritura
revoke create on schema public from prod_readonly, claude_reader;
```

Si `bypassrls` da error de permisos: quitarlo del `create role` y añadir (solo prod, sin migración en dev):

```sql
create policy "prod_readonly select" on public.games    for select to prod_readonly using (true);
create policy "prod_readonly select" on public.scores   for select to prod_readonly using (true);
create policy "prod_readonly select" on public.profiles for select to prod_readonly using (true);
```

Verificación:

```sql
select rolname, rolcanlogin, rolbypassrls, rolconfig from pg_roles
where rolname in ('prod_readonly','claude_reader');

-- PG16+: postgres es admin de claude_reader pero sin opción SET → "permission denied to set role".
grant claude_reader to postgres with set true;

set role claude_reader;
select count(*) from public.scores;          -- OK
insert into public.games(id) values ('x');   -- debe fallar
select count(*) from auth.users;             -- debe fallar (permission denied)
reset role;

-- limpiar tras probar
revoke set option for claude_reader from postgres;
```

Alternativa: probar con la cadena del pooler (abajo) y repetir los tres `select`/`insert`; valida además contraseña y pooler. Si `scores` devuelve 0 filas habiendo datos, falta `bypassrls` (usar las policies).

Conexión (Dashboard → Connect → Session pooler):

```text
postgresql://claude_reader.<PROJECT_REF>:<PASSWORD>@aws-0-<region>.pooler.supabase.com:5432/postgres
```

- Usuario = `claude_reader.<PROJECT_REF>` (lo exige Supavisor). 5432 = session mode; 6543 = transaction mode.
- Rotar: `alter role claude_reader password 'nueva';` · Bloquear: `alter role claude_reader nologin;` · Borrar: `drop role claude_reader;`

## Línea base de dev (salida de `verify-prod.sql`)

```text
ext      pg_stat_statements, pgcrypto, plpgsql, supabase_vault, unaccent, uuid-ossp
func     email_for_username secdef=true anon=false auth=false service=true
func     handle_new_user    secdef=true anon=false auth=false service=true
func     sync_scores_player_name secdef=true anon=false auth=false service=true   (tras 0014)
func     rls_auto_enable    secdef=true anon=false auth=false service=true   (solo si existe en prod)
game     arkanoid ARCADE green | asteroids SHOOTER magenta | frogger ARCADE green
         snake ARCADE green | tetris PUZZLE cyan
policy   games    | games lectura pública    | SELECT
         profiles | profiles lectura pública | SELECT
         profiles | profiles update propio   | UPDATE
         scores   | scores insert usuario    | INSERT   (tras 0013, SPEC 18)
         scores   | scores lectura pública   | SELECT
table    game_stats rls=false kind=v   (vista security_invoker)
         games rls=true kind=r | profiles rls=true kind=r | scores rls=true kind=r
trigger  on_auth_user_created
```
