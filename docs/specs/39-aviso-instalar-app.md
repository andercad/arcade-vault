# SPEC 39 — Aviso para instalar la app

> **Estado:** ✅ Implementado
>
> **Depende de:** SPEC 31 (PWA instalable y offline), SPEC 32 (cola de puntuaciones offline)
>
> **Fecha:** 2026-12-28
>
> **Objetivo:** Ofrecer la instalación de la PWA con un aviso que no insiste y una opción fija "Instalar app", para que quien no conoce el icono del navegador pueda instalarla.

---

## Por qué

- La app es instalable (SPEC 31), pero muchos usuarios no saben que el icono del navegador la instala.
- La SPEC 31 dejó fuera el botón propio porque `beforeinstallprompt` no existe en iOS ni Firefox.
  - En iOS se resuelve con instrucciones.
  - En Firefox para Android y Windows se resuelve con instrucciones.
  - En Firefox para Mac y Linux no se ofrece nada: no tiene instalación propia.

## Alcance

**Dentro:**

- Aviso no modal con "INSTALAR" y "AHORA NO".
  - Aparece a partir de la primera partida terminada, fuera del reproductor.
  - Tras un rechazo reaparece a los 30 días; con 3 rechazos no vuelve a salir.
- Instrucciones para iPhone y iPad en lugar del botón "INSTALAR".
- Instrucciones para Firefox en Android y en Windows (143 o posterior), igual que en iOS.
- Opción fija "Instalar app" en el menú móvil y en el pie, solo si se puede instalar.
- `.spec.ts` de cada pieza nueva o modificada.
- `CLAUDE.md` y `README.md` actualizados.

**Fuera:**

- Métricas de instalación.
- Capturas (`screenshots`) en el manifest.
- Instrucciones para Firefox en Mac y Linux, y para Safari de Mac.
- Extensiones de terceros para instalar.
- Cambios en el service worker o en `ngsw-config.json`.

## Modelo de datos

**localStorage** — `av_install_prompt`: `{ v: 1, played: boolean, dismissals: number, lastDismissedAt: string | null }`.

- Sin datos personales; no depende de la sesión.
- Versión distinta o JSON inválido → estado inicial (`played: false`, `dismissals: 0`, `lastDismissedAt: null`).

**Tipos** — `src/app/shared/models/install.ts`:

- `InstallState` (lo guardado).
- `InstallMode` (`'prompt' | 'ios' | 'firefox-android' | 'firefox-windows' | null`).
- `BeforeInstallPromptEvent` (`lib.dom` no lo declara).

## Diseño de clases

| Pieza                                                            | Responsabilidad                                                                                                                     | Depende de                                                                                 |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `shared/services/install-prompt.store.ts` (`InstallPromptStore`) | Leer y escribir `av_install_prompt` con validación; no-op en servidor; nunca lanza                                                  | `PLATFORM_ID`, `DOCUMENT`                                                                  |
| `shared/services/install.service.ts` (`InstallService`)          | Captura `beforeinstallprompt` y `appinstalled`; signals `mode` y `shouldOffer`; `watch()`, `install()`, `dismiss()`, `markPlayed()` | `InstallPromptStore`, `DOCUMENT`, `PLATFORM_ID`                                            |
| `shared/utils/standalone.ts`                                     | `true` si la app corre instalada; sustituye la comprobación privada de `FullscreenService`                                          | –                                                                                          |
| `shared/components/install-notice`                               | Pinta el aviso; lo oculta en el reproductor o si hay otro aviso                                                                     | `InstallService`, `Router`, `NetworkStatusService`, `AppUpdateService`, `ScoreSyncService` |
| `shared/components/install-button`                               | "Instalar app" del menú móvil y del pie; en iOS y Firefox despliega las instrucciones                                               | `InstallService`                                                                           |
| `app.config.ts` (modificado)                                     | `provideAppInitializer(() => inject(InstallService).watch())`                                                                       | `InstallService`                                                                           |
| `app.html`, `nav.html` (modificados)                             | Montan el aviso y el botón                                                                                                          | –                                                                                          |
| `play/components/game-player` (modificado)                       | `onGameOver` llama a `markPlayed()` antes de comprobar la puntuación mínima                                                         | `InstallService`                                                                           |

Reglas de `mode`:

- `null` si ya corre instalada (`display-mode: standalone` o `navigator.standalone`).
- `'prompt'` si hay un evento capturado.
- `'ios'` en iPhone y iPad, incluido el iPad que se identifica como Mac (`maxTouchPoints > 1`).
- `'firefox-android'` en Firefox para Android.
- `'firefox-windows'` en Firefox 143 o posterior para Windows.
- `null` en el resto y en el servidor.
- En Firefox, `display-mode: minimal-ui` también cuenta como instalada.

Reglas de `shouldOffer`:

- `mode` no nulo.
- `played` verdadero.
- Menos de 3 rechazos.
- Sin rechazos, o 30 días o más desde el último.

