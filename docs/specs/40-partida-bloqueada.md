# SPEC 40 — Partida bloqueada: atrás, reentrada y zoom

> **Estado:** ✅ Implementado
>
> **Depende de:** SPEC 34 (modo inmersivo y pantalla completa), SPEC 38 (salida a vertical y pausa unificada)
>
> **Fecha:** 2026-12-31
>
> **Objetivo:** Que de una partida solo se salga con los botones de la app, que al juego solo se entre con JUGAR y que no haya zoom mientras se juega.

---

## Por qué

- El atrás del móvil saca del juego y deja la web en vertical, con zoom y sin control (p. ej. Frogger).
- `game-player` llamaba a `fullscreen.exit()` en `NavigationStart`: cualquier atrás soltaba la orientación.
- `/juegos/:id/jugar` quedaba en el historial y no tenía guards: el atrás volvía a meter en el juego.
- Solo `touch-surface` tenía `touch-action: none`: HUD, overlays y márgenes admitían pellizco.
- Al perder la pantalla completa la partida seguía en marcha.

## Alcance

**Dentro:**

- Atrás/adelante anulado durante la partida (escritorio y táctil), con menú de pausa.
- Entrada al reproductor solo navegando dentro de la app.
- SALIR y los enlaces del modal de fin no dejan el juego en el historial.
- Táctil: pausa al perder la pantalla completa; REANUDAR la recupera.
- Zoom bloqueado solo en el reproductor.
- `docs/scripts/perf.mjs`: entrar por el detalle y JUGAR.

**Fuera:**

- Pantalla completa en escritorio.
- Bloqueo de zoom en el resto de la web.
- Cambios en motores, `manifest.webmanifest`, BD o producción.
- Impedir cerrar la pestaña, recargar o saltar varias entradas del historial.

## Modelo de datos

Sin BD ni persistencia. Solo estado en memoria:

| Estado                     | Dónde            | Uso                                                |
| -------------------------- | ---------------- | -------------------------------------------------- |
| `entryUrl: string \| null` | `PlayNavigation` | decidir cómo sale SALIR                            |
| `leavingState: boolean`    | `PlayNavigation` | permiso de un solo uso para el `popstate` de SALIR |
| `needsFullscreen: boolean` | `game-player`    | REANUDAR debe recuperar la pantalla completa       |
| `startAttempt: number`     | `game-player`    | anular arranques pendientes                        |

```ts
interface BackBlocker {
  blockBack(): boolean;
}
```

## Comportamiento

| Situación                                 | Resultado                                                                      |
| ----------------------------------------- | ------------------------------------------------------------------------------ |
| Atrás jugando                             | Sigue en el juego, en su orientación, con menú de pausa                        |
| Atrás en PREPÁRATE                        | Abre el menú de pausa (tiene SALIR)                                            |
| Atrás en el modal de fin                  | No hace nada; se sale con sus botones                                          |
| Atrás en carga, error o 404               | Sale normal (no hay partida)                                                   |
| Se pierde la pantalla completa (táctil)   | Pausa; REANUDAR vuelve a entrar y rebloquea la orientación                     |
| Atrás/adelante hacia un juego ya cerrado  | No entra; muestra el detalle                                                   |
| Recargar o escribir la URL `/jugar`       | Va al detalle del juego                                                        |
| JUGAR AHORA o "jugar" de un ranking vacío | Entra                                                                          |
| JUGAR pulsado antes de hidratar           | Entra (repetición de eventos, o pasando por el detalle si hubo carga completa) |

## Diseño de clases

