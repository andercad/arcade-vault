# SPEC 31 — PWA: instalable y offline

> **Estado:** ✅ Implementado
>
> **Depende de:** SPEC 24 (SSR), SPEC 28 (producción en Vercel), SPEC 29 (Angular en la raíz)
>
> **Fecha:** 2026-12-14
>
> **Objetivo:** Convertir Arcade Vault en una PWA instalable con `@angular/service-worker`, que permita jugar sin red, muestre los últimos datos cacheados y avise de versiones nuevas.

---

## Por qué

- Los juegos son motores TS en el cliente: sin red podrían jugarse, pero hoy la app no carga offline.
- Instalada (pantalla de inicio, `standalone`) se juega como app, sobre todo en móvil con el Gamepad MK-II (SPEC 13).
- Base para la SPEC 32 (cola de puntuaciones offline).

## Alcance

**Dentro:**

- Web App Manifest (`public/manifest.webmanifest`) con nombre, colores, `display: standalone`, `start_url: /`, iconos 192/512 + `maskable`.
- Iconos: SVG maestro + PNG 192, 512, maskable 512 y `apple-touch-icon` 180 en `public/icons/`, generados con un script Playwright (sin dependencias nuevas).
- `@angular/service-worker` (`ng add`), `ngsw-config.json` y `provideServiceWorker` solo en producción.
- Shell offline: el `postbuild` renombra `index.csr.html` → `offline.html` y regenera `ngsw.json`.
- Navegación `freshness` (SSR con red; `offline.html` sin red), excluyendo `/api/**`, `/auth/oauth/**` y `/auth/callback`.
- Caché de datos públicos (`dataGroups`, `freshness`): `GET /api/games`, `/api/games/**`, `/api/scores/recent`, `/api/scores/top-today`.
- Servicio de red `NetworkStatusService` + componente `offline-banner` ("SIN CONEXIÓN").
- Servicio `AppUpdateService` (`SwUpdate`, `VERSION_READY`) + componente `update-notice` con botón "RECARGAR".
- Reproductor: si falla el guardado estando offline, mensaje "SIN CONEXIÓN · NO SE GUARDÓ" (sin botón de reintento).
- Metadatos en `src/index.html`: `<link rel="manifest">`, `theme-color`, `apple-touch-icon`, `apple-mobile-web-app-*`.
- `.spec.ts` de cada pieza nueva o modificada.
- `CLAUDE.md` y `README.md` actualizados.

**Fuera:**

- Cola de puntuaciones offline y su envío posterior → **SPEC 32**:
  - Almacén en IndexedDB.
  - Reintento en `online`, al arrancar y al iniciar sesión.
  - La puntuación es del usuario con sesión al enviar.
- Botón propio de "Instalar" (`beforeinstallprompt`).
- Background Sync, Push y notificaciones.
- Caché de `/api/auth/**`, `/api/profile/**`, `/api/contact` y cualquier mutación.
- Sesión offline: sin red, `/api/auth/me` falla y la UI se ve como invitado (se acepta; la SPEC 32 lo revisa).
- Splash screens específicas de iOS y capturas (`screenshots`) del manifest.
- CSP/HSTS (pendiente de otra spec).

## Modelo de datos

Sin datos persistentes nuevos en BD. Ficheros de configuración nuevos:

