# SPEC 32 — Cola de puntuaciones offline

> **Estado:** ✅ Implementado
>
> **Depende de:** SPEC 22 (datos a Neon), SPEC 23 (Neon Auth), SPEC 31 (PWA offline), SPEC 35 (puntuación del invitado)
>
> **Fecha:** 2026-12-15
>
> **Objetivo:** Que toda partida terminada sin poder guardarse (sin red o como invitado) quede en una cola persistente en IndexedDB y se envíe una sola vez, a nombre de su dueño, en cuanto haya red y sesión.

---

## Por qué

- Offline (SPEC 31) el juego se juega, pero la puntuación se pierde ("SIN CONEXIÓN · NO SE GUARDÓ").
- Sin red la sesión no es verificable y el jugador con sesión se ve como invitado.
- La pendiente del invitado (SPEC 35) es una sola, muere con la pestaña y no se reintenta al volver la red: dos mecanismos para el mismo problema.

## Alcance

**Dentro:**

- Cola en IndexedDB (BD `arcade-vault`, almacén `score-queue`) que sustituye a `av_pending_score`.
- Migración única de una `av_pending_score` existente a la cola (y borrado de la clave).
- `clientId` (UUID v4) por partida: se envía también en el guardado directo; el BFF ignora repetidos.
- Migración `0005_scores_client_id.sql`: `scores.client_id uuid` + índice único parcial.
- `POST /api/scores` acepta `clientId` opcional; repetido → 201 sin insertar.
- Último usuario recordado (`localStorage` `av_last_user`, `{ v, id, name }`) para la sesión offline.
- Envío de la cola:
  - Al arrancar.
  - En el evento `online`.
  - Al detectarse sesión (login).
- Reglas de dueño, tamaño (20) y caducidad (7 días); el invitado solo conserva su última entrada.
- UX:
  - Modal de fin offline: "SIN CONEXIÓN · SE GUARDARÁ AL VOLVER LA CONEXIÓN".
  - Banda offline: "SIN CONEXIÓN · N PUNTUACIONES PENDIENTES" si hay cola.
  - Aviso global no modal tras el envío (guardadas / error + "REINTENTAR"), oculto en el reproductor.
  - Invitado que inicia sesión con pendiente → `/salon-de-la-fama?juego=<id>` (como SPEC 35).
  - Aviso de `/login` (SPEC 35) leído de la cola.
- `.spec.ts` de cada pieza nueva o modificada.
- `CLAUDE.md`, `README.md` y `docs/references/deploy/prod-runbook.md` actualizados.

**Fuera:**

- Background Sync, Push y notificaciones.
- Sesión completa offline (perfil, guards): solo nombre en el HUD y dueño de la cola.
- Sincronizar el contador entre pestañas en vivo (se recalcula al operar, al enfocar la pestaña y al enviar).
- Antitrampas o validar la puntuación en servidor.
- Cachear `/api/auth/me` en el SW (sigue prohibido, SPEC 31).
- Aplicar la migración en `production` (la aplica el usuario con el runbook).

## Modelo de datos

**BD (Neon)** — `docs/neon/migrations/0005_scores_client_id.sql`:

- `alter table scores add column client_id uuid;`
- `create unique index scores_client_id_key on scores (client_id) where client_id is not null;`
- Sin grants nuevos (`arcade_app` ya tiene `insert` a nivel de tabla).
- Filas antiguas con `client_id` NULL.

**IndexedDB** — BD `arcade-vault` v1, almacén `score-queue`, `keyPath: 'clientId'`:

| Campo       | Tipo             | Notas                                   |
| ----------- | ---------------- | --------------------------------------- |
| `v`         | `1`              | Otra versión → se descarta              |
| `clientId`  | `string` (UUID)  | `crypto.randomUUID()` al acabar partida |
| `gameId`    | `string`         | Debe existir en `GAME_REGISTRY`         |
| `gameTitle` | `string`         | Para avisos                             |
| `score`     | `number`         | Entero ≥0                               |
| `endedAt`   | `string` (ISO)   | Caduca a los 7 días                     |
| `ownerId`   | `string \| null` | Usuario dueño; `null` = invitado        |

- Máx. 20 entradas: al añadir la 21.ª se borra la más antigua (`endedAt`).
- Una entrada con `ownerId: null` sustituye a cualquier otra del invitado.
- Lectura defensiva: entradas inválidas o caducadas → se borran.

**localStorage** — `av_last_user`: `{ v: 1, id: string, name: string }`.

- Solo id y username; sin token ni email.
- Se escribe con cada `/api/auth/me` que devuelve usuario.
- Se borra cuando devuelve `null` (logout, cuenta borrada).

