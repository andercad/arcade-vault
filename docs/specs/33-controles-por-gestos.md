# SPEC 33 — Controles por gestos y ayuda de controles

> **Estado:** ✅ Implementado
>
> **Depende de:** SPEC 12 (controles táctiles), SPEC 13 (Gamepad MK-II, que se retira), SPEC 24 (reproductor Angular), SPEC 29 (Angular en la raíz)
>
> **Fecha:** 2026-12-14
>
> **Objetivo:** Sustituir el mando de botones (Gamepad MK-II) por gestos táctiles sobre la pantalla de juego, con un esquema por juego declarado en el registro y una ayuda de controles por juego.

---

## Por qué

- El MK-II va fijo al pie: en Asteroids, girar y avanzar a la vez con botones pequeños resta agilidad.
- El mando reserva ~300 px de alto en móvil vertical: el canvas queda pequeño.
- Hoy no hay forma de consultar los controles de un juego.

## Revisión de los juegos actuales

Todos los motores escuchan `keydown`/`keyup` en `window`; Arkanoid además `mousemove`/`mousedown` en el canvas. Los 5 se pueden jugar con gestos.

| Juego     | Entrada del motor                         | Esquema (`touchGestures.scheme`) | ¿Cambia el motor?         |
| --------- | ----------------------------------------- | -------------------------------- | ------------------------- |
| Asteroids | teclas mantenidas + `Space` por pulsación | `joystick`                       | No                        |
| Tetris    | pulsaciones discretas                     | `drag-steps`                     | No                        |
| Arkanoid  | teclas o ratón (X)                        | `pointer`                        | Sí: `mouse*` → `pointer*` |
| Snake     | pulsación = giro                          | `swipe`                          | No                        |
| Frogger   | pulsación = salto                         | `swipe` (+ `tap`)                | No                        |

## Alcance

**Dentro:**

- Tipos `TouchGestures`, `ControlHint` y `ControlsHelp` en `src/lib/game-engine.ts`, obligatorios en `GameDefinition`.
- `touchGestures` + `controlsHelp` en las 5 entradas de `src/lib/game-registry.ts`.
- Utilidades puras de gestos y teclas virtuales en `src/app/play/utils/`.
- `CoarsePointerService` (signal de `(pointer: coarse)`).
- Componente `touch-surface`: capa sobre el canvas que traduce gestos a `KeyboardEvent` sintéticos en `window`, con el joystick visual de Asteroids.
- Motor de Arkanoid a pointer events (ratón y dedo).
- Componente `controls-help`: diálogo modal con los controles de teclado y táctiles del juego.
- Reproductor: botón "CONTROLES", pausa al abrir la ayuda y reanudación al cerrarla, y apertura automática la primera vez por juego en táctil (`localStorage`).
- Retirada del MK-II: `touch-controls`, `touch-pad-button`, CSS `.gp*`, tipos `TouchControls`/`TouchButton` y `touchControls` del registro.
- Recalcular `--game-h` en táctil sin la reserva del mando.
- Docs y agentes: `CLAUDE.md`, `README.md`, `mobile-porter`, `/add-game`, `games-mobile-status.md` y la marca de sustitución en las SPEC 12 y 13.

**Fuera:**

- SPEC 34: pantalla de juego más grande en un modo inmersivo:
  - ocultar nav y pie;
  - HUD compacto en una línea;
  - marco CRT mínimo;
  - botón de pantalla completa (Fullscreen API) con `screen.orientation.lock` según el juego (horizontal si ancho > alto);
  - botón oculto donde no haya soporte (iPhone).
- Vibración háptica (`navigator.vibrate`).
- Sensibilidad de los gestos configurable por el usuario.
- Gestos en escritorio (ratón): el teclado no cambia.
- Cambios de jugabilidad en los motores (salvo la entrada de Arkanoid).

## Modelo de datos

Sin cambios en BD. Tipos nuevos en `src/lib/game-engine.ts` (sustituyen a `TouchControls`/`TouchButton`; `TouchDirection` se mantiene):

