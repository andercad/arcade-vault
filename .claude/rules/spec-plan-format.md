---
paths:
  - docs/specs/**
---

# Formato de las specs

Aplica al crear o editar specs (`/spec`, `/add-game`, `game-jam`). Prevalece sobre `template.md` de la skill `/spec` (externa, no se edita).

## Cabecera

Justo bajo el título `# SPEC-NNN-xx — <título>`, un campo por línea, separados por una línea `>` vacía (sin ella Markdown junta todo en un párrafo):

```markdown
> **Estado:** 🟡 Borrador
>
> **Depende de:** <specs, releases o fases separadas por comas, o –>
>
> **Fecha:** <AAAA-MM-DD de hoy>
>
> **Objetivo:** <una frase>
```

- El estado lleva emoji: 🟡 Borrador · 🔵 En revisión · 🟢 Aprobado · ✅ Implementado · ⚪ Obsoleto.
- Al cambiarlo a mano basta con escribir la palabra: el hook `.githooks/pre-commit` pone el emoji al commitear.

## Listas en lugar de párrafos

Toda información enumerable (alcance, criterios, riesgos, decisiones, ficheros, pasos, dependencias) va en **lista o tabla**, nunca en párrafo corrido con `;`, `(1)…(2)…`, `a) … b) …` o más de tres elementos separados por comas.

- Una viñeta por elemento; numeración solo si importa el orden.
- Criterios de aceptación: una casilla `- [ ]` por criterio.
- Prosa solo para una frase introductoria (máx. 2 líneas) o una explicación causal que no sea enumeración.
- Antes de entregar, revisar la spec entera sección por sección (Alcance, Modelo de datos, Decisiones, Riesgos, Origen, notas) y convertir en lista lo que enumere.

## Plan de implementación

Cada paso del "Plan de implementación" lleva título en negrita y **dos listas**:

```markdown
1. **Título corto del paso.**
   - **Acciones:**
     - Crear `src/lib/x.ts` con …
     - Registrar … en `src/lib/game-registry.ts`.
   - **Verificaciones:**
     - `npx tsc --noEmit` sin errores.
     - `/juegos/x/jugar` monta el canvas.
```

Reglas:

- ≥1 acción y ≥1 verificación por paso, siempre como listas (nunca prosa ni una línea `Verificación:` suelta).
- Orden fijo: `Acciones` y luego `Verificaciones`.
- Verificaciones observables: comando, URL, consulta o comportamiento visible. No "funciona bien".
- Rutas y comandos entre backticks.
- Etiquetas en el idioma de la spec (inglés: `Actions` / `Verifications`).
- Cada paso sigue siendo commiteable por sí solo.