**Tipos** — `src/app/shared/models/queued-score.ts`:

- `QueuedScore`.
- `ScoreSyncResult` (`{ saved: QueuedScore[]; failed: QueuedScore[]; retryable: boolean }`).
- Sustituye a `shared/models/pending-score.ts`.

## Diseño de clases

| Pieza                                                                                                                 | Responsabilidad                                                                                                                                                                                                                                              | Depende de                                                                             |
| --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| `shared/services/score-queue.store.ts` (`ScoreQueueStore`)                                                            | CRUD de la cola en IndexedDB con reglas (20, 7 días, invitado único, validación); migra `av_pending_score`; signal `count`; no-op en servidor; si IndexedDB falla, `add` devuelve `false`                                                                    | `PLATFORM_ID`, `DOCUMENT`, `getGameDefinition`                                         |
| `shared/services/last-user.store.ts` (`LastUserStore`)                                                                | Leer/escribir/borrar `av_last_user` con validación; no-op en servidor                                                                                                                                                                                        | `PLATFORM_ID`, `DOCUMENT`                                                              |
| `shared/services/session.service.ts` (modificado)                                                                     | Distingue fallo de red (status 0 o 504, este último del SW de Angular) de "sin sesión": `user` sigue `null`, nueva signal `offlineUser` = último recordado; `knownUser = user ?? offlineUser`; relanza `refresh()` en `online` si el último fallo fue de red | `LastUserStore`, `NetworkStatusService`                                                |
| `shared/services/score-sync.service.ts` (`ScoreSyncService`, sustituye a `PendingScoreService`)                       | Vacía la cola: entradas con `ownerId` = `user().id` o `null`, en serie, una vez (`inFlight`); expone `result`, `retry()`, `dismiss()`; navega al Salón de la fama si se canjeó una del invitado                                                              | `ScoreQueueStore`, `SessionService`, `ScoresService`, `NetworkStatusService`, `Router` |
| `shared/services/scores.service.ts` (modificado)                                                                      | `submitScore(gameId, score, clientId)`                                                                                                                                                                                                                       | `HttpClient`                                                                           |
| `app.config.ts` (modificado)                                                                                          | `provideAppInitializer(() => inject(ScoreSyncService).watch())`                                                                                                                                                                                              | `ScoreSyncService`                                                                     |
| `play/components/game-player` (modificado)                                                                            | Genera `clientId` por partida; decide guardar directo o encolar (tabla siguiente); estado `queued` sustituye a `offline`; HUD con `knownUser`                                                                                                                | `ScoreQueueStore`, `SessionService`, `NetworkStatusService`                            |
| `shared/components/offline-banner` (modificado)                                                                       | Añade "· N PUNTUACIONES PENDIENTES" con `count()` > 0                                                                                                                                                                                                        | `ScoreQueueStore`                                                                      |
| `shared/components/score-sync-notice` (`ScoreSyncNotice`, sustituye a `hall-of-fame/components/pending-score-notice`) | Pinta `result` (guardadas `status` / error `alert` + "REINTENTAR" + "CERRAR"); oculto en `/juegos/:id/jugar`                                                                                                                                                 | `ScoreSyncService`, `Router`                                                           |
| `app.html` (modificado)                                                                                               | Monta `<app-score-sync-notice />`                                                                                                                                                                                                                            | –                                                                                      |
| `hall-of-fame/pages/hall-of-fame-page` (modificado)                                                                   | Quita el aviso propio; recarga `rankings` cuando `result` trae guardadas                                                                                                                                                                                     | `ScoreSyncService`                                                                     |
| `auth/components/auth-form` (modificado)                                                                              | Aviso de pendiente del invitado leído de la cola (asíncrono)                                                                                                                                                                                                 | `ScoreQueueStore`                                                                      |
| `src/server/scores-api.ts` (modificado)                                                                               | `clientId` opcional (UUID, si no → 400); `insert … on conflict (client_id) where client_id is not null do nothing`; 201 en ambos casos                                                                                                                       | `DbFactory`                                                                            |

Reglas de envío (`ScoreSyncService`):

- Disparadores:
  - Arranque (con la sesión cargada).
  - Evento `online` (tras `session.refresh()`).
  - Cambio a usuario con sesión.
- Solo con `user()` verificado y `online()`.
- 201 → borra la entrada.
- 400/404 → borra la entrada y cuenta como error sin reintento.
- 401/5xx/red → conserva la entrada, error con reintento y se detiene la serie.
- Las entradas de otro `ownerId` no se tocan.

Decisión de `game-player` al terminar la partida:

