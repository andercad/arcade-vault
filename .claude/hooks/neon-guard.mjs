#!/usr/bin/env node
/**
 * Hook PreToolUse del MCP `neon` (escritura). Solo deja pasar llamadas sobre la rama `develop`
 * o herramientas de lectura que no operan sobre una rama. Para leer prod hay que usar el
 * servidor `neon-prod` (solo lectura impuesta por Neon). Ver `.mcp.json`.
 */
import { readFileSync } from 'node:fs';

const DEVELOP_BRANCH_ID = 'br-shy-butterfly-bh290qvr';

/** Herramientas de lectura que no escriben ni dependen de la rama. */
const READ_ONLY_NO_BRANCH = new Set([
  'list_branches',
  'describe_project',
  'get_default_branch',
  'search_docs',
  'get_doc',
  'search_api',
  'list_operations',
  'get_operation',
  'list_incidents',
]);

let input;
try {
  input = JSON.parse(readFileSync(0, 'utf8'));
} catch {
  input = {};
}

const tool = String(input.tool_name ?? '').replace(/^mcp__neon__/, '');
const args = input.tool_input ?? {};
const branch = args.branch_id ?? args.branchId;

const deny = (reason) => {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: reason,
      },
    }),
  );
  process.exit(0);
};

if (READ_ONLY_NO_BRANCH.has(tool) || branch === DEVELOP_BRANCH_ID) {
  process.exit(0);
}

deny(
  `neon-guard: \`${tool}\` solo se permite sobre la rama develop (${DEVELOP_BRANCH_ID}). ` +
    (branch
      ? `branch_id recibido: ${branch}. `
      : 'Falta `branch_id` explícito (la predeterminada es production). ') +
    'Para leer prod usa el servidor MCP `neon-prod` (solo lectura).',
);
