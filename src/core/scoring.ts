/**
 * Scoring rules. Pure functions so they can be unit tested and shown in
 * the in-game help.
 */
import type { GameConfig } from './config';

/** Points for a single collected group of `size` items. */
export function groupScore(size: number, config: GameConfig): number {
  const { perItem, bigGroupStep } = config.scoring;
  const extra = Math.max(0, size - config.threshold);
  return perItem * size + bigGroupStep * extra * (extra + 1);
}

export function multiGroupMultiplier(groupCount: number, config: GameConfig): number {
  const m = config.scoring.multiGroup;
  return m[Math.min(groupCount, m.length - 1)] ?? 1;
}

export function streakMultiplier(streak: number, config: GameConfig): number {
  if (streak <= 1) return 1;
  return Math.min(config.scoring.streakMax, 1 + config.scoring.streakStep * (streak - 1));
}

export interface ScoreBreakdown {
  placement: number;
  groups: number[];
  groupBase: number;
  multiGroup: number;
  streak: number;
  leaves: number;
  total: number;
}

export function scoreMove(
  placedCells: number,
  groupSizes: number[],
  leavesSwept: number,
  streak: number,
  config: GameConfig,
): ScoreBreakdown {
  const groups = groupSizes.map((s) => groupScore(s, config));
  const groupBase = groups.reduce((a, b) => a + b, 0);
  const multiGroup = multiGroupMultiplier(groupSizes.length, config);
  const streakMult = groupSizes.length > 0 ? streakMultiplier(streak, config) : 1;
  const placement = placedCells * config.scoring.placePerCell;
  const leaves = leavesSwept * config.scoring.leafSweep;
  const total = Math.round(placement + groupBase * multiGroup * streakMult + leaves);
  return { placement, groups, groupBase, multiGroup, streak: streakMult, leaves, total };
}
