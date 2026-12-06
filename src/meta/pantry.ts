/**
 * The Pantry book: lifetime totals, milestones and the cosmetics they unlock.
 * Pure data + functions (no DOM, no Three.js) so it can be unit-tested.
 *
 * Totals are updated per move (so milestones can unlock mid-game) and per finished game.
 * Tutorial moves never count.
 */
import type { GameMode, GameStats, MoveResult } from '../core/game';

export interface PantryTotals {
  version: 1;
  byType: number[];          // items collected per food type (acorn, chestnut, mushroom, pinecone, berries)
  itemsCollected: number;
  groupsCollected: number;
  multiClears: number;       // moves that collected 2+ groups
  tripleClears: number;      // moves that collected 3+ groups
  biggestGroup: number;
  bestStreak: number;
  leavesSwept: number;
  gamesPlayed: number;
  dailyGames: number;
  bestScore: number;
}

export const emptyTotals = (): PantryTotals => ({
  version: 1, byType: [0, 0, 0, 0, 0], itemsCollected: 0, groupsCollected: 0, multiClears: 0, tripleClears: 0,
  biggestGroup: 0, bestStreak: 0, leavesSwept: 0, gamesPlayed: 0, dailyGames: 0, bestScore: 0,
});

/** Fills in fields missing from older saves. */
export function normalizeTotals(raw: Partial<PantryTotals> | null | undefined): PantryTotals {
  const e = emptyTotals();
  if (!raw || typeof raw !== 'object') return e;
  const t = { ...e, ...raw, version: 1 as const };
  t.byType = Array.from({ length: 5 }, (_, i) => Math.max(0, Number(raw.byType?.[i]) || 0));
  return t;
}

export function applyMove(t: PantryTotals, r: MoveResult, streak: number): PantryTotals {
  const n = { ...t, byType: t.byType.slice() };
  for (const g of r.collected) {
    n.byType[g.type] = (n.byType[g.type] ?? 0) + g.cells.length;
    n.itemsCollected += g.cells.length;
    n.groupsCollected += 1;
    n.biggestGroup = Math.max(n.biggestGroup, g.cells.length);
  }
  if (r.collected.length >= 2) n.multiClears += 1;
  if (r.collected.length >= 3) n.tripleClears += 1;
  n.leavesSwept += r.leavesSwept.length;
  n.bestStreak = Math.max(n.bestStreak, streak);
  return n;
}

export function applyGameEnd(t: PantryTotals, stats: GameStats, score: number, mode: GameMode): PantryTotals {
  return {
    ...t,
    byType: t.byType.slice(),
    gamesPlayed: t.gamesPlayed + 1,
    dailyGames: t.dailyGames + (mode === 'daily' ? 1 : 0),
    bestStreak: Math.max(t.bestStreak, stats.longestStreak),
    biggestGroup: Math.max(t.biggestGroup, stats.largestGroup),
    bestScore: Math.max(t.bestScore, score),
  };
}

// ------------------------------------------------------------------ cosmetics

export type TrayStyleId = 'honey' | 'walnut' | 'birch' | 'cherry' | 'golden';
export type AccessoryId = 'none' | 'scarf' | 'acornCap' | 'flower';

/** `wood` multiplies the tray's wood texture; `lift` is a small emissive add so pale woods can lighten. */
export interface TrayStyle { id: TrayStyleId; name: string; wood: string; lift: string; swatch: string }
export interface Accessory { id: AccessoryId; name: string }

export const TRAY_STYLES: TrayStyle[] = [
  { id: 'honey', name: 'Honey oak', wood: '#ffffff', lift: '#000000', swatch: '#d9a868' },
  { id: 'birch', name: 'Birch', wood: '#ece6dc', lift: '#4d4332', swatch: '#ead7b3' },
  { id: 'walnut', name: 'Walnut', wood: '#9a6a4f', lift: '#000000', swatch: '#8a5a3c' },
  { id: 'cherry', name: 'Cherry', wood: '#f0a084', lift: '#120400', swatch: '#c86f55' },
  { id: 'golden', name: 'Golden harvest', wood: '#ffe28f', lift: '#2a1c00', swatch: '#e8bd4f' },
];

export const ACCESSORIES: Accessory[] = [
  { id: 'none', name: 'Nothing' },
  { id: 'scarf', name: 'Cosy scarf' },
  { id: 'acornCap', name: 'Acorn cap' },
  { id: 'flower', name: 'Autumn flower' },
];

