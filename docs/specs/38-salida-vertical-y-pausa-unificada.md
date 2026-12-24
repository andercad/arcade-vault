# SPEC 38 — Salida a vertical y pausa unificada

> **Estado:** ✅ Implementado
>
> **Depende de:** SPEC 33 (controles por gestos), SPEC 34 (modo inmersivo y pantalla completa)
>
> **Fecha:** 2026-12-23
>
> **Objetivo:** Devolver el móvil a vertical al salir de un juego y unificar la pausa de escritorio con la de móvil (HUD solo con PAUSA/REANUDAR, el resto en el menú de pausa).

---

## Por qué

- En la PWA instalada, al salir de un juego horizontal (Asteroids, Snake, Frogger) la pantalla no vuelve a vertical.
  - `FullscreenService.exit()` bloquea `portrait` y enseguida llama a `unlock()`, que devuelve la orientación al sensor.
  - `keepOn` re-bloquea la orientación del juego en cada `pointerup`: el toque en SALIR lanza `lock(landscape)` justo antes de navegar.
  - `exit()` corre en `onDestroy`, cuando `.av-player` ya ha salido del DOM y el navegador ha soltado el bloqueo.
- Escritorio y móvil tienen criterios distintos en la pausa:
  - Escritorio: HUD con PAUSA, FIN, CONTROLES, SALIR, skin y PANTALLA COMPLETA.
  - Móvil: HUD solo con PAUSA; el resto en el menú de pausa.

## Alcance

**Dentro:**

- `FullscreenService.exit()`:
  - PWA instalada (`standalone`): `lock('portrait')` y **no** `unlock()`; la app queda en vertical hasta que otro juego bloquee la suya.
  - Pestaña con pantalla completa: `lock('portrait')` aún a pantalla completa → `exitFullscreen()` → `unlock()` (mejor esfuerzo).
  - Sin pantalla completa ni `standalone`: solo `unlock()`.
- `FullscreenService.keepOn` en `standalone`: no re-bloquea en cada `pointerup` si el bloqueo ya se concedió (flag interno); reintenta solo si falló o falta pantalla completa.
- `game-player`: llamar a `exit()` en `NavigationStart` del `Router`, antes de quitar el DOM. Cubre SALIR, VOLVER AL VAULT, SALÓN DE LA FAMA, INICIAR SESIÓN y atrás del sistema. `onDestroy` se mantiene como respaldo.
- Escritorio:
  - Quitar el botón PANTALLA COMPLETA y `toggleFullscreen`: en escritorio no se entra a pantalla completa.
  - HUD con stats y un único botón PAUSA/REANUDAR.
  - Overlay de pausa con el mismo menú que táctil: REANUDAR, skin (`live`), CONTROLES, FIN y SALIR, misma rejilla, foco en REANUDAR.
  - Se mantiene la pista "PULSA REANUDAR, P O ESC PARA CONTINUAR" (solo sin `coarse`).
- Eliminar `menuActionsTpl` y las ramas `@if (!coarsePointer.coarse())` duplicadas: un único menú de pausa.
- `.spec.ts` de cada pieza modificada.
- Docs: `CLAUDE.md`, `README.md` y `.claude/agents/mobile-porter.md` si menciona el botón de escritorio.

**Fuera:**

- HUD de una línea o modo inmersivo en escritorio.
- `orientation` en `manifest.webmanifest`.
- Cambios en motores, `touch-surface` o `controls-help`.
- iPhone (sin Fullscreen API para elementos).
- Cola de puntuaciones offline (SPEC 32).

## Modelo de datos

Sin cambios: sin BD, sin persistencia nueva y sin tipos nuevos.

## Diseño de clases

| Pieza                             | Responsabilidad                                                                                                                             | Dependencias                                          |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `FullscreenService` (modificado)  | `exit()` según `standalone`/pestaña; `keepOn` sin re-bloqueo tras un bloqueo concedido en `standalone`                                      | `DOCUMENT`, `PLATFORM_ID`                             |
| `game-player` (modificado)        | HUD solo con PAUSA/REANUDAR; menú de pausa único; `exit()` en `NavigationStart`; sin botón ni lógica de pantalla completa en escritorio     | `Router`, `FullscreenService`, `CoarsePointerService` |
| `game-player.css` / `globals.css` | rejilla del menú de pausa válida también en escritorio (comprobar que `.pause-menu` y los estilos del HUD no dependan de `pointer: coarse`) | –                                                     |

