# SPEC 22 — Datos a Neon (Supabase Auth sigue vivo)

> **Estado:** Implementado
>
> **Depende de:** SPEC 04 (cimientos BD), SPEC 06 (leaderboard), SPEC 16 (autenticación), SPEC 18 (solo logueados puntúan), SPEC 19 (perfil y borrar cuenta), SPEC 26 (auth, guardado y contacto en Angular), SPEC 28 (producción = Angular), SPEC 29 (retirada de Next)
> **Fecha:** 2026-12-11
> **Objetivo:** Mover `games`, `scores` y `profiles` de Supabase Postgres a Neon con el driver serverless desde el BFF Express (`src/server/`), manteniendo Supabase Auth hasta la SPEC 23.

---

## Por qué existe esta spec

Se migra de Supabase a Neon en dos specs para que cada paso deje la app funcional:

- **SPEC 22 (esta):** datos. Supabase solo conserva Auth (sesión en cookies, OAuth, correos).
- **SPEC 23:** autenticación a Neon Auth y retirada total de Supabase. Se reescribe para Angular después de esta.

Hoy el BFF lee con la clave publicable (RLS) y escribe con la sesión del jugador (`auth.uid()`, `default auth.uid()` en `scores.user_id`). En Neon no hay PostgREST ni RLS con JWT en este diseño: **la frontera de seguridad pasa a ser el BFF** (comprobaciones en código) más un **rol de BD con permisos mínimos**. El navegador ya no habla con ninguna BD (solo con `/api/*`), así que el cliente Angular no cambia.

Esta spec sustituye a la versión original, escrita para la app Next (Server Actions, `lib/db.ts`, `app/*/actions.ts`), retirada en la SPEC 29.

## Alcance

**Dentro:**

- Entorno dev = **rama `develop`** del proyecto Neon (`br-shy-butterfly-bh290qvr`). La rama `production` (la predeterminada, `br-mute-resonance-bh5ecsgs`) es solo de prod: Claude no la toca (ver Decisiones).
- Rama `develop` con el esquema equivalente a `games`, `scores`, `profiles` y la vista `game_stats`, en `docs/neon/migrations/NNNN_*.sql` (baseline `0001_schema.sql` consolidado con el seed de los 5 juegos, y `0002_rol_app.sql`).
- Cliente de BD en `src/server/db.ts` (`@neondatabase/serverless`, `neon()` por HTTP, variable `DATABASE_URL`), inyectado en los routers como ya se hace con los clientes de Supabase.
- Rol de BD limitado `arcade_app` (solo los permisos que usa la app); `DATABASE_URL` apunta a ese rol (cadena _pooled_).
- Tipos de filas escritos a mano en `src/lib/db-types.ts` (`GameRow`, `StatsRow`, `ScoreRow` de BD, `ProfileRow`); `toGame` de `src/lib/games.ts` pasa a usarlos. `src/lib/supabase/database.types.ts` queda congelado (lo sigue usando `DbClient`) hasta la SPEC 23.
- Lecturas de `src/server/api.ts` (`/api/games`, `/api/games/:id`, `/api/games/:id/scores`, `/api/scores/recent`, `/api/scores/top-today`) reescritas con SQL sobre Neon, **mismos endpoints, forma de respuesta, códigos y límites**.
- `POST /api/scores` (`scores-api.ts`): `user_id` de `getUser()` y `player_name` de `profiles.username` en Neon; `user_id` se inserta explícito (ya no hay `default auth.uid()`); se mantiene el recorte a 1.000.000 y el 401 sin sesión.
- `profiles` en Neon (`id` = id de Supabase Auth, sin FK a `auth.users`): creación **perezosa** con `ensureProfile` en `src/server/profiles.ts`, invocada desde `resolveSessionUser` (`session.ts`, primera petición con sesión) y desde `POST /api/scores`. Saneado equivalente al trigger `handle_new_user` (quitar acentos → mayúsculas → solo `[A-Z0-9_]` → 10 caracteres; si queda <3, `PLAYER`; sufijo numérico si choca).
- `auth-api.ts`: comprobar usuario libre (`sign-up`) con SQL en Neon; login por usuario resuelve usuario → id en Neon y id → email con `adminClient().auth.admin.getUserById` (sustituye a `rpc('email_for_username')`).
- `profile-api.ts`: `PATCH /username` con SQL (409 en `23505`), sincronizando `scores.player_name` en la misma transacción (sustituye al trigger `0014`); `DELETE /` borra `scores` y `profiles` en Neon y después el usuario en Supabase (`auth.admin.deleteUser`).
- `src/server.ts`: cablear `DATABASE_URL` y el cliente de Neon; `createReadClient` desaparece.
- Migración de datos dev: `games`, `profiles` y `scores` actuales de Supabase a Neon, conservando `id`, `created_at` y `user_id`.
- `docs/scripts/check-secret-client.mjs`: ya no se admite `rpc('email_for_username')` y además falla si `dist/arcade-vault/browser` contiene `DATABASE_URL`.
- Tooling: `.mcp.json` añade el MCP de Neon para dev (el de Supabase se mantiene hasta la SPEC 23); `package.json` con `@neondatabase/serverless`; `.env.example` con `DATABASE_URL`.
- Prod: sección Neon en `docs/references/deploy/prod-runbook.md` + `docs/references/deploy/neon-verify.sql` (pasos manuales; Claude no tiene acceso a prod).
- Docs: `CLAUDE.md`, `README.md`, `docs/references/security/security-checklist.md`.

