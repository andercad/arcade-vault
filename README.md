## Arcade Vault

Es una plataforma para jugar online y competir por la mayor cantidad de puntos.

## Usa Spec Driven Design

Basado en /spec y /spec-impl

Siguiendo las buenas practicas recomendadas aquí:
https://github.com/Klerith/fernando-skills

## Skills usadas

```bash
npx skills@latest add Klerith/fernando-skills
```

Skill propia del proyecto: `/add-game` (`.claude/skills/add-game/`). Genera la spec para añadir un juego real con leaderboard (desde `docs/references/started-games/` o nuevo), siguiendo SPEC 05 y 06; se implementa con `/spec-impl`. Admite `cat` ARCADE/PUZZLE/SHOOTER/VERSUS/RACING/FIGHTING/PLATFORMER/MAZE/RHYTHM/SPORTS/STRATEGY; el `color` no se elige: se deriva de la categoría con `CATEGORY_COLOR` (SPEC 15: ARCADE green, PUZZLE cyan, SHOOTER magenta, VERSUS yellow, RACING orange, PLATFORMER violet, FIGHTING red, MAZE blue, SPORTS lime, RHYTHM pink, STRATEGY silver), sin paso de ampliación de CHECK/`lib/games.ts`/CSS (BD, tipos y CSS ya admiten las 11). Con `disable-model-invocation` (no se invoca ni se precarga; `game-jam` lee sus archivos con Read); su "Modo game-jam" (no interactivo) lo aplica `game-jam` o se activa con `args` que empiezan por `game-jam:`.

Skill propia `/spec-impl-game` (`.claude/skills/spec-impl-game/`): implementa la spec de un juego siguiendo `/spec-impl` y después lanza, uno tras otro, los subagentes `skin-designer`, `mobile-porter` y `game-performance-booster`.

## Juegos y rutas

App Angular 22 (SSR, standalone, signals, zoneless) en la raíz del repo, con un BFF Express (`src/server/`), Neon (datos) y Neon Auth (identidad). Los formularios usan Signal Forms (`@angular/forms/signals`), con error por campo al salir o al enviar (SPEC 30). Desde la SPEC 29 es la única app: la migración Next → Angular (SPEC 24-29) terminó y Next solo queda en el historial de git (la URL antigua redirige con 308).

PWA instalable y offline (SPEC 31, `@angular/service-worker`; solo en el build, no en `npm start`): manifest + iconos en `public/`, shell `offline.html` (el `postbuild` renombra `index.csr.html` y regenera `ngsw.json`), navegación `freshness` (SSR con red), caché de datos públicos (`/api/games**`, `/api/scores/recent`, `/api/scores/top-today`), cola de puntuaciones en IndexedDB que se envía al volver la red (SPEC 32), banda "SIN CONEXIÓN" y aviso "NUEVA VERSIÓN DISPONIBLE" con "RECARGAR". Instalación (SPEC 39): tras la primera partida terminada, aviso "INSTALAR"/"AHORA NO" (vuelve a los 30 días, máximo 3 rechazos) y opción fija "Instalar app" en el menú móvil y el pie; en iOS y en Firefox (Android, Windows 143+) muestra instrucciones. Iconos: `node docs/scripts/generate-icons.mjs`.

Juegos jugables: Asteroids, Tetris, Arkanoid, Snake y Frogger, cada uno con motor TS en `src/lib/<juego>/`, registrado en `src/lib/game-registry.ts` y con leaderboard en Neon. Lista detallada: `docs/references/implemented-games.md`.

Rutas: `/` home · `/juegos` biblioteca · `/juegos/:id` detalle · `/juegos/:id/jugar` (reproductor con canvas, HUD, skins, pausa, fin y gestos táctiles y ayuda de controles (SPEC 33), modo inmersivo y pantalla completa en táctil (SPEC 34), pausa con el mismo menú en escritorio y táctil y salida a vertical (SPEC 38); durante la partida el atrás del navegador abre la pausa, al juego solo se entra con JUGAR (recarga o URL directa van al detalle), sin zoom mientras se juega y, en táctil, perder la pantalla completa pausa (SPEC 40); el menú de fin enlaza a `/salon-de-la-fama?juego=<id>`; la puntuación del invitado o sin red queda en cola en el navegador y se guarda al haber red y sesión, SPEC 32 y 35) · `/salon-de-la-fama` (pestañas ARIA; `?juego=<id>` elige la inicial) · `/login` (email o usuario + contraseña, registro con confirmación, Google/GitHub, recuperar contraseña, invitado) · `/perfil` (avatar, username, contraseña y eliminar cuenta; sin sesión → `/login`) · `/auth/oauth/:provider`, `/auth/callback` y `/auth/reset-password` · `/about` (contacto con Resend).

