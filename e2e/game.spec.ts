import { expect, test } from '@playwright/test';
import {
  ap, boot, cellScreen, firstFit, foodCount, leafCount, pointerDrag, pointerTap, slotScreen, state, waitIdle,
} from './helpers';

const SHAPE_CELLS: Record<string, [number, number][]> = {
  mono: [[0, 0]], duo: [[0, 0], [1, 0]], line3: [[0, 0], [1, 0], [2, 0]], corner3: [[0, 0], [0, 1], [1, 1]],
};

test.describe('boot & rendering', () => {
  test('loads with no console errors and renders the scene', async ({ page }) => {
    const errors = await boot(page);
    const info = await ap<{ calls: number; triangles: number }>(page, 'render');
    expect(info.calls).toBeGreaterThan(15);
    expect(info.triangles).toBeGreaterThan(10_000);
    const s = await state(page);
    expect(s.tray.filter(Boolean)).toHaveLength(3);
    expect(foodCount(s.board)).toBe(0);
    await expect(page.locator('.score-value')).toHaveText('0');
    expect(errors).toEqual([]);
  });

  test('HUD does not overlap the board and the tray is on screen', async ({ page }) => {
    await boot(page);
    const hudBottom = await page.locator('.score-plaque').evaluate((e) => e.getBoundingClientRect().bottom);
    const topLeft = await cellScreen(page, 0, 0);
    const topRight = await cellScreen(page, 6, 0);
    const vp = page.viewportSize()!;
    expect(Math.min(topLeft.y, topRight.y)).toBeGreaterThan(hudBottom);
    for (let i = 0; i < 3; i++) {
      const p = await slotScreen(page, i);
      expect(p.x).toBeGreaterThan(0); expect(p.x).toBeLessThan(vp.width);
      expect(p.y).toBeGreaterThan(0); expect(p.y).toBeLessThan(vp.height);
    }
    for (const b of await page.locator('.rot-btn').all()) {
      const r = await b.boundingBox();
      expect(r!.x).toBeGreaterThanOrEqual(0);
      expect(r!.x + r!.width).toBeLessThanOrEqual(vp.width + 1);
      expect(r!.y + r!.height).toBeLessThanOrEqual(vp.height + 1);
    }
  });
});

test('layout fits across screen sizes', async ({ page, isMobile }) => {
  test.skip(isMobile, 'viewport sweep runs once (desktop project)');
  await boot(page);
  for (const [w, h] of [[360, 640], [375, 667], [430, 932], [768, 1024], [1024, 768], [844, 390], [1366, 768], [1920, 1080]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(300);
    const boxes = await page.locator('.hud .plaque:visible, .hud .icon-btn:visible').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()));
    for (const b of boxes) {
      expect(b.left, `${w}x${h}`).toBeGreaterThanOrEqual(0);
      expect(b.right, `${w}x${h}`).toBeLessThanOrEqual(w + 1);
    }
    const hudBottom = await page.locator('.score-plaque').evaluate((e) => e.getBoundingClientRect().bottom);
    const c0 = await cellScreen(page, 0, 0);
    const c6 = await cellScreen(page, 6, 6);
    expect(c0.y, `${w}x${h} board below HUD`).toBeGreaterThan(hudBottom);
    expect(c6.y, `${w}x${h} board on screen`).toBeLessThan(h);
    for (let i = 0; i < 3; i++) {
      const p = await slotScreen(page, i);
      expect(p.x, `${w}x${h} slot ${i}`).toBeGreaterThan(0);
      expect(p.x).toBeLessThan(w);
      expect(p.y, `${w}x${h} slot ${i}`).toBeLessThan(h);
    }
  }
});