**Fuera (specs futuras):**

- Neon Auth, OAuth, correos, retirada de `@supabase/*` y de las variables Supabase (SPEC 23).
- Reescribir el agente `security-auditor` y su regla para Neon (SPEC 23; hasta entonces sus checks de RLS no cubren Neon).
- ORM (Drizzle/Prisma) o generación de tipos desde la BD.
- Neon Data API / PostgREST y RLS.
- Tope de puntuación por juego (validación anti-trampas).
- Ramas Neon por PR/preview.
- Cambios en el cliente Angular (`src/app/`): la API HTTP no cambia.

---

## Modelo de datos

Mismas tablas que hoy. Diferencias: `profiles.id` y `scores.user_id` son el uuid del usuario de Supabase Auth **sin FK a `auth.users`**, y no hay RLS ni triggers.

```sql
-- docs/neon/migrations/0001_schema.sql (resumen; games y game_stats idénticas a 0003 + 0009)
create table profiles (
  id uuid primary key,                       -- id de Supabase Auth
  username text not null check (username ~ '^[A-Z0-9_]{3,10}$'),
  created_at timestamptz not null default now()
);
create unique index profiles_username_key on profiles (username);

create table scores (
  id uuid primary key default gen_random_uuid(),
  game_id text not null references games(id),
  user_id uuid not null references profiles(id) on delete cascade,
  player_name text not null check (char_length(player_name) between 1 and 10),
  score int not null check (score between 0 and 1000000),
  created_at timestamptz not null default now()
);
create index scores_game_score_idx on scores (game_id, score desc, created_at);
create index scores_created_idx on scores (created_at desc);
create index scores_user_idx on scores (user_id);
-- game_stats: left join games/scores, best y plays, igual que hoy (sin security_invoker)
```

```sql
-- docs/neon/migrations/0002_rol_app.sql: permisos mínimos del rol que usa la app
-- games, game_stats: select
-- scores:   select, insert, delete, update (player_name)   -- delete por borrar cuenta; update por cambiar username
-- profiles: select, insert, update (username), delete
```

```ts
// src/lib/db-types.ts (a mano; sustituye a Database['public'] para los datos)
export interface GameRow {
  id: string;
  title: string;
  short: string;
  long: string;
  cat: string;
  cover: string;
  color: string;
  sort_order: number;
}
export interface StatsRow {
  game_id: string;
  best: number;
  plays: number;
}
export interface ProfileRow {
  id: string;
  username: string;
  created_at: string;
}
```

```ts
// src/server/db.ts
export type Db = NeonQueryFunction<false, false>; // neon(DATABASE_URL)
export type DbFactory = () => Db | null; // null si falta DATABASE_URL; inyectable en tests

// src/server/profiles.ts
export function sanitizeUsername(raw: string): string; // pura: base saneada, sin sufijo
export async function ensureProfile(db: Db, userId: string, hints: ProfileHints): Promise<string>; // devuelve username
```