```ts
/** Esquema táctil del juego; la capa `touch-surface` lo traduce a teclas virtuales. */
export type TouchGestures =
  | { scheme: 'swipe'; swipe: Partial<Record<TouchDirection, string>>; tap?: string } // Snake, Frogger
  | {
      scheme: 'drag-steps';
      left: string;
      right: string;
      softDrop: string;
      hardDrop: string;
      tap: string;
    } // Tetris
  | { scheme: 'joystick'; left: string; right: string; up: string; fire: string } // Asteroids
  | { scheme: 'pointer' }; // Arkanoid: el motor lee pointer events del canvas

export interface ControlHint {
  input: string; // "← →", "Swipe", "Mitad derecha"
  action: string; // "Girar", "Disparar"
}

export interface ControlsHelp {
  keyboard: ControlHint[];
  touch: ControlHint[];
}
```

`GameDefinition` pierde `touchControls?` y gana `touchGestures: TouchGestures` y `controlsHelp: ControlsHelp` (obligatorios: un juego nuevo no compila sin ellos).

Valores por juego:

| Juego     | `touchGestures`                                                                              | Táctil (ayuda)                                                                    | Teclado (ayuda)                                               |
| --------- | -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| asteroids | `joystick`: ← `ArrowLeft`, → `ArrowRight`, ↑ `ArrowUp`, fuego `Space`                        | Arrastra en la mitad izq. = girar/empuje · Toca la mitad der. = disparar          | ← → girar · ↑ empuje · Espacio disparar · P/Esc pausa         |
| tetris    | `drag-steps`: ← `ArrowLeft`, → `ArrowRight`, suave `ArrowDown`, caída `Space`, tap `ArrowUp` | Toca = girar · Arrastra ←/→ = mover · Arrastra ↓ = bajar · Swipe rápido ↓ = caída | ← → mover · ↓ bajar · ↑/X girar · Espacio caída · P/Esc pausa |
| arkanoid  | `pointer`                                                                                    | Arrastra = mover pala · Toca = lanzar                                             | ← →/A D o ratón = mover · Espacio/clic = lanzar · P/Esc pausa |
| snake     | `swipe` 4 direcciones → flechas                                                              | Swipe = cambiar dirección (encadenable)                                           | Flechas/WASD = dirección · P/Esc pausa                        |
| frogger   | `swipe` 4 direcciones → flechas, tap `ArrowUp`                                               | Swipe = saltar · Toca = saltar arriba                                             | Flechas/WASD = saltar · P/Esc pausa                           |

Preferencia persistente: `localStorage['av:controls-seen:<gameId>'] = '1'` (sin versión; si `localStorage` falla, se trata como no visto y no rompe).

Umbrales (constantes en `src/app/play/utils/gestures.ts`):

| Constante            | Valor     | Uso                               |
| -------------------- | --------- | --------------------------------- |
| `SWIPE_MIN_PX`       | 24        | distancia para reconocer un swipe |
| `TAP_MAX_PX`         | 10        | movimiento máximo de un tap       |
| `TAP_MAX_MS`         | 250       | duración máxima de un tap         |
| `DRAG_STEP_PX`       | 28        | paso de arrastre (Tetris)         |
| `FLICK_MIN_VELOCITY` | 0.8 px/ms | swipe rápido = caída              |
| `JOY_DEADZONE_PX`    | 16        | zona muerta del joystick          |
| `JOY_RADIUS_PX`      | 48        | radio visual del joystick         |

## Diseño de clases

