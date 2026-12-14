// Secretos del servidor fuera del cliente (SPEC 20/26/29/23). El build del navegador no puede
// llevar los nombres de las variables secretas.
// Uso: npm run check:secret-client
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const EXT = /\.(ts|tsx|mjs|js)$/;

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else if (EXT.test(name)) yield p;
  }
}

const violations = [];

// El navegador nunca debe llevar claves del servidor (nombres de variable) en el build.
const BROWSER_DIST = join('dist', 'arcade-vault', 'browser');
const FORBIDDEN_IN_BUNDLE = ['NEON_API_KEY', 'RESEND_API_KEY', 'DATABASE_URL'];

function checkBundle() {
  let files;
  try {
    files = [...walk(BROWSER_DIST)];
  } catch {
    return false; // sin build: no se comprueba
  }
  for (const file of files) {
    const src = readFileSync(file, 'utf8');
    for (const name of FORBIDDEN_IN_BUNDLE) {
      if (src.includes(name)) {
        violations.push(`${relative('.', file)}  contiene ${name}`);
      }
    }
  }
  return true;
}

const bundleChecked = checkBundle();

if (violations.length) {
  console.error('✗ El bundle del navegador contiene claves del servidor:');
  for (const v of violations) console.error('  ' + v);
  process.exit(1);
}
console.log(
  bundleChecked
    ? '✓ Sin claves de servidor en dist/**/browser'
    : '· dist sin compilar: bundle no comprobado',
);
