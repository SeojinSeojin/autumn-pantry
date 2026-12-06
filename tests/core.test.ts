import { describe, expect, it } from 'vitest';
import {
  Board, EMPTY, LEAF, adjacentLeaves, allGroups, anyPieceFits, canPlacePiece, componentAt,
  findCollectableGroups, legalPlacements, pieceFitsAnywhere,
} from '../src/core/board';
import { DEFAULT_CONFIG, makeConfig } from '../src/core/config';
import { Game, PlacementError } from '../src/core/game';
import { SHAPES, generateRound, pieceCells, rotateCells, sortCells, type Piece } from '../src/core/pieces';
import { Rng, dailySeed, hashString, utcDateKey } from '../src/core/rng';
import { groupScore, multiGroupMultiplier, scoreMove, streakMultiplier } from '../src/core/scoring';

const SIZE = { mono: 1, duo: 2, line3: 3, corner3: 3 } as const;
const P = (type: number, shape: Piece['shape'], id = 0): Piece =>
  ({ id, shape, types: new Array(SIZE[shape]).fill(type) });
const M = (types: number[], shape: Piece['shape'], id = 0): Piece => ({ id, shape, types: types as Piece['types'] });
const noLeaves = makeConfig({ mixedChance: 0, leaves: { ...DEFAULT_CONFIG.leaves, enabled: false } });

/** Builds a game whose board and tray are set explicitly. */
function rigged(rows: string[], tray: (Piece | null)[], config = noLeaves): Game {
  const g = new Game('test', 'classic', config);
  g.board = Board.fromRows(rows);
  g.tray = tray;
  g.gameOver = false;
  return g;
}

describe('rng', () => {
  it('is deterministic for the same seed', () => {
    const a = new Rng('seed'), b = new Rng('seed');
    for (let i = 0; i < 100; i++) expect(a.nextUint()).toBe(b.nextUint());
  });
  it('differs between seeds', () => {
    expect(new Rng('a').nextUint()).not.toBe(new Rng('b').nextUint());
  });
  it('round-trips state', () => {
    const a = new Rng('x');
    a.next(); a.next();
    const b = Rng.fromState(a.getState());
    for (let i = 0; i < 20; i++) expect(b.next()).toBe(a.next());
  });
  it('int stays within range and weighted respects zero weights', () => {
    const r = new Rng('r');
    for (let i = 0; i < 1000; i++) {
      const v = r.int(7);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(7);
      expect(r.weighted([0, 1, 0])).toBe(1);
    }
  });
  it('hashes strings to four uint32s', () => {
    const h = hashString('hello');
    expect(h).toHaveLength(4);
    h.forEach((v) => expect(v >>> 0).toBe(v));
  });
  it('builds UTC date keys', () => {
    expect(utcDateKey(new Date('2026-12-06T23:59:59-05:00'))).toBe('2026-12-07');
    expect(dailySeed('2026-12-06')).toContain('2026-12-06');
  });
});

describe('piece rotation', () => {
  it('rotates a horizontal line to vertical and back', () => {
    expect(pieceCells('line3', 0)).toEqual([[0, 0], [1, 0], [2, 0]]);
    expect(pieceCells('line3', 1)).toEqual([[0, 0], [0, 1], [0, 2]]);
    expect(sortCells(pieceCells('line3', 2))).toEqual(sortCells(pieceCells('line3', 0)));
    // order is preserved: rotation 2 reverses the line
    expect(pieceCells('line3', 2)).toEqual([[2, 0], [1, 0], [0, 0]]);
  });
  it('produces four distinct L orientations', () => {
    const keys = new Set([0, 1, 2, 3].map((r) => JSON.stringify(sortCells(pieceCells('corner3', r)))));
    expect(keys.size).toBe(4);
  });
  it('four quarter turns return to the original', () => {
    for (const s of Object.values(SHAPES)) expect(rotateCells(s, 4)).toEqual(rotateCells(s, 0));
  });
  it('normalises negative rotations', () => {
    expect(pieceCells('corner3', -1)).toEqual(pieceCells('corner3', 3));
  });
  it('rotates clockwise in screen space', () => {
    // corner3 r0: X. / XX  -> r1 (clockwise): XX / X.
    expect(sortCells(pieceCells('corner3', 1))).toEqual([[0, 0], [1, 0], [0, 1]]);
  });
});