Autenticación (SPEC 16-20, 26, 23): Neon Auth (Better Auth gestionado, llamado por HTTP desde el BFF) con verificación de email y recuperación de contraseña por código de 6 dígitos, perfil `profiles` (username único) y `scores.user_id` `not null` (solo los jugadores con sesión guardan puntuación; el invitado juega y su puntuación queda en cola en IndexedDB hasta que inicie sesión). La sesión vive en cookies `httpOnly` gestionadas por el BFF; el navegador solo llama a `/api/*` y a `/auth/oauth/:provider`/`/auth/callback`, nunca a Neon Auth ni a Neon. CSRF por `Origin` = `SITE_URL` + solo JSON. Endpoints de lectura (SQL sobre Neon con `DATABASE_URL`, sin sesión): `GET /api/games`, `/api/games/:id`, `/api/games/:id/scores?limit=N` (1-12, defecto 10), `/api/scores/recent` y `/api/scores/top-today`. En el panel de Neon (Auth): verificación de email por `otp`, `SITE_URL` en los orígenes de confianza y proveedores Google/GitHub con la URL de callback que muestra Neon Auth. Los usuarios de la etapa Supabase se re-registran (las puntuaciones antiguas conservan su `player_name`).

Estructura: `src/app/` (una funcionalidad por carpeta con `pages/` y `components/`, más `shared/`), `src/lib/` (motores, registro y lógica compartida con el servidor), `src/server/` (BFF), `docs/` (specs, references, migraciones de Neon (`docs/neon/`) y scripts). Las páginas se cargan en diferido (`export default` + `loadComponent`) con `rxResource`. Cada carpeta de tipo (`components`, `services`, `models`, `guards`, `directives`, `utils`) tiene un barril `index.ts` (no `pages/`, `src/lib/` ni `not-found/`): entre carpetas se importa `@alias/<tipo>` y dentro de la misma, relativo al fichero.

```bash
npm start                      # dev en http://localhost:4200
npm run build                  # build SSR
PORT=4300 node dist/arcade-vault/server/server.mjs   # servir el build
ng test --watch=false          # tests unitarios (Vitest)
ng lint                        # angular-eslint + jsdoc + accesibilidad de plantillas
```

Variables en `.env` (raíz, ignorado por git; plantilla `.env.example`): `DATABASE_URL` (Neon, cadena _pooled_ del rol `arcade_app`, solo servidor; en dev apunta a la rama `develop`), `NEON_AUTH_BASE_URL` (Neon Auth, solo servidor), `NEON_API_KEY`, `NEON_PROJECT_ID` y `NEON_BRANCH_ID` (solo servidor; borrar usuarios por la API de plataforma de Neon), `SITE_URL` (origen público sin `/` final; obligatoria en producción, en dev `http://localhost:4200`), `RESEND_API_KEY`, `CONTACT_TO_EMAIL` y `CONTACT_FROM_EMAIL`. Para medir el perf: `PERF_URL=http://localhost:4300 npm run perf`, contra el build de producción (no `ng serve`).

Producción: un proyecto de Vercel (preset Other, _Root Directory_ `.`, `vercel.json`, _Production Branch_ `master`) contra Neon prod (datos y Neon Auth, SPEC 22 y 23); cambio y verificación en `docs/references/deploy/prod-runbook.md`. **Entorno dev** (SPEC 37): rama `develop` publicada en `https://arcade-vault-dev.vercel.app` (Preview del mismo proyecto, Neon `develop`, solo accesible con la cuenta de Vercel del dueño, `noindex`); runbook y prueba en el móvil en `docs/references/deploy/dev-runbook.md`. Flujo de ramas: `feature/<NN-slug>` sale de `develop` y va por PR a `develop`; `develop` va por PR a `master` (producción); `hotfix/<slug>` sale de `master` y, tras mergearlo, hay que mergear `master` en `develop`. Solo `master` y `develop` se construyen en Vercel; rama por defecto de GitHub = `develop`. Deuda conocida: el contraste de color de `src/globals.css` (p. ej. `--ink-faint`) no llega a WCAG AA y se aborda en una spec de diseño.

