// Measures load time, frame rate, render stats and memory on a running build.
//   npm run build && npm run preview ; node scripts/perf.mjs [baseUrl]
import { chromium, devices } from '@playwright/test';

const base = process.argv[2] ?? 'http://127.0.0.1:4188/';
const args = process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit'] : [];
const browser = await chromium.launch({ args });
const results = [];
for (const [name, ctxOpts, quality] of [
  ['desktop 1440x900 (high)', { viewport: { width: 1440, height: 900 } }, 'auto'],
  ['mobile iPhone 13 emulation (auto→medium)', { ...devices['iPhone 13'] }, 'auto'],
  ['mobile iPhone 13 emulation (low)', { ...devices['iPhone 13'] }, 'low'],
]) {
  const ctx = await browser.newContext(ctxOpts);
  const page = await ctx.newPage();
  if (quality !== 'auto') await page.addInitScript((q) => localStorage.setItem('autumn-pantry:settings', JSON.stringify({ quality: q })), quality);
  const t0 = Date.now();
  await page.goto(`${base}?test=1&seed=PERF01`);
  await page.waitForFunction(() => window.__ap, null, { timeout: 60000 });
  const loadMs = Date.now() - t0;
  await page.waitForTimeout(1500);
  const measure = () => page.evaluate(() => new Promise((res) => {
    const times = []; let last = performance.now(); const t0 = last;
    const f = () => { const n = performance.now(); times.push(n - last); last = n; if (n - t0 < 4000) requestAnimationFrame(f); else res(times); };
    requestAnimationFrame(f);
  }));
  const idle = await measure();
  // gameplay: play moves while measuring
  const playing = page.evaluate(async () => { for (let i = 0; i < 16; i++) { window.__ap.autoMove('greedy'); await new Promise((r) => setTimeout(r, 240)); } });
  const busy = await measure();
  await playing;
  const stats = await page.evaluate(() => ({ render: window.__ap.render(), heap: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null, dpr: devicePixelRatio, quality: window.__ap.app.stage.quality }));
  const summarize = (t) => { const s = [...t].sort((a, b) => a - b); const mean = t.reduce((a, b) => a + b, 0) / t.length; return { fps: +(1000 / mean).toFixed(1), p95ms: +s[Math.floor(s.length * 0.95)].toFixed(1) }; };
  results.push({ name, loadMs, idle: summarize(idle), gameplay: summarize(busy), ...stats });
  await ctx.close();
}
await browser.close();
console.log(JSON.stringify(results, null, 2));