describe('placement', () => {
  const empty = Board.fromRows(['...', '...', '...']);
  it('accepts valid placements', () => {
    expect(canPlacePiece(empty, P(0, 'line3'), 0, 0, 0)).toBe(true);
    expect(canPlacePiece(empty, P(0, 'line3'), 1, 2, 0)).toBe(true);
  });
  it('rejects out-of-bounds placements', () => {
    expect(canPlacePiece(empty, P(0, 'line3'), 0, 1, 0)).toBe(false);
    expect(canPlacePiece(empty, P(0, 'mono'), 0, -1, 0)).toBe(false);
    expect(canPlacePiece(empty, P(0, 'duo'), 1, 0, 2)).toBe(false);
  });
  it('rejects overlapping placements and leaves', () => {
    const b = Board.fromRows(['.1.', '...', 'L..']);
    expect(canPlacePiece(b, P(0, 'line3'), 0, 0, 0)).toBe(false);
    expect(canPlacePiece(b, P(0, 'mono'), 0, 0, 2)).toBe(false);
    expect(canPlacePiece(b, P(0, 'line3'), 0, 0, 1)).toBe(true);
  });
  it('enumerates legal placements across rotations', () => {
    expect(legalPlacements(empty, P(0, 'mono'))).toHaveLength(9);
    // line3 on 3x3: 3 horizontal + 3 vertical
    expect(legalPlacements(empty, P(0, 'line3'))).toHaveLength(6);
    // corner3 on 3x3: 4 rotations x 4 positions
    expect(legalPlacements(empty, P(0, 'corner3'))).toHaveLength(16);
  });
  it('a vertical-only gap fits a line only when rotated', () => {
    const b = Board.fromRows(['1.1', '1.1', '1.1']);
    expect(canPlacePiece(b, P(0, 'line3'), 0, 0, 0)).toBe(false);
    expect(pieceFitsAnywhere(b, P(0, 'line3'))).toBe(true);
  });
});

describe('connected components', () => {
  it('finds orthogonal groups and excludes diagonals', () => {
    const b = Board.fromRows([
      '00.1',
      '0.1.',
      '..1.',
      '3...',
    ]);
    const groups = allGroups(b);
    const sizes = groups.map((g) => `${g.type}:${g.cells.length}`).sort();
    // the 1 at (3,0) only touches the (2,1) 1 diagonally
    expect(sizes).toEqual(['0:3', '1:1', '1:2', '3:1']);
  });
  it('componentAt ignores empty and leaf cells', () => {
    const b = Board.fromRows(['L.']);
    expect(componentAt(b, 0, 0)).toEqual([]);
    expect(componentAt(b, 1, 0)).toEqual([]);
  });
  it('detects collectable groups at the threshold only', () => {
    const b = Board.fromRows(['000.', '2220', '....']);
    const g = findCollectableGroups(b, 4);
    expect(g).toHaveLength(0);
    b.set(3, 0, 0);
    const g2 = findCollectableGroups(b, 4);
    expect(g2).toHaveLength(1);
    expect(g2[0].cells).toHaveLength(5);
  });
  it('finds adjacent leaves without duplicates', () => {
    const b = Board.fromRows(['L0', '0L']);
    expect(adjacentLeaves(b, [[1, 0], [0, 1]])).toHaveLength(2);
  });
});

describe('scoring', () => {
  const c = DEFAULT_CONFIG;
  it('group score grows faster than linearly', () => {
    expect(groupScore(4, c)).toBe(40);
    expect(groupScore(5, c)).toBe(60);
    expect(groupScore(6, c)).toBe(90);
    expect(groupScore(7, c) / 7).toBeGreaterThan(groupScore(4, c) / 4);
  });
  it('multi-group and streak multipliers', () => {
    expect(multiGroupMultiplier(1, c)).toBe(1);
    expect(multiGroupMultiplier(2, c)).toBe(1.5);
    expect(multiGroupMultiplier(99, c)).toBe(c.scoring.multiGroup[c.scoring.multiGroup.length - 1]);
    expect(streakMultiplier(1, c)).toBe(1);
    expect(streakMultiplier(3, c)).toBe(2);
    expect(streakMultiplier(100, c)).toBe(c.scoring.streakMax);
  });
  it('scores a move', () => {
    const s = scoreMove(3, [4, 5], 1, 2, c);
    // placement 3 + (40+60)*1.5*1.5 + 15
    expect(s.total).toBe(3 + 225 + 15);
  });
  it('streak multiplier is not applied to non-collecting moves', () => {
    expect(scoreMove(2, [], 0, 5, c).total).toBe(2);
  });
});