## Código compartido

Cachés de canvas `src/lib/canvas-cache.ts` (capa estática y sprites con glow, SPEC 14). Contrato de motores `src/lib/game-engine.ts`, registro `src/lib/game-registry.ts`, reproductor `src/app/play/components/game-player` / `game-canvas` (HUD con un único botón PAUSA/REANUDAR; el overlay de pausa lleva REANUDAR, las opciones `live`, p. ej. skin, CONTROLES, FIN y SALIR, SPEC 38), gestos táctiles `touch-surface` (SPEC 33; configurados por `touchGestures` en el registro; a pantalla completa, solo con `pointer: coarse`; emiten teclas virtuales o, en el esquema `pointer`, reenvían los pointer events al canvas) y ayuda `controls-help` (`controlsHelp`), pantalla completa `play/services/fullscreen` y `orientation` del registro (SPEC 34 y 38), entrada/salida del reproductor `play/services/play-navigation` + `play/guards` y `zoom-lock` (SPEC 40), UI de scores (`leaderboard`, `hall-of-fame`), acceso a datos `src/lib/games.ts`/`scores.ts` y servicios de `src/app/shared/services/` (incl. `score-queue.store`/`score-sync.service`/`last-user.store`, SPEC 32), util de formularios `src/app/shared/utils/signal-forms.ts` y clase `.field-error` (SPEC 30). Reutilizar antes de crear código nuevo.

## Tooling de Claude

- Hook `PostToolUse` (plugin `angular`, `format-lint.mjs`): Prettier en cualquier archivo y ESLint `--fix` en `.js`/`.ts` tras cada Write/Edit, con el `eslint.config.js` de la raíz. Las plantillas `.html` se lintan con `npm run lint` (`ng lint`). El proyecto no define hooks propios.
- Producción: Claude tiene lectura y escritura en dev (rama `develop` de Neon) y solo lectura en prod (rama `production` de Neon); prod (Neon + Neon Auth + Vercel, `vercel.json`) se migra a mano con `docs/references/deploy/prod-runbook.md` (migraciones de `docs/neon/migrations/`) y se verifica con `docs/references/deploy/neon-verify.sql`.
- MCP (`.mcp.json`): Neon (dev: rama `develop`, siempre con `branch_id` explícito, protegido por el hook `neon-guard` y `permissions.deny` en las herramientas destructivas) y `neon-prod` (lectura de producción, solo lectura impuesta por Neon). Playwright MCP para validar UI (screenshots en `.playwright-screenshots/`).
- `/telegram-send <mensaje>` (`.claude/skills/telegram-send/`): envía texto a Telegram (Bot API `sendMessage`). Requiere `TELEGRAM_BOT_TOKEN` y `TELEGRAM_CHAT_ID` en el bloque `env` de `.claude/settings.local.json` (ignorado por git); reiniciar Claude Code tras definirlas. En rutinas cloud (`/schedule`) ese archivo no existe: definirlas como variables del entorno cloud (claude.ai/code → Environments) y permitir red a `api.telegram.org`. Los subagentes `security-auditor`, `lighthouse-auditor`, `game-jam`, `game-planner` y `game-expander` avisan por Telegram al terminar con el skill precargado (`skills: [telegram-send]`); si falla, lo indican sin reintentar.
- Subagente `game-planner` (`.claude/agents/game-planner.md`): planifica qué juego encaja, con memoria persistente en `.claude/agent-memory/game-planner/` y To-Do en `docs/references/game-suggestions-todo.md`. Usar antes de `/add-game`.
- Subagente `game-expander` (`.claude/agents/game-expander.md`): propone 2-3 ideas de expansión por cada juego ya implementado solicitado (sin ids, todos); nunca propone juegos nuevos ni ideas para juegos no implementados. To-Do persistente en `docs/references/game-expansions-todo.md`; sugiere `/spec` para implementar una idea.
- Subagente `game-jam` (`.claude/agents/game-jam.md`): dado un tema, diseña un juego original y escribe ≥2 specs (motor, plataforma, extra opcional) en `docs/specs/game-jam/<game-id>/`, formato SPEC 07-09. Lee con Read `.claude/skills/add-game/` (`disable-model-invocation`, sin `skills:`) y genera con él el spec core en modo game-jam. Se implementan después con `/spec-impl`.
- Subagente `skin-designer` (`.claude/agents/skin-designer.md`): aplica ≥3 skins (`classic` default, `retro`, `neon`, legibles en modo oscuro) solo al juego que se le indique, siguiendo el patrón de Tetris (SPEC 07). Estado por juego en `docs/references/games-with-themes.md`.
- Subagente `mobile-porter` (`.claude/agents/mobile-porter.md`): porta/revisa un juego para móvil siguiendo la SPEC 33 (`touchGestures` y `controlsHelp` en el registro, CSS móvil acotado, verificación táctil 390×844 con Playwright). Estado por juego en `docs/references/games-mobile-status.md`.
- Subagente `game-performance-booster` (`.claude/agents/game-performance-booster.md`): revisa/corrige el performance de un juego (id por parámetro) con el patrón de la SPEC 14 (capa estática y sprites con glow cacheados, ≥58 FPS con CPU ×6 medido con `npm run perf`). Estado por juego en `docs/references/game-performance.md`.
- Subagente `lighthouse-auditor` (`.claude/agents/lighthouse-auditor.md`): audita con Lighthouse (a11y, SEO, buenas prácticas) y traza de rendimiento (LCP, CLS, TTFB) vía Chrome DevTools MCP las pantallas de la app en mobile y desktop. Solo lectura: propone correcciones sin aplicarlas. Requiere el dev server activo. Estado en `docs/references/lighthouse/lighthouse-audit.md`.
- Subagente `security-auditor` (`.claude/agents/security-auditor.md`): audita la seguridad de la BD Neon (rol `arcade_app`, permisos sobre `neon_auth`), de la configuración de Neon Auth y de la app (secretos, headers, cookies de sesión, BFF `src/server/`, validación de contraseña) según SPEC 17/20/22/23. Solo lectura: propone correcciones sin aplicarlas. Estado en `docs/references/security/security-audit.md`. Regla de uso en `.claude/rules/security-auditor.md` (se carga al tocar migraciones, `src/server/`, `vercel.json`…).

