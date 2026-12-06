/**
 * The authoritative game state machine. Deterministic, synchronous and
 * independent of rendering, timing and browser APIs.
 */
import {
  Board, EMPTY, LEAF, adjacentLeaves, anyPieceFits, canPlacePiece, findCollectableGroups,
  placementCells, type Group,
} from './board';
import { DEFAULT_CONFIG, type GameConfig } from './config';
import { generateRound, pieceCells, type Cell, type Piece } from './pieces';
import { Rng } from './rng';
import { scoreMove, type ScoreBreakdown } from './scoring';

export type GameMode = 'classic' | 'daily';

export interface GameStats {
  piecesPlaced: number;
  itemsCollected: number;
  groupsCollected: number;
  largestGroup: number;
  longestStreak: number;
  maxGroupsInOneMove: number;
  leavesSwept: number;
  leavesFallen: number;
  rounds: number;
  collectedByType: number[];
}

export interface CollectedGroup extends Group { score: number }

export interface MoveResult {
  slot: number;
  piece: Piece;
  rotation: number;
  placed: Cell[];
  collected: CollectedGroup[];
  leavesSwept: Cell[];
  score: ScoreBreakdown;
  streak: number;
  /** New pieces dealt after this move (round finished), else null. */
  dealt: Piece[] | null;
  /** Leaves that landed at the start of the new round. */
  leavesFell: Cell[];
  /** Announced leaves blown away because their spot was occupied. */
  leavesBlown: Cell[];
  /** Spots announced for the next leaf fall (only when a round started). */
  leavesAnnounced: Cell[] | null;
  gameOver: boolean;
}

export interface SerializedGame {
  v: 1;
  mode: GameMode;
  seed: string;
  config: GameConfig;
  cells: number[];
  tray: (Piece | null)[];
  round: number;
  nextPieceId: number;
  pendingLeaves: [number, number][];
  score: number;
  streak: number;
  sinceLastCollect: number;
  stats: GameStats;
  pieceRng: [number, number, number, number];
  leafRng: [number, number, number, number];
  gameOver: boolean;
}

export class PlacementError extends Error {}

function emptyStats(foodTypes: number): GameStats {
  return {
    piecesPlaced: 0, itemsCollected: 0, groupsCollected: 0, largestGroup: 0,
    longestStreak: 0, maxGroupsInOneMove: 0, leavesSwept: 0, leavesFallen: 0, rounds: 1,
    collectedByType: new Array(foodTypes).fill(0),
  };
}

export class Game {
  readonly config: GameConfig;
  readonly seed: string;
  readonly mode: GameMode;
  board: Board;
  tray: (Piece | null)[];
  round = 1;
  score = 0;
  streak = 0;
  sinceLastCollect = 0;
  gameOver = false;
  stats: GameStats;
  /** Announced landing spots of the next leaf fall (telegraph mode). */
  pendingLeaves: Cell[] = [];
  private nextPieceId = 0;
  private pieceRng: Rng;
  private leafRng: Rng;

  constructor(seed: string, mode: GameMode = 'classic', config: GameConfig = DEFAULT_CONFIG) {
    this.config = config;
    this.seed = seed;
    this.mode = mode;
    this.board = new Board(config.width, config.height);
    // Separate streams: the piece sequence depends only on the seed, never on
    // player decisions, so every daily-challenge player sees the same pieces.
    this.pieceRng = new Rng(`${seed}|pieces`);
    this.leafRng = new Rng(`${seed}|leaves`);
    this.stats = emptyStats(config.foodTypes);
    this.tray = this.deal();
    this.announceLeaves();
    this.gameOver = !anyPieceFits(this.board, this.tray);
  }

  private deal(): Piece[] {
    const pieces = generateRound(this.pieceRng, this.config, this.nextPieceId, this.round);
    this.nextPieceId += pieces.length;
    return pieces;
  }

  /** Number of leaves that fall at the start of `round`. */
  leavesForRound(round: number): number {
    const l = this.config.leaves;
    if (!l.enabled || round < l.firstRound || (round - l.firstRound) % l.interval !== 0) return 0;
    return Math.min(l.maxPerFall, 1 + Math.floor((round - l.firstRound) / l.growEvery));
  }

  /** Picks `n` distinct random empty cells using the leaf RNG stream. */
  private pickEmpty(n: number): Cell[] {
    const empties: number[] = [];
    for (let i = 0; i < this.board.cells.length; i++) if (this.board.cells[i] === EMPTY) empties.push(i);
    const out: Cell[] = [];
    for (let k = 0; k < n && empties.length; k++) {
      const j = this.leafRng.int(empties.length);
      const i = empties[j];
      empties.splice(j, 1);
      out.push([i % this.board.width, Math.floor(i / this.board.width)]);
    }
    return out;
  }

  /** Announces the landing spots for the fall at the start of the next round. */
  private announceLeaves(): void {
    this.pendingLeaves = this.config.leaves.telegraph ? this.pickEmpty(this.leavesForRound(this.round + 1)) : [];
  }

  canPlace(slot: number, rotation: number, x: number, y: number): boolean {
    const piece = this.tray[slot];
    if (!piece || this.gameOver) return false;
    return canPlacePiece(this.board, piece, rotation, x, y);
  }

