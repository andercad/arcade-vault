# Checklist técnico para añadir un juego (extraído de SPEC 05 y 06)

Reglas que toda spec generada por `/add-game` debe respetar. Si el código actual contradice algo, manda el código.

## Motor (`src/lib/<slug>/`)

- TypeScript, sin globales ni dependencias. API `create<Juego>Game(canvas, callbacks)` → `{ start, pause, resume, restart, end, destroy }`.
- Estructura: `constants.ts`, `utils.ts`, `types.ts`, `entities.ts` (si aplica), `engine.ts`.
- Valores y fórmulas idénticos al original (velocidades, cooldowns, puntuación). Sin cambios de reglas ni balance.
- Bucle con `requestAnimationFrame`; `dt` máximo 0,05 s; reiniciar `lastTime` en `resume()`.
- `destroy()` cancela el rAF y quita **todos** los listeners. Listeners de teclado en `window`, registrados en `start()`.
- Sin dobles instancias en StrictMode (una sola velocidad, un solo juego).
- Notifica un snapshot (`score` + campos del HUD + `status`) a `onState` **solo cuando cambia** un campo; `onGameOver(finalScore)` una vez por partida.
- Estados: `playing`, `paused`, `gameover` (+ los propios del juego). `end()` fuerza game over desde cualquier estado y pasa por `onGameOver`.
- El canvas **no dibuja** overlays de pausa ni de game over, ni reinicia con Espacio/Enter. El HUD propio del canvas puede mantenerse si el original lo tiene.
- Quitar del original: IDs del DOM, overlays/menús, `localStorage`, `alert`, listeners sin cleanup.

## Input

- `preventDefault` solo sobre las teclas del juego (flechas, Espacio…) mientras está montado; también en `keyup` de Espacio para que un botón con foco no se active.
- Vaciar el mapa de teclas al pausar, terminar, reiniciar y en `blur` de la ventana.
- Pausa por botón y por teclas (`Escape`/`KeyP`): pulsación única (ignorar `event.repeat`), ignoradas en game over. Un solo estado de pausa con dos entradas.
- Teclas pulsadas durante la pausa no actúan.

## Componente y reproductor

- `Math.random`, `localStorage` y el motor solo en el navegador (`afterNextRender`); la plantilla renderiza solo el `<canvas>` vacío (sin errores de hidratación SSR).
- Patrón de `src/app/play/components/game-canvas/game-canvas.ts` (ya genérico, no se crea componente por juego): métodos públicos del componente (`viewChild`) con `pause/resume/restart/end/setOption`, callbacks sin recrear el motor, `destroy()` en `DestroyRef`.
- El contenedor (`GamePlayer`) controla pausa y fin: botones PAUSA/REANUDAR, FIN, SALIR, overlay "EN PAUSA" (con pista de teclas), modal "FIN DEL JUEGO" con puntuación real, "JUGAR DE NUEVO" → `restart()`.
- Etiqueta del botón y overlay derivados de `snapshot.status` (reflejan también la pausa por teclado).
- `GamePlayer` no se ramifica por `game.id`: el juego se registra en el registro genérico (`src/lib/game-registry.ts`); si no existe, la spec lo extrae primero sin cambiar el comportamiento de Asteroids.
- Canvas lógico fijo, escalado por CSS al 100 % del ancho con `aspect-ratio` y `max-width`; sin escalado por `devicePixelRatio` salvo decisión explícita.
- Controles táctiles: `touchGestures` (esquema `swipe`, `drag-steps`, `joystick` o `pointer`) y `controlsHelp` (teclado + táctil) en `GAME_REGISTRY`, ambos obligatorios (SPEC 33), y `orientation` (`'landscape' | 'portrait'`, obligatoria, SPEC 34); `src/app/play/components/touch-surface` traduce los gestos a `KeyboardEvent` sintéticos en `window` solo con `pointer: coarse`. La capa ocupa **toda la pantalla**, no solo el canvas: con esquema `pointer` reenvía `pointerdown`/`pointermove` (sin `pointerup`) al canvas y el motor debe limitar las coordenadas fuera de él. El CSS del juego no pone nada interactivo sobre la capa ni `transform`/`filter`/`contain` en sus ancestros. Un esquema nuevo = variante de `TouchGestures` + manejador en `touch-surface`.
- Los motores **no deben filtrar `e.isTrusted`**: las teclas del mando son sintéticas. Leer `e.code`, no `e.key`.

## Datos y leaderboard

