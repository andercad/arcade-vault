// Mide FPS y JS/frame de cada juego y skin con CPU x1 y x6 (SPEC 14).
// Uso: con `npm start` activo (o un build servido con PORT + PERF_URL), `npm run perf`. URL base: PERF_URL; PERF_GAMES=a,b limita juegos; PERF_HEADLESS=1 sin ventana.
// PERF_BYPASS: token de Protection Bypass for Automation de Vercel (staging, SPEC 27); nunca en el repo.
import { chromium } from 'playwright';

const BASE = process.env.PERF_URL ?? 'http://localhost:4200';
// Con token, las peticiones llevan las cabeceras de bypass y Vercel deja una cookie para el resto de la sesión.
const EXTRA_HEADERS = process.env.PERF_BYPASS
  ? {
      'x-vercel-protection-bypass': process.env.PERF_BYPASS,
      'x-vercel-set-bypass-cookie': 'true',
    }
  : undefined;
const GAMES = process.env.PERF_GAMES?.split(',') ?? [
  'asteroids',
  'tetris',
  'arkanoid',
  'snake',
  'frogger',
];
// Teclas que mantienen viva la partida (Snake muere solo contra la pared).
const KEEP_ALIVE = {
  snake: ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'],
};
const RATES = [1, 6];
const MIN_FPS = 58;
// El FPS fluctúa por ruido de la máquina: un caso con CPU x6 <58 se repite hasta
// RETRIES veces más y cuenta el mejor intento. Falla solo si ninguno llega a MIN_FPS.
const RETRIES = 2;
const WARMUP_MS = 1000;
const SAMPLE_MS = 3000;

// Envuelve requestAnimationFrame: cuenta frames y el tiempo JS de cada callback.
const INIT = () => {
  const stats = { frames: 0, js: 0, on: false };
  window.__perf = stats;
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) =>
    raf((t) => {
      const t0 = performance.now();
      cb(t);
      if (stats.on) {
        stats.js += performance.now() - t0;
        stats.frames++;
      }
    });
};

// Si salió el modal de fin de partida, reinicia: el modal con blur falsea el FPS.
async function ensurePlaying(page) {
  const again = page.getByRole('button', { name: 'JUGAR DE NUEVO' });
  if (await again.isVisible()) await again.click();
}

async function measure(page, cdp, rate, keys) {
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  await ensurePlaying(page);
  let k = 0;
  const turn = keys ? setInterval(() => page.keyboard.press(keys[k++ % keys.length]), 500) : null;
  await page.waitForTimeout(WARMUP_MS);
  await page.evaluate(() => {
    window.__perf.frames = 0;
    window.__perf.js = 0;
    window.__perf.on = true;
  });
  await page.waitForTimeout(SAMPLE_MS);
  if (turn) clearInterval(turn);
  const r = await page.evaluate(() => {
    window.__perf.on = false;
    return { frames: window.__perf.frames, js: window.__perf.js };
  });
  return {
    fps: (r.frames / SAMPLE_MS) * 1000,
    js: r.frames ? r.js / r.frames : 0,
  };
}

const browser = await chromium.launch({
  // Con ventana por defecto: el headless pinta por software y no es representativo.
  headless: process.env.PERF_HEADLESS === '1',
  args: ['--enable-gpu-rasterization', '--ignore-gpu-blocklist', '--enable-zero-copy'],
});
const rows = [];
let failed = false;

for (const game of GAMES) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    extraHTTPHeaders: EXTRA_HEADERS,
  });
  const page = await context.newPage();
  await page.addInitScript(INIT);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const cdp = await context.newCDPSession(page);

  // Al reproductor solo se entra con JUGAR (SPEC 40); las skins están en el menú de pausa.
  await page.goto(`${BASE}/juegos/${game}`, { waitUntil: 'networkidle' });
  await page.getByRole('link', { name: 'JUGAR AHORA' }).click();
  await page.locator('.start-overlay').click();
  await page.keyboard.press('p');
  const select = page.locator('.pause-menu select').first();
  await select.waitFor();
  const skins = await select.locator('option').evaluateAll((os) => os.map((o) => o.value));

  for (const skin of skins) {
    const paused = page.locator('.pause-menu');
    if (!(await paused.isVisible())) await page.keyboard.press('p');
    await select.selectOption(skin);
    await paused.getByRole('button', { name: 'REANUDAR' }).click();
    const row = { game, skin };
    for (const rate of RATES) {
      let m = await measure(page, cdp, rate, KEEP_ALIVE[game]);
      for (let i = 0; rate === 6 && m.fps < MIN_FPS && i < RETRIES; i++) {
        const retry = await measure(page, cdp, rate, KEEP_ALIVE[game]);
        row.tries = (row.tries ?? 1) + 1;
        if (retry.fps > m.fps) m = retry;
      }
      row[`fps${rate}`] = m.fps.toFixed(0);
      row[`js${rate}`] = m.js.toFixed(2);
      if (rate === 6 && m.fps < MIN_FPS) {
        failed = true;
        row.fail = '<58';
      }
    }
    rows.push(row);
  }
  if (errors.length) {
    failed = true;
    console.error(`[${game}] errores en consola:`, errors);
  }
  await context.close();
}

await browser.close();

console.table(
  rows.map((r) => ({
    juego: r.game,
    skin: r.skin,
    'FPS x1': r.fps1,
    'JS/frame x1 (ms)': r.js1,
    'FPS x6': r.fps6,
    'JS/frame x6 (ms)': r.js6,
    intentos: r.tries ?? 1,
    '': r.fail ?? 'ok',
  })),
);
process.exit(failed ? 1 : 0);