| Fichero                       | Contenido clave                                                                                                                                                                                              |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `public/manifest.webmanifest` | `name: "Arcade Vault"`, `short_name: "Arcade Vault"`, `lang: "es"`, `start_url: "/"`, `scope: "/"`, `display: "standalone"`, `background_color`/`theme_color: "#0f0f18"`, `icons` (192, 512, 512 `maskable`) |
| `ngsw-config.json`            | `index: "/offline.html"`, `navigationRequestStrategy: "freshness"`, `navigationUrls`, `assetGroups`, `dataGroups`                                                                                            |
| `public/icons/`               | `icon.svg`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`                                                                                                                  |

Contenido de `ngsw-config.json`:

- `assetGroups`:
  - `app` (`prefetch`): `/favicon.ico`, `/offline.html`, `/manifest.webmanifest`, `/*.css`, `/*.js`.
  - `assets` (`lazy`, `updateMode: prefetch`): `/games/**`, `/icons/**`, `/media/**` (fuentes `@fontsource`), `/**/*.(png|jpg|svg|mp3|woff2)`.
- `dataGroups`:
  - `api-public`: `urls` `/api/games`, `/api/games/**`, `/api/scores/recent`, `/api/scores/top-today`; `strategy: freshness`, `timeout: 3s`, `maxAge: 1d`, `maxSize: 50`.
- `navigationUrls`:
  - `/**`, `!/**/*.*`, `!/**/*__*`, `!/**/*__*/**`.
  - `!/api/**`, `!/auth/oauth/**`, `!/auth/callback`.

## Diseño de clases

- `shared/services/network-status.service.ts` — `NetworkStatusService`:
  - Signal `online` (solo lectura): en el servidor siempre `true`; en el navegador, `navigator.onLine` + eventos `online`/`offline` (limpiados con `DestroyRef`).
  - Sin dependencias de SW; lo usan `offline-banner` y `game-player`.
- `shared/services/app-update.service.ts` — `AppUpdateService`:
  - Depende de `SwUpdate`; si `!isEnabled` (dev, SSR) no hace nada.
  - Signal `updateReady` = `true` al recibir `VERSION_READY`.
  - `reload()`: `activateUpdate()` y `document.location.reload()`.
  - Maneja `unrecoverable` recargando (estado roto del SW).
- `shared/components/offline-banner` — `OfflineBanner`: banda fija discreta con `role="status"` mientras `online()` sea `false`.
- `shared/components/update-notice` — `UpdateNotice`: aviso no modal con texto "NUEVA VERSIÓN DISPONIBLE" y botón "RECARGAR"; oculto en `/juegos/:id/jugar` (aparece al salir).
- `app.html`: monta `<app-offline-banner />` y `<app-update-notice />` en el shell.
- `play/components/game-player`: inyecta `NetworkStatusService`; si el guardado falla con `online() === false`, estado `offline` con su mensaje.
- `app.config.ts`: `provideServiceWorker('ngsw-worker.js', { enabled: !isDevMode(), registrationStrategy: 'registerWhenStable:30000' })`.
- `docs/scripts/generate-icons.mjs`: renderiza `public/icons/icon.svg` a los PNG con Playwright (Chromium headless).
- `docs/scripts/remove-browser-csr-shell.mjs` → renombrado a `docs/scripts/prepare-offline-shell.mjs`:
  - Renombra `index.csr.html` → `offline.html`.
  - Regenera `ngsw.json` con `node_modules/@angular/service-worker/ngsw-config.js`.

## Comportamiento (UX)

- **Con red, primera visita:**
  - Igual que hoy (SSR).
  - El SW se registra en segundo plano y precachea el shell y el JS.
- **Con red, siguientes visitas:**
  - Navegación por red (SSR).
  - Assets desde caché.
- **Sin red:**
  - Navegación → `offline.html` (shell CSR) y la ruta se pinta en cliente.
  - `/`, `/juegos`, `/juegos/:id`, `/salon-de-la-fama` → últimos datos cacheados; sin caché → `data-error` existente.
  - `/juegos/:id/jugar` → juego jugable; HUD "INVITADO" (sesión no verificable).
  - Al acabar, con sesión conocida y guardado fallido → "SIN CONEXIÓN · NO SE GUARDÓ".
  - Banda "SIN CONEXIÓN" visible en todas las pantallas.
- **Versión nueva desplegada:**
  - Aviso "NUEVA VERSIÓN DISPONIBLE · RECARGAR".
  - Nunca recarga sola y no aparece dentro del reproductor.
- **Instalación:** la del navegador.
  - Chrome/Edge: icono en la barra.
  - Android: "Añadir a pantalla de inicio".
  - iOS: Compartir → "Añadir a inicio".

## Accesibilidad (WCAG-2.2-AA)

- [x] `offline-banner`: `role="status"` (anuncio cortés), texto visible, contraste ≥4.5:1, no tapa contenido interactivo (reserva su espacio o va sobre el footer).
- [x] `update-notice`: `role="status"`; botón nativo `<button>` con nombre "RECARGAR", alcanzable con Tab, foco visible, objetivo ≥24×24 px; no roba el foco al aparecer.
- [x] Mensaje offline del reproductor con `role="alert"` (como el error actual).
- [x] `theme-color` y colores del manifest no alteran el contraste de la UI.
- [x] axe sin incidencias nuevas respecto a la deuda aceptada de la SPEC 25.

## Plan de tests

- `network-status.service.spec.ts`:
  - Servidor (`PLATFORM_ID` server) → `online()` `true`.
  - Navegador: valor inicial de `navigator.onLine`.
  - Los eventos `offline`/`online` cambian la signal.
  - Listeners eliminados al destruir.
- `app-update.service.spec.ts` (`SwUpdate` falso):
  - `isEnabled: false` → `updateReady()` `false` y sin suscripciones.
  - `VERSION_READY` → `updateReady()` `true`; otros eventos no.
  - `reload()` llama a `activateUpdate()` y recarga.
  - `unrecoverable` → recarga.
- `offline-banner.spec.ts`:
  - Oculto online.
  - Visible con `role="status"` y texto offline.
- `update-notice.spec.ts`:
  - Oculto sin versión nueva.
  - Visible con botón que llama a `reload()`.
  - Oculto en la ruta `/juegos/:id/jugar`.
- `game-player.spec.ts` (ampliado):
  - Guardado fallido offline → mensaje "SIN CONEXIÓN · NO SE GUARDÓ" sin reintento.
  - Guardado fallido online → mensaje actual de reintento.
- `app.spec.ts`: el shell monta banner y aviso.

## Plan de implementación

1. **Iconos y manifest.**
   - **Acciones:**
     - Diseñar `public/icons/icon.svg` (neón "AV" sobre `#0f0f18`, con zona segura para `maskable`) con la skill `/frontend-design`.
     - Crear `docs/scripts/generate-icons.mjs` (Playwright) y generar los cuatro PNG.
     - Crear `public/manifest.webmanifest`.
     - Añadir en `src/index.html` `<link rel="manifest">`, `<meta name="theme-color" content="#0f0f18">`, `<link rel="apple-touch-icon">` y `apple-mobile-web-app-capable`/`-title`.
   - **Verificaciones:**
     - `node docs/scripts/generate-icons.mjs` crea los PNG con las dimensiones exactas (192, 512, 512, 180).
     - `npm start` → `GET /manifest.webmanifest` 200 con `Content-Type` de manifest/JSON.
     - Chrome DevTools → Application → Manifest sin errores y con los iconos visibles.

2. **Service worker y shell offline.**
   - **Acciones:**
     - `ng add @angular/service-worker` (consultar antes la doc con `ctx7`).
     - Ajustar `ngsw-config.json` según el modelo de datos.
     - Registrar `provideServiceWorker` en `src/app/app.config.ts` con `enabled: !isDevMode()`.
     - Sustituir `docs/scripts/remove-browser-csr-shell.mjs` por `docs/scripts/prepare-offline-shell.mjs` (renombrar `index.csr.html` → `offline.html` y regenerar `ngsw.json`); actualizar `postbuild` en `package.json`.
   - **Verificaciones:**
     - `npm run build` OK; existen `dist/arcade-vault/browser/{ngsw-worker.js,ngsw.json,offline.html}` y no existe `index.csr.html`.
     - `ngsw.json` contiene `"index": "/offline.html"` y el hash de `offline.html` coincide con el fichero.
     - `PORT=4300 node dist/arcade-vault/server/server.mjs`: `GET /` sigue devolviendo HTML de SSR; `/login` y `/juegos/snake/jugar` cargan.
     - Playwright contra `:4300`: tras cargar, `navigator.serviceWorker.controller` no es `null`.
     - `npm run check:secret-client` OK.

3. **Estado de red y banda "SIN CONEXIÓN".**
   - **Acciones:**
     - Crear `NetworkStatusService` y `OfflineBanner` (`.html`/`.css` propios) con sus `.spec.ts`.
     - Montar `<app-offline-banner />` en `src/app/app.html`; actualizar `app.spec.ts`.
   - **Verificaciones:**
     - `ng test --watch=false` OK con los nuevos specs.
     - Playwright contra `:4300` con `context.setOffline(true)` → banda visible con `role="status"`; al volver online desaparece.

4. **Aviso de versión nueva.**
   - **Acciones:**
     - Crear `AppUpdateService` y `UpdateNotice` con sus `.spec.ts`.
     - Montar `<app-update-notice />` en `src/app/app.html`.
   - **Verificaciones:**
     - `ng test --watch=false` OK.
     - Build servido en `:4300`: cargar, cambiar un texto, `npm run build`, reiniciar el servidor y recargar → aparece "NUEVA VERSIÓN DISPONIBLE"; "RECARGAR" muestra el texto nuevo.
     - En `/juegos/snake/jugar` el aviso no aparece.

5. **Reproductor offline.**
   - **Acciones:**
     - En `src/app/play/components/game-player/game-player.ts`, añadir el estado `offline` del guardado cuando falla sin red.
     - Mostrar "SIN CONEXIÓN · NO SE GUARDÓ" con `role="alert"` en `game-player.html`.
     - Ampliar `game-player.spec.ts`.
   - **Verificaciones:**
     - `ng test --watch=false` OK.
     - Playwright contra `:4300` (SW activo): visitar `/juegos/snake/jugar`, `setOffline(true)`, recargar → el juego carga y se juega; los 5 juegos cargan offline tras haberlos visitado una vez.
     - Offline: `/juegos` y `/salon-de-la-fama` muestran los datos de la última visita.
     - `/api/auth/me` y `/api/profile/*` no aparecen en Cache Storage.

6. **Docs y cierre.**
   - **Acciones:**
     - Actualizar `CLAUDE.md` (stack, comandos, arquitectura: SW, manifest, `offline.html`, servicios y componentes nuevos) y `README.md`.
     - Auditar manifest e instalabilidad con el agente `lighthouse-auditor` sobre el build (`:4300`).
     - Estado → Implementado.
   - **Verificaciones:**
     - `ng build && ng test --watch=false && ng lint` OK (cobertura ≥80 %).
     - Chrome DevTools → Application: manifest instalable, SW `activated and is running`.
     - `CLAUDE.md` y `README.md` mencionan la SPEC 31 y están sincronizados.

Un commit por paso (`31-pwa-instalable-offline: Paso N`).

## Criterios de aceptación

- [x] `GET /manifest.webmanifest` 200 y Chrome lo reconoce instalable (icono de instalar en la barra) en el build servido.
- [x] Existen los iconos 192, 512, maskable 512 y apple-touch 180 con sus tamaños exactos.
- [x] En `npm start` (dev) no se registra ningún service worker.
- [x] En el build, el SW se registra y controla la página tras la primera carga.
- [x] Con red, `/`, `/juegos`, `/juegos/:id` y `/salon-de-la-fama` siguen sirviéndose por SSR (HTML con contenido).
- [x] Sin red, tras una visita previa: la app carga, los 5 juegos se juegan y las pantallas con datos muestran los últimos cacheados.
- [x] Sin red y sin caché, las pantallas con datos muestran `data-error` (no una página del navegador).
- [x] Banda "SIN CONEXIÓN" con `role="status"` visible solo offline.
- [x] Guardado fallido offline → "SIN CONEXIÓN · NO SE GUARDÓ" sin botón de reintento.
- [x] Versión nueva → aviso con "RECARGAR"; nunca recarga sola ni aparece en el reproductor.
- [x] `/api/auth/**`, `/api/profile/**` y las mutaciones nunca se guardan en Cache Storage.
- [x] `/auth/oauth/:provider` y `/auth/callback` llegan siempre a Express (login con Google/GitHub funciona con el SW activo).
- [x] `npm run check:secret-client` OK y `npm run perf` sin regresión (≥58 FPS con CPU ×6).
- [x] Criterios de accesibilidad de la sección anterior cumplidos.
- [x] `ng build && ng test --watch=false && ng lint` OK (`verify`).

## Decisiones

| Decisión                                                   | Motivo                                                                                  | Descartado                                                                  |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Dividir en SPEC 31 (PWA) y SPEC 32 (cola de puntuaciones)  | La cola toca BFF, sesión y seguridad; la 31 queda acotada                               | Una sola spec                                                               |
| `@angular/service-worker`                                  | Oficial, integrado con el CLI y `SwUpdate`                                              | SW propio a mano                                                            |
| Navegación `freshness`                                     | Mantiene el SSR con red; shell solo offline                                             | Shell cacheado siempre (pierde SSR)                                         |
| Shell renombrado a `offline.html` y `ngsw.json` regenerado | Vercel servía `index.csr.html` en `/` (SPEC 27); ngsw necesita un shell con hash válido | Borrarlo (rompe offline) o conservar `index.csr.html` (rompe SSR en Vercel) |
| Datos públicos con `freshness` (3 s, 1 día)                | Últimos datos útiles offline sin servir datos viejos con red                            | Sin caché de API                                                            |
| No cachear auth/perfil                                     | Datos de sesión no deben persistir en Cache Storage                                     | Cachear `/api/auth/me`                                                      |
| Aviso "RECARGAR", oculto en el reproductor                 | No interrumpe partidas                                                                  | Actualización silenciosa                                                    |
| Instalación solo nativa                                    | `beforeinstallprompt` no existe en iOS/Firefox                                          | Botón propio                                                                |
| Iconos generados con Playwright                            | Ya es dependencia; sin paquetes nuevos                                                  | `sharp` u otra dependencia                                                  |
| SW desactivado en dev                                      | Evita cachés obsoletas al desarrollar                                                   | SW también en dev                                                           |

## Riesgos

- **Shell y `ngsw.json` desincronizados:** si el `postbuild` renombra sin regenerar, el SW falla al instalar → verificación del hash en el Paso 2.
- **Vercel cachea `ngsw.json`/`ngsw-worker.js`:**
  - El CDN debe revalidarlos; si no, el aviso de versión no llega.
  - Comprobar `Cache-Control` tras desplegar y, si hace falta, añadir cabecera `no-cache` en `vercel.json`.
- **SW con bug en producción:**
  - Se queda instalado en los clientes.
  - `unrecoverable` recarga; plan B: desplegar `safety-worker.js` como `ngsw-worker.js`.
- **OAuth interceptado por el SW:** se excluyen `/auth/oauth/**` y `/auth/callback` de `navigationUrls`; criterio de aceptación específico.
- **Datos cacheados vistos como actuales:** offline, el leaderboard puede estar desfasado → la banda "SIN CONEXIÓN" lo deja claro.
- **iOS:** soporte parcial (sin `beforeinstallprompt`, cuota de caché limitada); se acepta.
- **Sesión offline vista como invitado:** confuso para usuarios con sesión → aceptado aquí; lo resuelve la SPEC 32.
