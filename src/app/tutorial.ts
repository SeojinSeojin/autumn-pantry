/**
 * Short interactive tutorial: three tiny scripted boards that teach
 * placing, collecting, rotating and leaves. Uses the real Game rules with a
 * rigged board/tray, so what the player learns is exactly how the game works.
 */
import { Board } from '../core/board';
import { DEFAULT_CONFIG, makeConfig } from '../core/config';
import { Game, type MoveResult } from '../core/game';
import type { Piece } from '../core/pieces';

export interface TutorialStep {
  text: string;
  rows: string[];
  tray: (Piece | null)[];
  /** Cell to point at (screen hint), and slot to point from. */
  hint?: { slot: number; cell: [number, number] };
  leaves?: [number, number][];
  /** Step completes when this returns true for a move. */
  done: (r: MoveResult) => boolean;
}

const cfg = makeConfig({ mixedChance: 0, leaves: { ...DEFAULT_CONFIG.leaves, enabled: false } });
const P = (types: number[], shape: Piece['shape'], id: number): Piece => ({ id, shape, types: types as Piece['types'] });

export const TUTORIAL_STEPS: TutorialStep[] = [
  {
    text: 'Drag the acorn next to its friends. <b>Four in a row</b> and the squirrel collects them!',
    rows: ['.......', '.......', '.......', '.000...', '.......', '.......', '.......'],
    tray: [null, P([0], 'mono', 900), null],
    hint: { slot: 1, cell: [4, 3] },
    done: (r) => r.collected.length > 0,
  },
  {
    text: 'Any shape works — groups just need to touch <b>side by side</b>. Tap a piece (or its ↻ button) to <b>turn</b> it, then place the mushrooms.',
    rows: ['.......', '.......', '..2....', '..2....', '.......', '.......', '.......'],
    tray: [P([2, 2], 'duo', 901), null, null],
    hint: { slot: 0, cell: [2, 4] },
    done: (r) => r.collected.length > 0,
  },
  {
    text: 'Leaves drift onto the tray every round. <b>Collect food next to a leaf</b> to sweep it away — or fill a marked spot to block a falling leaf.',
    rows: ['.......', '.......', '.......', '.......', '.33L...', '.......', '.......'],
    tray: [null, null, P([3, 3], 'duo', 902)],
    hint: { slot: 2, cell: [1, 5] },
    leaves: [[5, 1]],
    done: (r) => r.collected.length > 0,
  },
];

export function makeTutorialGame(step: TutorialStep): Game {
  const g = new Game('tutorial', 'classic', cfg);
  g.board = Board.fromRows(step.rows);
  g.tray = step.tray.map((p) => (p ? { ...p, types: p.types.slice() } : null));
  g.pendingLeaves = (step.leaves ?? []).map(([x, y]) => [x, y] as const);
  g.gameOver = false;
  return g;
}
