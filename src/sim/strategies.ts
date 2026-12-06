/**
 * Bot strategies for headless balance simulation.
 */
import { Board, DIRS, EMPTY, LEAF, allGroups, legalPlacements, type Placement } from '../core/board';
import type { Game } from '../core/game';
import { SHAPES, distinctRotations, pieceCells, type ShapeId } from '../core/pieces';
import { Rng } from '../core/rng';

export interface Move { slot: number; rotation: number; x: number; y: number }

export interface Strategy {
  name: string;
  choose(game: Game, rng: Rng): Move | null;
}

function allMoves(game: Game): Move[] {
  const moves: Move[] = [];
  game.tray.forEach((p, slot) => {
    if (!p) return;
    for (const pl of legalPlacements(game.board, p)) moves.push({ slot, ...pl });
  });
  return moves;
}

/** Applies a move to a cloned game-free board and returns resulting board + groups. */
function simulateOnBoard(game: Game, m: Move): { board: Board; collected: number[]; leaves: number } {
  const board = game.board.clone();
  const piece = game.tray[m.slot]!;
  pieceCells(piece.shape, m.rotation).forEach(([dx, dy], i) => board.set(m.x + dx, m.y + dy, piece.types[i]));
  const groups = allGroups(board).filter((g) => g.cells.length >= game.config.threshold);
  let leaves = 0;
  for (const g of groups) {
    for (const [x, y] of g.cells) {
      for (const [dx, dy] of DIRS) {
        const nx = x + dx, ny = y + dy;
        if (board.inBounds(nx, ny) && board.get(nx, ny) === LEAF) { board.set(nx, ny, EMPTY); leaves++; }
      }
    }
  }
  for (const g of groups) for (const [x, y] of g.cells) board.set(x, y, EMPTY);
  return { board, collected: groups.map((g) => g.cells.length), leaves };
}

export const randomStrategy: Strategy = {
  name: 'random',
  choose(game, rng) {
    const moves = allMoves(game);
    return moves.length ? moves[rng.int(moves.length)] : null;
  },
};

/** Maximises the immediate points of the move; ties broken randomly. */
export const greedyStrategy: Strategy = {
  name: 'greedy',
  choose(game, rng) {
    const moves = allMoves(game);
    if (!moves.length) return null;
    let best: Move[] = [];
    let bestScore = -Infinity;
    for (const m of moves) {
      const r = simulateOnBoard(game, m);
      const sc = r.collected.reduce((a, b) => a + b * b, 0) * 10 + r.leaves * 15;
      if (sc > bestScore) { bestScore = sc; best = [m]; } else if (sc === bestScore) best.push(m);
    }
    return best[rng.int(best.length)];
  },
};

const PROBE_SHAPES: ShapeId[] = ['duo', 'line3', 'corner3'];

/** Count of placements available to generic shapes: proxy for board flexibility. */
function flexibility(board: Board): number {
  let total = 0;
  for (const s of PROBE_SHAPES) {
    for (const r of distinctRotations(s)) {
      const cells = pieceCells(s, r);
      for (let y = 0; y < board.height; y++) {
        for (let x = 0; x < board.width; x++) {
          let ok = true;
          for (const [dx, dy] of cells) {
            const cx = x + dx, cy = y + dy;
            if (cx >= board.width || cy >= board.height || board.get(cx, cy) !== EMPTY) { ok = false; break; }
          }
          if (ok) total++;
        }
      }
    }
  }
  return total;
}

/** Heuristic board evaluation used by the planner. */
export function evaluateBoard(board: Board, threshold: number): number {
  let empty = 0, isolatedEmpty = 0, leaves = 0;
  for (let y = 0; y < board.height; y++) {
    for (let x = 0; x < board.width; x++) {
      const v = board.get(x, y);
      if (v === LEAF) { leaves++; continue; }
      if (v !== EMPTY) continue;
      empty++;
      let n = 0;
      for (const [dx, dy] of DIRS) {
        const nx = x + dx, ny = y + dy;
        if (board.inBounds(nx, ny) && board.get(nx, ny) === EMPTY) n++;
      }
      if (n === 0) isolatedEmpty++;
    }
  }
  let groupPotential = 0, deadFood = 0;
  for (const g of allGroups(board)) {
    // Empty neighbours of the group: room to grow to the threshold.
    const frontier = new Set<number>();
    for (const [x, y] of g.cells) {
      for (const [dx, dy] of DIRS) {
        const nx = x + dx, ny = y + dy;
        if (board.inBounds(nx, ny) && board.get(nx, ny) === EMPTY) frontier.add(board.idx(nx, ny));
      }
    }
    if (frontier.size === 0) deadFood += g.cells.length;
    else groupPotential += g.cells.length * g.cells.length * Math.min(frontier.size, 3);
    void threshold;
  }
  return empty * 3 + flexibility(board) * 0.4 + groupPotential * 0.9 - isolatedEmpty * 6 - deadFood * 5 - leaves * 6;
}

/** Plans for future flexibility, group formation and space. */
export const plannerStrategy: Strategy = {
  name: 'planner',
  choose(game, rng) {
    const moves = allMoves(game);
    if (!moves.length) return null;
    let best: Move | null = null;
    let bestVal = -Infinity;
    for (const m of moves) {
      const r = simulateOnBoard(game, m);
      const immediate = r.collected.reduce((a, b) => a + b * b, 0) * 6 + r.collected.length * 25 + r.leaves * 25;
      let val = immediate + evaluateBoard(r.board, game.config.threshold);
      // Block announced leaves by occupying their landing spots.
      for (const [lx, ly] of game.pendingLeaves) if (r.board.get(lx, ly) !== EMPTY) val += 9;
      // Keep the remaining tray placeable.
      const others = game.tray.filter((p, i) => p && i !== m.slot);
      for (const p of others) if (legalPlacements(r.board, p!).length === 0) val -= 400;
      val += rng.next() * 0.01;
      if (val > bestVal) { bestVal = val; best = m; }
    }
    return best;
  },
};

export const STRATEGIES: Strategy[] = [randomStrategy, greedyStrategy, plannerStrategy];

export type { Placement };
export { SHAPES };
