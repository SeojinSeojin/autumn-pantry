import { chromium } from '@playwright/test';
const out = process.argv[2];
const mobile = process.argv.includes('--mobile');
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext(mobile ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 800 } });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await page.goto('http://127.0.0.1:5188/?test=1&seed=DEMO42');
await page.waitForFunction(() => window.__ap, null, { timeout: 30000 });
await page.waitForTimeout(1200);
// play greedy moves until the first collection, capture mid-animation
let collected = false;
for (let i = 0; i < 40 && !collected; i++) {
  const before = await page.evaluate(() => window.__ap.state().stats.itemsCollected);
  await page.evaluate(() => window.__ap.autoMove('greedy'));
  const after = await page.evaluate(() => window.__ap.state().stats.itemsCollected);
  if (after > before && i > 6) { collected = true; await page.waitForTimeout(430); await page.screenshot({ path: `${out}/collect${mobile ? '-m' : ''}.png` }); }
  else await page.waitForTimeout(250);
}
await page.waitForTimeout(1500);
await page.screenshot({ path: `${out}/populated${mobile ? '-m' : ''}.png` });
console.log(JSON.stringify(await page.evaluate(() => { const s = window.__ap.state(); return { score: s.score, round: s.round, board: s.board, pending: s.pending }; })));
console.log(errs.length ? errs.join('\n') : 'no errors');
await browser.close();
