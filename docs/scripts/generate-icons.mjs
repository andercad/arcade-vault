// Genera los PNG de `public/icons/` a partir de `public/icons/icon.svg` (SPEC 31).
// Uso: `node docs/scripts/generate-icons.mjs` (Playwright, Chromium headless; sin dependencias nuevas).
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const DIR = fileURLToPath(new URL('../../public/icons/', import.meta.url));
// El SVG ya es a sangre y mantiene el contenido dentro de la zona segura (círculo de radio ~190 px sobre 512),
// así que sirve tal cual para `maskable`.
const OUTPUTS = [
  { file: 'icon-192.png', size: 192 },
  { file: 'icon-512.png', size: 512 },
  { file: 'icon-maskable-512.png', size: 512 },
  { file: 'apple-touch-icon.png', size: 180 },
];

const svg = await readFile(new URL('icon.svg', `file:///${DIR.replace(/\\/g, '/')}`), 'utf8');
const browser = await chromium.launch();
try {
  for (const { file, size } of OUTPUTS) {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    await page.setContent(
      `<style>html,body{margin:0;background:#0f0f18}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`,
    );
    await page.screenshot({
      path: `${DIR}${file}`,
      clip: { x: 0, y: 0, width: size, height: size },
    });
    await page.close();
    console.log(`${file} ${size}x${size}`);
  }
} finally {
  await browser.close();
}