- Context7 (`ctx7`): al generar código con librerías/frameworks/SDK externos, consultar antes la doc actual (`npx ctx7@latest library <nombre> "<consulta>"` → `docs <libraryId> "<consulta>"`). Solo cuando haga falta; no para lógica propia.

- Plugin Angular (instalado; única app del repo): agente `angular:angular-dev` para implementar/depurar/ejecutar specs Angular y `angular:angular-architect` (solo lectura) para decisiones de arquitectura. Skills por tema: `angular-skills:angular-developer` (sintaxis/APIs), `angular:angular-solid` (diseño previo), `angular:angular-quality-a11y` (antes de plantillas), `angular:angular-security`, `angular:angular-rendering-performance`, `angular:angular-reactivity-state`, `angular:angular-backend-integration`, `angular:angular-workspace`, `angular:angular-architecture`, `angular:angular-modernization-governance` (`angular:angular-i18n` solo si se usa Transloco). La política (tests, a11y WCAG-2.2-AA, docs, i18n, verify) está en el bloque "Convenciones Angular" de `CLAUDE.md`, creado con `angular:angular-project-guidelines`.

## Commands

- `npm start` — dev server en `:4200`
- `npm run build` — build SSR de producción
- `ng test --watch=false` — tests unitarios (cobertura ≥80 %, `src/lib/**` excluido)
- `npm run lint` — `ng lint`
- `npm run check:secret-client` — falla si `dist/arcade-vault/browser` contiene `NEON_API_KEY`/`RESEND_API_KEY`/`DATABASE_URL` (SPEC 20/22/23)
- `npm run perf` — mide FPS y JS/frame de los 5 juegos × skins con CPU ×1/×6 (Playwright, Chromium con ventana; `PERF_URL` por defecto `:4200`, mejor contra un build servido con `PORT`; `PERF_GAMES=a,b`, `PERF_HEADLESS=1`); sale con código 1 si algún caso con ×6 queda <58 FPS (SPEC 14)

### Probar en el móvil por LAN

Para abrir el dev server desde un móvil en la misma red, escucha en todas las interfaces y permite la IP de tu equipo (sale de `ipconfig`):

```bash
npx ng serve --host 0.0.0.0 --allowed-hosts 192.168.1.50
```

Luego abre `http://192.168.1.50:4200` en el móvil. Para servir el build (`PORT=4300 node dist/arcade-vault/server/server.mjs`) desde otro host, añádelo también a `security.allowedHosts` de `angular.json` y recompila.

