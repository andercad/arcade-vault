# SPEC 34 — Modo inmersivo y pantalla completa en el reproductor

> **Estado:** 🟢 Aprobado
>
> **Depende de:** SPEC 24 (reproductor Angular), SPEC 31 (PWA: `offline-banner`, `update-notice`), SPEC 33 (controles por gestos)
>
> **Fecha:** 2026-12-15
>
> **Objetivo:** Agrandar la pantalla de juego con un modo inmersivo automático en táctil y un botón de pantalla completa con bloqueo de orientación según el juego.

---

## Por qué

- Tras la SPEC 33 el canvas en móvil sigue limitado por el nav, el HUD de varias líneas y el marco CRT.
- Sin pantalla completa, la barra del navegador resta alto y el móvil gira libremente aunque el juego sea horizontal.

## Alcance

**Dentro:**

- Modo inmersivo automático con `pointer: coarse` en `/juegos/:id/jugar`:
  - ocultar el nav (`app-nav`) y el pie (`.av-footer`), en vertical y en horizontal;
  - HUD en una sola línea: stats + PAUSA + PANTALLA COMPLETA;
  - FIN, CONTROLES, SALIR y las opciones `live` (skin) pasan al overlay de pausa, con botón REANUDAR;
  - marco CRT mínimo (padding y radio reducidos, sin anillos exteriores);
  - recalcular `--game-h` sin nav, pie ni HUD de varias líneas.
- `FullscreenService` (`src/app/play/services/fullscreen.ts`): soporte, estado activo, entrar con bloqueo de orientación y salir.
- Botón PANTALLA COMPLETA / SALIR DE PANTALLA COMPLETA en el HUD, en táctil y escritorio, solo si hay soporte (oculto en iPhone).
- Pantalla completa sobre `.av-player` (HUD, CRT, diálogo de controles y modal de fin quedan dentro).
- Bloqueo de orientación al entrar: `landscape` si `width > height` del juego, si no `portrait`; un fallo se ignora.
- Salida automática de pantalla completa al destruir el reproductor (salir de la ruta).
- En escritorio a pantalla completa: HUD sin cambios y canvas al alto restante (`:fullscreen`).
- `.spec.ts` de cada pieza nueva o modificada.
- Docs: `CLAUDE.md`, `README.md` y `.claude/agents/mobile-porter.md`.

**Fuera:**

- Layout inmersivo (HUD de una línea, menú en pausa) en escritorio, ni siquiera a pantalla completa.
- Recordar la preferencia de pantalla completa (la API exige gesto del usuario en cada entrada).
- Salir de pantalla completa al terminar la partida o al pausar.
- HUD en columna lateral en horizontal.
- Ocultar el `offline-banner` (sigue visible; `update-notice` ya está oculto en el reproductor).
- Pantalla completa en iPhone (sin Fullscreen API para elementos) o "Añadir a inicio" como alternativa.
- Cambios en los motores, en `touch-surface` o en `controls-help`.
- Vibración háptica y sensibilidad de gestos configurable (siguen fuera, como en la SPEC 33).

## Modelo de datos

Sin cambios en BD ni en el registro. Sin persistencia nueva.

Tipo local en `src/app/play/services/fullscreen.ts` (el `lib.dom` de TypeScript no incluye `ScreenOrientation.lock`):

```ts
/** Orientación que se bloquea al entrar a pantalla completa. */
export type LockOrientation = 'landscape' | 'portrait';
```

## Diseño de clases

| Pieza                                               | Responsabilidad                                                                                                                                                                                                                                             | Dependencias                                |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| `play/services/fullscreen.ts` (`FullscreenService`) | signals `supported` (`document.fullscreenEnabled`; `false` en SSR) y `active` (`fullscreenchange`); `enter(el, orientation)` = `requestFullscreen` + `screen.orientation.lock` con errores ignorados; `exit()` solo si hay `fullscreenElement` (+ `unlock`) | `PLATFORM_ID`, `DOCUMENT`                   |
| `game-player` (modificado)                          | botón de pantalla completa (si `supported`); orientación desde `width`/`height`; `exit()` en `DestroyRef.onDestroy`; en `coarse` mueve FIN, CONTROLES, SALIR y opciones `live` al overlay de pausa y añade REANUDAR                                         | `FullscreenService`, `CoarsePointerService` |
| `src/globals.css` (modificado)                      | inmersivo en `(pointer: coarse)`: oculta nav/pie con `body:has(.av-player)`, HUD de una línea, CRT mínimo, `--game-h` nuevo; `.av-player:fullscreen` recalcula `--game-h`                                                                                   | —                                           |