test.describe('placing pieces', () => {
  test('mouse drag-and-drop places a piece exactly where previewed', async ({ page }) => {
    const errors = await boot(page, 'seed=DRAG01');
    const s0 = await state(page);
    const piece = s0.tray[0]!;
    const from = await slotScreen(page, 0);
    const to = (await ap<{ x: number; y: number }>(page, 'anchorScreen', 0, 2, 2))!;
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) await page.mouse.move(from.x + ((to.x - from.x) * i) / 12, from.y + ((to.y - from.y) * i) / 12);
    await page.waitForTimeout(100);
    await page.mouse.up();
    const s1 = await state(page);
    expect(s1.tray[0]).toBeNull();
    for (const [dx, dy] of SHAPE_CELLS[piece.shape]) expect(s1.board[2 + dy][2 + dx]).not.toBe('.');
    expect(foodCount(s1.board)).toBe(piece.types.length);
    expect(errors).toEqual([]);
  });

  test('dropping off the board cancels and returns the piece', async ({ page }) => {
    await boot(page, 'seed=DRAG02');
    const s0 = await state(page);
    const from = await slotScreen(page, 1);
    const vp = page.viewportSize()!;
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x - 20, from.y - 20, { steps: 4 });
    await page.mouse.move(8, vp.height - 8, { steps: 6 });
    await page.mouse.up();
    const s1 = await state(page);
    expect(s1.tray).toEqual(s0.tray);
    expect(foodCount(s1.board)).toBe(0);
  });

  test('dropping onto occupied cells is rejected', async ({ page }) => {
    await boot(page, 'seed=DRAG03');
    await ap(page, 'setBoard', ['1111111', '1111111', '1111111', '1111111', '1111111', '1111111', '111111.']);
    const s0 = await state(page);
    const piece = s0.tray.findIndex((p) => p && p.shape !== 'mono');
    test.skip(piece < 0, 'needs a multi-cell piece');
    const from = await slotScreen(page, piece);
    const to = (await ap<{ x: number; y: number }>(page, 'anchorScreen', piece, 2, 2))!;
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 10 });
    await page.mouse.up();
    const s1 = await state(page);
    expect(s1.board).toEqual(s0.board);
    expect(s1.tray[piece]).toEqual(s0.tray[piece]);
  });

  test('touch drag places the piece above the finger and does not scroll the page', async ({ page }) => {
    await boot(page, 'seed=TOUCH1');
    const s0 = await state(page);
    const piece = s0.tray[2]!;
    const from = await slotScreen(page, 2);
    const to = (await ap<{ x: number; y: number }>(page, 'anchorScreen', 2, 3, 3, true))!;
    await pointerDrag(page, from, to, 'touch');
    const s1 = await state(page);
    expect(s1.tray[2]).toBeNull();
    for (const [dx, dy] of SHAPE_CELLS[piece.shape]) expect(s1.board[3 + dy][3 + dx]).not.toBe('.');
    expect(await page.evaluate(() => [window.scrollX, window.scrollY])).toEqual([0, 0]);
  });

  test('pointercancel mid-drag safely returns the piece', async ({ page }) => {
    await boot(page, 'seed=CANCEL');
    const s0 = await state(page);
    const from = await slotScreen(page, 0);
    await page.evaluate(({ from }) => {
      const c = document.getElementById('game-canvas')!;
      const ev = (type: string, x: number, y: number) => c.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 3, pointerType: 'touch', clientX: x, clientY: y, isPrimary: true, buttons: 1 }));
      ev('pointerdown', from.x, from.y);
      ev('pointermove', from.x - 60, from.y - 120);
      ev('pointermove', from.x - 80, from.y - 200);
      ev('pointercancel', from.x - 80, from.y - 200);
    }, { from });
    const s1 = await state(page);
    expect(s1.tray).toEqual(s0.tray);
    expect(foodCount(s1.board)).toBe(0);
  });

  test('mouse: click a piece, it rides the cursor centred, one click places', async ({ page }) => {
    await boot(page, 'seed=TAPTAP');
    const s0 = await state(page);
    const piece = s0.tray[0]!;
    const from = await slotScreen(page, 0);
    await page.mouse.click(from.x, from.y);
    const cell = await ap<{ x: number; y: number }>(page, 'cellScreen', 3, 3, 0.95); // the carried piece floats at lift height
    await page.mouse.move(cell.x, cell.y, { steps: 6 });
    expect(foodCount((await state(page)).board)).toBe(0); // hovering only previews
    await page.mouse.click(cell.x, cell.y);
    const s1 = await state(page);
    expect(s1.tray[0]).toBeNull();
    expect(foodCount(s1.board)).toBe(piece.types.length);
    // the piece is centred on the clicked cell: (3,3) is one of the placed cells
    expect(s1.board[3][3]).not.toBe('.');
  });

  test('mouse: clicking near the edge keeps the piece on the tray; invalid click keeps the selection', async ({ page }) => {
    await boot(page, 'seed=TAPTAP');
    const s0 = await state(page);
    const slot = s0.tray.findIndex((t) => t && t.types.length >= 2);
    test.skip(slot < 0, 'needs a multi-cell piece');
    const n = s0.tray[slot]!.types.length;
    const from = await slotScreen(page, slot);
    await page.mouse.click(from.x, from.y);
    const corner = await cellScreen(page, 6, 6);
    await page.mouse.click(corner.x, corner.y);
    let s = await state(page);
    expect(s.tray[slot]).toBeNull();
    expect(foodCount(s.board)).toBe(n);
    expect(s.board[6][6]).not.toBe('.');
    // fill a cell, then click a piece onto it: nothing is placed and the piece stays selected
    await ap(page, 'setBoard', ['.......', '.......', '.......', '...0...', '.......', '.......', '.......']);
    s = await state(page);
    const other = s.tray.findIndex((t) => t && t.types.length === 1);
    test.skip(other < 0, 'needs a single piece');
    const f2 = await slotScreen(page, other);
    await page.mouse.click(f2.x, f2.y);
    const busy = await ap<{ x: number; y: number }>(page, 'cellScreen', 3, 3, 0.95);
    await page.mouse.click(busy.x, busy.y);
    s = await state(page);
    expect(s.tray[other]).not.toBeNull();
    expect(await page.evaluate(() => (window as unknown as { __ap: { app: { view: { selectedSlot: number | null } } } }).__ap.app.view.selectedSlot)).toBe(other);
  });

  test('mouse: a clicked piece rides the cursor; clicking off the tray puts it back', async ({ page }) => {
    await boot(page, 'seed=TAPTAP');
    const s0 = await state(page);
    const from = await slotScreen(page, 1);
    await page.mouse.click(from.x, from.y);
    const sel = () => page.evaluate(() => (window as unknown as { __ap: { app: { view: { selectedSlot: number | null } } } }).__ap.app.view.selectedSlot);
    expect(await sel()).toBe(1);
    // move far from the tray: still carried
    const vp = page.viewportSize()!;
    const far = await ap<{ x: number; y: number }>(page, 'cellScreen', 3, -5, 0.95); // well above the tray
    const off = { x: Math.min(Math.max(far.x, 10), vp.width - 10), y: Math.max(far.y, 140) };
    await page.mouse.move(off.x, off.y, { steps: 8 });
    expect(await sel()).toBe(1);
    await page.mouse.click(off.x, off.y);
    expect(await sel()).toBeNull();
    const s1 = await state(page);
    expect(s1.tray).toEqual(s0.tray);
    expect(foodCount(s1.board)).toBe(0);
  });

  test('touch: tap to select, tap to preview, tap again to confirm', async ({ page }) => {
    await boot(page, 'seed=TAPTAP');
    const s0 = await state(page);
    const from = await slotScreen(page, 0);
    await pointerTap(page, from, 'touch');
    const cell = await cellScreen(page, 3, 3);
    await pointerTap(page, cell, 'touch');
    let s1 = await state(page);
    expect(foodCount(s1.board)).toBe(0); // first tap only previews
    await pointerTap(page, cell, 'touch');
    s1 = await state(page);
    expect(s1.tray[0]).toBeNull();
    expect(foodCount(s1.board)).toBe(s0.tray[0]!.types.length);
  });

  test('rotation via button and keyboard', async ({ page }) => {
    await boot(page, 'seed=ROTATE');
    expect(await ap<number[]>(page, 'rotations')).toEqual([0, 0, 0]);
    await page.locator('.rot-btn').nth(1).click();
    expect((await ap<number[]>(page, 'rotations'))[1]).toBe(1);
    await page.keyboard.press('2');
    await page.keyboard.press('r');
    expect((await ap<number[]>(page, 'rotations'))[1]).toBe(2);
  });

  test('keyboard-only placement', async ({ page }) => {
    await boot(page, 'seed=KEYS01');
    await page.locator('#game-canvas').focus();
    await page.keyboard.press('1');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Enter');
    const s = await state(page);
    expect(s.tray[0]).toBeNull();
    expect(foodCount(s.board)).toBeGreaterThan(0);
  });
});