Variable nueva: `DATABASE_URL` (cadena **pooled** del rol `arcade_app`, solo servidor; nunca en el bundle ni con prefijo público). El esquema antiguo queda congelado en `docs/supabase/migrations/` como histórico (se borra en la SPEC 23).

Sin RLS, toda comprobación que hacía una policy vive en el BFF: usuario = sesión (`getUser()`), `game_id` existente (FK + 404 previo) y username propio (el id sale siempre de la sesión, nunca del cuerpo).

---

## Diseño de clases

| Pieza                       | Responsabilidad                                                                       | Depende de                                           |
| --------------------------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `src/server/db.ts`          | Crear el cliente Neon y exponer los tipos `Db`/`DbFactory`.                           | `@neondatabase/serverless`                           |
| `src/server/profiles.ts`    | `sanitizeUsername` (pura) y `ensureProfile` (insert idempotente con sufijo numérico). | `Db`                                                 |
| `src/server/api.ts`         | Lecturas públicas con SQL; mapea filas → `Game`/`ScoreRow`.                           | `DbFactory`, `toGame`, `score-format`                |
| `src/server/scores-api.ts`  | Guardar puntuación con sesión.                                                        | `SessionClientFactory`, `DbFactory`, `ensureProfile` |
| `src/server/profile-api.ts` | Username (con sync de scores) y borrado Neon → Supabase.                              | `DbFactory`, clientes Supabase de auth               |
| `src/server/auth-api.ts`    | Usuario libre y usuario → email.                                                      | `DbFactory`, `adminClient`                           |
| `src/server/session.ts`     | `resolveSessionUser` obtiene el nombre desde Neon (`ensureProfile`).                  | `DbFactory`                                          |
| `src/lib/db-types.ts`       | Tipos de fila compartidos con `toGame`.                                               | —                                                    |

Sin capas nuevas: SQL directo en cada router (3 tablas). Los routers reciben `DbFactory` igual que hoy reciben `sessionClient`, para probarlos con un cliente falso.

---

## Plan de implementación

1. **Proyecto Neon dev, esquema y rol.**
   - **Acciones:**
     - Crear el proyecto Neon (dev) y añadir el MCP de Neon a `.mcp.json`.
     - Crear `docs/neon/migrations/0001_schema.sql` (tablas, checks, índices, vista `game_stats`, seed de los 5 juegos con `cat`/`color` de `CATEGORY_COLOR`, copiado de las migraciones `0003`–`0009`).
     - Crear `docs/neon/migrations/0002_rol_app.sql` (rol `arcade_app` y grants).
     - Aplicar ambas con el MCP de Neon **sobre la rama `develop`**, pasando siempre `branch_id` `br-shy-butterfly-bh290qvr` (sin él, el MCP usa `production`).
     - Añadir `DATABASE_URL=` a `.env.example`; el usuario pone el valor real en su `.env` (nunca en el chat).
   - **Verificaciones:**
     - `select count(*) from games` = 5.
     - `select count(*) from game_stats` = 5.
     - Con el rol `arcade_app`, `delete from games` y `update scores set score = 1` fallan por permisos.
     - `insert into scores` con `game_id` inexistente falla por FK.

2. **Cliente de BD, tipos y lecturas públicas.**
   - **Acciones:**
     - Instalar `@neondatabase/serverless`; crear `src/server/db.ts` y `src/lib/db-types.ts`.
     - Adaptar `toGame` en `src/lib/games.ts` a `GameRow`/`StatsRow`.
     - Reescribir `src/server/api.ts` con SQL (misma respuesta, `limit` 1-12 y 404/400/500 intactos) y `createApiRouter(getDb)`.
     - En `src/server.ts` crear el `DbFactory` desde `DATABASE_URL`; eliminar `createReadClient`.
     - Actualizar `src/server/api.spec.ts` con un cliente Neon falso (casos: lista, detalle, 404, `limit` inválido, fallo → 500, sin `DATABASE_URL` → 500).
   - **Verificaciones:**
     - `ng test --watch=false` y `ng lint` sin errores.
     - `curl :4200/api/games` devuelve 5 juegos; `/api/games/snake/scores?limit=3` devuelve ≤3 filas con `rank` consecutivo; `/api/games/nope` → 404.
     - `/`, `/juegos`, `/juegos/snake` y `/salon-de-la-fama` cargan sin errores (con los datos de Neon tras el paso 5; hasta entonces, contra una Neon con datos de prueba).