export type Reward = { kind: 'tray'; id: TrayStyleId } | { kind: 'accessory'; id: AccessoryId };

// ------------------------------------------------------------------ milestones

export interface Milestone {
  id: string;
  title: string;
  description: string;
  /** Current value and target, for the progress bar. */
  progress(t: PantryTotals): { value: number; target: number };
  reward?: Reward;
}

const count = (target: number, f: (t: PantryTotals) => number) => (t: PantryTotals) => ({ value: Math.min(target, f(t)), target });

export const MILESTONES: Milestone[] = [
  { id: 'first-harvest', title: 'First harvest', description: 'Collect your first group.', progress: count(1, (t) => t.groupsCollected) },
  { id: 'regular', title: 'Pantry regular', description: 'Finish 5 games.', progress: count(5, (t) => t.gamesPlayed), reward: { kind: 'accessory', id: 'scarf' } },
  { id: 'double', title: 'Double delight', description: 'Collect two groups with one piece.', progress: count(1, (t) => t.multiClears), reward: { kind: 'tray', id: 'birch' } },
  { id: 'acorns', title: 'Acorn hoarder', description: 'Store 150 acorns.', progress: count(150, (t) => t.byType[0]), reward: { kind: 'accessory', id: 'acornCap' } },
  { id: 'chestnuts', title: 'Chestnut roaster', description: 'Store 150 chestnuts.', progress: count(150, (t) => t.byType[1]), reward: { kind: 'tray', id: 'walnut' } },
  { id: 'mushrooms', title: 'Mushroom forager', description: 'Store 150 mushrooms.', progress: count(150, (t) => t.byType[2]) },
  { id: 'pinecones', title: 'Pinecone keeper', description: 'Store 150 pinecones.', progress: count(150, (t) => t.byType[3]) },
  { id: 'berries', title: 'Berry picker', description: 'Store 150 berries.', progress: count(150, (t) => t.byType[4]), reward: { kind: 'accessory', id: 'flower' } },
  { id: 'huge', title: 'Huge haul', description: 'Collect a group of 8 or more.', progress: count(8, (t) => t.biggestGroup), reward: { kind: 'tray', id: 'cherry' } },
  { id: 'streak', title: 'On a roll', description: 'Reach a streak of 8.', progress: count(8, (t) => t.bestStreak) },
  { id: 'sweeper', title: 'Leaf sweeper', description: 'Sweep 40 leaves.', progress: count(40, (t) => t.leavesSwept) },
  { id: 'triple', title: 'Triple treat', description: 'Collect three groups with one piece.', progress: count(1, (t) => t.tripleClears) },
  { id: 'daily', title: 'Daily devotee', description: 'Finish 5 daily challenges.', progress: count(5, (t) => t.dailyGames) },
  { id: 'master', title: 'Pantry master', description: 'Store 1,500 treats in total.', progress: count(1500, (t) => t.itemsCollected), reward: { kind: 'tray', id: 'golden' } },
];

export const isDone = (m: Milestone, t: PantryTotals) => { const p = m.progress(t); return p.value >= p.target; };

/** Milestones completed in `next` that are not yet in `unlocked`. */
export function newlyCompleted(next: PantryTotals, unlocked: readonly string[]): Milestone[] {
  return MILESTONES.filter((m) => !unlocked.includes(m.id) && isDone(m, next));
}

export function rewardName(r: Reward): string {
  return r.kind === 'tray' ? `${TRAY_STYLES.find((s) => s.id === r.id)!.name} tray` : ACCESSORIES.find((a) => a.id === r.id)!.name;
}

/** Cosmetics available given the unlocked milestone ids (defaults are always available). */
export function availableCosmetics(unlocked: readonly string[]): { trays: Set<TrayStyleId>; accessories: Set<AccessoryId> } {
  const trays = new Set<TrayStyleId>(['honey']);
  const accessories = new Set<AccessoryId>(['none']);
  for (const m of MILESTONES) {
    if (!m.reward || !unlocked.includes(m.id)) continue;
    if (m.reward.kind === 'tray') trays.add(m.reward.id);
    else accessories.add(m.reward.id);
  }
  return { trays, accessories };
}

/** Which milestone unlocks a cosmetic (for "locked" hints). */
export function unlockedBy(kind: Reward['kind'], id: string): Milestone | undefined {
  return MILESTONES.find((m) => m.reward && m.reward.kind === kind && m.reward.id === id);
}
