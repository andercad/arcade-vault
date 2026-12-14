---
paths:
  - docs/neon/migrations/**
  - src/server/**
  - src/server.ts
  - src/lib/auth-validation.ts
  - src/lib/auth-errors.ts
  - src/app/auth/**
  - src/app/profile/**
  - src/app/shared/services/auth.service.ts
  - src/app/shared/services/session.service.ts
  - vercel.json
  - package.json
---

# Regla: security-auditor

- Tras modificar estos archivos (migración, policies, BFF, auth, sesión, cookies, headers, deps), al terminar el cambio/spec y antes del merge o la PR: proponer lanzar el subagente `security-auditor`. No lanzarlo sin confirmación.
- Lanzarlo con `npm start` activo (`:4200`; si no, los checks `curl -I` quedan "no verificado").
- Solo si la rama/spec tocó alguno de estos archivos: como máximo una auditoría, al final, no a mitad de cambio ni una por archivo editado.
- Es de solo lectura: no pedirle que corrija. Hallazgo Crítico/Alto → crear spec con `/spec` y corregir con `/spec-impl`.
- Tras la auditoría, recordar al usuario los checks `manual` (panel Neon y Vercel).
- No usarlo para cambios solo de UI/skins/performance/juegos sin migración.
