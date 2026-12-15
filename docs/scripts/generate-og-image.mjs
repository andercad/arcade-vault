// Genera `public/og-image.png` (1200x630, vista previa al compartir: Open Graph / Twitter).
// Uso: `node docs/scripts/generate-og-image.mjs` (Playwright, Chromium headless; sin dependencias nuevas).
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const OUT = `${ROOT}public/og-image.png`;
const font = async (pkg, file) =>
  (await readFile(`${ROOT}node_modules/@fontsource/${pkg}/files/${file}`)).toString('base64');

const pixel = await font('press-start-2p', 'press-start-2p-latin-400-normal.woff2');
const mono = await font('jetbrains-mono', 'jetbrains-mono-latin-700-normal.woff2');

const html = `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:P;src:url(data:font/woff2;base64,${pixel})}
@font-face{font-family:M;font-weight:700;src:url(data:font/woff2;base64,${mono})}
*{box-sizing:border-box;margin:0}
body{width:1200px;height:630px;overflow:hidden;background:#0a0a0f;color:#e6e9ff;font-family:M;position:relative}
.grid{position:absolute;inset:0;background:
  linear-gradient(rgba(0,245,255,.07) 1px,transparent 1px) 0 0/48px 48px,
  linear-gradient(90deg,rgba(255,0,110,.07) 1px,transparent 1px) 0 0/48px 48px}
.glow{position:absolute;inset:0;background:
  radial-gradient(520px 380px at 12% 50%,rgba(255,0,110,.28),transparent 70%),
  radial-gradient(520px 380px at 88% 50%,rgba(0,245,255,.24),transparent 70%)}
.frame{position:absolute;inset:28px;border:2px solid rgba(255,255,255,.14)}
.wrap{position:absolute;inset:0;display:flex;align-items:center;padding:0 90px;gap:70px}
svg{flex:none;filter:drop-shadow(0 0 28px rgba(0,245,255,.55))}
h1{font-family:P;font-size:62px;line-height:1.35;letter-spacing:2px;text-shadow:0 0 22px rgba(0,245,255,.6)}
h1 span{color:#00f5ff}
p{margin-top:34px;font-size:34px;color:#8a8fb5;line-height:1.4}
</style>
<div class="grid"></div><div class="glow"></div><div class="frame"></div>
<div class="wrap">
  <svg width="260" height="260" viewBox="0 0 280 280">
    <polygon points="0,0 0,280 140,140" fill="#ff006e"/>
    <polygon points="280,0 280,280 140,140" fill="#00f5ff"/>
    <polygon points="0,280 280,280 140,140" fill="#fff5ff"/>
  </svg>
  <div>
    <h1>ARCADE<br><span>VAULT</span></h1>
    <p>Juegos arcade online.<br>Compite por puntos.</p>
  </div>
</div>`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await page.setContent(html);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: OUT, clip: { x: 0, y: 0, width: 1200, height: 630 } });
  console.log('og-image.png 1200x630');
} finally {
  await browser.close();
}