Extensión: otra plataforma = media query nueva; el servicio no conoce el reproductor.

## Comportamiento (UX)

- **Salir del juego (táctil):**
  - PWA: la app queda en vertical y no gira hasta entrar a otro juego.
  - Pestaña: se pide vertical antes de salir de pantalla completa; si el giro automático está activo y el móvil está en horizontal, el navegador puede volver a horizontal (límite del navegador).
  - Tocar SALIR no relanza el bloqueo horizontal del juego.
- **Pausa (escritorio y táctil):**
  - HUD: stats y un único botón PAUSA/REANUDAR.
  - Overlay: título EN PAUSA, pista de teclado (solo escritorio), REANUDAR, skin, CONTROLES, FIN y SALIR en la misma rejilla.
  - `P` y `Esc` siguen pausando y reanudando.
  - CONTROLES desde la pausa abre el diálogo y, al cerrarlo, sigue en pausa.

## Plan de implementación

1. **Salida a vertical en `FullscreenService`.**
   - **Acciones:**
     - En `src/app/play/services/fullscreen.ts`, `exit()`: `standalone` → `lock('portrait')` sin `unlock()`; pestaña → `lock('portrait')`, `exitFullscreen()`, `unlock()`.
     - `keepOn`: en `standalone`, flag que evita re-bloquear en cada `pointerup` tras un bloqueo concedido.
     - Actualizar `fullscreen.spec.ts`.
   - **Verificaciones:**
     - `ng test --watch=false` verde con los casos del plan de tests.
     - `npx tsc --noEmit -p tsconfig.app.json` sin errores.

2. **Salida antes de navegar.**
   - **Acciones:**
     - En `game-player`, suscribirse a `Router.events` (`NavigationStart`, con `takeUntilDestroyed`) y llamar a `fullscreen.exit()`.
     - Mantener `exit()` en `onDestroy` como respaldo.
     - Actualizar `game-player.spec.ts`.
   - **Verificaciones:**
     - `ng test --watch=false` verde (caso `NavigationStart` → `exit`).
     - PWA instalada en Android, `/juegos/asteroids/jugar` → SALIR: la app queda en vertical aunque el móvil siga en horizontal.

3. **Pausa unificada en escritorio.**
   - **Acciones:**
     - En `game-player.html`: HUD con stats y PAUSA/REANUDAR en ambos modos; menú de pausa sin `@if (coarse)`; pista de teclado con `@if (!coarse)`.
     - Quitar el botón PANTALLA COMPLETA, `toggleFullscreen`, `menuActionsTpl` y las opciones `live` del HUD.
     - Ajustar `game-player.css`/`src/globals.css` si la rejilla dependía de `pointer: coarse`.
     - Actualizar `game-player.spec.ts`.
   - **Verificaciones:**
     - `ng test --watch=false` verde.
     - Playwright escritorio 1280×800 en los 5 juegos: HUD solo con PAUSA; la pausa muestra REANUDAR, skin, CONTROLES, FIN y SALIR, y todos funcionan; `P`/`Esc` pausan y reanudan.
     - Playwright táctil 390×844: sin cambios respecto a la SPEC 34.

4. **Docs.**
   - **Acciones:**
     - Actualizar `CLAUDE.md` (ruta `/juegos/:id/jugar`, specs vigentes con la 38) y sincronizar `README.md`.
     - Actualizar `.claude/agents/mobile-porter.md` si menciona el botón de pantalla completa de escritorio.
   - **Verificaciones:**
     - `grep -n "SPEC 38" CLAUDE.md README.md` devuelve las nuevas referencias.

5. **Verificación final.**
   - **Acciones:**
     - Ejecutar `verify`.
     - Pasar Playwright escritorio y táctil (vertical y horizontal) por los 5 juegos.
   - **Verificaciones:**
     - `ng build && ng test --watch=false && ng lint` OK, cobertura ≥80 %.
     - Estado → ✅ Implementado.

## Criterios de aceptación

