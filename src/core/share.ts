/**
 * Builds the shareable score summary. Pure so it can be tested.
 */
import type { GameMode, GameStats } from './game';

export interface ShareInput {
  mode: GameMode;
  score: number;
  stats: GameStats;
  /** Seed code for classic games, date key for daily games. */
  id: string;
  url?: string;
}

const FOOD_MARKS = ['acorns', 'chestnuts', 'mushrooms', 'pinecones', 'berries'];

export function buildShareText(s: ShareInput): string {
  const head = s.mode === 'daily'
    ? `Autumn Pantry · Daily ${s.id}`
    : `Autumn Pantry · Classic (seed ${s.id})`;
  const top = s.stats.collectedByType
    .map((n, i) => ({ n, i }))
    .sort((a, b) => b.n - a.n)
    .filter((x) => x.n > 0)
    .slice(0, 2)
    .map((x) => `${x.n} ${FOOD_MARKS[x.i]}`)
    .join(', ');
  const lines = [
    head,
    `Score ${s.score.toLocaleString('en-US')}`,
    `Stored ${s.stats.itemsCollected} treats${top ? ` (${top})` : ''}`,
    `Biggest haul ${s.stats.largestGroup} · Best streak ${s.stats.longestStreak}`,
  ];
  if (s.url) lines.push(s.url);
  return lines.join('\n');
}

/** Builds a URL that reproduces a classic seed or opens the daily challenge. */
export function buildChallengeUrl(base: string, mode: GameMode, id: string): string {
  const u = new URL(base);
  u.search = '';
  u.hash = '';
  if (mode === 'daily') u.searchParams.set('daily', id);
  else u.searchParams.set('seed', id);
  return u.toString();
}
