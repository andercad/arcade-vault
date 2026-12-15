# SPEC 34 — Modo inmersivo y pantalla completa en el reproductor

> **Estado:** ✅ Implementado
>
> **Depende de:** SPEC 24 (reproductor Angular), SPEC 31 (PWA: `offline-banner`, `update-notice`), SPEC 33 (controles por gestos)
>
> **Fecha:** 2026-12-15
>
> **Objetivo:** Agrandar la pantalla de juego: en táctil, pantalla completa permanente con la orientación preferida de cada juego y HUD mínimo; en escritorio, botón de pantalla completa.

---

## Por qué

- Tras la SPEC 33 el canvas en móvil sigue limitado por el nav, el HUD de varias líneas y el marco CRT.
- Sin pantalla completa, la barra del navegador resta alto y el móvil gira libremente aunque el juego sea horizontal.

## Alcance

**Dentro:**

- Modo inmersivo automático con `pointer: coarse` en `/juegos/:id/jugar`:
  - ocultar el nav (`app-nav`) y el pie (`.av-footer`), en vertical y en horizontal;
  - sin marco CRT (sin padding, radio, fondo ni anillos; el canvas a todo el ancho);
  - FIN, CONTROLES, SALIR y las opciones `live` (skin) pasan al overlay de pausa, con botón REANUDAR;
  - en vertical: HUD de una línea arriba con stats + PAUSA;
  - en horizontal: sin barra superior; stats flotando arriba a la izquierda y PAUSA arriba a la derecha, sobre el margen lateral del canvas;
  - recalcular `--game-h` sin nav, pie ni HUD.
- Pantalla completa permanente en táctil, sin botón: se intenta al montar y en cada toque (`pointerup`) mientras no esté activa (la API exige gesto), también tras salir con el gesto del sistema.
- Orientación preferida por juego: campo `orientation` (`'landscape' | 'portrait'`) en `GameDefinition`, obligatorio:
  - `tetris` y `arkanoid`: `portrait`;
  - `asteroids`, `snake` y `frogger`: `landscape`;
  - se bloquea al entrar a pantalla completa; un fallo se ignora.
- `FullscreenService` (`src/app/play/services/fullscreen.ts`): soporte, estado activo, entrar con bloqueo de orientación, mantener (`keepOn`) y salir.
- Botón PANTALLA COMPLETA / SALIR DE PANTALLA COMPLETA en el HUD solo en escritorio y solo si hay soporte.
- Pantalla completa sobre `.av-player` (HUD, CRT, diálogo de controles y modal de fin quedan dentro).
- Salida automática de pantalla completa al destruir el reproductor (salir de la ruta).
- En escritorio a pantalla completa: HUD sin cambios y canvas al alto restante (`:fullscreen`).
- `.spec.ts` de cada pieza nueva o modificada.
- Docs: `CLAUDE.md`, `README.md` y `.claude/agents/mobile-porter.md`.

**Fuera:**

- Layout inmersivo (HUD de una línea, menú en pausa) en escritorio, ni siquiera a pantalla completa.
- Recordar la preferencia de pantalla completa (la API exige gesto del usuario en cada entrada).
- Salir de pantalla completa al terminar la partida o al pausar.
- Salir de pantalla completa desde el reproductor táctil (se sale al abandonar la ruta o con el gesto del sistema, que se reintenta al siguiente toque).
- Ocultar el `offline-banner` (sigue visible; `update-notice` ya está oculto en el reproductor).
- Pantalla completa en iPhone (sin Fullscreen API para elementos) o "Añadir a inicio" como alternativa.
- Cambios en los motores, en `touch-surface` o en `controls-help`.
- Vibración háptica y sensibilidad de gestos configurable (siguen fuera, como en la SPEC 33).

## Modelo de datos

Sin cambios en BD. El registro gana un campo por juego (`orientation`). Sin persistencia nueva.

Tipo común en `src/lib/game-engine.ts` y alias en `src/app/play/services/fullscreen.ts` (el `lib.dom` de TypeScript no incluye `ScreenOrientation.lock`):

```ts
/** game-engine.ts: orientación en la que el juego se ve más grande. */
export type Orientation = 'landscape' | 'portrait';
/** fullscreen.ts: orientación que se bloquea al entrar a pantalla completa. */
export type LockOrientation = Orientation;
```

## Diseño de clases