| Pieza                                                                                       | Responsabilidad                                                                                                                                                                   | Dependencias                                             |
| ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `play/utils/virtual-keys.ts` (`emitKey`, `HeldKeys`)                                        | emitir `keydown`/`keyup` sintéticos en `window` y soltar todo lo mantenido                                                                                                        | ninguna                                                  |
| `play/utils/gestures.ts` (`classifySwipe`, `isTap`, `isFlick`, `dragSteps`, `joystickKeys`) | clasificar movimientos en gestos (funciones puras)                                                                                                                                | `TouchDirection`                                         |
| `play/services/coarse-pointer.ts` (`CoarsePointerService`)                                  | signal `coarse` desde `matchMedia('(pointer: coarse)')`, reactivo a `change`; `false` en SSR                                                                                      | `PLATFORM_ID`                                            |
| `play/components/touch-surface`                                                             | capa sobre `.crt-screen`; pointer events → gestos → `HeldKeys`; un manejador por esquema; joystick visual; suelta todo con `disabled`, `blur`, `visibilitychange` y al destruirse | `gestures`, `virtual-keys`                               |
| `play/components/controls-help`                                                             | `<dialog>` nativo con las listas Táctil y Teclado (táctil primero en `coarse`); emite `closed`; corta la propagación de teclas a `window`                                         | `ControlsHelp`                                           |
| `game-player` (modificado)                                                                  | botón CONTROLES; pausa/reanuda alrededor de la ayuda; apertura automática la primera vez en táctil; pinta `touch-surface` si `coarse` y el esquema no es `pointer`                | `CoarsePointerService`, `controls-help`, `touch-surface` |
| `lib/arkanoid/engine.ts` (modificado)                                                       | `pointermove`/`pointerdown` en el canvas en vez de `mousemove`/`mousedown`                                                                                                        | —                                                        |

Extensión: un esquema nuevo = una variante de la unión `TouchGestures` + un manejador en `touch-surface`. Ni el reproductor ni los motores cambian.

## Comportamiento (UX)

- **Táctil** (`pointer: coarse`): sin botones al pie. El canvas ocupa el alto que dejaba el mando.
- **Asteroids:**
  - Al tocar en la mitad izquierda aparece un joystick (base + mando) bajo el dedo.
  - Eje X fuera de la zona muerta = girar; hacia arriba = empuje.
  - Al levantar el dedo se sueltan las teclas.
  - Tocar la mitad derecha dispara; multitáctil: joystick y disparo a la vez.
- **Tetris:**
  - Tap = girar.
  - Arrastre lateral = una celda por `DRAG_STEP_PX`.
  - Arrastre hacia abajo = bajar suave por pasos.
  - Swipe rápido hacia abajo = caída.
- **Arkanoid:** el centro de la pala sigue la X del dedo y tocar lanza la bola.
- **Snake:** cada swipe gira la serpiente; el origen se reinicia tras cada giro, así se encadenan giros sin levantar el dedo.
- **Frogger:** un swipe = un salto; tap = salto arriba.
- **Pausa o fin:** la capa no emite nada y suelta lo mantenido.
- **Escritorio:** sin capa táctil, controles de teclado idénticos.
- **CONTROLES:**
  - Botón en `hud-actions` (todas las plataformas).
  - Abre el diálogo y pausa si estaba jugando.
  - Al cerrarlo (botón "ENTENDIDO" o Esc) se reanuda solo si lo pausó la ayuda; con fin de partida no pausa.
- **Primera vez:** en táctil, la primera visita a cada juego abre la ayuda sola y marca `av:controls-seen:<id>`.

## Plan de implementación

1. **Contrato de gestos y ayuda en el registro.**
   - **Acciones:**
     - Añadir `TouchGestures`, `ControlHint` y `ControlsHelp` a `src/lib/game-engine.ts`.
     - Añadir `touchGestures` y `controlsHelp` (obligatorios) a `GameDefinition` y a las 5 entradas de `src/lib/game-registry.ts`, con los valores de la tabla del modelo de datos (`touchControls` se mantiene hasta el paso 6).
   - **Verificaciones:**
     - `npx tsc --noEmit -p tsconfig.app.json` sin errores.
     - `ng build` OK.

