// Dev helper: node scripts/shot.mjs <url> <out.png> [width] [height] [waitMs] [--mobile]
import { chromium } from '@playwright/test';
const [url, out, w = '1280', h = '800', wait = '2500'] = process.argv.slice(2);
const mobile = process.argv.includes('--mobile');
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile });
const logs = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`${m.type()}: ${m.text()}`); });
page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`));
await page.goto(url);
await page.waitForTimeout(+wait);
await page.screenshot({ path: out });
console.log(logs.slice(0, 20).join('\n') || 'no console errors');
await browser.close();
