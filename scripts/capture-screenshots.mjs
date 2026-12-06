// Captures the documentation screenshots from a running build.
//   npm run build && npm run preview   (in another terminal)
//   node scripts/capture-screenshots.mjs [baseUrl] [outDir]
import { chromium, devices } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const base = process.argv[2] ?? 'http://127.0.0.1:4188/';
const out = process.argv[3] ?? 'docs/screenshots';
mkdirSync(out, { recursive: true });
const args = process.platform === 'darwin'
  ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist']
  : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const browser = await chromium.launch({ args });
const errors = [];

const profiles = [
  { name: 'desktop', ctx: { viewport: { width: 1440, height: 900 } }, touch: false },
  { name: 'mobile', ctx: { ...devices['iPhone 13'], browserName: undefined, defaultBrowserType: undefined }, touch: true },
];

async function open(ctx, query) {
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`${base}?test=1${query ? '&' + query : ''}`);
  await page.waitForFunction(() => window.__ap, null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  return page;
}
const idle = (page) => page.waitForFunction(() => !window.__ap.state().animating, null, { timeout: 60000 }).catch(() => {});

for (const p of profiles) {
  const ctx = await browser.newContext(p.ctx);
  const shot = (page, n) => page.screenshot({ path: `${out}/${p.name}-${n}.png` });

  // initial
  let page = await open(ctx, 'seed=AUTUMN');
  await shot(page, '01-initial');

  // populated board + collection mid-animation
  for (let i = 0; i < 40; i++) {
    const before = await page.evaluate(() => window.__ap.state().stats.itemsCollected);
    await page.evaluate(() => window.__ap.autoMove('greedy'));
    const after = await page.evaluate(() => window.__ap.state().stats.itemsCollected);
    if (after > before && i > 8) { await page.waitForTimeout(420); await shot(page, '04-collect'); break; }
    await page.waitForTimeout(160);
  }
  await page.evaluate(() => window.__ap.setBoard(['.0.2..L', '00.22.4', '..1.4.4', '3.11..L', '33..0..', '.L.3.00', '2.2..1.']));
  await page.waitForTimeout(1200);
  await idle(page);
  await shot(page, '02-populated');

  // drag in progress
  const slot = await page.evaluate(() => window.__ap.state().tray.findIndex((t) => t));
  const from = await page.evaluate((i) => window.__ap.slotScreen(i), slot);
  const empty = await page.evaluate(() => {
    const s = window.__ap.state();
    for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) if (s.board[y][x] === '.' && s.board[y][x + 1] === '.' && s.board[y + 1][x] === '.' && s.board[y + 1][x + 1] === '.') return [x, y];
    return [5, 5];
  });
  const to = await page.evaluate(([i, x, y, t]) => window.__ap.anchorScreen(i, x, y, t), [slot, empty[0], empty[1], p.touch]);
  await page.evaluate(async ({ from, to, type }) => {
    const c = document.getElementById('game-canvas');
    const ev = (t, x, y) => c.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerId: 5, pointerType: type, clientX: x, clientY: y, isPrimary: true, buttons: 1 }));
    ev('pointerdown', from.x, from.y);
    for (let i = 1; i <= 12; i++) { ev('pointermove', from.x + (to.x - from.x) * i / 12, from.y + (to.y - from.y) * i / 12); await new Promise((r) => setTimeout(r, 25)); }
  }, { from, to, type: p.touch ? 'touch' : 'mouse' });
  await page.waitForTimeout(500);
  await shot(page, '03-drag');
  await page.close();

  // game over
  page = await open(ctx, 'seed=HARVST');
  for (let i = 0; i < 400; i++) {
    const s = await page.evaluate(() => window.__ap.state());
    if (s.gameOver) break;
    await page.evaluate(() => window.__ap.autoMove('greedy'));
    await page.waitForTimeout(60);
  }
  await page.waitForSelector('.modal-backdrop.open', { timeout: 30000 });
  await page.waitForTimeout(2200);
  await shot(page, '05-gameover');
  await page.close();

  // daily challenge
  page = await open(ctx, 'daily=2026-12-06');
  for (let i = 0; i < 9; i++) { await page.evaluate(() => window.__ap.autoMove('greedy')); await page.waitForTimeout(250); }
  await idle(page);
  await page.waitForTimeout(600);
  await shot(page, '06-daily');

  // settings + help
  await page.click('[aria-label="Settings"]');
  await page.waitForTimeout(500);
  await shot(page, '07-settings');
  await page.keyboard.press('Escape');
  await page.click('[aria-label="How to play (H)"]');
  await page.waitForTimeout(500);
  await shot(page, '08-help');
  await page.keyboard.press('Escape');

  // tutorial
  await page.evaluate(() => window.__ap.startTutorial());
  await page.waitForTimeout(1800);
  await shot(page, '09-tutorial');
  await page.close();

  // late season (first snow)
  page = await open(ctx, 'seed=WINTER');
  await page.evaluate(() => { window.__ap.setBoard(['..2..L.', '.0011..', 'L.3.4..', '..33.4.', '.1...4L', '..2....', '0..L.11']); window.__ap.season(40); });
  await page.waitForTimeout(2500);
  await shot(page, '10-winter');
  await page.close();
  await ctx.close();
}
await browser.close();
console.log(errors.length ? `console errors:\n${errors.join('\n')}` : 'screenshots captured, no console errors');