2. **Utilidades de gestos y teclas virtuales.**
   - **Acciones:**
     - Crear `src/app/play/utils/virtual-keys.ts` (`emitKey`, `HeldKeys` con `press`/`release`/`releaseAll`) + `virtual-keys.spec.ts`.
     - Crear `src/app/play/utils/gestures.ts` (constantes y funciones puras) + `gestures.spec.ts`.
   - **Verificaciones:**
     - `ng test --watch=false` verde con los casos del plan de tests.

3. **Servicio de puntero táctil.**
   - **Acciones:**
     - Crear `src/app/play/services/coarse-pointer.ts` (`CoarsePointerService`) + `coarse-pointer.spec.ts`.
   - **Verificaciones:**
     - `ng test --watch=false` verde (con `matchMedia` simulado: valor inicial, `change`, SSR = `false`).

4. **Arkanoid con pointer events.**
   - **Acciones:**
     - En `src/lib/arkanoid/engine.ts`, cambiar `mousemove`/`mousedown` por `pointermove`/`pointerdown` (alta y baja de listeners).
     - Poner `touch-action: none` en el canvas.
   - **Verificaciones:**
     - Escritorio `/juegos/arkanoid/jugar`: la pala sigue al ratón y el clic lanza.
     - Playwright táctil 390×844: un arrastre horizontal mueve la pala y un tap lanza.

5. **Capa `touch-surface`.**
   - **Acciones:**
     - Crear `src/app/play/components/touch-surface/` (`.ts`/`.html`/`.css`/`.spec.ts`) con los esquemas `swipe`, `drag-steps` y `joystick` y el joystick visual (`aria-hidden`).
   - **Verificaciones:**
     - `ng test --watch=false` verde: cada esquema emite las teclas esperadas ante `PointerEvent` simulados; con `disabled`/`blur` se suelta todo.

6. **Integrar la capa y retirar el Gamepad MK-II.**
   - **Acciones:**
     - En `game-player`, pintar `<app-touch-surface>` dentro de `.crt-screen` si `coarse()` y `scheme !== 'pointer'`, con `[disabled]="paused() || over()"`.
     - Borrar `src/app/play/components/touch-controls/` y `touch-pad-button/`.
     - Quitar `TouchControls`/`TouchButton` y `touchControls` del registro.
     - Quitar las reglas `.gp*` y `body:has(.gp) footer` de `src/globals.css`.
     - Recalcular `--game-h` en `(pointer: coarse)` y en móvil vertical sin la reserva del mando.
     - Actualizar `game-player.spec.ts`.
   - **Verificaciones:**
     - `grep -r "touch-controls\|TouchControls\|\.gp" src` sin resultados.
     - Playwright táctil 390×844: se juegan los 5 juegos con gestos, sin botones al pie y sin scroll.
     - Escritorio: los 5 juegos funcionan con el teclado.

7. **Diálogo `controls-help`.**
   - **Acciones:**
     - Crear `src/app/play/components/controls-help/` (`.ts`/`.html`/`.css`/`.spec.ts`): `<dialog>` nativo con `showModal`, `aria-labelledby`, listas Táctil y Teclado (`<kbd>` en las teclas), botón "ENTENDIDO" y `keydown` con `stopPropagation`.
   - **Verificaciones:**
     - `ng test --watch=false` verde.
     - `ng lint` sin errores a11y de plantilla.

8. **Botón CONTROLES y primera vez.**
   - **Acciones:**
     - En `game-player`, añadir el botón "CONTROLES" a `hud-actions`, abrir/cerrar el diálogo, pausar/reanudar con la marca `pausedByHelp` y la apertura automática en táctil si no existe `av:controls-seen:<id>` (lectura/escritura protegidas con `try`).
     - Actualizar `game-player.spec.ts`.
   - **Verificaciones:**
     - Playwright: CONTROLES abre el diálogo y el juego queda en pausa; ENTENDIDO/Esc lo cierra, reanuda y devuelve el foco al botón.
     - Táctil, primera visita a `/juegos/snake/jugar`: la ayuda se abre sola; al recargar ya no.