  /** Places the piece in `slot`. Throws PlacementError for illegal moves. */
  place(slot: number, rotation: number, x: number, y: number): MoveResult {
    if (this.gameOver) throw new PlacementError('Game is over');
    const piece = this.tray[slot];
    if (!piece) throw new PlacementError(`Slot ${slot} is empty`);
    if (!canPlacePiece(this.board, piece, rotation, x, y)) {
      throw new PlacementError(`Cannot place piece at ${x},${y} rotation ${rotation}`);
    }
    const cfg = this.config;
    const placed = placementCells(pieceCells(piece.shape, rotation), x, y);
    placed.forEach(([cx, cy], i) => this.board.set(cx, cy, piece.types[i]));
    this.tray[slot] = null;
    this.stats.piecesPlaced++;

    // Collection: every qualifying group on the board (only groups touching
    // the new piece can qualify, but scanning the board keeps it robust).
    const groups = findCollectableGroups(this.board, cfg.threshold);
    const allCollectedCells = groups.flatMap((g) => g.cells);
    const leaves = groups.length ? adjacentLeaves(this.board, allCollectedCells) : [];
    for (const [cx, cy] of allCollectedCells) this.board.set(cx, cy, EMPTY);
    for (const [cx, cy] of leaves) this.board.set(cx, cy, EMPTY);

    if (groups.length) {
      this.streak = this.streak > 0 && this.sinceLastCollect < cfg.scoring.streakWindow ? this.streak + 1 : 1;
      this.sinceLastCollect = 0;
    } else {
      this.sinceLastCollect++;
      if (this.sinceLastCollect >= cfg.scoring.streakWindow) this.streak = 0;
    }

    const score = scoreMove(placed.length, groups.map((g) => g.cells.length), leaves.length, this.streak, cfg);
    this.score += score.total;

    const s = this.stats;
    for (const g of groups) {
      s.itemsCollected += g.cells.length;
      s.collectedByType[g.type] += g.cells.length;
      s.largestGroup = Math.max(s.largestGroup, g.cells.length);
    }
    s.groupsCollected += groups.length;
    s.maxGroupsInOneMove = Math.max(s.maxGroupsInOneMove, groups.length);
    s.longestStreak = Math.max(s.longestStreak, groups.length ? this.streak : 0);
    s.leavesSwept += leaves.length;

    let dealt: Piece[] | null = null;
    let leavesFell: Cell[] = [];
    let leavesBlown: Cell[] = [];
    let leavesAnnounced: Cell[] | null = null;
    if (this.tray.every((p) => p === null)) {
      this.round++;
      s.rounds = this.round;
      dealt = this.deal();
      this.tray = dealt.slice();
      ({ fell: leavesFell, blown: leavesBlown } = this.dropLeaves());
      this.announceLeaves();
      leavesAnnounced = this.pendingLeaves.slice();
    }

    this.gameOver = !anyPieceFits(this.board, this.tray);

    const collected: CollectedGroup[] = groups.map((g, i) => ({ ...g, score: score.groups[i] }));
    return {
      slot, piece, rotation, placed, collected, leavesSwept: leaves, score,
      streak: this.streak, dealt, leavesFell, leavesBlown, leavesAnnounced, gameOver: this.gameOver,
    };
  }

  /** Resolves the leaf fall at the start of the current round. */
  private dropLeaves(): { fell: Cell[]; blown: Cell[] } {
    const fell: Cell[] = [];
    const blown: Cell[] = [];
    const targets = this.config.leaves.telegraph ? this.pendingLeaves : this.pickEmpty(this.leavesForRound(this.round));
    for (const [x, y] of targets) {
      if (this.board.isEmpty(x, y)) {
        this.board.set(x, y, LEAF);
        fell.push([x, y]);
      } else {
        blown.push([x, y]);
      }
    }
    this.pendingLeaves = [];
    this.stats.leavesFallen += fell.length;
    return { fell, blown };
  }

  serialize(): SerializedGame {
    return {
      v: 1, mode: this.mode, seed: this.seed, config: this.config,
      cells: Array.from(this.board.cells), tray: this.tray.map((p) => (p ? { ...p, types: p.types.slice() } : null)),
      round: this.round, nextPieceId: this.nextPieceId,
      pendingLeaves: this.pendingLeaves.map(([x, y]) => [x, y]),
      score: this.score, streak: this.streak, sinceLastCollect: this.sinceLastCollect,
      stats: structuredCloneStats(this.stats), pieceRng: this.pieceRng.getState(),
      leafRng: this.leafRng.getState(), gameOver: this.gameOver,
    };
  }

  static deserialize(d: SerializedGame): Game {
    if (d.v !== 1) throw new Error('Unsupported save version');
    const g = Object.create(Game.prototype) as Game;
    const w = g as unknown as Record<string, unknown>;
    w.config = d.config;
    w.seed = d.seed;
    w.mode = d.mode;
    g.board = new Board(d.config.width, d.config.height, d.cells);
    g.tray = d.tray.map((p) => (p ? { ...p, types: p.types.slice() } : null));
    g.round = d.round;
    g.score = d.score;
    g.streak = d.streak;
    g.sinceLastCollect = d.sinceLastCollect;
    g.gameOver = d.gameOver;
    g.stats = structuredCloneStats(d.stats);
    w.nextPieceId = d.nextPieceId;
    g.pendingLeaves = d.pendingLeaves.map(([x, y]) => [x, y] as const);
    w.pieceRng = Rng.fromState(d.pieceRng);
    w.leafRng = Rng.fromState(d.leafRng);
    return g;
  }
}

function structuredCloneStats(s: GameStats): GameStats {
  return { ...s, collectedByType: s.collectedByType.slice() };
}
