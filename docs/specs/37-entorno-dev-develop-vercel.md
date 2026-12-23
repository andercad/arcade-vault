# SPEC-037 — Entorno dev en Vercel y flujo de ramas con `develop`

> **Estado:** ✅ Implementado
>
> **Depende de:** 22, 23, 28, 29
>
> **Fecha:** 2026-12-23
>
> **Objetivo:** Publicar la rama `develop` en `https://arcade-vault-dev.vercel.app` contra Neon `develop`, accesible solo para el dueño del proyecto, y trabajar con `feature/*` → `develop` → `master`.

## Por qué

- Hoy solo existen local y producción: `vercel.json` solo construye `master`.
- Probar en el móvil por LAN (`ng serve --host 0.0.0.0`) no es fiable:
  - Sin HTTPS no hay service worker ni PWA.
  - `SITE_URL` (CSRF por `Origin`) y los `trusted_origins` de Neon Auth no casan con una IP.
  - El login OAuth no vuelve a la app.
- Probar en producción mezclaría pruebas con datos reales.

## Alcance

- **Dentro:**
  - Rama `develop` creada desde `master`, publicada como Preview del proyecto de Vercel actual.
  - Dominio fijo `arcade-vault-dev.vercel.app` asignado a la rama `develop`.
  - `vercel.json`:
    - `ignoreCommand` construye `master` y `develop`; el resto de ramas no se construye.
    - `X-Robots-Tag: noindex, nofollow` solo en el host dev.
  - Variables de entorno Preview acotadas a la rama `develop`, contra Neon `develop` (datos y Neon Auth).
  - Vercel Authentication (Standard Protection) en el dominio dev: solo entra quien inicie sesión con la cuenta de Vercel del proyecto.
  - Neon Auth `develop`: `https://arcade-vault-dev.vercel.app` en `trusted_origins`.
  - Runbook `docs/references/deploy/dev-runbook.md`, que incluye la prueba local en el móvil:
    - Android por USB con `adb reverse tcp:4200 tcp:4200`.
    - iOS o sin cable con túnel `cloudflared`.
  - Flujo de ramas "gitflow ligero" documentado en `CLAUDE.md`, `README.md` y `.claude/rules/spec-plan-format.md`.
  - Rama por defecto de GitHub = `develop`.
  - Etiquetas `og:url`, `og:image` y `twitter:image` según el entorno: se derivan de `SITE_URL` en el servidor (`SiteMetaService`). `src/index.html` no lleva esas tres etiquetas: sin `SITE_URL` (rutas `Client`, `ng serve`) no se emiten.
- **Fuera:**
  - Ramas `release/*`.
  - Proyecto de Vercel nuevo.
  - Previews por cada rama `feature/*` o PR.
  - Cambios de código en `src/` salvo `SiteMetaService` y su cableado (paso 5).
  - Lighthouse contra dev: el agente `lighthouse-auditor` no cambia.
  - Automatizar `perf`, Lighthouse o `security-auditor` contra dev (necesita _Protection Bypass_, que el plan gratuito no tiene).
  - Dominio propio.

## Modelo de datos

- Esta spec no introduce estructuras de datos ni migraciones.
- Reutiliza Neon `develop` (rama `br-shy-butterfly-bh290qvr`) tal como está.

### Flujo de ramas

| Rama                | Sale de   | PR a      | Despliega                                          |
| ------------------- | --------- | --------- | -------------------------------------------------- |
| `feature/<NN-slug>` | `develop` | `develop` | no                                                 |
| `develop`           | `master`  | `master`  | `https://arcade-vault-dev.vercel.app` (Preview)    |
| `hotfix/<slug>`     | `master`  | `master`  | no; tras el merge, `master` se mergea en `develop` |
| `master`            | –         | –         | producción                                         |

- Migraciones: se aplican a Neon `develop` al implementar; a `production` a mano con `prod-runbook.md` al pasar a `master`.

### Variables Preview (scope rama `develop`)

| Variable             | Valor                                                            |
| -------------------- | ---------------------------------------------------------------- |
| `DATABASE_URL`       | cadena _pooled_ de `arcade_app` en Neon `develop`; **Sensitive** |
| `NEON_AUTH_BASE_URL` | Base URL de Neon Auth de `develop`                               |
| `NEON_API_KEY`       | key de plataforma de ámbito mínimo; **Sensitive**                |
| `NEON_PROJECT_ID`    | id del proyecto                                                  |
| `NEON_BRANCH_ID`     | `br-shy-butterfly-bh290qvr`                                      |
| `SITE_URL`           | `https://arcade-vault-dev.vercel.app`                            |
| `NG_ALLOWED_HOSTS`   | `arcade-vault-dev.vercel.app`                                    |
| `RESEND_API_KEY`     | la de local; **Sensitive**                                       |
| `CONTACT_TO_EMAIL`   | la de local                                                      |
| `CONTACT_FROM_EMAIL` | la de local                                                      |