3. **Perfiles perezosos y guardado de puntuación.**
   - **Acciones:**
     - Crear `src/server/profiles.ts` (`sanitizeUsername`, `ensureProfile` con `insert … on conflict (id) do nothing`, reintento por `23505` de `username` con el siguiente sufijo) y su `.spec.ts`.
     - `session.ts`: `resolveSessionUser` obtiene el `username` con `ensureProfile` (hints de `user_metadata` y `email` de los claims) y recibe `DbFactory`.
     - `scores-api.ts`: leer `profiles` y `games` en Neon, insertar `user_id` explícito, mantener `Math.min(score, 1_000_000)`.
     - Actualizar `scores-api.spec.ts` y `session.spec.ts`.
   - **Verificaciones:**
     - Con sesión, terminar una partida inserta una fila con `user_id` y `player_name` del servidor (consulta SQL en Neon).
     - `POST /api/scores` con `player_name` en el cuerpo lo ignora; sin sesión → 401 y no inserta.
     - `score` 5.000.000 se guarda como 1.000.000.
     - Un usuario sin fila en `profiles` obtiene una con username válido en su primera petición con sesión.

4. **Auth y perfil sobre Neon.**
   - **Acciones:**
     - `auth-api.ts`: `sign-up` comprueba usuario libre en Neon; `sign-in` por usuario resuelve `profiles.username → id` en Neon y `adminClient().auth.admin.getUserById(id)` → email (sin `rpc`; usuario inexistente → mismo 401 genérico).
     - `profile-api.ts`: `PATCH /username` en una transacción (`update profiles` + `update scores set player_name`), `23505` → 409; `DELETE /` lee el username en Neon, borra `scores` y `profiles` en Neon y después `auth.admin.deleteUser`.
     - Actualizar `auth-api.spec.ts` y `profile-api.spec.ts`; `docs/scripts/check-secret-client.mjs` (sin excepción de `rpc`, vigila `DATABASE_URL` en `dist/arcade-vault/browser`).
   - **Verificaciones:**
     - `npm run check:secret-client` sin errores tras `npm run build`.
     - Login por usuario y por email funcionan; usuario inexistente y contraseña mala dan el mismo mensaje.
     - Cambiar a un username existente → 409; cambiar a uno libre actualiza `scores.player_name` del usuario.
     - Eliminar cuenta borra sus filas en Neon y el usuario en Supabase; si falla el borrado en Supabase, repetir la petición funciona.

5. **Migrar datos dev.**
   - **Acciones:**
     - Exportar `games`, `profiles` y `scores` de Supabase con el MCP de Supabase (`select`) y generar `insert`s.
     - Importarlos a la rama `develop` de Neon (`branch_id` `br-shy-butterfly-bh290qvr`, nunca `production`) en una transacción, conservando `id`, `created_at` y `user_id`.
     - Si `develop` ya tiene datos de prueba que chocan con el origen (p. ej. un perfil perezoso con el mismo `id`), limpiarlos antes en la misma transacción.
   - **Verificaciones:**
     - `count(*)` de `games`, `profiles` y `scores` coincide origen/destino.
     - Top 12 de cada juego idéntico entre Supabase y `/api/games/:id/scores?limit=12`.
     - `grep` de `.from(` y `.rpc(` en `src/server/` (sin specs) sin resultados.

6. **Runbook de prod, docs y cierre.**
   - **Acciones:**
     - Añadir a `docs/references/deploy/prod-runbook.md` la sección Neon (crear proyecto, ejecutar `docs/neon/migrations`, volcar `games/profiles/scores` de Supabase prod e importar, `DATABASE_URL` en Vercel, comprobar el despliegue).
     - Crear `docs/references/deploy/neon-verify.sql`.
     - Actualizar `CLAUDE.md` (Stack, Arquitectura/BFF, Datos), `README.md` (tabla de specs) y `docs/references/security/security-checklist.md` ("frontera = BFF + rol limitado").
     - Pasar Estado a Implementado.
   - **Verificaciones:**
     - `ng build && ng test --watch=false && ng lint` sin errores.
     - Los docs mencionan SPEC 22 y `DATABASE_URL`.
     - Todos los criterios de aceptación marcados.
     - Proponer lanzar `security-auditor` (toca BD, BFF y deps) sin lanzarlo sin confirmación.