describe('game', () => {
  it('collects a group of four and scores it', () => {
    const g = rigged(['000....', '.......', '.......', '.......', '.......', '.......', '.......'],
      [P(0, 'mono', 1), P(1, 'mono', 2), P(2, 'mono', 3)]);
    const r = g.place(0, 0, 3, 0);
    expect(r.collected).toHaveLength(1);
    expect(r.collected[0].cells).toHaveLength(4);
    expect(g.board.get(0, 0)).toBe(EMPTY);
    expect(g.score).toBe(1 + 40);
    expect(g.stats.itemsCollected).toBe(4);
    expect(g.stats.largestGroup).toBe(4);
  });

  it('does not collect diagonal-only connections', () => {
    const g = rigged(['0......', '.0.....', '..0....', '.......', '.......', '.......', '.......'],
      [P(0, 'mono', 1), P(1, 'mono', 2), P(2, 'mono', 3)]);
    const r = g.place(0, 0, 3, 3);
    expect(r.collected).toHaveLength(0);
  });

  it('merges groups bridged by one piece into a large collection', () => {
    // A single bridging piece merges two acorn trios into one big group.
    const g = rigged([
      '000.000',
      '.......', '.......', '.......', '.......', '.......', '.......',
    ], [P(0, 'mono', 1), P(1, 'mono', 2), P(2, 'mono', 3)]);
    const r = g.place(0, 0, 3, 0);
    // the bridge joins both into one group of 7
    expect(r.collected).toHaveLength(1);
    expect(r.collected[0].cells).toHaveLength(7);

    const g2 = rigged([
      '00.....',
      '0......',
      '.......',
      '0......',
      '00.....',
      '.......', '.......',
    ], [P(0, 'line3', 1), P(1, 'mono', 2), P(2, 'mono', 3)]);
    // A vertical line at x=1, y=1..3 touches both trios -> one group of 9.
    const r2 = g2.place(0, 1, 1, 1);
    expect(r2.collected).toHaveLength(1);
    expect(r2.collected[0].cells).toHaveLength(9);
  });


  it('counts simultaneous separate groups (board scan)', () => {
    // A placement completing two groups of the same type that are NOT
    // connected to each other is impossible with a connected piece unless the
    // piece itself joins them — so verify the scan by pre-seeding a board that
    // already holds a qualifying group (robustness path).
    const g = rigged([
      '3333...',
      '.......',
      '......0',
      '......0',
      '......0',
      '.......', '.......',
    ], [P(0, 'mono', 1), P(1, 'mono', 2), P(2, 'mono', 3)]);
    const r = g.place(0, 0, 6, 5);
    expect(r.collected).toHaveLength(2);
    expect(r.score.multiGroup).toBe(1.5);
    expect(g.stats.maxGroupsInOneMove).toBe(2);
  });


  it('throws for illegal placements and keeps state unchanged', () => {
    const g = rigged(['0......', '.......', '.......', '.......', '.......', '.......', '.......'],
      [P(0, 'mono', 1), null, null]);
    expect(() => g.place(0, 0, 0, 0)).toThrow(PlacementError);
    expect(() => g.place(1, 0, 3, 3)).toThrow(PlacementError);
    expect(() => g.place(0, 0, 9, 9)).toThrow(PlacementError);
    expect(g.board.get(0, 0)).toBe(0);
    expect(g.stats.piecesPlaced).toBe(0);
  });

  it('builds streaks within the window and resets after it', () => {
    const g = rigged([
      '000.111',
      '.......',
      '222.333',
      '.......', '.......', '.......', '.......',
    ], [P(0, 'mono', 1), P(1, 'mono', 2), P(4, 'mono', 3)]);
    g.place(0, 0, 3, 0); // collect acorns -> streak 1
    expect(g.streak).toBe(1);
    g.place(2, 0, 0, 6); // miss
    g.tray = [P(2, 'mono', 4), P(4, 'mono', 5), P(4, 'mono', 6)];
    g.place(0, 0, 3, 2); // collect mushrooms within window -> streak 2
    expect(g.streak).toBe(2);
    expect(g.stats.longestStreak).toBe(2);
    g.place(1, 0, 6, 6); // miss 1
    g.place(2, 0, 4, 6); // miss 2
    g.tray = [P(4, 'mono', 7), P(4, 'mono', 8), P(4, 'mono', 9)];
    g.place(0, 0, 0, 4); // miss 3 -> reset
    expect(g.streak).toBe(0);
  });

  it('deals a new round after all three pieces are placed', () => {
    const g = new Game('deal-test', 'classic', noLeaves);
    const firstIds = g.tray.map((p) => p!.id);
    let placedCount = 0;
    let dealt = null;
    while (placedCount < 3) {
      const slot = g.tray.findIndex((p) => p);
      const pl = legalPlacements(g.board, g.tray[slot]!)[0];
      const r = g.place(slot, pl.rotation, pl.x, pl.y);
      placedCount++;
      if (placedCount < 3) expect(r.dealt).toBeNull();
      else dealt = r.dealt;
    }
    expect(dealt).toHaveLength(3);
    expect(g.round).toBe(2);
    expect(g.tray.map((p) => p!.id)).toEqual(firstIds.map((i) => i + 3));
  });

  it('generates rounds with valid shapes and never three of one type', () => {
    const rng = new Rng('gen');
    for (let i = 0; i < 500; i++) {
      const round = generateRound(rng, DEFAULT_CONFIG, i * 3);
      expect(round).toHaveLength(3);
      for (const p of round) {
        expect(p.types).toHaveLength(SIZE[p.shape]);
        for (const t of p.types) {
          expect(t).toBeGreaterThanOrEqual(0);
          expect(t).toBeLessThan(5);
        }
        expect(new Set(p.types).size).toBeLessThanOrEqual(2);
        expect(Object.keys(SHAPES)).toContain(p.shape);
      }
    }
  });
});

