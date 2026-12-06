/**
 * Tunable game parameters. Values chosen from the balance simulation
 * (see scripts/simulate.ts and docs/BALANCE.md).
 */
import type { ShapeId } from './pieces';

export interface GameConfig {
  width: number;
  height: number;
  foodTypes: number;
  /** Minimum orthogonally connected same-type group size that is collected. */
  threshold: number;
  piecesPerRound: number;
  shapeWeights: Record<ShapeId, number>;
  /** Chance that a multi-cell piece is a mixed two-food bundle (round 1). */
  mixedChance: number;
  /** Increase of the bundle chance per round ("the season deepens") ... */
  mixedRamp: number;
  /** ... up to this chance. */
  mixedMax: number;
  scoring: {
    perItem: number;
    /** Extra points per item for each item beyond the threshold (quadratic growth). */
    bigGroupStep: number;
    /** Multiplier applied for collecting k groups in one move: index = k. */
    multiGroup: number[];
    /** Streak multiplier increment per consecutive collecting placement window. */
    streakStep: number;
    streakMax: number;
    /** A streak survives this many placements without a collection, minus one. */
    streakWindow: number;
    leafSweep: number;
    placePerCell: number;
  };
  leaves: {
    enabled: boolean;
    /** First round (1-based) at whose start leaves fall. */
    firstRound: number;
    /** Leaves fall at the start of every `interval`-th round. */
    interval: number;
    /** Leaves per fall grows by one every `growEvery` rounds ... */
    growEvery: number;
    /** ... up to this many. */
    maxPerFall: number;
    /**
     * When true, landing spots are announced one round ahead and a leaf
     * whose spot is occupied when it falls is blown away.
     */
    telegraph: boolean;
  };
}

export const DEFAULT_CONFIG: GameConfig = {
  width: 7,
  height: 7,
  foodTypes: 5,
  threshold: 4,
  piecesPerRound: 3,
  shapeWeights: { mono: 2, duo: 4, line3: 3, corner3: 3 },
  mixedChance: 0.25,
  mixedRamp: 0.01,
  mixedMax: 0.5,
  scoring: {
    perItem: 10,
    bigGroupStep: 5,
    multiGroup: [1, 1, 1.5, 2, 2.5, 3],
    streakStep: 0.5,
    streakMax: 4,
    streakWindow: 2,
    leafSweep: 15,
    placePerCell: 1,
  },
  leaves: {
    enabled: true,
    firstRound: 3,
    interval: 1,
    growEvery: 4,
    maxPerFall: 8,
    telegraph: true,
  },
};

export function makeConfig(overrides: Partial<GameConfig> = {}): GameConfig {
  return {
    ...DEFAULT_CONFIG,
    ...overrides,
    shapeWeights: { ...DEFAULT_CONFIG.shapeWeights, ...(overrides.shapeWeights ?? {}) },
    scoring: { ...DEFAULT_CONFIG.scoring, ...(overrides.scoring ?? {}) },
    leaves: { ...DEFAULT_CONFIG.leaves, ...(overrides.leaves ?? {}) },
  };
}