9. **Docs y agentes.**
   - **Acciones:**
     - Actualizar `CLAUDE.md` (ruta `/juegos/:id/jugar`, Shared code y Arquitectura: gestos en vez del MK-II) y sincronizar `README.md`.
     - Actualizar `.claude/agents/mobile-porter.md` (portar = elegir `touchGestures` + `controlsHelp`, SPEC 33).
     - Actualizar `.claude/skills/add-game/template.md` y `checklist.md`.
     - Actualizar `docs/references/games-mobile-status.md` (columna `touchGestures`, filas a SPEC 33).
     - Marcar las SPEC 12 y 13 como ⚪ Obsoleto con la nota "Sustituida por la SPEC 33".
   - **Verificaciones:**
     - `grep -rn "touchControls\|MK-II" CLAUDE.md README.md .claude/` solo devuelve referencias históricas.

10. **Verificación final.**
    - **Acciones:**
      - Ejecutar `verify` y `npm run perf` contra el build servido.
      - Pasar Playwright táctil 390×844 y escritorio 1280×800 por los 5 juegos.
    - **Verificaciones:**
      - `ng build && ng test --watch=false && ng lint` OK, cobertura ≥80 %.
      - `npm run perf` sale con código 0 (≥58 FPS con CPU ×6).
      - Estado → ✅ Implementado.

## Criterios de aceptación

- [x] Con `pointer: coarse` no se pinta ningún botón de mando en el reproductor.
- [x] Asteroids: con el joystick a la izquierda la nave gira y acelera, y a la vez se puede disparar tocando la derecha.
- [x] Tetris: tap gira, el arrastre lateral mueve, el arrastre abajo baja y el swipe rápido abajo hace caída.
- [x] Arkanoid: la pala sigue al dedo y un tap lanza; en escritorio sigue al ratón.
- [x] Snake: los swipes cambian la dirección y se encadenan sin levantar el dedo.
- [x] Frogger: un swipe = un salto en esa dirección; tap = salto arriba.
- [x] En pausa o fin, los gestos no actúan sobre el juego y no queda ninguna tecla mantenida.
- [x] Al cambiar de pestaña con el dedo en el joystick no queda ninguna tecla pegada.
- [x] En escritorio los controles de teclado de los 5 juegos no cambian.
- [x] El botón CONTROLES existe en los 5 juegos y muestra los controles de teclado y táctiles de ese juego.
- [x] Abrir la ayuda pausa la partida y cerrarla reanuda solo si la pausó ella.
- [x] En táctil, la ayuda se abre sola la primera vez por juego y no vuelve a abrirse tras recargar.
- [x] Con el canvas a 390×844 vertical, el canvas es más alto que con el MK-II y no hay scroll.
- [x] No queda código ni CSS del MK-II (`touch-controls`, `touch-pad-button`, `.gp`).
- [x] Un `GameDefinition` sin `touchGestures` o `controlsHelp` no compila.
- [x] `npm run perf` ≥58 FPS con CPU ×6 en los 5 juegos.
- [x] `ng build && ng test --watch=false && ng lint` OK.

### Accesibilidad (WCAG 2.2 AA)

- [x] CONTROLES es un `<button>` nativo alcanzable con Tab, con nombre visible y objetivo ≥24×24 px.
- [x] El diálogo usa `<dialog>` con `showModal()`, `aria-labelledby` al título, foco inicial dentro y foco devuelto a CONTROLES al cerrar.
- [x] Esc cierra el diálogo y no llega al motor (no alterna la pausa).
- [x] Los textos del diálogo usan `--ink`/`--ink-dim` (contraste ≥4.5:1), nunca `--ink-faint`.
- [x] La capa táctil y el joystick son `aria-hidden` (solo puntero); el teclado sigue como alternativa completa.
- [x] El diálogo se lee en orden lógico: título, lista Táctil, lista Teclado y botón.

## Plan de tests

