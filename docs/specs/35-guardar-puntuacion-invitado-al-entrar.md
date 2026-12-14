# SPEC 35 — Guardar la puntuación del invitado al iniciar sesión

> **Estado:** ✅ Implementado
>
> **Depende de:** SPEC 18 (solo con sesión se guarda puntuación), SPEC 23 (Neon Auth), SPEC 26 (auth, guardado y contacto en Angular)
>
> **Fecha:** 2026-12-14
>
> **Objetivo:** Que la puntuación de una partida terminada como invitado se conserve y se guarde a su nombre en cuanto inicie sesión en esa pestaña, por cualquier vía de acceso.

---

## Por qué

- El invitado que termina una buena partida y pulsa "INICIAR SESIÓN" pierde la puntuación: es justo el momento en que más motivo tiene para registrarse.
- El login (contraseña, código de verificación u OAuth) termina siempre con una navegación completa a `/`, así que el estado en memoria del reproductor no sobrevive.

## Alcance

**Dentro:**

- Al terminar una partida sin sesión, guardar `{ gameId, gameTitle, score, endedAt }` en `sessionStorage` (clave `av_pending_score`). Una sola pendiente: cada fin de partida la sustituye.
- Sin caducidad propia: dura lo que la pestaña (`sessionStorage`).
- Al detectarse sesión con una pendiente válida (en cualquier ruta del navegador), enviarla a `POST /api/scores` (endpoint existente) y navegar a `/salon-de-la-fama?juego=<id>` con aviso.
- Vale para los tres flujos sin tocar su destino actual (`/`):
  - Login con usuario o email.
  - Registro + verificación por código.
  - Google/GitHub (`/auth/callback` → `/`).
- Aviso en el Salón de la fama: guardada (`role="status"`) o error (`role="alert"`) con botón "REINTENTAR".
- Aviso en `/login` si hay pendiente: "TIENES 12.340 PTS EN ASTEROIDS PENDIENTES · SE GUARDARÁN AL ENTRAR".
- Modal de fin del invitado: añadir "SE GUARDARÁ AL INICIAR SESIÓN EN ESTA PESTAÑA" bajo el aviso actual.
- `.spec.ts` de cada pieza nueva o modificada.
- `CLAUDE.md` y `README.md` actualizados (ruta `/juegos/:id/jugar`, servicios compartidos).

**Fuera:**

- Cambios en el BFF, BD o migraciones (se reutiliza `POST /api/scores`).
- Varias pendientes, mejor por juego o lista → descartado (una sola, la última).
- Cola offline e IndexedDB → **SPEC 32** (podrá reutilizar `PendingScoreStore`).
- Conservar la pendiente entre pestañas o tras cerrar la pestaña.
- Login en un modal dentro del reproductor sin salir de la página.
- Antitrampas o validación de la puntuación en servidor (igual que hoy: la manda el cliente).

## Modelo de datos

Sin cambios en BD. Un único valor en `sessionStorage`:

| Clave              | Valor (JSON)                                                                  |
| ------------------ | ----------------------------------------------------------------------------- |
| `av_pending_score` | `{ v: 1, gameId: string, gameTitle: string, score: number, endedAt: string }` |

- `v`: versión del formato; otra versión → se descarta.
- Lectura defensiva: JSON inválido, `gameId` fuera de `GAME_REGISTRY` o `score` no entero ≥0 → se borra y se trata como "sin pendiente".
- Tipo `PendingScore` en `src/app/shared/models/pending-score.ts`.

Estado en memoria del resultado del canje (no persiste):

`type PendingScoreResult = { gameId: string; gameTitle: string; score: number; status: 'saved' | 'error' }`

## Diseño de clases