test.describe('game flow', () => {
  test('visual board stays in sync with the rules under rapid play (regression)', async ({ page }) => {
    await boot(page, 'seed=RAPID1');
    for (let i = 0; i < 24; i++) {
      const ok = await ap<boolean>(page, 'autoMove', 'greedy');
      if (!ok) break;
      await page.waitForTimeout(40);
    }
    await waitIdle(page);
    const s = await state(page);
    expect(s.visualCount.food).toBe(foodCount(s.board));
    expect(s.visualCount.leaves).toBe(leafCount(s.board));
    expect(s.visualCount.orphans).toBe(0); // no food stranded mid-air (carry regression)
    expect(s.stats.itemsCollected).toBeGreaterThan(0);
    expect(s.score).toBeGreaterThan(0);
  });

  test('game over shows the summary and play again restarts immediately', async ({ page }) => {
    const errors = await boot(page, 'seed=OVER01');
    let guard = 0;
    while (!(await state(page)).gameOver && guard++ < 400) await ap(page, 'autoMove', 'random');
    await expect(page.locator('.modal h2')).toBeVisible({ timeout: 30_000 });
    const s = await state(page);
    expect(s.modal).toBe('gameover');
    await expect(page.locator('.go-score')).toHaveText(s.score.toLocaleString('en-US'));
    await expect(page.locator('.stat')).toHaveCount(4);
    await waitIdle(page);
    expect((await state(page)).visualCount.orphans).toBe(0);
    await page.locator('[data-act="again"]').click();
    const s2 = await state(page);
    expect(s2.gameOver).toBe(false);
    expect(s2.score).toBe(0);
    expect(foodCount(s2.board)).toBe(0);
    await expect(page.locator('.score-best b')).not.toHaveText('0');
    expect(errors).toEqual([]);
  });

  test('progress is saved and resumed after a reload', async ({ page }) => {
    await boot(page, 'seed=RESUME');
    for (let i = 0; i < 4; i++) await ap(page, 'autoMove', 'greedy');
    await waitIdle(page);
    const s0 = await state(page);
    await page.goto('./?test=1');
    await page.waitForFunction(() => (window as unknown as { __ap?: unknown }).__ap);
    const s1 = await state(page);
    expect(s1.board).toEqual(s0.board);
    expect(s1.score).toBe(s0.score);
    expect(s1.tray).toEqual(s0.tray);
  });

  test('restarting mid-animation leaves no stranded items', async ({ page }) => {
    await boot(page, 'seed=MIDANI');
    for (let i = 0; i < 12; i++) { await ap(page, 'autoMove', 'greedy'); await page.waitForTimeout(30); }
    await page.evaluate(() => (window as unknown as { __ap: { app: { restart(): void } } }).__ap.app.restart());
    await waitIdle(page);
    const s = await state(page);
    expect(s.visualCount.orphans).toBe(0);
    expect(foodCount(s.board)).toBe(0);
  });

  test('restart button starts a fresh game', async ({ page, isMobile }) => {
    test.skip(isMobile, 'restart lives in settings on small screens');
    await boot(page, 'seed=RESTRT');
    await ap(page, 'autoMove', 'greedy');
    await page.locator('[aria-label="Restart"]').click();
    const s = await state(page);
    expect(foodCount(s.board)).toBe(0);
    expect(s.score).toBe(0);
  });
});