| Pieza                                                 | Responsabilidad                                                              | Dependencias                                      |
| ----------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------- |
| `play/services/play-navigation.ts` (`PlayNavigation`) | Recordar la URL de entrada, `leave(gameId)`, entrada diferida tras redirigir | `Router`, `Location`, `DOCUMENT`                  |
| `play/guards/play-entry.guard.ts` (`playEntryGuard`)  | Redirigir al detalle si se llega por historial, recarga o URL                | `Router`, `PlayNavigation`                        |
| `play/guards/play-exit.guard.ts` (`playExitGuard`)    | Anular `popstate` con partida                                                | `Router`, `PlayNavigation`, `BackBlocker`         |
| `play/services/zoom-lock.ts` (`ZoomLock`)             | `lock()` devuelve la función que lo deshace                                  | `DOCUMENT`                                        |
| `play-page` (modificado)                              | `blockBack()`: delega en el reproductor si está montado                      | `game-player`                                     |
| `game-player` (modificado)                            | `handleBack()`, pausa al perder pantalla completa, SALIR con `leave()`, zoom | `PlayNavigation`, `ZoomLock`, `FullscreenService` |
| `app.config.ts` (modificado)                          | `canceledNavigationResolution: 'computed'`                                   | –                                                 |

- `computed` es necesario: con `replace` (por defecto) cada atrás anulado sobrescribe el historial.
- `exit()` pasa a `GuardsCheckEnd` con `shouldActivate` y destino fuera del reproductor:
  - una navegación anulada no gira la pantalla;
  - la navegación con la que el router restaura el historial tampoco.
- Extensión: otra página que retenga el atrás implementa `BackBlocker`.

## Plan de implementación

1. **Entrada solo con el botón.**
   - **Acciones:**
     - Crear `PlayNavigation`, `playEntryGuard`, barriles y specs; `canActivate` en `app.routes.ts`.
     - `docs/scripts/perf.mjs`: abrir el detalle y pulsar JUGAR.
   - **Verificaciones:**
     - `ng test --watch=false` con los casos de botón, `popstate`, URL directa y clic antes de hidratar.
     - `npm run perf` arranca un juego.
2. **Atrás bloqueado y salida limpia.**
   - **Acciones:**
     - Crear `playExitGuard`; `canDeactivate` y opción `computed`.
     - `play-page`: `blockBack()` delega en el reproductor.
     - `game-player`: `GuardsCheckEnd`, SALIR como `<button>`, `replaceUrl` en los enlaces del modal.
   - **Verificaciones:**
     - Spec con router real: atrás repetido no cambia la URL; SALIR y enlaces salen; el atrás posterior no entra al juego.
3. **Pérdida de pantalla completa.**
   - **Acciones:**
     - `game-player`: pausar cuando `fullscreen.active()` pasa de `true` a `false` en táctil; REANUDAR reentra solo en ese caso.
   - **Verificaciones:**
     - Specs de pérdida, reanudación y PWA (`active` siempre `false`, no pausa).
4. **Zoom bloqueado.**
   - **Acciones:**
     - Crear `ZoomLock` y activarlo mientras viva `game-player`.
     - `src/globals.css`: `html:has(.av-player) { touch-action: pan-x pan-y; }`.
   - **Verificaciones:**
     - Specs de aplicar y restaurar; al salir, el viewport vuelve al original.
5. **Docs y cierre.**
   - **Acciones:**
     - Actualizar `CLAUDE.md` y `README.md`.
     - Agentes y plantillas que abren `/jugar` por URL (`mobile-porter`, `skin-designer`, `add-game`): entrar por el detalle y JUGAR.
   - **Verificaciones:**
     - `ng build && ng test --watch=false && ng lint`; cobertura ≥80 %.

## Criterios de aceptación

- [x] Atrás repetido durante la partida no sale y deja el menú de pausa.
- [x] Atrás/adelante nunca vuelve a meter en un juego cerrado.
- [x] Recargar o escribir `/jugar` lleva al detalle.
- [x] SALIR, VOLVER AL VAULT y SALÓN DE LA FAMA salen.
- [x] Atrás en el modal de fin no hace nada.
- [x] Táctil: perder la pantalla completa pausa; REANUDAR la recupera y arranca.
- [x] Sin zoom en el reproductor; al salir se restaura.
- [x] Android real (pestaña y PWA), Frogger: atrás no cambia a vertical; pellizco y doble toque no hacen zoom.
- [x] `ng build && ng test --watch=false && ng lint` sin errores, cobertura ≥80 %.