describe('game over', () => {
  it('is not over while any remaining piece fits', () => {
    const b = Board.fromRows(['111', '1.1', '111']);
    expect(anyPieceFits(b, [P(0, 'line3'), P(0, 'mono'), null])).toBe(true);
  });
  it('is over only when no remaining piece fits in any rotation', () => {
    const b = Board.fromRows(['1.1', '1.1', '111']);
    // vertical gap of 2: duo fits only rotated
    expect(anyPieceFits(b, [P(0, 'duo'), null, null])).toBe(true);
    expect(anyPieceFits(b, [P(0, 'line3'), P(0, 'corner3'), null])).toBe(false);
  });
  it('ends when the last cell is filled and only big pieces remain', () => {
    const g = rigged([
      '1213121',
      '3132313',
      '1213121',
      '3132313',
      '1213121',
      '3132313',
      '12131..',
    ], [P(4, 'mono', 1), P(4, 'line3', 2), null]);
    const r = g.place(0, 0, 5, 6);
    // one empty cell remains at (6,6); line3 cannot fit
    expect(g.board.get(6, 6)).toBe(EMPTY);
    expect(r.gameOver).toBe(true);
    expect(g.gameOver).toBe(true);
    expect(() => g.place(1, 0, 6, 6)).toThrow(PlacementError);
  });
  it('is not over when only a later-dealt piece would fit but a current one does', () => {
    const g = rigged([
      '1213121',
      '3132313',
      '1213121',
      '3132313',
      '1213121',
      '3132313',
      '1213...',
    ], [P(4, 'line3', 1), P(4, 'line3', 2), null]);
    expect(g.canPlace(0, 0, 4, 6)).toBe(true);
  });
});

