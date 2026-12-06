import { describe, expect, it } from 'vitest';
import { Game, type MoveResult } from '../src/core/game';
import { greedyStrategy } from '../src/sim/strategies';
import { Rng } from '../src/core/rng';
import {
  ACCESSORIES, MILESTONES, TRAY_STYLES, applyGameEnd, applyMove, availableCosmetics, emptyTotals, isDone,
  newlyCompleted, normalizeTotals, unlockedBy,
} from '../src/meta/pantry';
import { MemoryKV, Persistence } from '../src/persist/storage';

const fakeMove = (groups: { type: number; n: number }[], swept = 0): MoveResult => ({
  collected: groups.map((g) => ({ type: g.type, cells: Array.from({ length: g.n }, (_, i) => [i, 0] as [number, number]), score: 0 })),
  leavesSwept: Array.from({ length: swept }, (_, i) => [i, 1] as [number, number]),
} as unknown as MoveResult);

describe('pantry book', () => {
  it('accumulates per-type totals, multi clears, sweeps and streaks per move', () => {
    let t = emptyTotals();
    t = applyMove(t, fakeMove([{ type: 0, n: 4 }]), 1);
    t = applyMove(t, fakeMove([{ type: 2, n: 5 }, { type: 4, n: 4 }], 2), 3);
    t = applyMove(t, fakeMove([{ type: 1, n: 4 }, { type: 1, n: 4 }, { type: 3, n: 6 }]), 2);
    expect(t.byType).toEqual([4, 8, 5, 6, 4]);
    expect(t.itemsCollected).toBe(27);
    expect(t.groupsCollected).toBe(6);
    expect(t.multiClears).toBe(2);
    expect(t.tripleClears).toBe(1);
    expect(t.leavesSwept).toBe(2);
    expect(t.bestStreak).toBe(3);
    expect(t.biggestGroup).toBe(6);
  });

  it('counts finished games, dailies and best score', () => {
    const stats = { longestStreak: 5, largestGroup: 7 } as never;
    let t = applyGameEnd(emptyTotals(), stats, 900, 'classic');
    t = applyGameEnd(t, stats, 400, 'daily');
    expect(t.gamesPlayed).toBe(2);
    expect(t.dailyGames).toBe(1);
    expect(t.bestScore).toBe(900);
    expect(t.bestStreak).toBe(5);
    expect(t.biggestGroup).toBe(7);
  });

  it('does not mutate its input', () => {
    const t = emptyTotals();
    applyMove(t, fakeMove([{ type: 0, n: 4 }]), 1);
    expect(t.byType).toEqual([0, 0, 0, 0, 0]);
  });

  it('reports newly completed milestones once', () => {
    let t = applyMove(emptyTotals(), fakeMove([{ type: 0, n: 4 }, { type: 1, n: 4 }]), 1);
    const first = newlyCompleted(t, []).map((m) => m.id);
    expect(first).toContain('first-harvest');
    expect(first).toContain('double');
    expect(newlyCompleted(t, first)).toEqual([]);
    t = applyMove(t, fakeMove([{ type: 3, n: 9 }]), 1);
    expect(newlyCompleted(t, first).map((m) => m.id)).toEqual(['huge']);
  });

  it('unlocks cosmetics from completed milestones; defaults always available', () => {
    expect([...availableCosmetics([]).trays]).toEqual(['honey']);
    expect([...availableCosmetics([]).accessories]).toEqual(['none']);
    const all = availableCosmetics(MILESTONES.map((m) => m.id));
    expect(all.trays.size).toBe(TRAY_STYLES.length);
    expect(all.accessories.size).toBe(ACCESSORIES.length);
    // every non-default cosmetic has exactly one unlocking milestone
    for (const s of TRAY_STYLES.filter((x) => x.id !== 'honey')) expect(unlockedBy('tray', s.id)).toBeTruthy();
    for (const a of ACCESSORIES.filter((x) => x.id !== 'none')) expect(unlockedBy('accessory', a.id)).toBeTruthy();
    expect(new Set(MILESTONES.map((m) => m.id)).size).toBe(MILESTONES.length);
  });

  it('normalises old or corrupt saves', () => {
    expect(normalizeTotals(null)).toEqual(emptyTotals());
    const t = normalizeTotals({ itemsCollected: 12, byType: [3, 'x' as never] });
    expect(t.itemsCollected).toBe(12);
    expect(t.byType).toEqual([3, 0, 0, 0, 0]);
  });

  it('persists totals, unlocked ids and cosmetics', () => {
    const p = new Persistence(new MemoryKV());
    expect(p.getPantry()).toEqual(emptyTotals());
    expect(p.getCosmetics()).toEqual({ tray: 'honey', accessory: 'none' });
    const t = applyMove(emptyTotals(), fakeMove([{ type: 4, n: 5 }]), 1);
    p.setPantry(t); p.setUnlocked(['first-harvest']); p.setCosmetics({ tray: 'birch', accessory: 'scarf' });
    expect(p.getPantry().byType[4]).toBe(5);
    expect(p.getUnlocked()).toEqual(['first-harvest']);
    expect(p.getCosmetics()).toEqual({ tray: 'birch', accessory: 'scarf' });
  });

  it('a real bot game produces consistent totals', () => {
    const g = new Game('PANTRY');
    const rng = new Rng('bot');
    let t = emptyTotals();
    for (let i = 0; i < 600 && !g.gameOver; i++) {
      const m = greedyStrategy.choose(g, rng)!;
      const r = g.place(m.slot, m.rotation, m.x, m.y);
      t = applyMove(t, r, g.streak);
    }
    t = applyGameEnd(t, g.stats, g.score, 'classic');
    expect(t.itemsCollected).toBe(g.stats.itemsCollected);
    expect(t.byType).toEqual(g.stats.collectedByType);
    expect(t.leavesSwept).toBe(g.stats.leavesSwept);
    expect(t.biggestGroup).toBe(g.stats.largestGroup);
    expect(isDone(MILESTONES[0], t)).toBe(true);
  });
});