| Pieza                                               | Responsabilidad                                                                                                                                                                                                                                                                                                                                                                        | Dependencias                                |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| `play/services/fullscreen.ts` (`FullscreenService`) | signals `supported` (`document.fullscreenEnabled`; `false` en SSR) y `active` (`fullscreenchange`); `enter(el, orientation)` = `requestFullscreen` + `screen.orientation.lock` con errores ignorados; `keepOn(el, orientation)` = `enter` ya y en cada `pointerup` mientras no haya `fullscreenElement`, devuelve el cancelador; `exit()` solo si hay `fullscreenElement` (+ `unlock`) | `PLATFORM_ID`, `DOCUMENT`                   |
| `game-player` (modificado)                          | botón de pantalla completa (si `supported` y no `coarse`); orientación = `definition().orientation`; `exit()` en `DestroyRef.onDestroy`; en `coarse` llama a `keepOn`, mueve FIN, CONTROLES, SALIR y opciones `live` al overlay de pausa y añade REANUDAR                                                                                                                              | `FullscreenService`, `CoarsePointerService` |
| `src/globals.css` (modificado)                      | inmersivo en `(pointer: coarse)`: oculta nav/pie con `body:has(.av-player)`, HUD de una línea, sin marco CRT, `--game-h` nuevo; en `(orientation: landscape)` HUD flotante (stats a la izquierda, PAUSA a la derecha); `.av-player:fullscreen` recalcula `--game-h`                                                                                                                    | —                                           |
| `src/lib/game-registry.ts` (modificado)             | campo `orientation` por juego; tipo `Orientation` en `game-engine.ts`                                                                                                                                                                                                                                                                                                                  | —                                           |

Extensión: otra plataforma o modo = media query nueva en el CSS; el servicio no sabe nada del reproductor.

## Comportamiento (UX)

- **Táctil (vertical y horizontal):**
  - Sin nav, pie ni marco CRT; sin botón de pantalla completa: el reproductor entra solo (al montar o en el primer toque) y bloquea la orientación preferida del juego.
  - Vertical: el HUD es una línea arriba (JUGADOR, PUNTUACIÓN, ítems del juego y PAUSA); el canvas ocupa el resto.
  - Horizontal: sin barra superior; los stats flotan arriba a la izquierda, PAUSA arriba a la derecha y el canvas ocupa todo el alto.
  - Sin scroll.
  - PAUSA abre el mismo menú en todos los juegos: REANUDAR, skin (`live`), CONTROLES, FIN y SALIR, en rejilla (REANUDAR y skin a ancho completo, CONTROLES y FIN en pareja, SALIR debajo), sobre una capa casi opaca (`rgba(3, 3, 8, 0.92)`) y sin la pista de teclado.
  - Ningún juego tiene opciones `restart` ni REINICIAR (en escritorio tampoco): Tetris pierde «Nivel inicial».
  - Tetris usa las mismas skins que el resto (`classic` por defecto, `retro`, `neon`): la antigua `retro` pasa a `classic`, `pixel` a `retro` y se retira `pastel`.
  - CONTROLES desde la pausa: abre el diálogo y al cerrarlo sigue en pausa (no lo pausó la ayuda).
  - La apertura automática de la ayuda la primera vez (SPEC 33) no cambia.
- **Escritorio:** HUD y botones como hoy + botón PANTALLA COMPLETA (la pantalla completa no se activa sola).
- **Pantalla completa:**
  - Escritorio: pulsar el botón pone `.av-player` a pantalla completa y bloquea la orientación del juego (si el navegador lo permite).
  - Táctil: se entra sola; si el navegador la rechaza sin gesto, el primer toque la activa.
  - El botón pasa a SALIR DE PANTALLA COMPLETA; salir con Esc o el gesto del sistema también actualiza el texto.
  - En pausa y en el modal de fin sigue a pantalla completa.
  - Al navegar fuera (SALIR, VOLVER AL VAULT, SALÓN DE LA FAMA, INICIAR SESIÓN) se sale y se libera la orientación.
  - Si `requestFullscreen` falla, el botón no cambia y no hay error visible.
- **Sin soporte (iPhone):** no hay pantalla completa ni bloqueo de orientación; el modo inmersivo táctil sí aplica y el layout sigue la orientación real del dispositivo.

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
     - En `src/globals.css`, bajo `(pointer: coarse)`: `body:has(.av-player) app-nav` y `.av-footer` ocultos (sustituye la regla actual solo vertical ≤620 px); `.av-player` sin márgenes; HUD de una línea (`flex-wrap: nowrap`); sin marco CRT (padding 0 y sin `.av-player` lateral); `--game-h` = `100svh` − HUD − marco.
   - **Verificaciones:**
     - Playwright táctil 390×844 y 844×390: sin nav, pie ni scroll en los 5 juegos; el canvas es más alto que la línea base.
     - Con la red cortada, el banner SIN CONEXIÓN se ve.
     - `ng lint` sin errores.

