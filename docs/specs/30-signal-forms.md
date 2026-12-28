# SPEC 30 — Formularios con Signal Forms

> **Estado:** ✅ Implementado
>
> **Depende de:** SPEC 25 (resto de pantallas), SPEC 26 (auth, guardado y contacto)
>
> **Fecha:** 2026-12-14
>
> **Objetivo:** Migrar los 8 formularios de la app y `auth-code-field` de signals a mano a Signal Forms de Angular (`@angular/forms/signals`), con errores por campo al tocar y al enviar.

---

## Por qué

- Cada formulario reimplementa estado, validación por campo (truco de "relleno válido" + `failingFields`), `aria-invalid`, `pending` y lectura de `(input)`: código repetido y frágil.
- Signal Forms es API estable en Angular 22 (`@publicApi 22.0`), zoneless y basada en signals, como el resto de la app.
- Permite errores por campo (touched + submit) sin lógica propia.

## Alcance

**Dentro:**

- `src/app/about/components/contact-form`.
- `src/app/auth/components/`: `auth-form`, `forgot-password`, `reset-password-form`, `verify-email`, `auth-code-field`.
- `src/app/profile/components/`: `profile-form`, `password-section`, `danger-zone`.
- Util compartida nueva `src/app/shared/utils/signal-forms.ts`.
- Specs `.spec.ts` de todas las piezas anteriores, actualizados en el mismo paso.

**Fuera:**

- Cambios en el BFF, en `src/lib/` (reglas y mensajes no cambian) o en los endpoints.
- Rediseño visual (solo se añaden los mensajes por campo con el estilo existente de error).
- Deuda de contraste de la SPEC 25 (`--ink-faint`).
- Validación asíncrona en cliente (p. ej. username libre): sigue resolviéndola el BFF.
- Reactive/template-driven forms: no se introducen.
- Buscador de `game-library`: filtro en vivo, sin envío ni validación.
- `<select>` de opciones de `game-player`: ajuste inmediato y genérico del motor.
- `<form method="dialog">` de `controls-help`: solo cierra el diálogo, sin campos.

## Modelo de datos

Sin datos persistentes nuevos. Modelos de formulario (signal por componente, `form(model, schema)`):

| Componente            | Modelo                                                                                 |
| --------------------- | -------------------------------------------------------------------------------------- |
| `contact-form`        | `{ name, email, message, website }` (`website` = honeypot)                             |
| `auth-form`           | `{ user, email, pass }` (`email` solo validado en pestaña "crear cuenta", `applyWhen`) |
| `forgot-password`     | `{ email }`                                                                            |
| `reset-password-form` | `{ email, code, pass, repeat }`                                                        |
| `verify-email`        | `{ code }`                                                                             |
| `profile-form`        | `{ username }`                                                                         |
| `password-section`    | `{ current, password, repeat }`                                                        |
| `danger-zone`         | `{ confirm }`                                                                          |

## Diseño de clases

- `shared/utils/signal-forms.ts` (funciones puras, sin estado):
  - `rule(fn: (v: string) => string | null)`: adapta una regla de `src/lib/` (que devuelve mensaje o `null`) a `validate()` → `{ kind: 'rule', message }`.
  - `focusFirstInvalid(host: HTMLElement)`: enfoca el primer `[aria-invalid="true"]` del formulario; se llama desde `onInvalid` dentro de `afterNextRender` (antes de repintar el atributo aún no está).
  - `serverError(error)`: envuelve `apiErrorMessage` para el bloque general.
- Cada componente:
  - Un `form()` con su schema.
  - `[formField]` en cada input.
  - `submit(form, { action, onInvalid })` en `(submit)`.
  - `pending` = `form().submitting()`.
  - Mantiene su responsabilidad actual (UI y llamada al servicio); sin servicios nuevos.
- `auth-code-field` implementa `FormValueControl<string>` (`value = model('')`; `invalid`/`disabled`/`touched` como inputs del contrato; output `touch` en `blur`; método `focus()`); conserva `resendable`/`resending`/`resend`.
- Dependencias: componentes → `@shared/utils/signal-forms`, `@/lib/*` (reglas), servicios existentes. Sin dependencias entre funcionalidades.

## Comportamiento (UX)

- Error de campo visible si el campo es inválido y (`touched` o se intentó enviar):
  - `<p id="<form>-<campo>-error" class="field-error">` bajo el input, enlazado con `aria-describedby`.
  - `aria-invalid` se enlaza a mano (`[formField]` no lo pone), con la misma condición que el mensaje.
