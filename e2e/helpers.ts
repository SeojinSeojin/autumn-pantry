import { expect, type Page } from '@playwright/test';

export interface State {
  mode: string; score: number; round: number; gameOver: boolean; board: string[];
  tray: ({ id: number; shape: string; types: number[] } | null)[]; seed: string;
  stats: { itemsCollected: number; piecesPlaced: number }; animating: boolean;
  pending: [number, number][]; tutorial: number; modal: string | null;
  visualCount: { food: number; leaves: number; orphans: number };
}

export async function boot(page: Page, query = ''): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  await page.goto(`./?test=1${query ? `&${query}` : ''}`);
  await page.waitForFunction(() => (window as unknown as { __ap?: unknown }).__ap, null, { timeout: 60_000 });
  await expect(page.locator('.loading')).toHaveCount(0, { timeout: 30_000 });
  return errors;
}

export const state = (page: Page): Promise<State> =>
  page.evaluate(() => (window as unknown as { __ap: { state(): State } }).__ap.state());

export const ap = <T>(page: Page, fn: string, ...args: unknown[]): Promise<T> =>
  page.evaluate(([f, a]) => {
    const api = (window as unknown as { __ap: Record<string, (...x: unknown[]) => unknown> }).__ap;
    return api[f as string](...(a as unknown[])) as T;
  }, [fn, args] as const);

export const cellScreen = (page: Page, x: number, y: number) => ap<{ x: number; y: number }>(page, 'cellScreen', x, y);
export const slotScreen = (page: Page, i: number) => ap<{ x: number; y: number }>(page, 'slotScreen', i);

export async function waitIdle(page: Page): Promise<void> {
  await page.waitForFunction(() => !(window as unknown as { __ap: { state(): State } }).__ap.state().animating, null, { timeout: 60_000 });
}

export const foodCount = (board: string[]) => board.join('').replace(/[.L]/g, '').length;
export const leafCount = (board: string[]) => board.join('').replace(/[^L]/g, '').length;

/** Finds an anchor where a piece of the given shape fits, scanning the board. */
export function firstFit(board: string[], cells: [number, number][]): [number, number] | null {
  for (let y = 0; y < board.length; y++) for (let x = 0; x < board[0].length; x++) {
    if (cells.every(([dx, dy]) => board[y + dy]?.[x + dx] === '.')) return [x, y];
  }
  return null;
}

/** Dispatches a pointer gesture with a specific pointerType (touch/pen/mouse). */
export async function pointerDrag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, pointerType: 'touch' | 'mouse' | 'pen', steps = 10): Promise<void> {
  await page.evaluate(async ({ from, to, pointerType, steps }) => {
    const c = document.getElementById('game-canvas')!;
    const ev = (type: string, x: number, y: number) => c.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, pointerId: 7, pointerType, clientX: x, clientY: y, isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1,
    }));
    ev('pointerdown', from.x, from.y);
    for (let i = 1; i <= steps; i++) {
      ev('pointermove', from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps);
      await new Promise((r) => setTimeout(r, 16));
    }
    await new Promise((r) => setTimeout(r, 60));
    ev('pointerup', to.x, to.y);
  }, { from, to, pointerType, steps });
}

/** Dispatches a tap (down + up, no movement) with a specific pointerType. */
export async function pointerTap(page: Page, at: { x: number; y: number }, pointerType: 'touch' | 'mouse' | 'pen'): Promise<void> {
  await page.evaluate(async ({ at, pointerType }) => {
    const c = document.getElementById('game-canvas')!;
    const ev = (type: string) => c.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, pointerId: 9, pointerType, clientX: at.x, clientY: at.y, isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1,
    }));
    ev('pointerdown');
    await new Promise((r) => setTimeout(r, 40));
    ev('pointerup');
    await new Promise((r) => setTimeout(r, 30));
  }, { at, pointerType });
}