| Pieza                                                                 | Responsabilidad                                                                                                                | Depende de                                                       |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| `shared/services/pending-score.store.ts` (`PendingScoreStore`)        | Leer, escribir y borrar `av_pending_score` con validación; no-op en servidor (`isPlatformBrowser`) o si `sessionStorage` lanza | `PLATFORM_ID`, `DOCUMENT`, `getGameDefinition`                   |
| `shared/services/pending-score.service.ts` (`PendingScoreService`)    | Vigilar sesión + pendiente; canjear una vez, exponer `result` (signal), `retry()` y `dismiss()`; navegar al Salón de la fama   | `PendingScoreStore`, `SessionService`, `ScoresService`, `Router` |
| `app.config.ts`                                                       | `provideAppInitializer(() => inject(PendingScoreService).watch())`                                                             | `PendingScoreService`                                            |
| `play/components/game-player`                                         | Sin sesión, en `onGameOver` llama a `store.save(...)`; texto extra en el modal                                                 | `PendingScoreStore`                                              |
| `auth/components/auth-form`                                           | Muestra el aviso de pendiente si `store.read()` devuelve una                                                                   | `PendingScoreStore`                                              |
| `hall-of-fame/components/pending-score-notice` (`PendingScoreNotice`) | Pinta `result` (guardada / error + "REINTENTAR" / cerrar)                                                                      | `PendingScoreService`                                            |
| `hall-of-fame/pages/hall-of-fame-page`                                | Incluye `<app-pending-score-notice />` sobre las pestañas; recarga `rankings` cuando `result` pasa a `saved`                   | `PendingScoreService`                                            |

Reglas del canje (`PendingScoreService`):

- Solo en navegador, cuando `session.loading()` es `false`, hay `user()` y hay pendiente; un flag `inFlight` evita dobles envíos.
- 201 → borra la pendiente, `result = saved`, `router.navigateByUrl('/salon-de-la-fama?juego=<id>')`.
- 400/404 → borra la pendiente (no se arreglará reintentando), `result = error` sin botón de reintento.
- 401, 5xx o red → conserva la pendiente, `result = error` con "REINTENTAR", navega igualmente al Salón de la fama.
- `dismiss()` limpia `result`; `retry()` relanza el canje.

## Plan de implementación

1. **Almacén de la puntuación pendiente.**
   - **Acciones:**
     - Crear `src/app/shared/models/pending-score.ts` con `PendingScore` y `PendingScoreResult`.
     - Crear `src/app/shared/services/pending-score.store.ts` (`save`, `read`, `clear`) con validación y no-op en servidor.
     - Crear `src/app/shared/services/pending-score.store.spec.ts`.
   - **Verificaciones:**
     - Tests: guardar y leer; sustituye la anterior; JSON roto, `v` distinto, juego inexistente o `score` negativo/decimal → `null` y clave borrada; en plataforma servidor no toca `sessionStorage`; `sessionStorage` que lanza → `null` sin excepción.
     - `ng test --watch=false` en verde.

2. **Canje al detectar sesión.**
   - **Acciones:**
     - Crear `src/app/shared/services/pending-score.service.ts` (`watch`, `result`, `retry`, `dismiss`) con las reglas del canje.
     - Registrar `provideAppInitializer(() => inject(PendingScoreService).watch())` en `src/app/app.config.ts`.
     - Crear `src/app/shared/services/pending-score.service.spec.ts` con `HttpTestingController` y `Router` espiado.
   - **Verificaciones:**
     - Tests: sin sesión no envía; sesión cargando no envía; sesión + pendiente → un solo `POST /api/scores` con `{ gameId, score }`; 201 → pendiente borrada, `result.status = 'saved'`, navega a `/salon-de-la-fama?juego=<id>`; 400/404 → borrada y error sin reintento; 401/500/red → conservada y error con reintento; `retry()` reenvía; en servidor no hace nada.
     - `ng test --watch=false` y `ng build` en verde.

