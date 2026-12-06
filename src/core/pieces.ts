/**
 * Piece shapes, rotation and generation. Pure logic.
 */
import type { Rng } from './rng';
import type { GameConfig } from './config';

export type Cell = readonly [number, number]; // [x, y]

export const FOOD_NAMES = ['Acorn', 'Chestnut', 'Mushroom', 'Pinecone', 'Berries'] as const;
export type FoodType = 0 | 1 | 2 | 3 | 4;

export type ShapeId = 'mono' | 'duo' | 'line3' | 'corner3';

/** Canonical (rotation 0) cell offsets for each shape. */
export const SHAPES: Record<ShapeId, readonly Cell[]> = {
  mono: [[0, 0]],
  duo: [[0, 0], [1, 0]],
  line3: [[0, 0], [1, 0], [2, 0]],
  corner3: [[0, 0], [0, 1], [1, 1]],
};

export const SHAPE_SIZE: Record<ShapeId, number> = { mono: 1, duo: 2, line3: 3, corner3: 3 };

/** Number of geometrically distinct rotations. */
export const SHAPE_ROTATIONS: Record<ShapeId, number> = { mono: 1, duo: 2, line3: 2, corner3: 4 };

export interface Piece {
  /** Monotonic id unique within a game. */
  id: number;
  shape: ShapeId;
  /**
   * Food type of each cell, in the shape's canonical cell order. Most pieces
   * are a single food; "forager's bundles" mix two foods.
   */
  types: FoodType[];
}

export function isMixed(p: Piece): boolean {
  return p.types.some((t) => t !== p.types[0]);
}

/**
 * Rotates cells 90° clockwise `rotation` times (screen coordinates, y down)
 * and normalises so the minimum x and y are 0. Cell order is preserved, so
 * index i of the result is the rotated canonical cell i (keeps per-cell food
 * types attached to the right cell).
 */
export function rotateCells(cells: readonly Cell[], rotation: number): Cell[] {
  const r = ((rotation % 4) + 4) % 4;
  let out: [number, number][] = cells.map(([x, y]) => [x, y]);
  for (let i = 0; i < r; i++) out = out.map(([x, y]) => [-y, x]);
  const minX = Math.min(...out.map((c) => c[0]));
  const minY = Math.min(...out.map((c) => c[1]));
  return out.map(([x, y]) => [x - minX, y - minY]);
}

/** Sorted copy (row-major) for order-independent comparisons. */
export function sortCells(cells: readonly Cell[]): Cell[] {
  return [...cells].sort((p, q) => p[1] - q[1] || p[0] - q[0]);
}

const cellCache = new Map<string, Cell[]>();

export function pieceCells(shape: ShapeId, rotation: number): readonly Cell[] {
  const r = ((rotation % 4) + 4) % 4;
  const key = `${shape}:${r}`;
  let c = cellCache.get(key);
  if (!c) {
    c = rotateCells(SHAPES[shape], r);
    cellCache.set(key, c);
  }
  return c;
}

export function shapeBounds(cells: readonly Cell[]): { w: number; h: number } {
  let w = 0, h = 0;
  for (const [x, y] of cells) { w = Math.max(w, x + 1); h = Math.max(h, y + 1); }
  return { w, h };
}

/**
 * Rotations that produce distinct placements for this piece. A mixed duo
 * rotated 180° swaps its foods, so it needs all four rotations; single-food
 * pieces only need the geometrically distinct ones.
 */
export function distinctRotations(shape: ShapeId, mixed = false): number[] {
  const n = mixed && shape !== 'mono' ? 4 : SHAPE_ROTATIONS[shape];
  return Array.from({ length: n }, (_, i) => i);
}

export function pieceRotations(p: Piece): number[] {
  return distinctRotations(p.shape, isMixed(p));
}

const SHAPE_ORDER: ShapeId[] = ['mono', 'duo', 'line3', 'corner3'];

export function mixedChanceForRound(config: GameConfig, round: number): number {
  return Math.max(config.mixedChance, Math.min(config.mixedMax, config.mixedChance + config.mixedRamp * (round - 1)));
}

/**
 * Generates one round of pieces. The primary food of each piece is drawn so a
 * round never has three pieces led by the same food; shapes follow the
 * configured weights; multi-cell pieces are sometimes mixed bundles.
 */
export function generateRound(rng: Rng, config: GameConfig, nextId: number, round = 1): Piece[] {
  const pieces: Piece[] = [];
  const mixedChance = mixedChanceForRound(config, round);
  const typeCounts = new Array(config.foodTypes).fill(0);
  for (let i = 0; i < config.piecesPerRound; i++) {
    const shape = SHAPE_ORDER[rng.weighted(SHAPE_ORDER.map((s) => config.shapeWeights[s]))];
    const typeWeights = typeCounts.map((c) => (c >= 2 ? 0 : 1));
    const type = rng.weighted(typeWeights) as FoodType;
    typeCounts[type]++;
    const size = SHAPE_SIZE[shape];
    const types: FoodType[] = new Array(size).fill(type);
    if (size > 1 && rng.next() < mixedChance) {
      // One cell (an end cell for lines/corners, so the two foods read as
      // "two of these + one of those") becomes a different food.
      let other = rng.int(config.foodTypes - 1) as FoodType;
      if (other >= type) other = (other + 1) as FoodType;
      const idx = size === 2 ? 1 : (rng.next() < 0.5 ? 0 : size - 1);
      types[idx] = other;
    }
    pieces.push({ id: nextId + i, shape, types });
  }
  return pieces;
}