### Accesibilidad (WCAG 2.2 AA)

- [x] Tras el atrás, el foco va a REANUDAR.
- [x] SALIR es un `button` nativo, con nombre visible, en el mismo orden de Tab.
- [x] El teclado no queda atrapado: `Esc` reanuda y SALIR sigue disponible.
- [x] Excepción documentada a 1.4.4 (cambio de tamaño): zoom bloqueado solo en el reproductor.

## Plan de tests

| Spec                       | Casos                                                                                    | Límites                                                                                                 |
| -------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `play-navigation.spec.ts`  | SALIR vuelve atrás o reemplaza; `openedByOwnLink`; entrada diferida                      | SALIR repetido; permiso que caduca; referrer vacío o de otro origen; recarga e historial                |
| `play-entry.guard.spec.ts` | botón, URL directa, clic antes de hidratar                                               | atrás hacia partida cerrada                                                                             |
| `play-exit.guard.spec.ts`  | atrás, enlaces, SALIR                                                                    | atrás repetido; sin partida (carga, error, 404)                                                         |
| `zoom-lock.spec.ts`        | aplicar y restaurar                                                                      | sin meta viewport                                                                                       |
| `play-page.spec.ts`        | `blockBack` con partida                                                                  | id desconocido                                                                                          |
| `game-player.spec.ts`      | `handleBack`, pérdida y recuperación de pantalla completa, SALIR, zoom, `GuardsCheckEnd` | atrás en PREPÁRATE, en el modal de fin, con la ayuda abierta y durante la recuperación; PWA; escritorio |

## Decisiones

| Decisión                                                 | Motivo                                            | Descartado                              |
| -------------------------------------------------------- | ------------------------------------------------- | --------------------------------------- |
| Atrás abre la pausa                                      | elección del usuario                              | salir con confirmación                  |
| Pantalla completa forzada solo en móvil                  | elección del usuario                              | forzarla en escritorio (SPEC 38)        |
| Zoom bloqueado solo en el reproductor                    | WCAG 1.4.4 en el resto de la web                  | bloquearlo en toda la web               |
| SALIR con `location.back()` si se entró desde el detalle | no duplica el detalle                             | `navigate` siempre                      |
| `canceledNavigationResolution: 'computed'`               | un atrás anulado restaura el historial            | `replace` (por defecto): lo sobrescribe |
| `exit()` en `GuardsCheckEnd`                             | no gira la pantalla si la navegación se anula     | `NavigationStart` (SPEC 38)             |
| `canActivate` con redirección al detalle                 | la URL `/jugar` siempre lleva a una pantalla útil | 404 o redirigir a inicio                |
| Meta viewport + `gesturestart` + `touch-action`          | iOS ignora `user-scalable`                        | solo meta viewport                      |

## Riesgos

| Riesgo                                                           | Mitigación                                                        |
| ---------------------------------------------------------------- | ----------------------------------------------------------------- |
| En pestaña de Android el primer atrás quita la pantalla completa | se pausa y REANUDAR la recupera                                   |
| Chrome puede saltarse entradas añadidas sin interacción          | el toque en PREPÁRATE activa el documento; probar en Android real |
| iPhone sin pantalla completa de elementos                        | allí aplican atrás, reentrada y zoom                              |
| Lighthouse avisa del viewport sin zoom                           | excepción documentada                                             |
| `computed` afecta a todo el router                               | probar login y perfil                                             |

## Qué no está en esta spec

- Pantalla completa en escritorio.
- Bloqueo de zoom fuera del reproductor.
- Cambios en motores, manifest, BD o producción.
- Impedir cerrar la pestaña, recargar o saltar varias entradas del historial.

Cada uno, si llega, va en su propia spec.