Reglas de instalación:

- `install()` solo se llama desde un clic.
- El evento sirve una vez y se descarta después.
- Cuenta como rechazo:
  - "AHORA NO".
  - Cancelar el diálogo nativo abierto desde el aviso.
- Cancelar el diálogo abierto desde la opción fija no cuenta.
- `appinstalled` oculta el aviso y la opción fija.

## Comportamiento (UX)

| Situación                               | Aviso                                                                                               | Opción fija                                |
| --------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| Chrome, Edge o Android sin instalar     | "INSTALA ARCADE VAULT · JUEGA A PANTALLA COMPLETA Y SIN CONEXIÓN" + "INSTALAR" y "AHORA NO"         | "Instalar app" abre el diálogo nativo      |
| iPhone o iPad sin instalar              | "PULSA COMPARTIR Y LUEGO «AÑADIR A PANTALLA DE INICIO»" + "AHORA NO"                                | "Instalar app" despliega las instrucciones |
| Firefox para Android sin instalar       | "ABRE EL MENÚ ⋮ Y PULSA «AÑADIR A PANTALLA DE INICIO»" + "AHORA NO"                                 | "Instalar app" despliega las instrucciones |
| Firefox para Windows (143+)             | "PULSA EL ICONO DE APP WEB EN LA BARRA DE DIRECCIONES Y «AÑADIR A LA BARRA DE TAREAS»" + "AHORA NO" | "Instalar app" despliega las instrucciones |
| Firefox para Mac o Linux, Safari de Mac | No sale                                                                                             | No sale                                    |
| App instalada                           | No sale                                                                                             | No sale                                    |

- El aviso va arriba, con el estilo de `update-notice`.
- Nunca se apila: espera si hay banda sin conexión, aviso de versión nueva o aviso de puntuaciones.
- Invitados y usuarios con sesión ven lo mismo.

## Accesibilidad (WCAG-2.2-AA)

- [x] El aviso usa una región `role="status"` siempre presente y no roba el foco.
- [x] "INSTALAR", "AHORA NO" e "Instalar app" son `<button>` nativos, alcanzables con Tab y con foco visible.
- [x] Objetivo táctil ≥24×24 px.
- [x] Contraste ≥4.5:1, sin `--ink-faint`.
- [x] La opción fija expone `aria-expanded` cuando despliega las instrucciones (iOS y Firefox).
- [x] En el menú móvil cerrado, la opción fija no es alcanzable (`inert`, como el resto del panel).
- [x] axe sin incidencias nuevas respecto a la deuda aceptada de la SPEC 25.

## Plan de tests

| Pieza                  | Casos y límites                                                                                                                                                                                                                                       |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `InstallPromptStore`   | escribir y leer; JSON roto o `v` distinto → estado inicial; storage que lanza no rompe; servidor no-op                                                                                                                                                |
| `InstallService`       | captura el evento con `preventDefault`; 29 días no, 30 sí; 3 rechazos nunca; sin partida no; instalada → `null`; iPhone e iPad → `'ios'`; Firefox Android, Windows 142/143, Mac y Linux; `minimal-ui`; `install` aceptado y cancelado; `appinstalled` |
| `standalone`           | `display-mode: standalone`; `navigator.standalone`; navegador normal                                                                                                                                                                                  |
| `InstallNotice`        | texto de `prompt`, `ios` y los dos de Firefox; "AHORA NO"; oculto en el reproductor; oculto con cada uno de los otros avisos                                                                                                                          |
| `InstallButton`        | sin `mode` no pinta; `prompt` llama a `install`; `ios` y Firefox despliegan y pliegan                                                                                                                                                                 |
| `GamePlayerComponent`  | `markPlayed` al terminar, también por debajo del mínimo; no al salir sin terminar                                                                                                                                                                     |
| `FullscreenService`    | sigue en verde usando la utilidad nueva                                                                                                                                                                                                               |
| `NavComponent` / `App` | montan la opción fija y el aviso                                                                                                                                                                                                                      |

## Plan de implementación

1. **Estado y servicio de instalación.**
   - **Acciones:**
     - Crear `src/app/shared/models/install.ts`.
     - Crear `src/app/shared/utils/standalone.ts` y usarlo en `src/app/play/services/fullscreen.ts`.
     - Crear `install-prompt.store.ts` e `install.service.ts` en `src/app/shared/services/`, con sus `.spec.ts`.
     - Añadir las piezas a sus barriles.
   - **Verificaciones:**
     - `ng test --watch=false` en verde, incluidos los de `FullscreenService`.
     - `ng lint` sin errores.

2. **Aviso de instalar.**
   - **Acciones:**
     - Crear `src/app/shared/components/install-notice/` y montarlo en `src/app/app.html`.
     - Registrar `InstallService.watch()` en `src/app/app.config.ts`.
     - Llamar a `markPlayed()` en `onGameOver` de `game-player`.
   - **Verificaciones:**
     - Tests de `InstallNotice` y `GamePlayerComponent` en verde.
     - Build en `:4300` con `beforeinstallprompt` simulado: jugar, FIN y salir → aviso visible.
     - "AHORA NO" y recargar → no sale.
     - Con el reloj 30 días adelante → vuelve a salir.

