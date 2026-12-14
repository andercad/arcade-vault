# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Arcade Vault: online games platform to compete for points. App funcional: home, biblioteca, detalle, reproductor, salón de la fama, login, about + contacto, 5 juegos jugables (Asteroids, Tetris, Arkanoid, Snake, Frogger) con leaderboard real en Neon (datos) y Supabase Auth. Course project (Udemy, Section 8: Skills + Playwright MCP).

Workflow is Spec Driven Design using `/spec` and `/spec-impl` skills, installed via `npx skills@latest add Klerith/fernando-skills` (see README.md). Sibling project `../../Section 7.../arkanoid` used the same flow (specs in `docs/specs/`).

## Specs

Specs en `docs/specs/` (leer la spec relevante y sus dependencias antes de implementar). **01-21 son históricas** (describen la app Next, retirada en la SPEC 29; siguen como referencia de decisiones): 01 MVP pantallas, 02 homepage, 03 about/contacto, 04 Supabase cimientos, 05 Asteroids, 06 leaderboard y juegos, 07 Tetris + registro genérico, 08 Arkanoid, 09 Snake, 10 selector de skin en el HUD, 11 botón de fin al Salón de la fama, 12 mando táctil, 13 Gamepad MK-II, 14 revisión de performance (≥58 FPS con CPU ×6; cachés de capa y sprites con glow), 15 un color por categoría (`CATEGORY_COLOR`, migración `0009`), 16 autenticación con Supabase Auth (migración `0010`), 17 medidas de seguridad básicas (migración `0012`), 18 solo con sesión se guarda puntuación (migración `0013`), 19 cambiar contraseña y eliminar cuenta, 20 endurecer auth (IP, origen fijo, PKCE, `check:secret-client`), 21 color de categoría en la UI (`--accent`, `.accent-<color>`).

Vigentes: 22 datos a Neon (`22-datos-a-neon.md`: `games`/`scores`/`profiles`, `DATABASE_URL`, rol `arcade_app`; Supabase solo conserva Auth), 23 auth a Neon Auth en borrador (`23-auth-a-neon-auth.md`; se reescribe para Angular); migración Next → Angular: 24 cimientos y reproductor, 25 resto de pantallas, 26 auth, guardado y contacto, 27 staging en Vercel (retirado en la 28), 28 producción = Angular, 29 retirada de Next y Angular a la raíz (`29-angular-retirada-de-next.md`). Game-jam Frogger en `docs/specs/game-jam/frogger/` (histórica: 01 motor, 02 plataforma, 03 peligros y audio).

Buenas prácticas:

- Una spec por cambio: `docs/specs/NN-nombre.md`. Crear con `/spec`, implementar con `/spec-impl`.
- Cabecera: Estado, Depende de, Fecha, Objetivo. Secciones: Por qué, Alcance (dentro/fuera), Plan, Criterios de aceptación, Decisiones, Riesgos.
- Plan de implementación: cada paso lleva lista `Acciones` + lista `Verificaciones`. Formato en `.claude/rules/spec-plan-format.md` (la skill `/spec` es externa y no se edita).
- No salir del alcance; lo extra va a "Fuera de alcance" / spec futura.
- Un commit por paso (`NN-nombre: Paso N`). Al terminar, Estado → Implementado.

## Stack

Angular 22 en la raíz del repo (SSR con `@angular/ssr`, standalone, signals, zoneless, sin `zone.js`), Tailwind CSS 4 (`@tailwindcss/postcss`), fuentes `@fontsource/*`, TypeScript, Express (BFF en `src/server/`), Neon (`@neondatabase/serverless`, datos), Supabase (solo Auth), Resend. Tests con el runner del CLI (`ng test`, Vitest). Prettier + `prettier-plugin-tailwindcss` (`.prettierrc`). Alias de TypeScript: `@/lib/*` → `src/lib/*` y uno por funcionalidad (`@shared/*`, `@play/*`, `@not-found/*`, `@library/*`, `@home/*`, `@hall-of-fame/*`, `@about/*`, `@auth/*`, `@profile/*`).