test.describe('modes & persistence', () => {
  test('daily challenge gives every player the same pieces', async ({ browser }) => {
    const trays: unknown[] = [];
    for (let i = 0; i < 2; i++) {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      await boot(page, 'daily=2026-12-06');
      const s = await state(page);
      expect(s.mode).toBe('daily');
      trays.push(s.tray);
      await ctx.close();
    }
    expect(trays[0]).toEqual(trays[1]);
  });

  test('a classic seed link reproduces the same game', async ({ browser }) => {
    const trays: unknown[] = [];
    for (let i = 0; i < 2; i++) {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      await boot(page, 'seed=SHARE1');
      trays.push((await state(page)).tray);
      await ctx.close();
    }
    expect(trays[0]).toEqual(trays[1]);
  });

  test('daily record is stored after game over', async ({ page }) => {
    await boot(page, 'daily=2026-12-01');
    let guard = 0;
    while (!(await state(page)).gameOver && guard++ < 400) await ap(page, 'autoMove', 'random');
    await expect(page.locator('.modal h2')).toBeVisible({ timeout: 30_000 });
    const rec = await page.evaluate(() => JSON.parse(localStorage.getItem('autumn-pantry:daily.2026-12-01') ?? 'null'));
    expect(rec.attempts).toBe(1);
    expect(rec.best).toBe((await state(page)).score);
  });

  test('settings persist across reloads', async ({ page }) => {
    await boot(page);
    await page.locator('[aria-label="Settings"]').click();
    const slider = page.locator('input[data-k="music"]');
    await slider.evaluate((e: HTMLInputElement) => { e.value = '0.1'; e.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.locator('select[data-k="quality"]').selectOption('low');
    await page.keyboard.press('Escape');
    await page.reload();
    await page.waitForFunction(() => (window as unknown as { __ap?: unknown }).__ap);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('autumn-pantry:settings') ?? '{}'));
    expect(saved.music).toBeCloseTo(0.1);
    expect(saved.quality).toBe('low');
  });

  test('interactive tutorial advances when the player completes a step', async ({ page }) => {
    await boot(page);
    await ap(page, 'startTutorial');
    await expect(page.locator('.coach')).toBeVisible();
    expect((await state(page)).tutorial).toBe(0);
    // step 1: drop the acorn at (4,3) via keyboard
    await page.keyboard.press('2');
    for (const k of ['ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowDown']) await page.keyboard.press(k);
    // preview starts at (2,2): move to (4,3)
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await state(page)).tutorial, { timeout: 30_000 }).toBe(1);
    await page.locator('.coach [data-act="skip"]').click();
    await expect(page.locator('.coach')).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('autumn-pantry:tutorial.done'))).toBe('true');
  });

  test('help is reachable at any time', async ({ page }) => {
    await boot(page);
    await page.locator('[aria-label="How to play (H)"]').click();
    await expect(page.locator('.modal h2')).toHaveText('How to play');
    await page.keyboard.press('Escape');
    await expect(page.locator('.modal-backdrop.open')).toHaveCount(0);
  });
});