Extensión: otra plataforma o modo = media query nueva en el CSS; el servicio no sabe nada del reproductor.

## Comportamiento (UX)

- **Táctil (vertical y horizontal):**
  - Sin nav ni pie; el HUD es una línea arriba: JUGADOR, PUNTUACIÓN, ítems del juego, PAUSA y PANTALLA COMPLETA (si hay soporte).
  - El canvas ocupa el resto del alto; sin scroll.
  - PAUSA abre el overlay con: REANUDAR, opciones `live` y `restart`, REINICIAR (si hay `restart`), CONTROLES, FIN y SALIR.
  - CONTROLES desde la pausa: abre el diálogo y al cerrarlo sigue en pausa (no lo pausó la ayuda).
  - La apertura automática de la ayuda la primera vez (SPEC 33) no cambia.
- **Escritorio:** HUD y botones como hoy + botón PANTALLA COMPLETA.
- **Pantalla completa:**
  - Pulsar el botón pone `.av-player` a pantalla completa y bloquea la orientación del juego (si el navegador lo permite).
  - El botón pasa a SALIR DE PANTALLA COMPLETA; salir con Esc o el gesto del sistema también actualiza el texto.
  - En pausa y en el modal de fin sigue a pantalla completa.
  - Al navegar fuera (SALIR, VOLVER AL VAULT, SALÓN DE LA FAMA, INICIAR SESIÓN) se sale y se libera la orientación.
  - Si `requestFullscreen` falla, el botón no cambia y no hay error visible.
- **Sin soporte (iPhone):** no hay botón; el modo inmersivo táctil sí aplica.

## Plan de implementación

1. **Servicio de pantalla completa.**
   - **Acciones:**
     - Crear `src/app/play/services/fullscreen.ts` (`FullscreenService`, `LockOrientation`) + `fullscreen.spec.ts`.
   - **Verificaciones:**
     - `ng test --watch=false` verde con los casos del plan de tests.
     - `npx tsc --noEmit -p tsconfig.app.json` sin errores.

2. **Botón de pantalla completa en el reproductor.**
   - **Acciones:**
     - En `game-player`, añadir a `hud-actions` el botón PANTALLA COMPLETA / SALIR DE PANTALLA COMPLETA (`@if (fullscreen.supported())`), que llama a `enter(.av-player, orientación)` o `exit()`.
     - Llamar a `exit()` en `DestroyRef.onDestroy`.
     - En `src/globals.css`, `.av-player:fullscreen`: fondo `--bg`, sin márgenes y `--game-h` = alto de la ventana − HUD − marco.
     - Actualizar `game-player.spec.ts`.
   - **Verificaciones:**
     - `ng test --watch=false` verde.
     - Escritorio 1280×800 `/juegos/asteroids/jugar`: el botón pone el reproductor a pantalla completa, el canvas crece y Esc vuelve; el texto del botón se actualiza.
     - Navegar a SALIR estando a pantalla completa sale de ella.

3. **HUD táctil de una línea y menú en la pausa.**
   - **Acciones:**
     - En `game-player.html`, con `coarsePointer.coarse()`: el HUD solo muestra stats, PAUSA y PANTALLA COMPLETA; FIN, CONTROLES, SALIR y las opciones `live` se pintan en el overlay de pausa junto a un botón REANUDAR.
     - Sin `coarse`, la plantilla queda como hoy.
     - Actualizar `game-player.spec.ts`.
   - **Verificaciones:**
     - `ng test --watch=false` verde.
     - Playwright táctil 390×844 `/juegos/tetris/jugar`: el HUD ocupa una línea; PAUSA muestra REANUDAR, skin, CONTROLES, FIN y SALIR, y todos funcionan.
     - Escritorio: HUD idéntico al actual.