Un commit por paso (`22-datos-a-neon: Paso N`).

---

## Plan de tests

| Pieza                 | Casos                                                                                                                                                                       |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `profiles.spec.ts`    | `sanitizeUsername`: acentos, minúsculas, símbolos, >10 caracteres, <3 → `PLAYER`; `ensureProfile`: crea, devuelve el existente, sufijo ante `23505`, falla tras N intentos. |
| `api.spec.ts`         | Forma de `Game`/`ScoreRow`, `limit` 1-12 y fuera de rango → 400, id inexistente → 404, error de BD → 500, sin `DATABASE_URL` → 500, `ago` de `/scores/recent`.              |
| `scores-api.spec.ts`  | 401 sin sesión, 400 juego/score inválido, 404 juego inexistente, recorte a 1.000.000, ignora `player_name` del cuerpo, `user_id` de la sesión.                              |
| `profile-api.spec.ts` | Username: 400, 409, sincroniza scores; borrado: confirmación errónea, orden Neon → Supabase, reintento si falla Supabase.                                                   |
| `auth-api.spec.ts`    | Usuario libre/ocupado, login por usuario (id → email), usuario inexistente → 401 genérico.                                                                                  |
| `session.spec.ts`     | Crea perfil perezoso, usa el existente, `/perfil` sin sesión → 302.                                                                                                         |

El cliente Neon falso es una función de plantilla (`(strings, ...values) => rows`) con respuestas programadas por test.

---

## Criterios de aceptación

- [x] Ninguna lectura/escritura de `games`, `scores` o `profiles` usa `supabase-js` (`grep` de `.from(` y `.rpc(` en `src/server/` sin specs vacío).
- [x] El navegador no contiene `DATABASE_URL` ni la cadena de Neon (`npm run check:secret-client` tras `npm run build`).
- [x] La app usa el rol `arcade_app`, que no puede borrar `games` ni modificar `scores.score`.
- [x] `POST /api/scores` sin sesión → 401 y no inserta; con sesión usa `user_id` y `player_name` del servidor e ignora lo que mande el cliente.
- [x] Los 5 juegos, mejores puntuaciones y rankings se ven igual que antes de la migración (home, biblioteca, detalle, salón de la fama).
- [x] Los conteos de `games`, `profiles` y `scores` en Neon coinciden con los de Supabase tras la importación.
- [x] Registro, login (email y usuario), cambio de username (sincroniza `scores.player_name`) y eliminar cuenta funcionan; borrar cuenta elimina datos en Neon y el usuario en Supabase.
- [x] Un usuario nuevo obtiene `profiles` en su primera petición con sesión, con username válido (`^[A-Z0-9_]{3,10}$`).
- [x] Los endpoints `GET /api/*` mantienen forma y códigos de respuesta (200/400/404/500).
- [x] `ng build && ng test --watch=false && ng lint` limpios; cobertura ≥80 % en las piezas nuevas de `src/server/`; `CLAUDE.md`, `README.md` y runbook actualizados.

---

## Decisiones