## Commands

- `npm start` — dev en `:4200` (ejecuta también las rutas Express de `src/server.ts`).
- `npm run build` — build SSR (`postbuild` quita el shell CSR del navegador); sirve con `PORT=4300 node dist/arcade-vault/server/server.mjs`.
- `ng test --watch=false` · `ng lint` (angular-eslint + jsdoc + a11y de plantillas).
- `npm run check:secret-client` — falla si `authClient`/`adminClient` (clave secreta) se usan con `.from(`/`.rpc(` en `src/server` (sin excepciones desde la SPEC 22) o si `dist/arcade-vault/browser` contiene `SUPABASE_SECRET_KEY`/`RESEND_API_KEY`/`DATABASE_URL` (SPEC 22).
- `npm run perf` — mide FPS y JS/frame de los 5 juegos × skins con CPU ×1/×6 (Playwright, Chromium con ventana; `PERF_URL` por defecto `:4200`, mejor contra el build servido con `PORT`; `PERF_GAMES=a,b`, `PERF_HEADLESS=1`, `PERF_BYPASS` opcional); sale con código 1 si algún caso con ×6 queda <58 FPS (SPEC 14).
- Acceso desde el móvil por LAN: `npx ng serve --host 0.0.0.0 --allowed-hosts <ip>`; servir el build desde otro host exige añadirlo a `security.allowedHosts` de `angular.json` (o `NG_ALLOWED_HOSTS` en Vercel).
- `.env` (raíz, ignorado; plantilla `.env.example`): `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` (solo servidor), `DATABASE_URL` (Neon, cadena _pooled_ del rol `arcade_app`, solo servidor; en dev, rama `develop`), `SITE_URL` (origen público sin `/` final; obligatoria en producción; en dev `http://localhost:4200`), `RESEND_API_KEY`, `CONTACT_TO_EMAIL`, `CONTACT_FROM_EMAIL`.

## Rutas

- `/`: home con hero, juegos destacados, features, actividad, estadísticas y CTA (`src/app/home/`). `?cuenta=eliminada` muestra el aviso de cuenta borrada.
- `/juegos`: biblioteca con todos los juegos de la tabla `games`, en tarjetas (`src/app/library/`).
- `/juegos/:id`: detalle (descripción, categoría, mejor puntuación, leaderboard; 404 real si el id no existe). `:id` = slug de `games.id`: `asteroids`, `tetris`, `arkanoid`, `snake`, `frogger` (lista en `docs/references/implemented-games.md`).
- `/juegos/:id/jugar`: reproductor con canvas y HUD (`src/app/play/`; las opciones `live`, p. ej. skin, van en el HUD; las `restart`, en el overlay de pausa). Guarda la puntuación solo con sesión (`player_name` = username del servidor; el invitado ve "INICIA SESIÓN PARA GUARDAR TU PUNTUACIÓN" + botón a `/login`, HUD "INVITADO"). El `:id` debe existir en `GAME_REGISTRY`. El menú de fin enlaza a `/salon-de-la-fama?juego=<id>`. Mando táctil Gamepad MK-II (`touch-controls`, solo `@media (pointer: coarse)`; fijo al borde inferior en móvil vertical; direcciones sin tecla atenuadas; A/B con rótulo del registro) según `touchControls`; emite `KeyboardEvent` sintéticos en `window` y se desactiva en pausa/fin.
- `/salon-de-la-fama`: top 12 con una pestaña por juego (ARIA _tabs_, flechas, `Home`/`End`; `?juego=<id>` elige la inicial) y "tu mejor marca" con sesión.
- `/login` y `/auth/reset-password`: acceso (email o usuario), registro con email de confirmación, Google/GitHub, recuperar contraseña y "Jugar como invitado" (`src/app/auth/`). `?error=oauth` y `?confirmed=1` como en el callback.
- `/auth/oauth/:provider` y `/auth/callback`: rutas Express (no Angular): inician OAuth y canjean el `code` (fallo → `/login?error=oauth`; sin verificador PKCE → `/login?confirmed=1`).
- `/perfil` (`src/app/profile/`): avatar, cambio de username (`A-Z0-9_` 3-10, único; las puntuaciones antiguas se sincronizan, migración `0014`), cambio de contraseña (solo identidad email; pide la actual) y "Zona peligrosa" → eliminar cuenta (escribir el username; borra `auth.users`, `profiles` y `scores` en cascada → `/?cuenta=eliminada`). Sin sesión → 302 a `/login`. El nav muestra avatar + menú de cuenta.
- `/about`: sobre la plataforma + formulario de contacto (`POST /api/contact`, Resend; prerenderizada).