## Specs (`docs/specs/`)

Las specs 01-21 y `game-jam/frogger` son históricas: describen la app Next, retirada en la SPEC 29.

| Spec                                           | Contenido                                                                                                                                                                                                   |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `01-mvp-pantallas.md`                          | MVP visual: 5 pantallas con datos mock                                                                                                                                                                      |
| `02-homepage.md`                               | Home en `/`, Biblioteca movida a `/juegos`, nav completa                                                                                                                                                    |
| `03-about-contacto.md`                         | `/about` + formulario de contacto (Resend)                                                                                                                                                                  |
| `04-supabase-cimientos.md`                     | Supabase: clientes, migraciones, tipos generados                                                                                                                                                            |
| `05-asteroids.md`                              | Asteroids: primer juego real jugable (motor TS en `lib/asteroids/`)                                                                                                                                         |
| `06-leaderboard-y-juegos.md`                   | Tablas `games` y `scores` en Supabase; leaderboard real (solo Asteroids)                                                                                                                                    |
| `07-tetris.md`                                 | Tetris (motor TS en `lib/tetris/`) y registro genérico de juegos                                                                                                                                            |
| `08-arkanoid.md`                               | Arkanoid (motor TS en `lib/arkanoid/`) con sonido y 5 niveles                                                                                                                                               |
| `09-snake.md`                                  | Snake (motor TS en `lib/snake/`) con sprites de frutas y niveles                                                                                                                                            |
| `10-hud-skins-integrados.md`                   | Selector de skin (opciones `live`) integrado en el HUD del reproductor                                                                                                                                      |
| `11-fin-leaderboard-y-reset.md`                | Botón del menú de fin al Salón de la fama (`?juego=<id>`) y reset del reproductor al salir                                                                                                                  |
| `12-controles-tactiles.md`                     | Mando táctil bajo el canvas y HUD compacto en móvil (obsoleta, sustituida por la SPEC 33)                                                                                                                   |
| `13-gamepad-mk2.md`                            | Aspecto Gamepad MK-II del mando táctil (obsoleta, sustituida por la SPEC 33)                                                                                                                                |
| `14-revision-performance.md`                   | Revisión de performance: ≥58 FPS con CPU ×6 en los 5 juegos (cachés de capa y sprites con glow), `npm run perf`                                                                                             |
| `15-colores-por-categoria.md`                  | Un color fijo por categoría (11↔11): migración `0009`, `CATEGORY_COLOR`, acentos CSS y agentes/skills alineados                                                                                             |
| `16-autenticacion.md`                          | Supabase Auth: registro con confirmación, login email/usuario, Google/GitHub, reset, `profiles` y `scores.user_id`                                                                                          |
| `17-medidas-seguridad.md`                      | Seguridad básica: migración `0012`, contraseña fuerte, reenvío de IP en Auth, headers y `/perfil` protegido                                                                                                 |
| `18-solo-logueados-puntuan.md`                 | Solo con sesión se guarda puntuación: migración `0013`, `user_id not null`, cascade, el invitado juega sin guardar                                                                                          |
| `19-perfil-contrasena-y-borrar-cuenta.md`      | Cambiar contraseña (con la actual) y eliminar cuenta desde `/perfil`, sin migración                                                                                                                         |
| `20-endurecer-auth-ip-origen-pkce.md`          | Endurece auth: IP de cabecera fiable, origen fijo (`SITE_URL`), PKCE por código, control de clave secreta                                                                                                   |
| `21-color-categoria-en-ui.md`                  | Color de categoría en la UI: etiquetas, hover de tarjeta, JUGAR AHORA, actividad y chips del filtro (`--accent`); sin migración                                                                             |
| `22-datos-a-neon.md`                           | Datos a Neon (`games`, `scores`, `profiles`; `DATABASE_URL`, rol `arcade_app`, perfiles perezosos); Supabase solo conserva Auth (retirado en la 23)                                                         |
| `23-auth-a-neon-auth.md`                       | Auth a Neon Auth (verificación y reset por código, OAuth propio, migración `0003`) y retirada de Supabase                                                                                                   |
| `24-angular-cimientos-y-reproductor.md`        | App Angular SSR con el reproductor de juegos (reutiliza `src/lib/`); primera de las SPEC 24-29                                                                                                              |
| `25-angular-resto-de-pantallas.md`             | Angular: home, biblioteca, detalle, salón de la fama, about y login (solo UI), nav completo y BFF con 5 endpoints                                                                                           |
| `26-angular-auth-guardado-y-contacto.md`       | Angular: sesión en el BFF (cookies httpOnly), login/registro/OAuth/recuperación, guardado de puntuación, `/perfil` y contacto con Resend                                                                    |
| `27-angular-staging-vercel.md`                 | Angular en Vercel como staging público (`noindex`, Supabase dev): `vercel.json`, runbook, `PERF_BYPASS` y auditorías contra la URL                                                                          |
| `28-angular-cambio-produccion.md`              | Angular pasa a producción (Supabase prod, sin `noindex`), la URL de Next redirige (307) en `docs/references/deploy/prod-runbook.md`                                                                         |
| `29-angular-retirada-de-next.md`               | Retira Next y React, Angular y `lib/` a la raíz (`src/`), Prettier unificado, tooling y docs sin Next, URL antigua con 308                                                                                  |
| `30-signal-forms.md`                           | Los 8 formularios y `auth-code-field` a Signal Forms, con error por campo al salir y al enviar                                                                                                              |
| `31-pwa-instalable-offline.md`                 | PWA: manifest e iconos, service worker (`ngsw`), shell offline, caché de datos públicos, banda sin conexión y aviso de versión nueva                                                                        |
| `32-cola-puntuaciones-offline.md`              | Cola de puntuaciones en IndexedDB (invitado y sin red), envío único con `clientId` (migración `0005`) y aviso global                                                                                        |
| `33-controles-por-gestos.md`                   | Gestos táctiles por juego (`touchGestures`) en vez del mando MK-II y ayuda de controles (`controlsHelp`)                                                                                                    |
| `34-modo-inmersivo-pantalla-completa.md`       | Modo inmersivo en táctil (sin nav/pie/marco, HUD de una línea, menú en la pausa), pantalla completa permanente con `orientation` por juego (`FullscreenService`; el botón de escritorio se retira en la 38) |
| `35-guardar-puntuacion-invitado-al-entrar.md`  | La puntuación del invitado queda pendiente en `sessionStorage` y se guarda al iniciar sesión (mecanismo sustituido en la SPEC 32)                                                                           |
| `36-cascada-borrado-usuario-neon-auth.md`      | Migración `0004`: FK con `on delete cascade` a `neon_auth."user"`; borrar un usuario en Neon borra su perfil y sus scores                                                                                   |
| `38-salida-vertical-y-pausa-unificada.md`      | Salida a vertical al dejar un juego (PWA y pestaña), `exit` en `NavigationStart` y pausa única escritorio/táctil sin pantalla completa en escritorio                                                        |
| `39-aviso-instalar-app.md`                     | Aviso para instalar la PWA y opción fija "Instalar app", con instrucciones en iOS y Firefox                                                                                                                 |
| `40-partida-bloqueada.md`                      | Partida bloqueada: atrás pausa, solo se entra con JUGAR y sin zoom jugando                                                                                                                                  |
| `game-jam/frogger/01-frogger-core.md`          | Frogger: motor TS en `lib/frogger/` (carretera, río, casas, vidas, tiempo)                                                                                                                                  |
| `game-jam/frogger/02-frogger-platform.md`      | Frogger en la plataforma: registro, migración `0008`, portada, pausa (botón + `P`/`Esc`) y guardado                                                                                                         |
| `game-jam/frogger/03-frogger-hazards-audio.md` | Frogger: peligros extra y audio (pendiente de implementar)                                                                                                                                                  |

### Buenas prácticas

- Una spec por cambio, numerada `NN-nombre.md`, en `docs/specs/`.
- Cabecera fija: **Estado**, **Depende de**, **Fecha**, **Objetivo**.
- Secciones: Por qué existe, Alcance (dentro / fuera), Plan de implementación, Criterios de aceptación, Decisiones, Riesgos.
- Cada paso del plan: título en negrita + lista `Acciones` + lista `Verificaciones` (≥1 item cada una, verificaciones observables). Formato en `.claude/rules/spec-plan-format.md` (la skill `/spec` externa no se modifica).
- Alcance pequeño; lo demás va explícito en "Fuera de alcance" para specs futuras.
- Crear con `/spec`, implementar con `/spec-impl`, un commit por paso (`NN-nombre: Paso N`).
- Marcar **Estado: Implementado** al terminar; actualizar la spec si cambian decisiones.