- **Sí:** dividir en SPEC 22 (datos) y SPEC 23 (auth). Razón: cada spec deja la app funcional; mezclar auth y datos era el mayor riesgo.
- **Sí:** driver `@neondatabase/serverless` con `neon()` por HTTP y SQL directo en el BFF. Razón: encaja con la función de Vercel y con Express; el navegador no toca la BD; menos piezas que ORM o Data API. Transacciones con `db.transaction([...])`.
- **No:** Pool WebSocket y `pg` clásico. Razón: más conexión y _cold start_ en serverless sin necesidad (las dos transacciones previstas son por lotes).
- **No:** Neon Data API + RLS. Razón: depende de Neon Auth/JWT (SPEC 23) y reabre el modelo de seguridad.
- **No:** ORM (Drizzle/Prisma). Razón: 3 tablas; tipos escritos a mano en `src/lib/db-types.ts` bastan.
- **Sí:** rol `arcade_app` con permisos mínimos. Razón: sin RLS, es la única defensa de BD si el código falla.
- **Sí:** `profiles` sin FK a `auth.users` y creación perezosa en servidor (`resolveSessionUser` y `POST /api/scores`). Razón: el trigger de `auth.users` no puede existir en Neon; coste de una consulta extra por petición con sesión, aceptado.
- **Sí:** `profiles.id` conserva el nombre de columna actual (no `user_id`). Razón: menos cambios y paridad con la BD de Supabase; `scores.user_id` sigue igual.
- **Sí:** el trigger `0014` (sync de `player_name`) pasa a una transacción en `PATCH /username`. Razón: Neon no tiene el trigger; el rol recibe `update (player_name)` solo para esto.
- **Sí:** `deleteAccount` borra primero en Neon. Razón: es idempotente; si falla Supabase se reintenta. Si el usuario vuelve a entrar antes, `ensureProfile` crea un perfil nuevo (aceptado).
- **Sí:** `scores.user_id` con FK a `profiles` y `on delete cascade`. Razón: mantiene el comportamiento de la SPEC 18.
- **Sí:** tipos de fila a mano y `database.types.ts` congelado hasta la SPEC 23. Razón: `DbClient` de auth aún lo usa; la SPEC 23 lo elimina con Supabase.
- **No:** migrar `docs/supabase/migrations/` una a una. Razón: baseline consolidado; el historial queda congelado.
- **Sí:** dev usa siempre la rama `develop` de Neon y el MCP lleva `branch_id` explícito en cada llamada. Razón: la rama predeterminada del proyecto es `production`; omitir `branch_id` apuntaría a ella por error.
- **Sí:** `DATABASE_URL` del `.env` local apunta a la rama `develop` (rol `arcade_app`); la de `production` solo se configura a mano en Vercel con el runbook. Razón: evitar mezclar entornos.
- **Sí:** prod a mano con runbook. Razón: Claude solo tiene acceso MCP a dev (regla existente).
- **No:** tope de puntuación por juego. Razón: fuera de alcance; el CHECK (0–1.000.000) y el recorte se mantienen.

---

## Riesgos

| Riesgo                                                               | Mitigación                                                                                                                                  |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Score falso desde el endpoint (cliente manipulado)                   | Riesgo ya existente; CHECK 0–1.000.000 y recorte. Tope por juego queda en spec futura.                                                      |
| Dos fuentes de verdad (usuario en Supabase, perfil en Neon) divergen | `ensureProfile` idempotente; borrado en ambos; la SPEC 23 unifica.                                                                          |
| Carrera al crear perfil (dos peticiones a la vez)                    | `insert … on conflict (id) do nothing` y relectura; índice único de `username` con reintento de sufijo.                                     |
| `security-auditor` y su regla siguen centrados en RLS de Supabase    | Aceptado hasta la SPEC 23; el checklist de seguridad documenta la nueva frontera y se revisa a mano.                                        |
| Operar por error sobre la rama `production` de Neon                  | `branch_id` de `develop` explícito en toda llamada MCP; verificar `current_database()`/ramas antes de escribir; prod solo con el runbook.   |
| Latencia de _cold start_ de Neon (scale to zero)                     | Cadena _pooled_; aceptado en dev; en prod se revisa la suspensión.                                                                          |
| Importación pierde filas o duplica                                   | Conteos y top 12 comparados en el paso 5; importar en transacción.                                                                          |
| Username de `profiles` colisiona al importar                         | Importar conservando los `username` existentes (ya únicos en origen).                                                                       |
| `DATABASE_URL` filtrada al bundle                                    | `check:secret-client` la busca en `dist/arcade-vault/browser`; solo se lee en `src/server.ts`.                                              |
| Prod con dos BD durante el corte                                     | Runbook: congelar escrituras, volcar/importar, cambiar `DATABASE_URL` y verificar con `neon-verify.sql`; Supabase prod queda como respaldo. |

---

## Qué **no** entra en esta spec

- Neon Auth, OAuth y correos (SPEC 23).
- Retirar Supabase por completo.
- Reescribir `security-auditor` para Neon.
- ORM, Data API o RLS.
- Anti-trampas de puntuación.
- Ramas Neon por preview.
- Cambios en el cliente Angular.

Cada uno, si llega, va en su propia spec.