test.describe('pantry book & squirrel', () => {
  const pantry = (page: import('@playwright/test').Page) => page.evaluate(() => (window as unknown as { __ap: { pantry(): { totals: { itemsCollected: number; byType: number[] }; unlocked: string[]; cosmetics: { tray: string; accessory: string } } } }).__ap.pantry());

  test('collections count towards the pantry, unlock a milestone and show it at game over', async ({ page }) => {
    await boot(page, 'seed=PANTRY');
    for (let i = 0; i < 80 && (await state(page)).stats.itemsCollected === 0; i++) {
      await ap(page, 'autoMove', 'greedy');
      await page.waitForTimeout(40);
    }
    const s = await state(page);
    expect(s.stats.itemsCollected).toBeGreaterThan(0);
    const p = await pantry(page);
    expect(p.totals.itemsCollected).toBe(s.stats.itemsCollected);
    expect(p.unlocked).toContain('first-harvest');
    await expect(page.locator('.toast.milestone')).toContainText('First harvest', { timeout: 5000 });
    await ap(page, 'forceGameOver');
    await expect(page.locator('.go-milestones')).toContainText('First harvest', { timeout: 10_000 });
  });

  test('pantry book opens from the HUD; locked styles are disabled; choices persist', async ({ page, isMobile }) => {
    await boot(page);
    await page.locator(isMobile ? '.hud-left [aria-label="Pantry book"]' : '[aria-label="Pantry book (P)"]').click();
    await expect(page.locator('.modal h2')).toHaveText('Pantry book');
    await page.locator('[data-tab="style"]').click();
    await expect(page.locator('[data-tray="walnut"]')).toBeDisabled();
    await expect(page.locator('[data-acc="scarf"]')).toBeDisabled();
    await page.keyboard.press('Escape');
    // unlock everything, then pick a style
    await ap(page, 'setPantry', { itemsCollected: 2000, byType: [200, 200, 200, 200, 200], groupsCollected: 50, multiClears: 2, tripleClears: 1, biggestGroup: 9, bestStreak: 9, leavesSwept: 50, gamesPlayed: 9, dailyGames: 5 });
    await page.keyboard.press('p');
    await page.locator('[data-tab="milestones"]').click();
    await expect(page.locator('.ms.done')).toHaveCount(14);
    await page.locator('[data-tab="style"]').click();
    await page.locator('[data-tray="walnut"]').click();
    await page.locator('[data-acc="scarf"]').click();
    await expect(page.locator('[data-acc="scarf"]')).toHaveAttribute('aria-pressed', 'true');
    await page.reload();
    await page.waitForFunction(() => (window as unknown as { __ap?: unknown }).__ap);
    expect((await pantry(page)).cosmetics).toEqual({ tray: 'walnut', accessory: 'scarf' });
  });

  test('idle scenes play through and leave nothing behind; a restart aborts them', async ({ page }) => {
    // scenes run on game time, which slows down on software-rendered CI (frame dt is capped), so allow plenty
    test.setTimeout(240_000);
    await boot(page);
    const sq = () => page.evaluate(() => (window as unknown as { __ap: { squirrel(): { scripted: boolean } } }).__ap.squirrel());
    for (const kind of ['bury', 'leaf'] as const) {
      expect(await ap<boolean>(page, 'squirrelScene', kind)).toBe(true);
      expect((await sq()).scripted).toBe(true);
      await expect.poll(async () => (await sq()).scripted, { timeout: 90_000 }).toBe(false);
      expect((await state(page)).visualCount.orphans).toBe(0);
    }
    expect(await ap<boolean>(page, 'squirrelScene', 'bury')).toBe(true);
    await page.waitForTimeout(600);
    await page.keyboard.press('Escape');
    await page.evaluate(() => (window as unknown as { __ap: { app: { restart(): void } } }).__ap.app.restart());
    await page.waitForTimeout(300);
    expect((await sq()).scripted).toBe(false);
    expect((await state(page)).visualCount.orphans).toBe(0);
  });
});

test('first fit helper sanity', () => {
  expect(firstFit(['..', '..'], [[0, 0], [1, 0]])).toEqual([0, 0]);
});