## Diseño de clases, accesibilidad y tests

- No aplica: la spec no crea ni modifica código Angular.

## Plan de implementación

1. **Configurar Vercel y Neon Auth para `develop` (manual del usuario).**
   - **Acciones:**
     - Vercel → Settings → Domains: añadir `arcade-vault-dev.vercel.app` asignado a la rama `develop`.
     - Vercel → Environment Variables: crear las variables Preview de la tabla, acotadas a la rama `develop`.
     - Vercel → Deployment Protection: Vercel Authentication activa en _Standard Protection_.
     - Neon (rama `develop`) → Auth: añadir `https://arcade-vault-dev.vercel.app` a `trusted_origins`.
   - **Verificaciones:**
     - Neon MCP (`develop`, solo lectura): `list_auth_trusted_domains` incluye `https://arcade-vault-dev.vercel.app`.
     - En el panel de Vercel, las variables Preview muestran el scope `develop` y ninguna variable de Production cambió.

2. **Rama `develop` y `vercel.json`.**
   - **Acciones:**
     - Crear `develop` desde `master` y publicarla.
     - En `vercel.json`, `ignoreCommand` construye si `VERCEL_GIT_COMMIT_REF` es `master` o `develop`.
     - En `vercel.json`, añadir `X-Robots-Tag: noindex, nofollow` con `has: [{ "type": "host", "value": "arcade-vault-dev.vercel.app" }]`.
   - **Verificaciones:**
     - `npm run build` sin errores.
     - Push a `develop`: Vercel construye y asigna `arcade-vault-dev.vercel.app`.
     - Push a una rama `feature/*`: Vercel marca el despliegue como _Ignored_.
     - `curl -s -o /dev/null -w "%{http_code}" https://arcade-vault-dev.vercel.app/` sin sesión de Vercel devuelve 401.
     - `curl -sI https://arcade-vault-dev.vercel.app/` incluye `x-robots-tag: noindex, nofollow`.
     - `curl -sI https://arcade-vault-prod.vercel.app/` devuelve 200 **sin** `x-robots-tag`.

3. **Runbook de dev.**
   - **Acciones:**
     - Crear `docs/references/deploy/dev-runbook.md` con:
       - el flujo de ramas
       - las variables Preview
       - `trusted_origins`
       - Deployment Protection (login de Vercel en el móvil)
       - comprobaciones con `curl`
     - Añadir al runbook la prueba local en el móvil:
       - Android: depuración USB, `adb reverse tcp:4200 tcp:4200`, `http://localhost:4200` en el móvil, `chrome://inspect`.
       - Túnel: `cloudflared tunnel --url http://localhost:4200`, con `SITE_URL` = URL del túnel, el host en `NG_ALLOWED_HOSTS`/`allowedHosts` y la URL en `trusted_origins` de `develop` (quitarla al terminar).
     - Recordar en el runbook que OAuth no cambia: el callback de Google y GitHub es el de Neon Auth.
   - **Verificaciones:**
     - Móvil Android con `adb reverse`: `http://localhost:4200` carga, inicia sesión y guarda una puntuación.
     - Móvil con sesión de Vercel en `https://arcade-vault-dev.vercel.app`:
       - login por email y por Google
       - guardar puntuación, que aparece en Neon `develop`
       - instalar la PWA
       - pantalla completa
       - contacto

4. **Flujo de ramas en la documentación y en GitHub.**
   - **Acciones:**
     - `CLAUDE.md` y `README.md`: sección Producción con el entorno dev y el flujo `feature/*` → `develop` → `master`; hotfix desde `master`.
     - `.claude/rules/spec-plan-format.md`: `/spec-impl` crea `feature/<NN-slug>` desde `develop` actualizada.
     - GitHub → Settings → Default branch = `develop` (manual del usuario).
   - **Verificaciones:**
     - `gh repo view --json defaultBranchRef` devuelve `develop`.
     - `CLAUDE.md` y `README.md` mencionan `arcade-vault-dev.vercel.app` y `dev-runbook.md`.