describe('determinism and daily challenge', () => {
  it('same seed yields the same piece sequence regardless of moves', () => {
    const seq = (strategyPick: number) => {
      const g = new Game(dailySeed('2026-12-06'), 'daily', noLeaves);
      const out: string[] = [];
      for (let i = 0; i < 12 && !g.gameOver; i++) {
        const slot = g.tray.findIndex((p) => p);
        const pls = legalPlacements(g.board, g.tray[slot]!);
        const pl = pls[(strategyPick * 7 + i) % pls.length];
        const r = g.place(slot, pl.rotation, pl.x, pl.y);
        if (r.dealt) out.push(r.dealt.map((p) => `${p.types.join('')}${p.shape}`).join(','));
      }
      return out;
    };
    expect(seq(1)).toEqual(seq(2));
  });
  it('different dates produce different sequences', () => {
    const a = new Game(dailySeed('2026-12-06'), 'daily').tray.map((p) => `${p!.types.join('')}${p!.shape}`);
    const b = new Game(dailySeed('2026-12-07'), 'daily').tray.map((p) => `${p!.types.join('')}${p!.shape}`);
    const c = new Game(dailySeed('2026-12-08'), 'daily').tray.map((p) => `${p!.types.join('')}${p!.shape}`);
    expect(a.join() === b.join() && b.join() === c.join()).toBe(false);
  });
  it('serialize/deserialize resumes identically', () => {
    const g = new Game('resume', 'classic');
    for (let i = 0; i < 5; i++) {
      const slot = g.tray.findIndex((p) => p);
      const pl = legalPlacements(g.board, g.tray[slot]!)[0];
      g.place(slot, pl.rotation, pl.x, pl.y);
    }
    const copy = Game.deserialize(JSON.parse(JSON.stringify(g.serialize())));
    expect(copy.board.toRows()).toEqual(g.board.toRows());
    for (let i = 0; i < 8 && !g.gameOver; i++) {
      const slot = g.tray.findIndex((p) => p);
      const pl = legalPlacements(g.board, g.tray[slot]!)[0];
      const a = g.place(slot, pl.rotation, pl.x, pl.y);
      const b = copy.place(slot, pl.rotation, pl.x, pl.y);
      expect(b.score.total).toBe(a.score.total);
      expect(b.dealt).toEqual(a.dealt);
      expect(b.leavesFell).toEqual(a.leavesFell);
      expect(b.leavesAnnounced).toEqual(a.leavesAnnounced);
    }
    expect(copy.score).toBe(g.score);
  });
  it('restart with the same seed reproduces the opening tray', () => {
    const a = new Game('R1');
    const b = new Game('R1');
    expect(b.tray).toEqual(a.tray);
  });
});

