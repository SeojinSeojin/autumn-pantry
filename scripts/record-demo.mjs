// Records a self-playing demo of the game: a bot (planner strategy) plays with real mouse drags while
// Chrome's screencast captures frames. Frames are resampled to a constant frame rate and encoded to
// H.264 MP4 by scripts/encode-frames.swift (macOS, AVFoundation), so no ffmpeg is needed.
// For a GIF, run with DEMO_KEEP=1 and pass the kept list.txt to scripts/encode-gif.swift.
//
//   npm run build && npm run preview      (in another terminal)
//   npm run record-demo -- [baseUrl] [outDir] [seconds]   (default outDir: videos/, gitignored)
import { chromium } from '@playwright/test';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';

const base = process.argv[2] ?? 'http://127.0.0.1:4188/';
const outDir = process.argv[3] ?? 'videos';
const seconds = Number(process.argv[4] ?? 60);
const FPS = 30;
const work = resolve(process.env.DEMO_TMP ?? join(outDir, '.frames'));
mkdirSync(outDir, { recursive: true });

const args = process.platform === 'darwin'
  ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist']
  : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const browser = await chromium.launch({ args });

const profiles = [
  { name: 'desktop', seed: 'MAPLE1', ctx: { viewport: { width: 1920, height: 1080 } }, size: [1920, 1080] },
  { name: 'mobile', seed: 'HAZEL2', ctx: { viewport: { width: 540, height: 1170 } }, size: [1080, 2340] },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

for (const p of profiles) {
  const dir = join(work, p.name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const ctx = await browser.newContext(p.ctx);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}?test=1&seed=${p.seed}`);
  await page.waitForFunction(() => window.__ap, null, { timeout: 60000 });
  await page.waitForSelector('.loading', { state: 'detached', timeout: 30000 }).catch(() => {});
  await sleep(1500); // let shaders warm up before recording starts

  // screencast capture
  const cdp = await ctx.newCDPSession(page);
  const frames = []; // { t, file }
  let n = 0;
  cdp.on('Page.screencastFrame', async ({ data, metadata, sessionId }) => {
    const file = join(dir, `f${String(n++).padStart(5, '0')}.jpg`);
    writeFileSync(file, Buffer.from(data, 'base64'));
    frames.push({ t: metadata.timestamp, file });
    cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: p.size[0], maxHeight: p.size[1], everyNthFrame: 1 });

  const ap = (fn, ...a) => page.evaluate(([f, x]) => window.__ap[f](...x), [fn, a]);
  const t0 = Date.now();
  await sleep(2200); // opening shot: idle squirrel, falling leaves
  let moves = 0;
  while (Date.now() - t0 < seconds * 1000) {
    const st = await ap('state');
    if (st.gameOver) break;
    const m = await ap('planMove', 'planner');
    if (!m) break;
    // rotate in the tray (visible spin) until it matches the planned rotation
    for (let k = 0; k < 4 && (await ap('rotations'))[m.slot] !== m.rotation; k++) {
      await ap('rotate', m.slot);
      await sleep(260);
    }
    const from = await ap('slotScreen', m.slot);
    const to = await ap('anchorScreen', m.slot, m.x, m.y, false);
    const before = st.stats.piecesPlaced;
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    const steps = 34;
    for (let i = 1; i <= steps; i++) {
      const e = ease(i / steps);
      const arc = Math.sin((i / steps) * Math.PI) * -40; // slight lift in the path, like a hand
      await page.mouse.move(from.x + (to.x - from.x) * e, from.y + (to.y - from.y) * e + arc);
      await sleep(16);
    }
    await sleep(140);
    await page.mouse.up();
    const after = (await ap('state')).stats.piecesPlaced;
    if (after === before) { // drag missed (should not happen) — fall back so the demo keeps going
      console.warn(`[${p.name}] drag did not place piece`, m);
      await ap('autoMove', 'greedy');
    }
    moves++;
    await page.waitForFunction(() => !window.__ap.state().animating, null, { timeout: 15000 }).catch(() => {});
    await sleep(300 + Math.random() * 300);
  }
  const final = await ap('state');
  await sleep(1800);
  await cdp.send('Page.stopScreencast');
  await sleep(300);

  // resample to constant FPS (latest frame at or before each tick)
  frames.sort((a, b) => a.t - b.t);
  const start = frames[0].t, end = frames.at(-1).t;
  const list = [];
  for (let t = start, j = 0; t <= end; t += 1 / FPS) {
    while (j + 1 < frames.length && frames[j + 1].t <= t) j++;
    list.push(frames[j].file);
  }
  const listFile = join(dir, 'list.txt');
  writeFileSync(listFile, list.join('\n'));
  const out = resolve(outDir, `autumn-pantry-${p.name}.mp4`);
  execFileSync('swift', [resolve('scripts/encode-frames.swift'), listFile, out, String(FPS), String(p.size[0]), String(p.size[1])], { stdio: 'inherit' });
  console.log(`[${p.name}] ${moves} moves, score ${final.score}, ${frames.length} captured frames (${(frames.length / (end - start)).toFixed(1)} fps) -> ${out}`);
  if (errors.length) console.log(`[${p.name}] page errors:\n${errors.join('\n')}`);
  await ctx.close();
  if (!process.env.DEMO_KEEP) rmSync(dir, { recursive: true, force: true });
}
await browser.close();