- [x] PWA instalada: al salir de Asteroids, Snake o Frogger por SALIR, VOLVER AL VAULT, SALÓN DE LA FAMA o atrás, la app queda en vertical y no gira hasta entrar a otro juego.
- [x] Pestaña Android: al salir se pide vertical antes de soltar la pantalla completa (mejor esfuerzo).
- [x] Tocar SALIR no relanza el bloqueo horizontal del juego.
- [x] Escritorio: sin botón PANTALLA COMPLETA; el HUD solo tiene stats y PAUSA/REANUDAR.
- [x] Escritorio y táctil: overlay de pausa con REANUDAR, skin, CONTROLES, FIN y SALIR, misma rejilla.
- [x] Escritorio: la pista "P O ESC" se ve; `P` y `Esc` siguen funcionando.
- [x] CONTROLES desde la pausa no reanuda al cerrarse (escritorio y táctil).
- [x] `ng build && ng test --watch=false && ng lint` OK.

### Accesibilidad (WCAG 2.2 AA)

- [x] Al pausar, el foco va a REANUDAR también en escritorio.
- [x] Orden de Tab: REANUDAR, skin, CONTROLES, FIN, SALIR.
- [x] Controles nativos con nombre visible y objetivo ≥24×24 px.
- [x] Contraste ≥4.5:1 en textos nuevos (sin `--ink-faint`).
- [x] El teclado no queda atrapado en el overlay (`Esc` reanuda).

## Plan de tests

| Pieza                 | Casos                                                                                                                                                                                                                                                           | Límites                                                                                                                             |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `fullscreen.spec.ts`  | `standalone`: `exit` → `lock('portrait')` sin `unlock`; pestaña con `fullscreenElement`: `lock('portrait')` antes de `exitFullscreen` y luego `unlock`; `keepOn` en `standalone` con bloqueo concedido no vuelve a llamar `lock` en `pointerup`                 | sin pantalla completa ni `standalone` → solo `unlock`; `lock` que rechaza en `standalone` → `keepOn` reintenta; sin `lock` no lanza |
| `game-player.spec.ts` | escritorio: sin botón de pantalla completa ni `select` en el HUD y un único botón PAUSA/REANUDAR; pausa en escritorio con menú completo y pista; táctil sin pista; `NavigationStart` → `exit`; destruir → `exit`; CONTROLES desde la pausa no reanuda al cerrar | `exit` idempotente (`NavigationStart` y `onDestroy`); foco en REANUDAR al pausar en ambos modos                                     |

## Decisiones

| Decisión                                        | Motivo                                                                                | Descartado                                                                  |
| ----------------------------------------------- | ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `portrait` queda bloqueado en la PWA tras salir | `unlock()` devuelve el sensor y el móvil se queda en horizontal; elección del usuario | liberar con `unlock()`                                                      |
| `exit()` en `NavigationStart`                   | corre antes de quitar el DOM; cubre todos los enlaces y el atrás del sistema          | `canDeactivate`; manejadores por enlace                                     |
| Flag en `keepOn` para no re-bloquear            | el toque en SALIR no debe volver a bloquear horizontal                                | quitar el reintento (se perdería la recuperación tras el gesto del sistema) |
| Sin pantalla completa en escritorio             | elección del usuario; revierte esa parte de la SPEC 34                                | botón en el HUD; botón en el menú de pausa                                  |
| Menú de pausa único para escritorio y táctil    | unificar criterios actuando como en móvil                                             | HUD de una línea en escritorio                                              |
| Sin `orientation` en el manifest                | exigiría reinstalar la PWA y forzaría vertical también al abrir un juego en tablet    | `orientation: portrait` en el manifest                                      |

## Riesgos

| Riesgo                                                                  | Mitigación                                                       |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Pestaña con giro automático y móvil en horizontal vuelve a horizontal   | aceptado: límite del navegador; documentado en Comportamiento    |
| `NavigationStart` de una navegación cancelada saca de pantalla completa | aceptado; `keepOn` reentra con el siguiente toque                |
| PWA en tablet queda en vertical tras salir de un juego                  | aceptado por elección; el siguiente juego bloquea su orientación |
| Foco en REANUDAR en escritorio: Espacio/Intro reanuda                   | deseado; es el comportamiento del menú táctil                    |
