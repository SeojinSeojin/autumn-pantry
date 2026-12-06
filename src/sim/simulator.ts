/**
 * Headless game simulator: plays complete games with a bot strategy and
 * collects balance metrics. Used by scripts/simulate.ts and tests.
 */
import { legalPlacements } from '../core/board';
import type { GameConfig } from '../core/config';
import { Game } from '../core/game';
import { Rng } from '../core/rng';
import { STRATEGIES, type Strategy } from './strategies';

export const MAX_MOVES = 600;

export interface GameMetrics {
  moves: number;
  score: number;
  groups: number;
  items: number;
  largestGroup: number;
  longestStreak: number;
  multiGroupMoves: number;
  avgOccupancy: number;
  avgLegalMoves: number;
  minLegalMoves: number;
  leavesFallen: number;
  capped: boolean;
}

export function playGame(seed: string, strategy: Strategy, config: GameConfig): GameMetrics {
  const game = new Game(seed, 'classic', config);
  const rng = new Rng(`${seed}|bot|${strategy.name}`);
  let moves = 0, occSum = 0, legalSum = 0, minLegal = Infinity, multi = 0;
  const cells = config.width * config.height;
  while (!game.gameOver && moves < MAX_MOVES) {
    let legal = 0;
    for (const p of game.tray) if (p) legal += legalPlacements(game.board, p).length;
    legalSum += legal; minLegal = Math.min(minLegal, legal);
    const m = strategy.choose(game, rng);
    if (!m) break;
    const r = game.place(m.slot, m.rotation, m.x, m.y);
    if (r.collected.length > 1) multi++;
    moves++;
    occSum += 1 - game.board.emptyCount() / cells;
  }
  return {
    moves, score: game.score, groups: game.stats.groupsCollected, items: game.stats.itemsCollected,
    largestGroup: game.stats.largestGroup, longestStreak: game.stats.longestStreak, multiGroupMoves: multi,
    avgOccupancy: moves ? occSum / moves : 0, avgLegalMoves: moves ? legalSum / moves : 0,
    minLegalMoves: minLegal === Infinity ? 0 : minLegal, leavesFallen: game.stats.leavesFallen,
    capped: moves >= MAX_MOVES,
  };
}

function pct(sorted: number[], p: number): number {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}

export interface Summary {
  strategy: string;
  games: number;
  moves: { mean: number; p10: number; p50: number; p90: number };
  score: { mean: number; p10: number; p50: number; p90: number };
  groupsPerMove: number;
  largestGroupMean: number;
  largestGroupMax: number;
  longestStreakMean: number;
  multiGroupPerGame: number;
  avgOccupancy: number;
  avgLegalMoves: number;
  cappedRate: number;
  earlyEndRate: number; // games ending in < 15 moves
}

export function summarize(name: string, ms: GameMetrics[]): Summary {
  const mean = (f: (m: GameMetrics) => number) => ms.reduce((a, m) => a + f(m), 0) / ms.length;
  const mv = ms.map((m) => m.moves).sort((a, b) => a - b);
  const sc = ms.map((m) => m.score).sort((a, b) => a - b);
  const totalMoves = ms.reduce((a, m) => a + m.moves, 0);
  return {
    strategy: name, games: ms.length,
    moves: { mean: mean((m) => m.moves), p10: pct(mv, 0.1), p50: pct(mv, 0.5), p90: pct(mv, 0.9) },
    score: { mean: mean((m) => m.score), p10: pct(sc, 0.1), p50: pct(sc, 0.5), p90: pct(sc, 0.9) },
    groupsPerMove: ms.reduce((a, m) => a + m.groups, 0) / Math.max(1, totalMoves),
    largestGroupMean: mean((m) => m.largestGroup),
    largestGroupMax: Math.max(...ms.map((m) => m.largestGroup)),
    longestStreakMean: mean((m) => m.longestStreak),
    multiGroupPerGame: mean((m) => m.multiGroupMoves),
    avgOccupancy: mean((m) => m.avgOccupancy),
    avgLegalMoves: mean((m) => m.avgLegalMoves),
    cappedRate: ms.filter((m) => m.capped).length / ms.length,
    earlyEndRate: ms.filter((m) => m.moves < 15).length / ms.length,
  };
}

export function runConfig(config: GameConfig, games: number, strategies = STRATEGIES): Summary[] {
  return strategies.map((s) => {
    const ms: GameMetrics[] = [];
    for (let i = 0; i < games; i++) ms.push(playGame(`sim-${i}`, s, config));
    return summarize(s.name, ms);
  });
}