| Situación                     | Acción                                                                   | Estado / texto                                                        |
| ----------------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| `user()` y online             | `POST` con `clientId`; si falla sin red → encola con `ownerId = user.id` | `saved` / `error` (con reintento) / `queued`                          |
| Sin `user()`, `offlineUser()` | Encola con `ownerId = offlineUser.id`                                    | `queued`: "SIN CONEXIÓN · SE GUARDARÁ AL VOLVER LA CONEXIÓN"          |
| Invitado                      | Encola con `ownerId = null` (sustituye la anterior)                      | Texto SPEC 35 sin "EN ESTA PESTAÑA" ("SE GUARDARÁ AL INICIAR SESIÓN") |
| IndexedDB falla al encolar    | –                                                                        | "NO SE GUARDÓ"; sin red, "SIN CONEXIÓN · NO SE GUARDÓ"                |

## Comportamiento (UX)

- **Con sesión, juega offline:**
  - HUD con su nombre (recordado).
  - Al acabar: "SE GUARDARÁ AL VOLVER LA CONEXIÓN".
  - Banda "SIN CONEXIÓN · 1 PUNTUACIÓN PENDIENTE".
- **Vuelve la red:**
  - Se verifica la sesión y se envía la cola.
  - Aviso "▸ 2 PUNTUACIONES GUARDADAS" (o "▸ 12.340 PTS EN SNAKE GUARDADOS" si es una).
  - Con 2 o más guardadas, desplegable "VER DETALLE" (cerrado) con juego y puntos de cada una.
  - Visible en cualquier pantalla salvo el reproductor (aparece al salir).
- **Sesión caducada al volver:** la cola espera y se envía cuando el dueño vuelve a iniciar sesión.
- **Invitado:**
  - Igual que SPEC 35, pero sobrevive al cierre de pestaña.
  - Al iniciar sesión → Salón de la fama con aviso.
- **Otro usuario entra en el mismo dispositivo:** no se lleva las puntuaciones ajenas; sí la del invitado.

## Accesibilidad (WCAG-2.2-AA)

- [x] `score-sync-notice`: `role="status"` (guardadas) y `role="alert"` (error); no roba el foco.
- [x] "REINTENTAR" y "CERRAR": `<button>` nativo, alcanzables con Tab, foco visible, objetivo ≥24×24 px.
- [x] "VER DETALLE": `<details>`/`<summary>` nativos fuera de `role="status"`, Tab + Enter/Espacio, foco visible, objetivo ≥24 px; lista con scroll enfocable y con nombre.
- [x] Contador de la banda dentro del mismo `role="status"`; contraste ≥4.5:1 (sin `--ink-faint`).
- [x] Texto `queued` del modal con `role="status"`.
- [x] axe sin incidencias nuevas respecto a la deuda aceptada de la SPEC 25.

## Plan de tests

