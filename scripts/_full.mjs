import { chromium } from '@playwright/test';
const out = process.argv[2];
const mobile = process.argv.includes('--mobile');
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext(mobile ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 800 } });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
const sfx = mobile ? '-m' : '';
await page.goto('http://127.0.0.1:5188/?test=1&seed=FULL01');
await page.waitForFunction(() => window.__ap, null, { timeout: 30000 });
await page.waitForTimeout(1000);
let moves = 0, shotMid = false;
while (moves < 400) {
  const ok = await page.evaluate(() => window.__ap.autoMove('random'));
  if (!ok) break;
  moves++;
  await page.waitForTimeout(120);
  const st = await page.evaluate(() => window.__ap.state());
  const filled = st.board.join('').replace(/\./g, '').length;
  if (!shotMid && filled > 24) { shotMid = true; await page.waitForTimeout(900); await page.screenshot({ path: `${out}/busy${sfx}.png` }); }
  if (st.gameOver) break;
}
await page.waitForTimeout(3500);
const st = await page.evaluate(() => window.__ap.state());
console.log('moves', moves, 'score', st.score, 'over', st.gameOver, 'modal', st.modal);
await page.screenshot({ path: `${out}/gameover${sfx}.png` });
console.log(errs.length ? errs.join('\n') : 'no errors');
await browser.close();