4. **CSS inmersivo en táctil.**
   - **Acciones:**
     - Antes de cambiar nada, medir con Playwright táctil 390×844 el alto del canvas de los 5 juegos (línea base).
     - En `src/globals.css`, bajo `(pointer: coarse)`: `body:has(.av-player) app-nav` y `.av-footer` ocultos (sustituye la regla actual solo vertical ≤620 px); `.av-player` sin márgenes; HUD de una línea (`flex-wrap: nowrap`); marco CRT mínimo; `--game-h` = `100svh` − HUD − marco.
   - **Verificaciones:**
     - Playwright táctil 390×844 y 844×390: sin nav, pie ni scroll en los 5 juegos; el canvas es más alto que la línea base.
     - Con la red cortada, el banner SIN CONEXIÓN se ve.
     - `ng lint` sin errores.

5. **Docs y agentes.**
   - **Acciones:**
     - Actualizar `CLAUDE.md` (ruta `/juegos/:id/jugar`, specs vigentes, `play/services/fullscreen`) y sincronizar `README.md`.
     - Actualizar `.claude/agents/mobile-porter.md`: el inmersivo es genérico; el CSS por juego no debe reintroducir nav, pie ni HUD multilínea.
   - **Verificaciones:**
     - `grep -n "SPEC 34\|fullscreen" CLAUDE.md README.md` devuelve las nuevas referencias.

6. **Verificación final.**
   - **Acciones:**
     - Ejecutar `verify` y `npm run perf` contra el build servido.
     - Pasar Playwright táctil 390×844 (vertical y horizontal) y escritorio 1280×800 por los 5 juegos, con y sin pantalla completa.
   - **Verificaciones:**
     - `ng build && ng test --watch=false && ng lint` OK, cobertura ≥80 %.
     - `npm run perf` sale con código 0 (≥58 FPS con CPU ×6).
     - Estado → ✅ Implementado.

## Criterios de aceptación

- [ ] Con `pointer: coarse` en `/juegos/:id/jugar` no se ven el nav ni el pie, en vertical ni en horizontal.
- [ ] En táctil el HUD ocupa una sola línea con stats, PAUSA y (si hay soporte) PANTALLA COMPLETA.
- [ ] En táctil, FIN, CONTROLES, SALIR, REANUDAR y las opciones `live` están en el overlay de pausa y funcionan.
- [ ] CONTROLES abierto desde la pausa no reanuda la partida al cerrarse.
- [ ] A 390×844 el canvas de los 5 juegos es más alto que antes de esta spec y no hay scroll; a 844×390 tampoco hay scroll.
- [ ] El banner SIN CONEXIÓN sigue visible en el reproductor táctil.
- [ ] El botón de pantalla completa aparece en táctil y escritorio solo si `document.fullscreenEnabled`.
- [ ] Pantalla completa pone `.av-player` a pantalla completa y pide `landscape` en juegos anchos y `portrait` en altos; un fallo del bloqueo no rompe nada.
- [ ] El texto del botón refleja el estado, también al salir con Esc o el gesto del sistema.
- [ ] La pausa, el diálogo de controles y el modal de fin se ven dentro de pantalla completa.
- [ ] Al salir de la ruta se sale de pantalla completa.
- [ ] En escritorio sin pantalla completa el reproductor es idéntico al actual (salvo el botón nuevo).
- [ ] `npm run perf` ≥58 FPS con CPU ×6 en los 5 juegos.
- [ ] `ng build && ng test --watch=false && ng lint` OK.

### Accesibilidad (WCAG 2.2 AA)