## Arquitectura

- `src/app/`: una funcionalidad por carpeta (`play`, `not-found`, `home`, `library`, `hall-of-fame`, `about`, `auth`, `profile`) con `pages/` y `components/` (más `services/`/`guards/` según el caso) y `shared/{components,directives,models,services,utils}`. Una carpeta por componente, `.html`/`.css` propios. Componentes de `shared/components/` (≥2 funcionalidades o el shell): `data-error`, `not-found`, `nav`, `score-empty`, `loading`, `avatar`, `account-menu`; `play/components/`: `game-player`, `game-canvas`, `touch-controls`, `touch-pad-button`; `library/components/`: `game-card`, `game-library`, `leaderboard`; directiva `shared/directives/reveal`; servicios `games.service`, `scores.service`, `session.service`, `auth.service`; `shared/utils/format.ts`.
- Páginas: `export default` y rutas con `loadComponent: () => import('@alias/pages/x-page/x-page')` (sin `.then`). Cargan con `rxResource` sobre los servicios; la _transfer cache_ de `provideClientHydration` evita repetir peticiones al hidratar (no cachea errores). `library` y `auth` con router propio (`library.routes.ts`, `auth.routes.ts`, montado con prefijo vacío antes de `**`).
- Render por ruta (`app.routes.server.ts`): `/`, `/juegos`, `/juegos/:id`, `/salon-de-la-fama` → `Server`; `/about` → `Prerender`; `/login` y `/juegos/:id/jugar` → `Client`; `**` → `Server` con `status: 404`. Títulos: `Arcade Vault` salvo `/about` (`Acerca de | Arcade Vault`).
- Juegos (`src/lib/`): un motor TS por juego en `src/lib/<juego>/` (`constants`, `engine`, `types`, `utils` + `entities`/`levels`/`sprites`/`skins` según juego). Contrato común en `src/lib/game-engine.ts` (`GameEngine`, `GameSnapshot`, `GameOption`, `TouchControls`). Registro en `src/lib/game-registry.ts` (`GAME_REGISTRY`, `getGameDefinition`): cada juego aporta un adaptador snapshot → HUD y su `touchControls` (d-pad + 0-2 acciones; los motores no deben filtrar `isTrusted`). Añadir juego = nuevo motor + entrada en el registro + migración seed (usar `/add-game`). `src/lib/` se comparte con el servidor (`games.ts`, `scores.ts`, `score-format.ts`, `auth-validation.ts`, `auth-errors.ts`, `contact.ts`, `home.ts`) y queda fuera de la cobertura (`coverage.exclude: src/lib/**`) y con `noPropertyAccessFromIndexSignature` en `false`.
- Estilos: `src/styles.css` importa `src/globals.css` (tema, clases `.btn.<color>`, `.neon-<color>`, `--accent`/`.accent-<color>`, `btn-pulse`).
- BFF (`src/server.ts` + `src/server/`): Express junto al SSR. `src/server.ts` arranca, pone las cabeceras de seguridad (`X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`; `x-powered-by` desactivado), sirve estáticos y el handler de Angular. El navegador solo habla con `/api/*` y con `GET /auth/oauth/:provider`/`GET /auth/callback`; nunca con Supabase ni Neon. Lectura (SQL sobre Neon, `DATABASE_URL`, `src/server/db.ts`; routers reciben un `DbFactory` y 500 si falta): `GET /api/games`, `/api/games/:id` (404 si no existe), `/api/games/:id/scores?limit=N` (1-12, defecto 10, otro valor → 400), `/api/scores/recent` (últimas 8, `ago` calculado en servidor) y `/api/scores/top-today`; 500 si falla la lectura; otra `/api/*` → 404 JSON. Sesión y escritura (`supabase.ts` clientes y `clientIp`, `session.ts` middleware + `PROTECTED_ROUTES`, `csrf.ts`, `auth-api.ts`, `profile-api.ts`, `scores-api.ts`, `contact-api.ts`, `json-errors.ts`): sesión de Supabase en cookies `httpOnly`/`SameSite=Lax` (`Secure` en prod, `@supabase/ssr`); CSRF: `POST`/`PATCH`/`DELETE` de `/api/*` exigen `Origin` = `SITE_URL` (403) y JSON (415). Endpoints: `GET /api/auth/me`, `POST /api/auth/{sign-up,sign-in,sign-out,forgot-password,recovery}`, `PATCH /api/profile/username`, `POST /api/profile/password`, `DELETE /api/profile`, `POST /api/scores` (`player_name` del servidor desde `profiles`, `score` ≤ 1.000.000, 401 sin sesión) y `POST /api/contact` (honeypot, Resend). `profiles.ts` (`sanitizeUsername`, `ensureProfile`: perfil perezoso en la primera petición con sesión y en `POST /api/scores`). Los routers se prueban con clientes falsos (Supabase y plantilla Neon). Pendiente en spec futura: límite de contacto/login, CSP/HSTS y política de IP fuera de Vercel (`clientIp` solo es fiable tras proxy).
- Datos (Neon, SPEC 22) y Auth (Supabase): migraciones de datos en `docs/neon/migrations/NNNN_*.sql` (`0001_schema` con `games`, `scores`, `profiles`, vista `game_stats` y seed de los 5 juegos; `0002_rol_app` con el rol `arcade_app`); `docs/supabase/migrations/` queda congelado como histórico (se borra en la SPEC 23). Sin RLS ni triggers: la frontera de seguridad es el BFF (usuario = `getUser()`, `game_id` validado, username propio; nunca ids del cuerpo) + el rol `arcade_app` con permisos mínimos (no borra `games` ni modifica `scores.score`; `update` solo de `player_name`/`username`). `DATABASE_URL` = cadena _pooled_ de `arcade_app` (dev: rama `develop`). Tipos de fila a mano en `src/lib/db-types.ts` (`GameRow`, `StatsRow`, `ProfileRow`...); `src/lib/supabase/database.types.ts` congelado (lo usa `DbClient`). `profiles.id` = id de Supabase Auth sin FK; `scores.user_id` `not null` con FK a `profiles` `on delete cascade` e insertado explícito por el BFF (SPEC 18); `PATCH /username` sincroniza `scores.player_name` en una transacción; `DELETE /api/profile` borra primero en Neon y después `auth.admin.deleteUser` (idempotente). `adminClient` (`service_role`) solo `auth.admin.getUserById` (login por usuario: username → id en Neon → email) y `auth.admin.deleteUser`; `authClient` solo para `auth.*` (con `sb-forwarded-for`, IP del jugador de `x-vercel-forwarded-for`/`x-real-ip`/última entrada de `x-forwarded-for`). Username saneado `^[A-Z0-9_]{3,10}$` (acentos fuera, mayúsculas, sufijo numérico si choca). Contraseña ≥8 con minúscula, mayúscula, dígito y símbolo (`validatePassword`/`PASSWORD_ERROR`, misma regla que Supabase). Supabase: "Confirm email" activado, Google/GitHub, rate limit sign-ups/sign-ins 10/5 min, IP Address Forwarding; leaked password protection no disponible en Free. Checklist en `docs/references/security/security-checklist.md`.
- Producción: un proyecto de Vercel (preset Other, _Root Directory_ `.`, `vercel.json`, función `api/index.mjs`, _Production Branch_ `master`) contra Supabase prod (Auth) y Neon `production` (datos); Claude tiene lectura y escritura en dev (rama `develop` de Neon, proyecto dev de Supabase) y **solo lectura en prod** (rama `production` de Neon, proyecto prod de Supabase): nunca escribe ni migra en prod (`.mcp.json`). Prod se migra a mano con `docs/references/deploy/prod-runbook.md` (`prod-setup.sql` = migraciones 0001-0012 consolidadas; 0013/0014 a mano; verificación con `verify-prod.sql` para Auth y `neon-verify.sql` para los datos; sección Neon del runbook). Nunca claves/tokens de prod en el repo ni en Claude. La URL antigua de Next redirige con 308 a Angular desde un proyecto de Vercel sin Git.
- `docs/references/` (solo lectura salvo las excepciones de los agentes): `started-games/` fuentes originales, `source-assets/` sprites, `templates/` maqueta UI, `deploy/`, `security/`, `lighthouse/`.

