// Clave secreta fuera del cliente (SPEC 20/26/29). Los clientes de clave secreta de
// `src/server` (`authClient`, `adminClient`) solo pueden usarse con `auth.*` (los datos viven
// en Neon, SPEC 22) y el build del navegador no puede llevar sus variables.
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

// Los clientes de clave secreta (`authClient` = auth.*,
// `adminClient` = auth.admin) llegan inyectados (`deps.authClient(...)`)
// y las cadenas ocupan varias líneas, así que se analiza el archivo entero.
const ANGULAR_SERVER = join('src', 'server');
const ANGULAR_DEFINITION = join(ANGULAR_SERVER, 'supabase.ts');
const ANGULAR_SPEC = /\.spec\.ts$/;
const SECRET_FACTORY = '(?:createAuthActionClient|createAdminClient|authClient|adminClient)';

/** Número de línea (1-based) de un índice del texto. */
const lineOf = (src, index) => src.slice(0, index).split('\n').length;

function checkAngularServer() {
  let files;
  try {
    files = [...walk(ANGULAR_SERVER)];
  } catch {
    return; // sin src/server (p. ej. checkout parcial)
  }
  for (const file of files) {
    if (file === ANGULAR_DEFINITION || ANGULAR_SPEC.test(file)) continue;
    const src = readFileSync(file, 'utf8');
    if (!new RegExp(SECRET_FACTORY).test(src)) continue;
    const report = (index, what) =>
      violations.push(`${relative('.', file)}:${lineOf(src, index)}  ${what}`);

    // Uso encadenado: deps.adminClient().rpc(...), createAuthActionClient(...).from(...)
    const chained = new RegExp(
      `${SECRET_FACTORY}\\s*\\([^)]*\\)\\s*\\)?\\s*\\.(from|rpc)\\s*\\(\\s*(['"\`][^'"\`]*['"\`])?`,
      'g',
    );
    for (const m of src.matchAll(chained)) {
      report(m.index, `cliente de clave secreta con .${m[1]}(${m[2] ?? ''})`);
    }

    // Variable que guarda el cliente: const c = deps.authClient(req, res);
    const vars = new Set();
    for (const m of src.matchAll(
      new RegExp(
        `(?:const|let|var)\\s+(\\w+)\\s*=\\s*(?:await\\s+)?(?:deps\\.)?${SECRET_FACTORY}\\s*\\([^)]*\\)\\s*;`,
        'g',
      ),
    )) {
      vars.add(m[1]);
    }
    for (const v of vars) {
      for (const m of src.matchAll(new RegExp(`\\b${v}\\s*\\.(from|rpc)\\s*\\(`, 'g'))) {
        report(m.index, `'${v}' (clave secreta) con .${m[1]}(`);
      }
    }
  }
}

// El navegador nunca debe llevar claves del servidor (nombres de variable) en el build.
const BROWSER_DIST = join('dist', 'arcade-vault', 'browser');
const FORBIDDEN_IN_BUNDLE = ['SUPABASE_SECRET_KEY', 'RESEND_API_KEY', 'DATABASE_URL'];

function checkAngularBundle() {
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

checkAngularServer();
const bundleChecked = checkAngularBundle();

if (violations.length) {
  console.error('✗ Los clientes de clave secreta solo pueden usarse con auth.*:');
  for (const v of violations) console.error('  ' + v);
  process.exit(1);
}
console.log('✓ Clave secreta solo con auth.* (src/server)');
console.log(
  bundleChecked
    ? '✓ Sin claves de servidor en dist/**/browser'
    : '· dist sin compilar: bundle no comprobado',
);