- El juego entra al catálogo **solo por migración**: `docs/neon/migrations/NNNN_seed_<slug>.sql` con `insert into public.games` (`id` = slug, `cat` y `color` = el par del mapa "Color por categoría" (`games_cat_color_check`), `cover` = `cover-<slug>`, `sort_order` = siguiente libre). Aplicar en la rama `develop` de Neon con el MCP de Neon (`prepare_database_migration`/`run_sql`, siempre con `branch_id` explícito); comprobar con `get_database_tables`.
- Sin cambios de esquema en `games`/`scores`/`game_stats`; si hace falta otro, es otra spec.
- Guardado con `POST /api/scores` (`ScoresService`) solo con sesión (el `player_name` lo pone el servidor desde `profiles`; el invitado juega pero no guarda); fallo → "NO SE PUDO GUARDAR · REINTENTA".
- Puntuación entera entre 0 y 1.000.000 (CHECK de BD); si el juego puede superar ese rango, decidirlo en la spec.
- Puntuación mínima para guardar: entrada del juego en `MIN_SCORE` de `src/lib/min-score.ts` (compartido por `GamePlayer` y `POST /api/scores`, que da 400 por debajo; sin entrada exige ≥1). Fijarla en la spec según la escala del juego (≈ una o dos acciones de puntuar, fácil de alcanzar); por debajo, el modal avisa y no guarda ni deja pendiente.
- Biblioteca, home, ficha, Salón y actividad leen de BD (`getGames`, `getGame`, `getTopScores`…) y no necesitan código nuevo.
- Portada `.cover-<slug>` en `src/globals.css`, distinguible de las existentes; aplicar `/frontend-design`.
- Sin service role key ni secretos en el repo.

## Color por categoría (SPEC 15)

El color no se elige: se deriva de `cat` con este mapa (fuente única en código: `CATEGORY_COLOR` de `src/lib/games.ts`; en BD lo impone `games_cat_color_check`). BD, tipos y CSS ya admiten las 11 categorías y colores, así que **no hay paso de ampliación de CHECK/tipos/CSS** por juego.

| Categoría  | Color     |
| ---------- | --------- |
| ARCADE     | `green`   |
| PUZZLE     | `cyan`    |
| SHOOTER    | `magenta` |
| VERSUS     | `yellow`  |
| RACING     | `orange`  |
| PLATFORMER | `violet`  |
| FIGHTING   | `red`     |
| MAZE       | `blue`    |
| SPORTS     | `lime`    |
| RHYTHM     | `pink`    |
| STRATEGY   | `silver`  |

Criterio de aceptación: la tarjeta de `/juegos` muestra el botón JUGAR con el color de su categoría.

## Criterios de aceptación genéricos (copiar y adaptar)

- [ ] `npm run build` y `npm run lint` sin errores.
- [ ] Migración presente en `docs/neon/migrations/` y aplicada en `develop` de Neon; `games` contiene la fila nueva con los datos de la spec.
- [ ] `/juegos` muestra la tarjeta con su portada; `/juegos/<slug>` carga y "JUGAR AHORA" lleva a `/juegos/<slug>/jugar`.
- [ ] El canvas arranca sin errores en la consola ni hydration warnings.
- [ ] Controles del juego funcionan; la página no hace scroll con las teclas del juego.
- [ ] PAUSA/REANUDAR congela y continúa; `Esc` y `P` hacen lo mismo; mantener pulsada la tecla no alterna; en game over no tienen efecto; el canvas no dibuja texto de pausa.
- [ ] Espacio con el foco en PAUSA/FIN no activa el botón.
- [ ] Condición de derrota del juego y FIN abren el modal "FIN DEL JUEGO" con la puntuación real; el canvas no dibuja "GAME OVER".
- [ ] "JUGAR DE NUEVO" reinicia el estado completo sin teclas pegadas.
- [ ] Guardar con nombre "TEST" inserta fila con `game_id = '<slug>'`; nombre vacío guarda `INVITADO`; muestra "PUNTUACIÓN GUARDADA_".
- [ ] La puntuación aparece en la ficha, el Salón (tab del juego) y la actividad de la home; la tarjeta muestra `best` y `plays` actualizados.
- [ ] "SALIR" y "VOLVER AL VAULT" no dejan listeners ni bucle activos (las flechas vuelven a hacer scroll).
- [ ] En desarrollo (StrictMode) hay una sola instancia y velocidad normal.
- [ ] A 375 px el canvas no desborda; la capa `touch-surface` solo aparece con `pointer: coarse`, los gestos de `touchGestures` manejan el juego (sin teclas pegadas al soltar) y CONTROLES muestra `controlsHelp`; en táctil entra a pantalla completa con el `orientation` del juego.
- [ ] En táctil, los gestos funcionan también fuera del canvas (márgenes y esquinas, vertical y horizontal) y PAUSA sigue respondiendo.
- [ ] Asteroids y los demás juegos registrados siguen funcionando igual.
- [ ] `docs/references/started-games/` no ha cambiado.
- [ ] Tras verificar, las filas de prueba de `scores` están borradas.