- [ ] PANTALLA COMPLETA, PAUSA, REANUDAR, CONTROLES, FIN y SALIR son controles nativos alcanzables con Tab, con nombre visible y objetivo ≥24×24 px en el HUD táctil.
- [ ] El nombre del botón de pantalla completa cambia con el estado (ENTRAR/SALIR), sin depender solo de un icono.
- [ ] Al abrir la pausa en táctil el foco va a REANUDAR; el orden es REANUDAR, opciones, REINICIAR, CONTROLES, FIN, SALIR.
- [ ] Los textos del HUD de una línea y del overlay usan `--ink`/`--ink-dim` o colores de acento con contraste ≥4.5:1 (no `--ink-faint` en texto nuevo).
- [ ] A 320 px de ancho el HUD de una línea no se solapa ni corta los botones (reflow 1.4.10).

## Plan de tests

| Pieza                 | Casos                                                                                                                                                                                                                                                                         | Límites                                                                                                                                                                             |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fullscreen.spec.ts`  | `supported` desde `document.fullscreenEnabled`; `active` con `fullscreenchange`; `enter` llama a `requestFullscreen` y a `lock` con la orientación; `exit` llama a `exitFullscreen` y `unlock`                                                                                | servidor → `supported` `false`; `lock` inexistente o que rechaza no lanza; `requestFullscreen` que rechaza deja `active` en `false`; `exit` sin `fullscreenElement` no llama a nada |
| `game-player.spec.ts` | botón visible con `supported`; clic → `enter` con `landscape` (Asteroids) y `portrait` (juego alto); texto según `active`; destruir → `exit`; en `coarse` FIN/CONTROLES/SALIR/opciones `live` en el overlay y REANUDAR reanuda; CONTROLES desde la pausa no reanuda al cerrar | sin soporte → sin botón; escritorio → HUD como hoy; `active` en `true` y se pulsa → `exit`                                                                                          |

## Decisiones

| Decisión                                                   | Motivo                                                                       | Descartado                                                     |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Inmersivo automático en `pointer: coarse`                  | sin estado ni botón extra; en móvil siempre conviene más canvas              | botón conmutador con `localStorage`; solo en pantalla completa |
| Pantalla completa también en escritorio                    | gana alto sin coste; misma API                                               | solo táctil                                                    |
| FIN, CONTROLES, SALIR y skin al overlay de pausa en táctil | el HUD cabe en una línea con objetivos ≥24 px                                | iconos en la línea; dos líneas compactas                       |
| `requestFullscreen` sobre `.av-player`                     | el HUD, la pausa y el modal de fin (un `div`) quedan dentro                  | solo `.crt` (el modal y el HUD quedarían fuera)                |
| Orientación según proporción del registro                  | sin campo nuevo en `GameDefinition`                                          | solo horizontal; sin bloqueo                                   |
| Salir de pantalla completa solo al destruir el reproductor | no interrumpe la pausa ni el fin; "JUGAR DE NUEVO" sigue a pantalla completa | salir al terminar la partida                                   |
| HUD arriba también en horizontal                           | una sola regla CSS                                                           | columna lateral                                                |
| `offline-banner` visible                                   | avisa de que no se guardará la puntuación                                    | ocultarlo                                                      |
| Tipo local para `orientation.lock`                         | `lib.dom` no lo declara                                                      | `any` o `@ts-ignore`                                           |

## Riesgos

| Riesgo                                                                  | Mitigación                                                                                                        |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Sin nav en táctil el jugador no sabe cómo salir                         | SALIR en el overlay de pausa; PAUSA siempre visible en el HUD                                                     |
| Esc sale de pantalla completa y además el motor alterna la pausa        | aceptado: el navegador consume Esc al salir de pantalla completa y no llega a `keydown`; verificar con Playwright |
| `orientation.lock` no soportado o rechazado (iPad, escritorio)          | errores capturados; el juego sigue sin bloqueo                                                                    |
| HUD de una línea desborda con muchos ítems (Arkanoid, Frogger) a 320 px | tamaños de fuente táctiles actuales + `min-width: 0`/`nowrap`; verificar a 320 px                                 |
| `100svh` deja hueco con la barra del navegador retraída                 | aceptado; a pantalla completa el alto es el real                                                                  |
| `mobile-porter` añade CSS por juego que vuelve a meter márgenes         | paso 5: regla explícita en el agente                                                                              |