3. **El reproductor guarda la pendiente del invitado.**
   - **Acciones:**
     - En `src/app/play/components/game-player/game-player.ts`, en `onGameOver` sin `user()`, llamar a `store.save({ gameId, gameTitle, score })`.
     - En `src/app/play/components/game-player/game-player.html`, añadir bajo "INICIA SESIÓN PARA GUARDAR TU PUNTUACIÓN" la línea "SE GUARDARÁ AL INICIAR SESIÓN EN ESTA PESTAÑA".
     - Ampliar `src/app/play/components/game-player/game-player.spec.ts`.
   - **Verificaciones:**
     - Tests: invitado al terminar → `store.save` con id, título y puntuación; con sesión → no llama a `store.save` y guarda como hoy; el modal del invitado muestra el texto nuevo.
     - Jugar como invitado en `/juegos/snake/jugar`, pulsar FIN → `sessionStorage.av_pending_score` existe (Playwright `browser_evaluate`).

4. **Aviso de pendiente en `/login`.**
   - **Acciones:**
     - En `src/app/auth/components/auth-form/auth-form.ts`, leer la pendiente al crear el componente (signal `pendingScore`).
     - En `src/app/auth/components/auth-form/auth-form.html`, mostrar un aviso (`role="status"`, texto en `--ink` para cumplir contraste) con puntos formateados (`formatScore`) y título del juego.
     - Ampliar `src/app/auth/components/auth-form/auth-form.spec.ts`.
   - **Verificaciones:**
     - Tests: con pendiente se ve "TIENES 12.340 PTS EN ASTEROIDS PENDIENTES · SE GUARDARÁN AL ENTRAR"; sin pendiente no aparece.
     - `/login` tras terminar una partida como invitado muestra el aviso.

5. **Aviso en el Salón de la fama.**
   - **Acciones:**
     - Crear `src/app/hall-of-fame/components/pending-score-notice/` (`.ts`, `.html`, `.css`, `.spec.ts`).
     - Incluirlo en `src/app/hall-of-fame/pages/hall-of-fame-page/hall-of-fame-page.html` antes de la lista de pestañas.
     - En `hall-of-fame-page.ts`, recargar `rankings` cuando `result().status` pase a `saved`.
     - Ampliar `hall-of-fame-page.spec.ts`.
   - **Verificaciones:**
     - Tests del aviso: `saved` → `role="status"` "▸ 12.340 PTS EN ASTEROIDS GUARDADOS"; `error` con reintento → `role="alert"` y botón "REINTENTAR" que llama a `retry()`; botón "CERRAR" llama a `dismiss()`; `result = null` → no pinta nada.
     - Test de la página: `saved` dispara la recarga de `rankings`.
     - `ng lint` sin errores (a11y de plantillas).

6. **Prueba de extremo a extremo y documentación.**
   - **Acciones:**
     - Actualizar `CLAUDE.md` (ruta `/juegos/:id/jugar`, `shared/services`) y `README.md`.
     - Recorrer con Playwright MCP los tres flujos contra `npm start` (screenshots en `.playwright-screenshots/`).
   - **Verificaciones:**
     - Login con contraseña: invitado juega → FIN → INICIAR SESIÓN → entra → acaba en `/salon-de-la-fama?juego=<id>` con "GUARDADOS" y la fila en el ranking (o consulta `select` en la rama `develop` con `branch_id` explícito).
     - Registro + código: mismo resultado tras verificar.
     - Google o GitHub (si hay app OAuth de dev): mismo resultado tras `/auth/callback`.
     - Recargar el Salón de la fama tras guardar no vuelve a enviar (sin `POST /api/scores` nuevo en la red).
     - `ng build && ng test --watch=false && ng lint` en verde.

## Plan de tests

| Pieza                 | Casos y límites                                                                                                        |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `PendingScoreStore`   | guardar/leer/borrar; sustitución; JSON roto; `v` distinto; juego desconocido; `score` inválido; SSR; storage que lanza |
| `PendingScoreService` | sin sesión; cargando; envío único; 201; 400; 404; 401; 500; error de red; `retry`; `dismiss`; SSR                      |
| `GamePlayerComponent` | invitado guarda pendiente; con sesión no; texto del modal                                                              |
| `AuthFormComponent`   | aviso con y sin pendiente                                                                                              |
| `PendingScoreNotice`  | `saved`; `error` con y sin reintento; cerrar; vacío                                                                    |
| `HallOfFamePage`      | recarga de `rankings` al pasar a `saved`                                                                               |