## Shared code

Reutilizar antes de crear código nuevo:

- `src/lib/canvas-cache.ts`: `createLayerCache()` (capa estática offscreen, se repinta solo si cambia la clave) y `createSpriteCache()` (sprites con glow pre-renderizados). Usar en vez de `shadowBlur` por objeto cada frame; limpiar en `setSkin`/`destroy` (SPEC 14).
- `src/lib/game-engine.ts`: contrato común (`GameStatus`, `HudItem`, `GameSnapshot`, `GameCallbacks`, `GameEngine`, `GameOption`, `TouchControls`).
- `src/app/play/components/touch-controls`: mando táctil genérico, configurado por `touchControls` en el registro. Todo motor nuevo lo cumple vía adaptador.
- `src/lib/game-registry.ts`: único punto de alta de juegos; UI genérica, sin ramas por juego.
- `game-player` + `game-canvas` (`src/app/play/components/`): reproductor y canvas compartidos por todos los juegos.
- `leaderboard`, `game-card`, `game-library`, `score-empty`, `data-error`, `hall-of-fame`: UI de scores/listados genérica.
- `src/lib/games.ts`, `src/lib/scores.ts`, `src/app/shared/services/{games,scores}.service.ts`: acceso a datos `games`/`scores`.
- `src/lib/auth-validation.ts`, `src/lib/auth-errors.ts`: reglas de usuario/email/contraseña y mapeo de errores, compartidas por formularios y BFF. `SessionService`/`AuthService`: sesión del jugador.
- Cada `src/lib/<juego>/utils.ts`/`constants.ts`: helpers y dimensiones propios del juego; no duplicar entre juegos, promover a `src/lib/` si se repite.
- Lista de juegos existentes: `docs/references/implemented-games.md` (actualizar al añadir uno).
- Deuda de accesibilidad (SPEC 25, diferida a una spec de diseño): contraste insuficiente (axe, serio) en `--ink-faint` (#4a4f70 sobre #0f0f18, 2.39 frente a 4.5; etiquetas de formulario, fechas, cabeceras de tabla, avisos), en las filas fantasma de `ScoreEmpty` y en `.tk-mid` (4.36), todo en `src/globals.css`. El detalle de juego y el login usan `h2` sin `h1` (el CSS apunta a `.detail-info h2` y `.auth-header h2`). El resto de axe sale limpio.

## Convenciones Angular

- tests: required # specs unitarios (`.spec.ts`) junto a cada componente, servicio, guard, pipe y directiva nuevos o modificados; runner del CLI (`ng test`)
- coverage: 80 # `src/lib/**` excluido
- a11y: WCAG-2.2-AA
- docs: jsdoc
- i18n: none # monolingüe (es); textos en plantillas
- workspace: app # app única en la raíz
- structure: features
- templates: external
- routes: convention
- verify: ng build && ng test --watch=false && ng lint

### Al implementar código Angular

Aplica siempre, también al implementar una spec:

1. Antes de escribir una pieza >30 líneas o que toque varias clases, decide en 5–8 líneas piezas, responsabilidad única, dependencias y extensión (SOLID; skill `angular-solid`). Sin capas ni abstracciones prematuras.
2. Plantillas accesibles desde el principio al nivel `a11y`: leer la skill `angular-quality-a11y` antes de escribir cualquier plantilla; semántica nativa, nombre accesible, teclado, foco, contraste y tamaño de objetivo.
3. `docs: jsdoc` → JSDoc conciso en API pública, nada sobre lo evidente.
4. `tests: required` → crear el `.spec.ts` junto a cada pieza nueva o modificada, en el mismo paso, no en uno posterior.
5. Sintaxis y APIs de Angular: skill `angular-developer`. Solo APIs estables salvo petición o uso previo. Reutilizar los motores de `src/lib/` sin duplicarlos.
6. Antes de dar un paso por terminado, ejecutar `verify` y corregir. Informar qué se verificó y qué no.

### Al redactar specs Angular

Además de la plantilla de `/spec`, cada spec Angular incluye:

- **Diseño de clases**: piezas, responsabilidad de cada una y dependencias (SOLID).
- **Criterios de aceptación de accesibilidad** al nivel `a11y` (teclado, foco, etiquetas, contraste, tamaño de objetivo) para toda pantalla o componente con UI.
- **Plan de tests** por pieza (casos y límites), con su `.spec.ts` en el mismo paso del plan que la pieza.
- **Comando `verify`** como criterio de aceptación final.

## Skills

- `/spec` y `/spec-impl`: flujo Spec Driven (config en `docs/specs/.spec-config.yml`, `AutoCreateBranch: true` crea rama `spec-NN-slug`).
- `/spec-impl-game` (propia, `.claude/skills/spec-impl-game/SKILL.md`, `disable-model-invocation`): implementa la spec de un juego leyendo y siguiendo `/spec-impl` (fuente única; busca también en `docs/specs/game-jam/*/`) y, al terminar, lanza en secuencia `skin-designer`, luego `mobile-porter` y por último `game-performance-booster` sobre ese juego (nunca en paralelo; exige dev server activo).
- `/frontend-design`: usar siempre para diseñar interfaces de usuario.
- `/add-game` (propia, `.claude/skills/add-game/`: `SKILL.md`, `template.md`, `checklist.md`): genera la spec para añadir un juego real (motor TS, fila en `games`, leaderboard en `scores`) desde `docs/references/started-games/` o nuevo, siguiendo SPEC 05 y 06; luego se implementa con `/spec-impl`. Admite `cat` ARCADE/PUZZLE/SHOOTER/VERSUS/RACING/FIGHTING/PLATFORMER/MAZE/RHYTHM/SPORTS/STRATEGY; el `color` no se elige: se deriva de la categoría con `CATEGORY_COLOR` (SPEC 15: ARCADE green, PUZZLE cyan, SHOOTER magenta, VERSUS yellow, RACING orange, PLATFORMER violet, FIGHTING red, MAZE blue, SPORTS lime, RHYTHM pink, STRATEGY silver), sin paso de ampliación de CHECK/`lib/games.ts`/CSS (BD, tipos y CSS ya admiten las 11). Con `disable-model-invocation` (no se invoca ni se precarga; `game-jam` lee sus archivos con Read); su "Modo game-jam" (no interactivo) lo aplica `game-jam` o se activa con `args` que empiezan por `game-jam:`.

## Tooling de Claude

- `/telegram-send <mensaje>` (propia, `.claude/skills/telegram-send/`: `SKILL.md`, `send.mjs`; invocable, uso solo explícito o por agentes): envía texto a Telegram (POST `sendMessage` de la Bot API). Lee `TELEGRAM_BOT_TOKEN` y `TELEGRAM_CHAT_ID` del bloque `env` de `.claude/settings.local.json` (ignorado por git; nunca en `settings.json`); requiere reiniciar Claude Code tras cambiarlas. En rutinas cloud (`/schedule`) ese archivo no existe: definirlas como variables del entorno cloud (claude.ai/code → Environments) y permitir red a `api.telegram.org`. Los subagentes `security-auditor`, `lighthouse-auditor`, `game-jam`, `game-planner` y `game-expander` avisan por Telegram al terminar con el skill precargado (`skills: [telegram-send]`, necesitan `Bash`); si falla, lo indican sin reintentar.

- Hook `PostToolUse` (solo el del plugin `angular`, `format-lint.mjs`; el proyecto no tiene hooks propios): tras Write/Edit/MultiEdit ejecuta Prettier y ESLint `--fix` (`.js`/`.ts`, con el `eslint.config.js` de la raíz: angular-eslint + jsdoc); ignora `docs/references/`, `.claude/`, `.agents/`, `node_modules/`. Las plantillas `.html` no se lintan al editar: `npm run lint` (`ng lint`, parte de `verify`). Si falla, corregir antes de seguir.
- MCP (`.mcp.json`): Supabase (docs, auth; los datos ya no están ahí) y Neon (datos dev: rama `develop` `br-shy-butterfly-bh290qvr`, **siempre con `branch_id` explícito**; la predeterminada `production` no se toca). Playwright MCP para validar UI; screenshots en `.playwright-screenshots/` (gitignored).
- Subagente `game-planner` (`.claude/agents/game-planner.md`, `memory: project`): decide qué juego encaja; usar antes de `/add-game`. Memoria en `.claude/agent-memory/game-planner/` (`MEMORY.md`, `suggestions.md`); vuelca sugerencias en `docs/references/game-suggestions-todo.md` (excepción: única escritura del agente en `docs/references/`).
- Subagente `game-expander` (`.claude/agents/game-expander.md`): propone 2-3 ideas de expansión (modos, niveles, mecánicas, power-ups, progresión, audiovisual) por cada juego **ya implementado** solicitado (ids por parámetro; sin ids, todos); nunca propone juegos nuevos ni ideas para juegos no implementados (válido = `implemented-games.md` ∩ `GAME_REGISTRY` ∩ `lib/<id>/`). Solo lectura salvo `docs/references/game-expansions-todo.md` (to-do persistente, excepción: única escritura del agente en `docs/references/`); sugiere `/spec` para implementar una idea.
- Subagente `game-jam` (`.claude/agents/game-jam.md`): dado un tema, diseña un juego original y escribe ≥2 specs (motor, plataforma, extra opcional) en `docs/specs/game-jam/<game-id>/`, formato SPEC 07-09. Lee con Read `.claude/skills/add-game/` (`disable-model-invocation`, sin `skills:`) y genera con él el spec core en modo game-jam. Solo escribe specs; se implementan después con `/spec-impl`.
- Subagente `skin-designer` (`.claude/agents/skin-designer.md`): aplica ≥3 skins (`classic` default, `retro`, `neon`, legibles en modo oscuro) solo al juego que se le indique, siguiendo el patrón de Tetris (`lib/<juego>/skins.ts`, opción `skin` `live` en el registro, `setSkin` en el motor). Un juego por invocación; verifica con Playwright. Estado por juego en `docs/references/games-with-themes.md` (excepción: única escritura del agente en `docs/references/`).
- Subagente `mobile-porter` (`.claude/agents/mobile-porter.md`): porta/revisa un solo juego para móvil siguiendo SPEC 12 (`touchControls` del registro, CSS móvil acotado a `pointer: coarse`/≤520px, sin tocar `touch-controls.tsx`/`game-player.tsx`); verifica con Playwright táctil 390×844 + escritorio. Estado por juego en `docs/references/games-mobile-status.md` (excepción: única escritura del agente en `docs/references/`).
- Subagente `game-performance-booster` (`.claude/agents/game-performance-booster.md`): revisa/corrige el performance de un solo juego (id por parámetro) siguiendo la SPEC 14: `shadowBlur` por objeto y fondos estáticos redibujados → capa estática y sprites con glow cacheados (`lib/canvas-cache.ts`), invalidados en `setSkin`/`destroy`; objetivo ≥58 FPS con CPU ×6 medido con `npm run perf`; visual idéntico. Un juego por invocación; verifica con Playwright. Estado por juego en `docs/references/game-performance.md` (excepción: única escritura del agente en `docs/references/`).
- Subagente `lighthouse-auditor` (`.claude/agents/lighthouse-auditor.md`): audita con Lighthouse (a11y, SEO, buenas prácticas) y traza de rendimiento (LCP, CLS, TTFB) vía Chrome DevTools MCP las pantallas de la app (`:4200`), en mobile y desktop. **Solo lectura**: propone correcciones sin aplicarlas y sugiere `/spec`; la deuda a11y de la SPEC 25 consta como aceptada. Requiere el dev server activo (si no, "no verificado"; no lo arranca). Estado en `docs/references/lighthouse/lighthouse-audit.md` (excepción: única escritura del agente en `docs/references/`); informes completos en `.lighthouse-reports/` (gitignored). El FPS de los juegos sigue siendo de `game-performance-booster`; headers y CSP, de `security-auditor`.
- Subagente `security-auditor` (`.claude/agents/security-auditor.md`): audita seguridad de BD (RLS, policies, `SECURITY DEFINER`, `get_advisors`, logs de Auth) y app (secretos fuera del bundle, headers, `proxy.ts`, validación de contraseña) contra SPEC 16/17 y `docs/references/security/security-checklist.md`. **Solo lectura** (sin `apply_migration`; `execute_sql` solo `SELECT` o `begin…rollback`): propone SQL/código sin aplicarlo y sugiere `/spec`. Estado en `docs/references/security/security-audit.md` (excepción: única escritura del agente en `docs/references/`). Úsalo tras cada migración o spec que toque auth/datos. Regla de uso en `.claude/rules/security-auditor.md` (carga por `paths:`; una auditoría al final de la rama solo si tocó esos archivos).
- Context7 (`ctx7`): al generar código que use una librería/framework/SDK/API externa (Angular, Supabase, Tailwind, Resend, Playwright…), consultar antes la doc actual con `npx ctx7@latest library <nombre> "<consulta>"` y luego `npx ctx7@latest docs <libraryId> "<consulta>"`. Solo cuando haga falta (API dependiente de versión/librería); no para lógica propia ni conceptos generales.
- Plugin Angular (instalado; única app del repo): al crear/modificar/depurar código Angular, usar sus skills y agentes en vez de improvisar.
  - Implementar: agente `angular:angular-dev` (implementa, refactoriza, depura, ejecuta specs; verifica con build/lint/tests). Con `/spec-impl` de una spec Angular, delegar en él.
  - Decidir: agente `angular:angular-architect` (solo lectura; estructura, estado, renderizado, backend, upgrades, ADR). Usarlo antes de implementar si hay una decisión de arquitectura abierta.
  - Skills: `angular-skills:angular-developer` (sintaxis/APIs: signals, resource, forms, routing, SSR, testing, CLI), `angular:angular-solid` (diseño previo antes de escribir componentes/servicios), `angular:angular-quality-a11y` (siempre antes de plantillas/UI), `angular:angular-security` (sesión, tokens, XSS), `angular:angular-i18n` (solo si el proyecto usa Transloco), `angular:angular-workspace` (workspace/librerías), `angular:angular-rendering-performance` (SSR/SSG/bundle, SPEC 24 SSR híbrido), `angular:angular-reactivity-state` (estado), `angular:angular-backend-integration` (HTTP/auth/BFF), `angular:angular-architecture` y `angular:angular-modernization-governance` (estructura y upgrades).
  - Convenciones Angular (tests, a11y, docs, i18n, verify): bloque `## Convenciones Angular` de este archivo, creado con `angular:angular-project-guidelines`; para cambiar la política, volver a ejecutar esa skill (actualiza el bloque, no lo duplica).
  - Context7 sigue aplicando para APIs dependientes de versión.
- Mantener README.md sincronizado cuando cambie este archivo.