| Pieza                                          | Casos y límites                                                                                                                                                                                                                                   |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ScoreQueueStore` (IndexedDB falso en memoria) | añadir/listar/borrar; tope 20 (borra la más antigua); invitado sustituye invitado; caducadas e inválidas borradas; migra `av_pending_score` una vez; `count`; servidor no-op; IndexedDB que lanza → `add` `false`                                 |
| `LastUserStore`                                | escribir/leer/borrar; JSON roto o `v` distinto → `null`; servidor no-op                                                                                                                                                                           |
| `SessionService`                               | `/me` con usuario → recuerda; `null` → olvida; error status 0 o 504 → `user` null y `offlineUser` recordado; otro error → sin `offlineUser`; `online` relanza `refresh` solo tras fallo de red                                                    |
| `ScoreSyncService`                             | sin sesión/offline no envía; envía solo `ownerId` propio o `null`; en serie y una vez; 201 borra; 400/404 borra + error sin reintento; 401/500/red conserva + reintento; navega al Salón solo si hubo invitado; `retry`/`dismiss`; servidor no-op |
| `GamePlayerComponent`                          | las cuatro filas de la tabla de decisión; mismo `clientId` en POST y encolado; HUD con `offlineUser`                                                                                                                                              |
| `OfflineBanner`                                | sin cola: texto actual; con cola: "· N PUNTUACIONES PENDIENTES" (singular/plural)                                                                                                                                                                 |
| `ScoreSyncNotice`                              | guardadas 1/N; detalle solo con N≥2 (cerrado, una línea por puntuación, fuera de `status`); error con y sin reintento; cerrar; oculto en el reproductor; vacío                                                                                    |
| `HallOfFamePage` / `AuthForm`                  | recarga al guardar; aviso de `/login` desde la cola                                                                                                                                                                                               |
| `scores-api` (spec del BFF)                    | `clientId` válido inserta; repetido → 201 sin segunda fila; inválido → 400; ausente → como hoy                                                                                                                                                    |

## Plan de implementación

1. **Migración y BFF idempotente.**
   - **Acciones:**
     - Crear `docs/neon/migrations/0005_scores_client_id.sql`.
     - Aplicarla en la rama `develop` (`br-shy-butterfly-bh290qvr`, `branch_id` explícito).
     - En `src/server/scores-api.ts`, aceptar `clientId` opcional (UUID) e insertar con `on conflict … do nothing`; ampliar su spec.
     - Añadir `0005` a `docs/references/deploy/prod-runbook.md` y a `neon-verify.sql`.
   - **Verificaciones:**
     - `select column_name from information_schema.columns where table_name='scores' and column_name='client_id'` en `develop` → 1 fila.
     - Tests del router: repetido → 201 y una sola fila; inválido → 400.
     - `ng build && ng test --watch=false` OK.

2. **Almacenes: cola y último usuario.**
   - **Acciones:**
     - Crear `src/app/shared/models/queued-score.ts`.
     - Crear `src/app/shared/services/score-queue.store.ts` y `last-user.store.ts` con sus `.spec.ts`.
   - **Verificaciones:**
     - Tests del plan para ambos almacenes en verde (`ng test --watch=false`).
     - `ng lint` OK.

3. **Sesión offline.**
   - **Acciones:**
     - Modificar `SessionService` (`offlineUser`, `knownUser`, recordar/olvidar, `refresh` en `online`) y su spec.
   - **Verificaciones:**
     - Tests de `SessionService` en verde.

4. **Envío de la cola y sustitución de la SPEC 35.**
   - **Acciones:**
     - En `scores.service.ts`, añadir `clientId` a `submitScore`.
     - Crear `ScoreSyncService` (sustituye a `PendingScoreService`) y registrarlo en `src/app/app.config.ts`.
     - Mover el aviso a `src/app/shared/components/score-sync-notice/` (montado en `app.html`); quitarlo de `hall-of-fame-page`; adaptar `auth-form`.
     - Borrar `pending-score.store.*`, `pending-score.service.*`, `shared/models/pending-score.ts` y `hall-of-fame/components/pending-score-notice/`.
   - **Verificaciones:**
     - Tests de `ScoreSyncService`, `ScoreSyncNotice`, `HallOfFamePage` y `AuthForm` en verde.
     - `av_pending_score` solo aparece en la migración de `ScoreQueueStore` (búsqueda en `src/`).
     - Flujo SPEC 35 con `npm start`: invitado juega → FIN → login → `/salon-de-la-fama?juego=snake` con "GUARDADOS".

5. **Reproductor y banda offline.**
   - **Acciones:**
     - En `game-player`, `clientId` por partida, tabla de decisión, estado `queued` y textos; ampliar su spec.
     - En `offline-banner`, contador de pendientes; ampliar su spec.
   - **Verificaciones:**
     - Tests en verde.
     - Build servido en `:4300`, sesión iniciada, `setOffline(true)` y recarga de `/juegos/snake/jugar` → HUD con el username, no "INVITADO".
     - Playwright contra `:4300` con sesión: `setOffline(true)`, jugar Snake y FIN → "SE GUARDARÁ AL VOLVER LA CONEXIÓN" y banda "1 PUNTUACIÓN PENDIENTE".
     - `setOffline(false)` → aviso "GUARDADOS" y una sola fila en `develop` (`select … where client_id = …`).
     - Cerrar la pestaña offline con cola y reabrir online → se envía al arrancar.

6. **Docs y cierre.**
   - **Acciones:**
     - Actualizar `CLAUDE.md` (servicios, componentes, migración `0005`, ruta del reproductor, SPEC 32) y `README.md`.
     - Proponer lanzar `security-auditor` (toca BFF, migración y sesión).
     - Estado → Implementado.
   - **Verificaciones:**
     - `ng build && ng test --watch=false && ng lint` OK (cobertura ≥80 %).
     - `npm run check:secret-client` OK.
     - Cache Storage sin `/api/auth/me`; `localStorage.av_last_user` solo con `v`, `id`, `name`.

Un commit por paso (`32-cola-puntuaciones-offline: Paso N`).

## Criterios de aceptación

- [x] `scores.client_id` existe en `develop` con índice único parcial; `0005` consta en el runbook.
- [x] `POST /api/scores` con `clientId` repetido → 201 y una sola fila; sin `clientId` funciona como hoy.
- [x] Con sesión y sin red, la partida terminada queda en IndexedDB con `ownerId` y se envía sola al volver la red, una sola vez.
- [x] La cola sobrevive a cerrar la pestaña y se envía al reabrir con red y sesión.
- [x] Offline, un usuario conocido ve su nombre en el HUD, no "INVITADO".
- [x] Logout o cuenta borrada borran `av_last_user`.
- [x] Las entradas de otro usuario no se envían con la sesión actual; las del invitado sí.
- [x] Máx. 20 entradas; caducadas (>7 días) descartadas; invitado solo la última.
- [x] Flujo SPEC 35 intacto: invitado → login (contraseña, código, OAuth) → Salón de la fama con aviso y puntuación guardada.
- [x] Una `av_pending_score` existente se migra a la cola; ningún código nuevo escribe esa clave.
- [x] Banda "SIN CONEXIÓN · N PUNTUACIONES PENDIENTES" con cola; sin cola, el texto actual.
- [x] Aviso global tras el envío, nunca dentro del reproductor; error con "REINTENTAR".
- [x] IndexedDB no disponible → "NO SE GUARDÓ" (con "SIN CONEXIÓN ·" sin red) sin romper el juego.
- [x] Criterios de accesibilidad de la sección anterior cumplidos.
- [x] `ng build && ng test --watch=false && ng lint` OK (`verify`).

## Decisiones

| Decisión                                           | Motivo                                                       | Descartado                                           |
| -------------------------------------------------- | ------------------------------------------------------------ | ---------------------------------------------------- |
| IndexedDB nativo                                   | Persiste, compartido entre pestañas, sin dependencias        | `localStorage`; paquete `idb`                        |
| Una sola cola para invitado y offline              | Un mecanismo; la SPEC 35 ya preveía reutilizarse             | Coexistir con `av_pending_score`                     |
| Recordar `{id, name}` en `localStorage`            | HUD correcto y dueño de la cola offline; sin datos sensibles | Seguir como invitado offline; cachear `/api/auth/me` |
| `user` sigue `null` offline (`offlineUser` aparte) | Guards y perfil no confían en una sesión no verificada       | Rellenar `user` con el recordado                     |
| `clientId` + índice único parcial                  | Evita duplicados si se corta la respuesta tras insertar      | Aceptar duplicados                                   |
| `clientId` opcional en el BFF                      | Clientes con SW antiguo siguen funcionando                   | Obligatorio                                          |
| `ownerId` por entrada                              | No regalar puntos entre cuentas en un dispositivo compartido | Siempre al usuario que envía                         |
| 20 entradas, 7 días                                | Acota almacenamiento y puntuaciones viejas                   | 50/30 días; sin caducidad                            |
| Aviso global en el shell (sustituye al del Salón)  | Un solo aviso para envíos por login u `online`               | Dos avisos distintos                                 |
| Navegar al Salón solo tras canjear la del invitado | Conserva la SPEC 35 sin saltos inesperados al volver la red  | Navegar siempre                                      |
| Recuento + detalle desplegable en el aviso         | Aviso compacto y detalle a un clic                           | Lista siempre visible                                |
| Sin Background Sync                                | Soporte parcial (sin iOS/Firefox)                            | Background Sync                                      |

## Riesgos

| Riesgo                                                                                                                                                  | Mitigación                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| IndexedDB no disponible (modo privado antiguo, cuota)                                                                                                   | `add` devuelve `false` → mensaje "NO SE GUARDÓ"; nunca lanza                                          |
| Doble envío desde dos pestañas a la vez                                                                                                                 | `clientId` + índice único: la BD ignora el repetido                                                   |
| Manipular la cola para inflar puntuaciones                                                                                                              | Igual que hoy (el cliente envía la puntuación); tope 1.000.000 en el BFF                              |
| `av_last_user` en un dispositivo compartido revela el username                                                                                          | Solo id y username (ya públicos en el ranking); se borra al cerrar sesión                             |
| Migración `0005` no aplicada en prod al desplegar                                                                                                       | El BFF falla con `clientId` → 500 y la entrada queda en cola; desplegar tras aplicar `0005` (runbook) |
| Contador desfasado entre pestañas                                                                                                                       | Se recalcula al enfocar la pestaña y tras cada envío; aceptado                                        |
| Fallo de Neon Auth: `/api/auth/me` responde `{ user: null }` y se borra `av_last_user` sin logout; una partida offline posterior queda como de invitado | Aceptado; distinguir "fallo" de "sin sesión" en el BFF queda fuera de esta spec                       |
| Un 504 real (hosting o proxy) se trata como sin red                                                                                                     | Aceptado: solo afecta al nombre del HUD y al dueño de la cola                                         |