5. **Etiquetas `og:` por entorno.**
   - **Acciones:**
     - Crear `SiteMetaService` en `src/app/shared/services/` con su `.spec.ts`: lee el token opcional `SITE_URL` y fija con `Meta` `og:url` (`<SITE_URL>/`), `og:image` y `twitter:image` (`<SITE_URL>/og-image.png`). Sin token (navegador) no hace nada.
     - Crear el token `SITE_URL` y proveerlo solo en `src/app/app.config.server.ts` desde `process.env['SITE_URL']`, sin `/` final y sin valor si falta.
     - Llamarlo desde un `provideAppInitializer` en `src/app/app.config.ts` y exportarlo en el barril de `@shared/services`.
     - Quitar de `src/index.html` `og:url`, `og:image` y `twitter:image`.
   - **Verificaciones:**
     - `ng test --watch=false` y `ng lint` sin errores.
     - Build servido con `SITE_URL=http://localhost:4300`: `curl -s http://localhost:4300/ | grep -E "og:(url|image)"` muestra ese origen; `/about` (prerenderizada) también.
     - Push a `develop`: el HTML de `/` en dev lleva `arcade-vault-dev.vercel.app` y el de producción, `arcade-vault-prod.vercel.app`.

## Criterios de aceptación

- [x] Un push a `develop` publica en `https://arcade-vault-dev.vercel.app` con datos de Neon `develop`.
- [x] Un push a `feature/*` no construye en Vercel.
- [x] Sin sesión de Vercel, el dominio dev responde 401; con la cuenta del dueño (PC y móvil) carga la app.
- [x] El host dev envía `x-robots-tag: noindex, nofollow`; producción no.
- [x] En dev funcionan desde el móvil: login por email y OAuth, guardar puntuación, PWA y pantalla completa.
- [x] Producción sigue desplegando desde `master` sin cambios en sus variables.
- [x] `dev-runbook.md` documenta la prueba local con `adb reverse` y con túnel.
- [x] La rama por defecto de GitHub es `develop`.
- [x] `og:url`, `og:image` y `twitter:image` usan el host del entorno (dev y producción).
- [x] `ng build && ng test --watch=false && ng lint` pasa.

## Decisiones

- **Sí:** el mismo proyecto de Vercel, con dominio de rama. Una sola configuración y sin duplicar las variables de producción.
- **No:** un proyecto de Vercel nuevo para dev. Duplica ajustes y `vercel.json` sin ganar nada.
- **Sí:** Vercel Authentication. Solo entra el dueño, también desde el móvil tras iniciar sesión en Vercel; viene en el plan gratuito.
- **No:** contraseña de despliegue. Es de pago (Pro).
- **No:** dev público. El usuario quiere que no entre nadie más.
- **Sí:** `noindex` en el host dev aunque haya protección. Defensa si algún día se desactiva la protección.
- **Sí:** gitflow ligero (`feature`, `develop`, `master`, `hotfix`). Proyecto de una persona.
- **No:** `release/*`. El PR `develop` → `master` cumple esa función.
- **No:** previews por rama `feature/*`. Cada URL distinta exigiría su `SITE_URL` y su `trusted_origin`.
- **Sí:** Resend con la configuración de local. El contacto se prueba en dev; con la protección no hay riesgo de abuso externo.
- **Sí:** `develop` como rama por defecto de GitHub. Evita mergear `feature/*` directo a `master`.
- Producción sigue manual y de solo lectura para Claude (`.mcp.json`).

## Riesgos

| Riesgo                                                                                          | Mitigación                                                                           |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Una variable Preview sin scope `develop` llega a otras previews, o una variable de prod se pisa | Crearlas solo con scope `develop` y revisar `DATABASE_URL` antes del primer deploy.  |
| `SITE_URL`, el dominio y `trusted_origins` no coinciden: CSRF 403 o `INVALID_ORIGIN`            | Los tres con el mismo valor exacto, sin `/` final; comprobación en el paso 2.        |
| La PWA instalada en iOS no comparte la cookie de Vercel y pide login otra vez                   | Iniciar sesión de Vercel dentro de la PWA o probar en el navegador.                  |
| Sin bypass, `perf`, Lighthouse y `security-auditor` no pueden ir contra dev                     | Siguen contra local (`:4200`) o el build servido; dev es solo para pruebas manuales. |
| Se olvida mergear `master` en `develop` tras un hotfix                                          | Paso obligatorio en el runbook y en `CLAUDE.md`.                                     |
| La URL del túnel queda en `trusted_origins` de `develop`                                        | El runbook pide quitarla al terminar.                                                |

## Lo que no entra en esta spec

- Previews por rama `feature/*` o PR.
- Ramas `release/*`.
- Dominio propio.
- Automatizar `perf`, Lighthouse o auditorías contra dev.
- Cambios de código en `src/` salvo el paso 5.
- Cambiar el agente `lighthouse-auditor` (decisión pendiente sobre cómo auditar dev protegido).
