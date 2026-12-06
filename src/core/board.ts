/**
 * Board state and pure rule helpers: placement validation, connected
 * components, collection detection.
 */
import { distinctRotations, pieceCells, pieceRotations, type Cell, type FoodType, type Piece } from './pieces';

export const EMPTY = -1;
/** A fallen leaf: blocks the cell; swept away by an adjacent collection. */
export const LEAF = 9;

export type CellValue = number; // EMPTY | FoodType | LEAF

export class Board {
  readonly width: number;
  readonly height: number;
  readonly cells: Int8Array;

  constructor(width: number, height: number, cells?: ArrayLike<number>) {
    this.width = width;
    this.height = height;
    this.cells = new Int8Array(width * height).fill(EMPTY);
    if (cells) this.cells.set(cells);
  }

  clone(): Board { return new Board(this.width, this.height, this.cells); }

  idx(x: number, y: number): number { return y * this.width + x; }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  get(x: number, y: number): CellValue { return this.cells[this.idx(x, y)]; }

  set(x: number, y: number, v: CellValue): void { this.cells[this.idx(x, y)] = v; }

  isEmpty(x: number, y: number): boolean { return this.cells[this.idx(x, y)] === EMPTY; }

  emptyCount(): number {
    let n = 0;
    for (let i = 0; i < this.cells.length; i++) if (this.cells[i] === EMPTY) n++;
    return n;
  }

  /** Builds a board from rows of characters: '.' empty, '0'-'4' food, 'L' leaf. */
  static fromRows(rows: string[]): Board {
    const b = new Board(rows[0].length, rows.length);
    rows.forEach((row, y) => {
      [...row].forEach((ch, x) => {
        b.set(x, y, ch === '.' ? EMPTY : ch === 'L' ? LEAF : Number(ch));
      });
    });
    return b;
  }

  toRows(): string[] {
    const rows: string[] = [];
    for (let y = 0; y < this.height; y++) {
      let r = '';
      for (let x = 0; x < this.width; x++) {
        const v = this.get(x, y);
        r += v === EMPTY ? '.' : v === LEAF ? 'L' : String(v);
      }
      rows.push(r);
    }
    return rows;
  }
}

/** Absolute cells a piece would occupy when its top-left anchor is at (x, y). */
export function placementCells(shapeCells: readonly Cell[], x: number, y: number): Cell[] {
  return shapeCells.map(([dx, dy]) => [x + dx, y + dy] as const);
}

export function canPlaceCells(board: Board, shapeCells: readonly Cell[], x: number, y: number): boolean {
  for (const [dx, dy] of shapeCells) {
    const cx = x + dx, cy = y + dy;
    if (!board.inBounds(cx, cy) || !board.isEmpty(cx, cy)) return false;
  }
  return true;
}

export function canPlacePiece(board: Board, piece: Piece, rotation: number, x: number, y: number): boolean {
  return canPlaceCells(board, pieceCells(piece.shape, rotation), x, y);
}

export interface Placement { rotation: number; x: number; y: number }

/** Enumerates every legal placement of a piece over all distinct rotations. */
export function legalPlacements(board: Board, piece: Piece): Placement[] {
  const out: Placement[] = [];
  for (const rotation of pieceRotations(piece)) {
    const cells = pieceCells(piece.shape, rotation);
    for (let y = 0; y < board.height; y++) {
      for (let x = 0; x < board.width; x++) {
        if (canPlaceCells(board, cells, x, y)) out.push({ rotation, x, y });
      }
    }
  }
  return out;
}

export function pieceFitsAnywhere(board: Board, piece: Piece): boolean {
  for (const rotation of distinctRotations(piece.shape)) {
    const cells = pieceCells(piece.shape, rotation);
    for (let y = 0; y < board.height; y++) {
      for (let x = 0; x < board.width; x++) {
        if (canPlaceCells(board, cells, x, y)) return true;
      }
    }
  }
  return false;
}

/** True when at least one of the remaining pieces can still be placed. */
export function anyPieceFits(board: Board, pieces: readonly (Piece | null)[]): boolean {
  return pieces.some((p) => p !== null && pieceFitsAnywhere(board, p));
}

export interface Group {
  type: FoodType;
  cells: Cell[];
}

const DIRS: readonly Cell[] = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** Orthogonally connected same-type component containing (x, y). */
export function componentAt(board: Board, x: number, y: number, visited?: Uint8Array): Cell[] {
  const type = board.get(x, y);
  const seen = visited ?? new Uint8Array(board.width * board.height);
  const out: Cell[] = [];
  if (type === EMPTY || type === LEAF) return out;
  const stack: Cell[] = [[x, y]];
  seen[board.idx(x, y)] = 1;
  while (stack.length) {
    const [cx, cy] = stack.pop()!;
    out.push([cx, cy]);
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx, ny = cy + dy;
      if (!board.inBounds(nx, ny)) continue;
      const i = board.idx(nx, ny);
      if (seen[i] || board.cells[i] !== type) continue;
      seen[i] = 1;
      stack.push([nx, ny]);
    }
  }
  return out;
}

/** All connected same-type food groups on the board. */
export function allGroups(board: Board): Group[] {
  const seen = new Uint8Array(board.width * board.height);
  const groups: Group[] = [];
  for (let y = 0; y < board.height; y++) {
    for (let x = 0; x < board.width; x++) {
      const i = board.idx(x, y);
      const v = board.cells[i];
      if (seen[i] || v === EMPTY || v === LEAF) continue;
      groups.push({ type: v as FoodType, cells: componentAt(board, x, y, seen) });
    }
  }
  return groups;
}

/** Groups at or above the collection threshold. */
export function findCollectableGroups(board: Board, threshold: number): Group[] {
  return allGroups(board).filter((g) => g.cells.length >= threshold);
}

/** Leaves orthogonally adjacent to any of the given cells. */
export function adjacentLeaves(board: Board, cells: readonly Cell[]): Cell[] {
  const seen = new Set<number>();
  const out: Cell[] = [];
  for (const [x, y] of cells) {
    for (const [dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy;
      if (!board.inBounds(nx, ny)) continue;
      const i = board.idx(nx, ny);
      if (board.cells[i] === LEAF && !seen.has(i)) {
        seen.add(i);
        out.push([nx, ny]);
      }
    }
  }
  return out;
}

export { DIRS };