3. **Opción fija.**
   - **Acciones:**
     - Crear `src/app/shared/components/install-button/`.
     - Montarlo en el panel móvil de `nav.html` y en el pie de `app.html`.
   - **Verificaciones:**
     - Tests de `InstallButton` y `NavComponent` en verde.
     - `/` a 390×844 y 1280×800 con evento simulado → opción visible y sin desbordamiento.
     - Con agente de usuario de iPhone → instrucciones, sin diálogo nativo.
     - En Firefox → sin aviso ni opción (ampliado en el paso 4).

4. **Instrucciones para Firefox.**
   - **Acciones:**
     - Ampliar `InstallMode` e `InstallService` con `firefox-android` y `firefox-windows`.
     - Mostrar sus instrucciones en `install-notice` e `install-button`.
     - Actualizar los `.spec.ts`.
   - **Verificaciones:**
     - `ng test --watch=false` y `ng lint` sin errores.
     - Firefox de Playwright en Windows → instrucciones, sin botón "INSTALAR".
     - Agente de usuario de Firefox para Android → instrucciones del menú.
     - Agente de usuario de Firefox para Mac y Linux → sin aviso ni opción.

5. **Docs y cierre.**
   - **Acciones:**
     - Actualizar `CLAUDE.md` y `README.md`.
     - Estado → Implementado.
   - **Verificaciones:**
     - `ng build && ng test --watch=false && ng lint` sin errores (cobertura ≥80 %).
     - Instalación real en Chrome de escritorio y Android en `arcade-vault-dev`, por el usuario (`docs/references/deploy/dev-runbook.md`).
     - Firefox real en Windows y Android, por el usuario: texto del menú y detección de app instalada.

Un commit por paso (`39-aviso-instalar-app: Paso N`).

## Criterios de aceptación

- [x] Sin ninguna partida terminada no aparece el aviso.
- [x] Tras terminar una partida y salir del reproductor, aparece el aviso donde se puede instalar.
- [x] El aviso nunca aparece dentro del reproductor.
- [x] Tras un rechazo no vuelve a salir antes de 30 días.
- [x] Tras 3 rechazos no vuelve a salir.
- [x] "INSTALAR" abre el diálogo nativo del navegador.
- [x] En iPhone y iPad se muestran las instrucciones y no hay botón "INSTALAR".
- [x] En Firefox para Android y Windows se muestran sus instrucciones y no hay botón "INSTALAR".
- [x] En la app instalada no hay aviso ni opción fija.
- [x] "Instalar app" está en el menú móvil y en el pie cuando se puede instalar, aunque el aviso se haya rechazado.
- [x] El aviso no se apila con la banda sin conexión, el de versión nueva ni el de puntuaciones.
- [x] Criterios de accesibilidad de la sección anterior cumplidos.
- [x] `ng build && ng test --watch=false && ng lint` sin errores (`verify`).

## Decisiones

| Decisión                                   | Motivo                                  | Descartado                                        |
| ------------------------------------------ | --------------------------------------- | ------------------------------------------------- |
| Primer aviso tras una partida              | El usuario ya conoce la web             | Primera o segunda visita                          |
| 30 días y máximo 3 rechazos                | Recuerda sin cansar                     | Cada 7 días; cada 30 sin límite                   |
| Instrucciones en iOS                       | El navegador no permite botón           | Ofrecer solo donde hay botón                      |
| Instrucciones en Firefox Android y Windows | Permite instalar, aunque sin botón      | No ofrecer nada en Firefox                        |
| Aviso y opción fija                        | Quien rechaza puede instalar después    | Solo aviso; solo opción fija; dejarlo como estaba |
| Cancelar desde la opción fija no cuenta    | El usuario la abrió por voluntad propia | Contarlo como rechazo                             |
| Aviso arriba, como `update-notice`         | Coherente con los avisos existentes     | Modal; hoja inferior                              |

## Riesgos

| Riesgo                                                                     | Mitigación                                                           |
| -------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Chrome emite `beforeinstallprompt` antes de arrancar Angular y se pierde   | Comprobar en el build; si ocurre, captura mínima en `src/index.html` |
| Tras cancelar el diálogo nativo, Chrome tarda en volver a emitir el evento | Aceptado: la opción fija desaparece mientras tanto                   |
| La app instalada con Firefox no se detecta y sigue viendo la oferta        | Probar en dispositivo; "AHORA NO" y 3 rechazos como límite           |
| Firefox de Microsoft Store puede no tener apps web y no se distingue       | Aceptado                                                             |
| Cambian los textos de los menús de Firefox                                 | Comprobarlos en dispositivo                                          |
| Borrar los datos del navegador reinicia los rechazos                       | Aceptado                                                             |
