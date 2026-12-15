// Prepara el shell offline del service worker (SPEC 31).
// - En Vercel el CDN sirve `browser/index.csr.html` para `/` antes de llegar a la función SSR y la home se
//   queda sin renderizar en servidor (SPEC 27), así que ese nombre no puede quedar en `browser/`. Se renombra a
//   `offline.html`: no es una ruta, y el SW lo usa como `index` solo sin red. El servidor Angular conserva su copia
//   del shell en el manifest, así que las rutas `Client` (/login, /juegos/:id/jugar) siguen funcionando.
// - Regenera `ngsw.json` para que `offline.html` exista y su hash coincida (el builder lo generó antes del renombrado).
import { execFileSync } from 'node:child_process';
import { existsSync, renameSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const browser = `${root}dist/arcade-vault/browser`;
const generator = `${root}node_modules/@angular/service-worker/ngsw-config.js`;

const shell = `${browser}/index.csr.html`;
if (existsSync(shell)) {
  renameSync(shell, `${browser}/offline.html`);
}

// El generador resuelve las rutas relativas a `cwd`.
execFileSync(process.execPath, [generator, 'dist/arcade-vault/browser', 'ngsw-config.json', '/'], {
  cwd: root,
  stdio: 'inherit',
});
