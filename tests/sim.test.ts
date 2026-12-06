import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/core/config';
import { MAX_MOVES, playGame } from '../src/sim/simulator';
import { greedyStrategy, plannerStrategy, randomStrategy } from '../src/sim/strategies';

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

describe('balance simulation (regression guards)', () => {
  it('is deterministic for a given seed and strategy', () => {
    expect(playGame('det-1', greedyStrategy, DEFAULT_CONFIG)).toEqual(playGame('det-1', greedyStrategy, DEFAULT_CONFIG));
  });

  it('random play does not end prematurely', () => {
    const moves = Array.from({ length: 20 }, (_, i) => playGame(`r-${i}`, randomStrategy, DEFAULT_CONFIG).moves);
    expect(Math.min(...moves)).toBeGreaterThanOrEqual(10);
    expect(mean(moves)).toBeGreaterThan(18);
  });

  it('skill matters: greedy beats random clearly', () => {
    const seeds = Array.from({ length: 8 }, (_, i) => `s-${i}`);
    const r = mean(seeds.map((s) => playGame(s, randomStrategy, DEFAULT_CONFIG).score));
    const g = mean(seeds.map((s) => playGame(s, greedyStrategy, DEFAULT_CONFIG).score));
    expect(g).toBeGreaterThan(r * 2.5);
  });

  it('games always end (no near-infinite games for greedy)', () => {
    for (let i = 0; i < 8; i++) {
      const m = playGame(`end-${i}`, greedyStrategy, DEFAULT_CONFIG);
      expect(m.capped).toBe(false);
      expect(m.moves).toBeLessThan(MAX_MOVES / 2);
    }
  });

  it('a planning player outperforms greedy', { timeout: 120_000 }, () => {
    const seeds = ['p-1', 'p-2', 'p-3'];
    const g = mean(seeds.map((s) => playGame(s, greedyStrategy, DEFAULT_CONFIG).moves));
    const p = mean(seeds.map((s) => playGame(s, plannerStrategy, DEFAULT_CONFIG).moves));
    expect(p).toBeGreaterThan(g);
  });
});