## Criterios de aceptación

- [x] Al terminar una partida como invitado queda `av_pending_score` en `sessionStorage` con id, título, puntuación y fecha.
- [x] Una segunda partida como invitado sustituye la pendiente anterior.
- [x] Tras iniciar sesión con usuario/email, la puntuación pendiente se guarda a nombre del usuario y se navega a `/salon-de-la-fama?juego=<id>`.
- [x] Igual tras registrarse y verificar el código.
- [x] Igual tras Google/GitHub.
- [x] La puntuación se envía una sola vez: recargar o navegar después no crea filas duplicadas.
- [x] Si el guardado falla por red/5xx/401, el Salón de la fama muestra el error con "REINTENTAR" y la pendiente se conserva.
- [x] Si falla por 400/404, la pendiente se descarta y se muestra el error sin reintento.
- [x] `/login` muestra el aviso de pendiente solo cuando la hay.
- [x] Un usuario con sesión que termina una partida guarda como hoy y no crea pendiente.
- [x] Sin cambios en `src/server/` ni en `docs/neon/migrations/`.
- [x] **A11y:** avisos con `role="status"` (éxito, pendiente) y `role="alert"` (error).
- [x] **A11y:** "REINTENTAR" y "CERRAR" son `<button>` alcanzables con teclado, foco visible y objetivo ≥24×24 px.
- [x] **A11y:** texto de los avisos con contraste ≥4.5:1 (no usar `--ink-faint`).
- [x] `ng build && ng test --watch=false && ng lint` en verde.

## Decisiones

| Decisión                                   | Motivo                                                                                                                        |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| `sessionStorage` en el cliente             | Sin BFF, BD ni secretos nuevos; la confianza es la misma que hoy (la puntuación ya la envía el cliente a `POST /api/scores`). |
| Descartado: cookie firmada en el BFF       | Más código y un secreto nuevo sin confianza real extra.                                                                       |
| Descartado: tabla `pending_scores` en Neon | Migración y limpieza de pendientes; desproporcionado.                                                                         |
| Canje global (initializer), no por flujo   | Los tres flujos ya terminan en `/` (OAuth vía `/auth/callback`); un único punto cubre todos sin tocar el servidor.            |
| Destino `/salon-de-la-fama?juego=<id>`     | El jugador ve su marca en contexto.                                                                                           |
| Una sola pendiente, la última              | Coincide con lo que acaba de ver en el modal de fin.                                                                          |
| Sin caducidad propia                       | `sessionStorage` ya muere con la pestaña.                                                                                     |
| Número 35                                  | 32 = cola offline (SPEC 31); 33 y 34 reservadas para controles táctiles.                                                      |

## Riesgos

| Riesgo                                                                                        | Mitigación                                                                                                          |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Abrir `/login` en otra pestaña (clic central) puede no heredar `sessionStorage`               | Texto del modal: "EN ESTA PESTAÑA"; aceptado.                                                                       |
| Manipular `sessionStorage` para inflar la puntuación                                          | Igual que hoy con la petición directa; el BFF recorta a 1.000.000. Antitrampas fuera de alcance.                    |
| Otro usuario inicia sesión en la misma pestaña y se lleva la puntuación del invitado anterior | Aceptado: es la misma pestaña/persona en el caso normal.                                                            |
| Doble envío (dos efectos, recarga a mitad del POST)                                           | Flag `inFlight`; la pendiente se borra al recibir 201. Una recarga justo durante el POST podría duplicar: aceptado. |
| El Salón de la fama SSR pinta el ranking antes del guardado                                   | El canje navega por `Router` tras el 201 y la página recarga `rankings` al pasar a `saved`.                         |
