# SPEC-036 — Cascada al borrar un usuario en Neon Auth

> **Estado:** ✅ Implementado
>
> **Depende de:** 22, 23
>
> **Fecha:** 2026-12-14
>
> **Objetivo:** al borrar un usuario en Neon Auth (consola de Neon u otra vía), se borran su `profiles` y sus `scores`.

## Por qué

- La migración `0003` quitó las FK hacia `neon_auth."user"` (esquema gestionado por Neon).
- Solo `DELETE /api/profile` limpiaba a mano.
- Borrar desde la admin de Neon dejaba `profiles` y `scores` huérfanos (el ranking seguía mostrando al usuario).

## Alcance

- **Dentro:**
  - Migración `0004`: FK `on delete cascade` en `profiles.id` y `scores.user_id` hacia `neon_auth."user"(id)`.
  - Limpieza de huérfanos previos dentro de la migración.
  - Runbook de prod y comprobación en `neon-verify.sql`.
- **Fuera:**
  - Triggers o limpieza periódica en el BFF.
  - Cambios de código (`DELETE /api/profile` sigue borrando primero en Neon; es idempotente y compatible).

## Plan de implementación

1. **Migración 0004 en dev.**
   - **Acciones:**
     - Crear `docs/neon/migrations/0004_fk_neon_auth_cascade.sql`.
     - Aplicarla en la rama `develop` con el rol propietario.
   - **Verificaciones:**
     - `pg_constraint` muestra `profiles_id_fkey` y `scores_user_id_fkey` con `ON DELETE CASCADE`.
     - En transacción con rollback, borrar un usuario de `neon_auth."user"` borra su perfil y sus scores; las scores con `user_id` NULL permanecen.
     - `POST /api/scores` y el primer login siguen funcionando (el perfil se crea después del usuario).

2. **Prod y documentación.**
   - **Acciones:**
     - Añadir la `0004` a `docs/references/deploy/prod-runbook.md` (aplicación manual en `production`).
     - Añadir las dos FK a `docs/references/deploy/neon-verify.sql`.
     - Actualizar `CLAUDE.md` y `README.md` (Datos: FK con cascade en lugar de "sin FK").
   - **Verificaciones:**
     - `neon-verify.sql` en dev devuelve las dos FK.
     - `CLAUDE.md` ya no dice "sin FK a neon_auth".

## Criterios de aceptación

- [x] Borrar un usuario en la consola de Neon elimina su perfil y sus puntuaciones.
- [x] No quedan huérfanos tras aplicar la migración.
- [x] Las puntuaciones antiguas sin dueño (`user_id` NULL) se conservan.

## Decisiones

- FK declarativa en vez de trigger o cron: más simple y atómica.
- Los huérfanos previos se borran en la propia migración.
- Claude no migra prod: se aplica a mano con el runbook.

## Riesgos

- `neon_auth` es un esquema gestionado: si Neon lo recrea o migra, las FK podrían perderse o bloquear cambios.
  - Mitigación: `neon-verify.sql` las comprueba.
  - Si bloquean una migración de Neon Auth, quitar la FK y volver al borrado manual.