| Pieza                    | Casos                                                                                                                                                               | Límites                                                                                 |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `virtual-keys.spec.ts`   | `emitKey` emite `code` y `key` (Espacio = `' '`); `HeldKeys.press` evita repetir; `releaseAll` emite un `keyup` por tecla                                           | `release` de una tecla no pulsada no emite                                              |
| `gestures.spec.ts`       | `classifySwipe` (eje dominante, 4 direcciones); `isTap`; `isFlick`; `dragSteps` (n.º de pasos y resto); `joystickKeys` (combinaciones)                              | justo bajo y sobre cada umbral; diagonal exacta; zona muerta                            |
| `coarse-pointer.spec.ts` | valor inicial desde `matchMedia`; actualiza con `change`                                                                                                            | plataforma servidor → `false`                                                           |
| `touch-surface.spec.ts`  | `swipe` (Snake/Frogger con tap), `drag-steps` (tap, pasos, flick), `joystick` (girar + empuje + disparo multitáctil) → `keydown`/`keyup` en `window`                | `disabled` a mitad de gesto suelta todo; `blur`/`visibilitychange`; `pointercancel`     |
| `controls-help.spec.ts`  | pinta las listas; ENTENDIDO emite `closed`; táctil primero si `coarse`                                                                                              | Esc cierra sin propagar a `window`                                                      |
| `game-player.spec.ts`    | CONTROLES abre y pausa; cerrar reanuda; no reanuda si ya estaba pausado; apertura automática la primera vez en táctil; capa solo con `coarse` y esquema ≠ `pointer` | `localStorage` que lanza no rompe; sin auto en escritorio; sin pausa con fin de partida |

Arkanoid (`src/lib/`, fuera de cobertura) se verifica con Playwright (pasos 4 y 6).

## Decisiones

| Decisión                                              | Motivo                                                                        | Descartado                                                        |
| ----------------------------------------------------- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Gestos → `KeyboardEvent` sintéticos en `window`       | los motores no cambian (salvo Arkanoid); mismo contrato que la SPEC 12        | API de entrada nueva por motor                                    |
| Esquema declarado en el registro (unión discriminada) | UI genérica sin ramas por juego; un juego nuevo debe declararlo               | detectar el esquema por id en el reproductor                      |
| Joystick flotante + zona de disparo (Asteroids)       | control continuo y preciso con dos dedos; sin cambiar el motor                | apuntar con el dedo (cambia el motor); solo swipes (poco preciso) |
| Arkanoid lee pointer events                           | `mousemove` no se dispara al arrastrar el dedo; ya tenía control por posición | joystick o swipes para la pala                                    |
| Eliminar el MK-II                                     | lo pide el usuario; menos código; libera alto                                 | mantenerlo como opción                                            |
| `<dialog>` nativo                                     | foco atrapado, Esc y `::backdrop` sin código propio                           | modal con `div` como el de fin de partida                         |
| `localStorage` por juego para la primera vez          | sin backend ni sesión; basta un booleano                                      | guardarlo en el perfil                                            |
| Pantalla inmersiva y Fullscreen en la SPEC 34         | la spec tocaba 3 áreas                                                        | una sola spec                                                     |
| Gestos de trazo como control de juego (WCAG 2.5.1)    | esenciales para la mecánica; el teclado es alternativa completa               | —                                                                 |

## Riesgos

| Riesgo                                                     | Mitigación                                                                          |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Esc dentro del diálogo llega al motor y alterna la pausa   | `stopPropagation` en `keydown` del diálogo; test dedicado                           |
| Gestos que hacen scroll o zoom en la página                | `touch-action: none` en la capa y en el canvas de Arkanoid                          |
| Tecla pegada si el dedo sale o se cancela                  | `pointercancel`/`lostpointercapture`/`blur`/`visibilitychange` → `releaseAll`       |
| Umbrales que no encajan en algunos móviles                 | constantes centralizadas en `gestures.ts`; ajuste en la verificación con Playwright |
| Tap de Arkanoid al empezar cada arrastre                   | lanzar solo tiene efecto con la bola en la pala; aceptado                           |
| Agentes o `/add-game` que siguen generando `touchControls` | paso 9 + campo obligatorio (no compila)                                             |