- Bloque `role="alert"` existente solo para errores del servidor.
- Enviar con errores:
  - `submit()` marca todo como touched.
  - No llama al servicio.
  - Se enfoca el primer campo inválido.
- Se conservan:
  - Temblor del contacto con campos vacíos.
  - Honeypot `website`.
  - Reset tras envío.
  - `linkedSignal` de valores iniciales (email en reset, username en perfil).
  - Flujos de verificación y foco/atrape del modal de `danger-zone`.
- Mensajes: los mismos textos de `src/lib/` (`EMAIL_ERROR`, `PASSWORD_ERROR`, `OTP_ERROR`, `USERNAME_ERROR`, contacto vía `validateContact`, salvo el campo vacío) y "Las contraseñas no coinciden." / "El usuario no coincide.".
- Contacto, campo vacío: mensaje propio en `contact-form` ("Introduce tu nombre.", "Introduce tu correo electrónico.", "Escribe tu mensaje."); el BFF no cambia.
- Contraseña actual vacía: mensaje propio en `password-section` ("Introduce tu contraseña actual."); el BFF no cambia.

## Plan de implementación

1. **Util compartida y piloto en contacto.**
   - **Acciones:**
     - Consultar con `ctx7` la doc de Signal Forms de Angular 22 (`form`, `validate`, `submit`, `FormField`, `FormValueControl`).
     - Crear `src/app/shared/utils/signal-forms.ts` (`rule`, `focusFirstInvalid`, `serverError`) + `signal-forms.spec.ts`.
     - Migrar `contact-form` (`.ts`/`.html`, CSS de `.field-error`) y su `.spec.ts`; validación por campo con `validateContact` + relleno válido dentro de `validate()`.
   - **Verificaciones:**
     - `ng test --watch=false` en verde para `signal-forms` y `contact-form`.
     - `/about`: tocar y salir de un campo vacío muestra su error.
     - `/about`: enviar vacío tiembla y enfoca NOMBRE.
     - `/about`: envío correcto muestra la terminal de confirmación.
2. **Perfil.**
   - **Acciones:**
     - Migrar `profile-form`, `password-section` (regla `repeat` con `validate` que lee `valueOf(password)`) y `danger-zone` (regla "coincide con `username()`").
     - Actualizar sus `.spec.ts`.
   - **Verificaciones:**
     - `ng test --watch=false` en verde para las tres piezas.
     - `/perfil` con sesión: username inválido muestra error bajo el campo.
     - `/perfil`: contraseñas distintas → error en REPETIR.
     - `/perfil`: el modal de borrado mantiene foco atrapado y cierra con `Esc`.
3. **`auth-code-field` como control y verificación de correo.**
   - **Acciones:**
     - `auth-code-field` implementa `FormValueControl<string>`; quitar `invalid`/`describedBy` manuales si los cubre el contrato (mantener `describedBy` si `[formField]` no lo aporta).
     - Migrar `verify-email` con `[formField]` sobre `app-auth-code-field`.
     - Actualizar ambos `.spec.ts`.
   - **Verificaciones:**
     - `ng test --watch=false` en verde.
     - Pantalla "Confirma tu correo": solo admite dígitos.
     - Código de 5 dígitos → `OTP_ERROR` bajo el campo.
     - Reenviar código sigue funcionando.
4. **Acceso, recuperar y restablecer.**
   - **Acciones:**
     - Migrar `auth-form` (schema con `applyWhen` según pestaña; al cambiar de pestaña se resetea `touched`), eliminando `failingFields` y las constantes de relleno.
     - Migrar `forgot-password` y `reset-password-form` (code con `auth-code-field`, `repeat` cruzado).
     - Actualizar sus `.spec.ts` (el 403 `needsVerification` sigue abriendo "Confirma tu correo").
   - **Verificaciones:**
     - `ng test --watch=false` en verde.
     - `/login`: registro con email inválido → error bajo CORREO.
     - `/login`: acceso correcto navega a `/`.
     - Recuperación de contraseña por código completa de principio a fin.
5. **Verificación final y docs.**
   - **Acciones:**
     - Ejecutar `ng build && ng test --watch=false && ng lint` y corregir.
     - Revisar con Playwright MCP `/about`, `/login` y `/perfil` (teclado y `aria-invalid`/`aria-describedby`).
     - Actualizar `CLAUDE.md` (Stack: formularios con Signal Forms) y `README.md`.
     - Estado → Implementado.
   - **Verificaciones:**
     - `ng build && ng test --watch=false && ng lint` sin errores y cobertura ≥80 %.
     - `git grep -n "failingFields" src/app` sin resultados.