describe('leaves', () => {
  const leafCfg = makeConfig({ mixedChance: 0, leaves: { enabled: true, firstRound: 2, interval: 1, growEvery: 99, maxPerFall: 4, telegraph: true } });
  const placeFirst = (g: Game) => {
    const slot = g.tray.findIndex((p) => p);
    const pl = legalPlacements(g.board, g.tray[slot]!)[0];
    return g.place(slot, pl.rotation, pl.x, pl.y);
  };

  it('announces landing spots one round ahead on empty cells', () => {
    const g = new Game('leafy', 'classic', leafCfg);
    expect(g.pendingLeaves).toHaveLength(1);
    const [x, y] = g.pendingLeaves[0];
    expect(g.board.get(x, y)).toBe(EMPTY);
  });

  it('lands announced leaves on empty spots when the next round starts', () => {
    const g = new Game('leafy', 'classic', leafCfg);
    const spot = g.pendingLeaves[0];
    // place the three opening pieces away from the spot
    let r;
    for (let i = 0; i < 3; i++) {
      const slot = g.tray.findIndex((p) => p);
      const pl = legalPlacements(g.board, g.tray[slot]!).find((pl) =>
        !pieceCellsAt(g.tray[slot]!, pl).some(([cx, cy]) => cx === spot[0] && cy === spot[1]))!;
      r = g.place(slot, pl.rotation, pl.x, pl.y);
    }
    expect(r!.leavesFell).toEqual([spot]);
    expect(g.board.get(spot[0], spot[1])).toBe(LEAF);
    expect(g.stats.leavesFallen).toBe(1);
    expect(r!.leavesAnnounced).toHaveLength(1);
  });

  it('blows away an announced leaf whose spot was filled', () => {
    const g = new Game('leafy', 'classic', leafCfg);
    const spot = g.pendingLeaves[0];
    g.tray = [P(0, 'mono', 100), P(1, 'mono', 101), P(2, 'mono', 102)];
    g.place(0, 0, spot[0], spot[1]);
    g.place(1, 0, spot[0] === 0 ? 6 : 0, 6);
    const r = g.place(2, 0, spot[0] === 0 ? 6 : 0, 5);
    expect(r.leavesFell).toEqual([]);
    expect(r.leavesBlown).toEqual([spot]);
    expect(g.stats.leavesFallen).toBe(0);
  });

  it('a collection sweeps adjacent leaves and scores them', () => {
    const g = rigged([
      '000....',
      'L......',
      '.......', '.......', '.......', '.......', '.......',
    ], [P(0, 'mono', 1), P(1, 'mono', 2), P(2, 'mono', 3)]);
    const r = g.place(0, 0, 3, 0);
    expect(r.leavesSwept).toEqual([[0, 1]]);
    expect(g.board.get(0, 1)).toBe(EMPTY);
    expect(r.score.leaves).toBe(DEFAULT_CONFIG.scoring.leafSweep);
    expect(g.stats.leavesSwept).toBe(1);
  });

  it('leaf count grows over rounds up to the maximum', () => {
    const g = new Game('x');
    const l = DEFAULT_CONFIG.leaves;
    expect(g.leavesForRound(l.firstRound - 1)).toBe(0);
    expect(g.leavesForRound(l.firstRound)).toBe(1);
    expect(g.leavesForRound(l.firstRound + l.growEvery)).toBe(2);
    expect(g.leavesForRound(1000)).toBe(l.maxPerFall);
  });

  it('untelegraphed leaves fall without announcement', () => {
    const cfg = makeConfig({ mixedChance: 0, leaves: { ...leafCfg.leaves, telegraph: false } });
    const g = new Game('leafy', 'classic', cfg);
    expect(g.pendingLeaves).toHaveLength(0);
    let fell = 0;
    for (let i = 0; i < 6 && !g.gameOver; i++) fell += placeFirst(g).leavesFell.length;
    expect(fell).toBe(2);
  });
});

describe('mixed bundles', () => {
  it('places each food on its own cell, following rotation', () => {
    const g = rigged(['.......', '.......', '.......', '.......', '.......', '.......', '.......'],
      [M([0, 0, 2], 'line3', 1), P(1, 'mono', 2), P(3, 'mono', 3)]);
    g.place(0, 1, 0, 0); // vertical: canonical cell order top->bottom
    expect([g.board.get(0, 0), g.board.get(0, 1), g.board.get(0, 2)]).toEqual([0, 0, 2]);
    const g2 = rigged(['.......', '.......', '.......', '.......', '.......', '.......', '.......'],
      [M([0, 0, 2], 'line3', 1), P(1, 'mono', 2), P(3, 'mono', 3)]);
    g2.place(0, 3, 0, 0); // rotated 270°: order reversed
    expect([g2.board.get(0, 0), g2.board.get(0, 1), g2.board.get(0, 2)]).toEqual([2, 0, 0]);
  });

  it('a mixed piece can collect two groups at once with the multi-group bonus', () => {
    const g = rigged([
      '000....',
      '222....',
      '2......',
      '.......', '.......', '.......', '.......',
    ], [M([0, 2], 'duo', 1), P(1, 'mono', 2), P(3, 'mono', 3)]);
    // vertical duo at x=3: acorn at (3,0), mushroom at (3,1)
    const r = g.place(0, 1, 3, 0);
    expect(r.collected).toHaveLength(2);
    expect(r.collected.map((c) => c.cells.length).sort()).toEqual([4, 5]);
    expect(r.score.multiGroup).toBe(1.5);
    expect(g.stats.maxGroupsInOneMove).toBe(2);
  });

  it('mixed duos and lines expose four rotations, single-food lines two', () => {
    expect(legalPlacements(Board.fromRows(['..', '..']), M([0, 1], 'duo')).length).toBe(8);
    expect(legalPlacements(Board.fromRows(['..', '..']), P(0, 'duo')).length).toBe(4);
  });
});

function pieceCellsAt(p: Piece, pl: { rotation: number; x: number; y: number }) {
  return pieceCells(p.shape, pl.rotation).map(([dx, dy]) => [pl.x + dx, pl.y + dy] as const);
}