5. **Táctil: pantalla completa permanente, orientación por juego y HUD flotante en horizontal.**
   - **Acciones:**
     - Añadir `Orientation` a `src/lib/game-engine.ts` y el campo `orientation` a `GameDefinition` y a los 5 juegos de `src/lib/game-registry.ts` (`tetris`/`arkanoid` `portrait`; `asteroids`/`snake`/`frogger` `landscape`).
     - Añadir `keepOn` a `FullscreenService`; en `game-player` llamarlo con `coarse` y soporte (cancelar al destruir), ocultar el botón de pantalla completa en `coarse` y usar `definition().orientation`.
     - En `src/globals.css`, `(pointer: coarse) and (orientation: landscape)`: HUD flotante sin fondo (stats a la izquierda, PAUSA a la derecha) y canvas a todo el alto; el bloque `:fullscreen` va antes de los táctiles para que no los pise.
     - En `game-player.css`, menú de pausa compacto en horizontal (título menor, sin pista).
     - Actualizar `fullscreen.spec.ts` y `game-player.spec.ts`.
   - **Verificaciones:**
     - `ng test --watch=false` verde.
     - Playwright táctil 844×390: sin barra superior, PAUSA arriba a la derecha, stats a la izquierda, sin scroll y canvas de 382 px de alto.
     - Playwright táctil 390×844: el primer toque deja `document.fullscreenElement` y no hay botón PANTALLA COMPLETA.

6. **Docs y agentes.**
   - **Acciones:**
     - Actualizar `CLAUDE.md` (ruta `/juegos/:id/jugar`, specs vigentes, `play/services/fullscreen`, campo `orientation` del registro) y sincronizar `README.md`.
     - Actualizar `.claude/skills/add-game/` (`template.md`, `checklist.md`): todo juego nuevo define `orientation`.
     - Actualizar `.claude/agents/mobile-porter.md`: el inmersivo es genérico; el CSS por juego no debe reintroducir nav, pie ni HUD multilínea.
   - **Verificaciones:**
     - `grep -n "SPEC 34\|fullscreen" CLAUDE.md README.md` devuelve las nuevas referencias.

7. **Verificación final.**
   - **Acciones:**
     - Ejecutar `verify` y `npm run perf` contra el build servido.
     - Pasar Playwright táctil 390×844 (vertical y horizontal) y escritorio 1280×800 por los 5 juegos, con y sin pantalla completa.
   - **Verificaciones:**
     - `ng build && ng test --watch=false && ng lint` OK, cobertura ≥80 %.
     - `npm run perf` sale con código 0 (≥58 FPS con CPU ×6).
     - Estado → ✅ Implementado.

## Criterios de aceptación

- [x] Con `pointer: coarse` en `/juegos/:id/jugar` no se ven el nav ni el pie, en vertical ni en horizontal.
- [x] En táctil vertical el HUD ocupa una sola línea con stats y PAUSA; en horizontal no hay barra superior: stats arriba a la izquierda y PAUSA arriba a la derecha.
- [x] En táctil no hay botón de pantalla completa y el reproductor entra a pantalla completa solo (al montar o en el primer toque), también tras salir con el gesto del sistema.
- [x] Cada juego bloquea su orientación preferida: `portrait` Tetris y Arkanoid, `landscape` Asteroids, Snake y Frogger.
- [x] En táctil, el overlay de pausa de los 5 juegos tiene solo REANUDAR, skin, CONTROLES, FIN y SALIR, con la misma rejilla, sobre una capa casi opaca que deja los botones legibles (p. ej. Frogger), y todo funciona.
- [x] CONTROLES abierto desde la pausa no reanuda la partida al cerrarse.
- [x] A 390×844 el canvas de los 5 juegos es más alto que antes de esta spec y no hay scroll; a 844×390 tampoco hay scroll y el canvas ocupa todo el alto.
- [x] El banner SIN CONEXIÓN sigue visible en el reproductor táctil.
- [x] El botón de pantalla completa aparece solo en escritorio y solo si `document.fullscreenEnabled`.
- [x] Pantalla completa pone `.av-player` a pantalla completa y pide el `orientation` del juego; un fallo del bloqueo no rompe nada.
- [x] El texto del botón refleja el estado, también al salir con Esc o el gesto del sistema.
- [x] La pausa, el diálogo de controles y el modal de fin se ven dentro de pantalla completa.
- [x] Al salir de la ruta se sale de pantalla completa.
- [x] En escritorio sin pantalla completa el reproductor es idéntico al actual (salvo el botón nuevo).
- [x] `npm run perf` ≥58 FPS con CPU ×6 en los 5 juegos.
- [x] `ng build && ng test --watch=false && ng lint` OK.

### Accesibilidad (WCAG 2.2 AA)

- [x] PANTALLA COMPLETA (escritorio), PAUSA, REANUDAR, CONTROLES, FIN y SALIR son controles nativos alcanzables con Tab, con nombre visible y objetivo ≥24×24 px en el HUD táctil.
- [x] El nombre del botón de pantalla completa cambia con el estado (ENTRAR/SALIR), sin depender solo de un icono.
- [x] Al abrir la pausa en táctil el foco va a REANUDAR; el orden es REANUDAR, skin, CONTROLES, FIN, SALIR.
- [x] Los textos del HUD de una línea y del overlay usan `--ink`/`--ink-dim` o colores de acento con contraste ≥4.5:1 (no `--ink-faint` en texto nuevo).
- [x] A 320 px de ancho el HUD de una línea no se solapa ni corta los botones (reflow 1.4.10).