## Criterios de aceptación

- [x] Los 8 formularios usan `form()` + `[formField]` + `submit()` de `@angular/forms/signals`; ningún `(input)` manual para valores.
- [x] `auth-code-field` implementa `FormValueControl<string>` y se enlaza con `[formField]`.
- [x] La validación por campo usa solo reglas y mensajes de `src/lib/`; ningún mensaje duplicado (excepción: "Las contraseñas no coinciden." y "El usuario no coincide.", literales también en el BFF, y los de campo vacío del contacto y de la contraseña actual, solo en cliente).
- [x] El error de campo aparece tras `blur` o intento de envío; nunca antes.
- [x] Enviar inválido no llama al servicio y enfoca el primer campo inválido.
- [x] Los errores del servidor siguen en el bloque `role="alert"`.
- [x] Temblor y honeypot del contacto se mantienen.
- [x] `pending` deshabilita el botón y evita doble envío.

**Accesibilidad (WCAG 2.2 AA):**

- [x] Cada campo con error tiene `aria-invalid="true"` y `aria-describedby` apuntando a su mensaje.
- [x] Todos los campos con `<label for>`, foco visible y flujo completo con teclado.
  - Sin verificar: `/perfil` sin revisar en navegador (sin sesión); `/about`, `/login` y `/auth/reset-password` sí.
- [x] Mensajes de campo con contraste ≥4.5:1 (sin usar `--ink-faint`).
- [x] Objetivos táctiles ≥24×24 px (sin cambios de tamaño).
  - Sin verificar: `/perfil` sin medir (sin sesión); medidos en `/about`, `/login` y `/auth/reset-password`, y no se cambió ningún tamaño.

**Final:**

- [x] `ng build && ng test --watch=false && ng lint` sin errores.

## Plan de tests

| Pieza                                     | Casos                                                                                        |
| ----------------------------------------- | -------------------------------------------------------------------------------------------- |
| `signal-forms`                            | `rule` devuelve error/`null`; `focusFirstInvalid` enfoca el primero y no falla sin inválidos |
| `contact-form`                            | error tras blur; envío vacío → temblor + foco; honeypot se envía; error servidor; reset      |
| `profile-form`                            | username inválido; sin cambios; 409 del servidor                                             |
| `password-section`                        | actual vacía; contraseña débil; `repeat` distinta; éxito limpia                              |
| `danger-zone`                             | no coincide (mayúsculas/espacios); éxito emite `deleted`; error servidor                     |
| `auth-code-field`                         | solo dígitos, máx. 6; `touched` al blur; reenviar                                            |
| `verify-email`                            | código corto; éxito; reenvío                                                                 |
| `auth-form`                               | pestañas cambian reglas; login/registro; 403 `needsVerification`; email solo en registro     |
| `forgot-password` / `reset-password-form` | email inválido; código; contraseñas distintas; éxito                                         |

## Decisiones

- **Todo en una spec**, un paso por funcionalidad: patrón homogéneo; descartado piloto parcial o dos specs.
- **Validación con `validate()` sobre `src/lib/`**: fuente única con el BFF; descartado usar `required`/`email`/`pattern` nativos (podrían divergir del servidor).
- **Errores por campo al tocar + enviar** (cambio de UX elegido): descartado mantener solo el mensaje único al enviar.
- **Mensaje bajo cada campo**: descartado el bloque único.
- **`submit(form, action)`** de Signal Forms: descartado handler propio.
- **`auth-code-field` como `FormValueControl`**: descartado puentearlo a mano.
- **Foco al primer inválido** al enviar: mejora de a11y añadida.
- Sin cambios en `src/lib/`: el truco de relleno válido para contacto queda encapsulado en su `validate()`.

## Riesgos

- API de Signal Forms reciente: posibles diferencias entre la doc y 22.3 → consultar `ctx7` y los tipos de `node_modules/@angular/forms/types/signals.d.ts`.
- `/about` se prerenderiza: el `form()` no debe tocar el DOM en SSR (`focusFirstInvalid` solo en el navegador, tras un evento).
- Los tests existentes asumen `(input)` y un solo mensaje: se reescriben en el mismo paso; vigilar cobertura ≥80 %.
- `auth-form` con validación condicional por pestaña: riesgo de errores "fantasma" al cambiar de pestaña → resetear `touched`.