## Plan de tests

| Pieza                 | Casos                                                                                                                                                                                                                                                                                                                                                                                                                     | Límites                                                                                                                                                                                                                                                                                          |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `fullscreen.spec.ts`  | `supported` desde `document.fullscreenEnabled`; `active` con `fullscreenchange`; `enter` llama a `requestFullscreen` y a `lock` con la orientación; `exit` llama a `exitFullscreen` y `unlock`                                                                                                                                                                                                                            | servidor → `supported` `false`; `lock` inexistente o que rechaza no lanza; `requestFullscreen` que rechaza deja `active` en `false`; `exit` sin `fullscreenElement` no llama a nada; `keepOn` reintenta en cada `pointerup` solo si no hay `fullscreenElement` y el cancelador quita el listener |
| `game-player.spec.ts` | botón visible con `supported` en escritorio; clic → `enter` con `landscape` (Asteroids); texto según `active`; táctil: sin botón y `keepOn` con la orientación de cada juego (`portrait` Tetris/Arkanoid, `landscape` Asteroids/Snake/Frogger), cancelado al destruir; destruir → `exit`; en `coarse` FIN/CONTROLES/SALIR/opciones `live` en el overlay y REANUDAR reanuda; CONTROLES desde la pausa no reanuda al cerrar | sin soporte → sin botón y sin `keepOn`; escritorio → sin `keepOn`; escritorio → HUD como hoy; `active` en `true` y se pulsa → `exit`                                                                                                                                                             |

## Decisiones

| Decisión                                                    | Motivo                                                                       | Descartado                                                     |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Inmersivo automático en `pointer: coarse`                   | sin estado ni botón extra; en móvil siempre conviene más canvas              | botón conmutador con `localStorage`; solo en pantalla completa |
| Pantalla completa también en escritorio                     | gana alto sin coste; misma API                                               | solo táctil                                                    |
| FIN, CONTROLES, SALIR y skin al overlay de pausa en táctil  | el HUD cabe en una línea con objetivos ≥24 px                                | iconos en la línea; dos líneas compactas                       |
| `requestFullscreen` sobre `.av-player`                      | el HUD, la pausa y el modal de fin (un `div`) quedan dentro                  | solo `.crt` (el modal y el HUD quedarían fuera)                |
| Campo `orientation` por juego en el registro                | la proporción del canvas no dice cuál se ve mejor (Snake es casi cuadrado)   | derivarla de `width`/`height`; solo horizontal; sin bloqueo    |
| Pantalla completa permanente en táctil, sin botón           | más canvas siempre; menos controles en el HUD                                | botón también en táctil                                        |
| Salir de pantalla completa solo al destruir el reproductor  | no interrumpe la pausa ni el fin; "JUGAR DE NUEVO" sigue a pantalla completa | salir al terminar la partida                                   |
| HUD flotante en horizontal (stats izquierda, PAUSA derecha) | el canvas gana todo el alto; los márgenes laterales quedan libres            | barra superior; columna lateral con fondo                      |
| `offline-banner` visible                                    | avisa de que no se guardará la puntuación                                    | ocultarlo                                                      |
| Tipo local para `orientation.lock`                          | `lib.dom` no lo declara                                                      | `any` o `@ts-ignore`                                           |

## Riesgos

| Riesgo                                                                  | Mitigación                                                                                                        |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Sin nav en táctil el jugador no sabe cómo salir                         | SALIR en el overlay de pausa; PAUSA siempre visible en el HUD                                                     |
| Esc sale de pantalla completa y además el motor alterna la pausa        | aceptado: el navegador consume Esc al salir de pantalla completa y no llega a `keydown`; verificar con Playwright |
| `orientation.lock` no soportado o rechazado (iPad, escritorio)          | errores capturados; el juego sigue sin bloqueo                                                                    |
| HUD de una línea desborda con muchos ítems (Arkanoid, Frogger) a 320 px | tamaños de fuente táctiles actuales + `min-width: 0`/`nowrap`; verificar a 320 px                                 |
| Sin gesto el navegador rechaza la pantalla completa al montar           | `keepOn` reintenta en cada `pointerup`; el primer toque la activa                                                 |
| `100svh` deja hueco con la barra del navegador retraída                 | aceptado; a pantalla completa el alto es el real                                                                  |
| `mobile-porter` añade CSS por juego que vuelve a meter márgenes         | paso 5: regla explícita en el agente                                                                              |
