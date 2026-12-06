/**
 * Headless balance simulator CLI.
 *
 *   npm run simulate                      # default config, all strategies
 *   npm run simulate -- --games 200       # more seeds
 *   npm run simulate -- --sweep           # compare candidate configurations
 *   npm run simulate -- --json out.json   # also write machine-readable results
 */
import { writeFileSync } from 'node:fs';
import { DEFAULT_CONFIG, makeConfig, type GameConfig } from '../src/core/config';
import { MAX_MOVES, runConfig, type Summary } from '../src/sim/simulator';
import { STRATEGIES } from '../src/sim/strategies';

function fmt(s: Summary): string {
  const f = (n: number, d = 0) => n.toFixed(d).padStart(6);
  return `${s.strategy.padEnd(8)} moves μ${f(s.moves.mean)} [p10 ${f(s.moves.p10)} p50 ${f(s.moves.p50)} p90 ${f(s.moves.p90)}]` +
    ` score μ${f(s.score.mean)} p50 ${f(s.score.p50)} | grp/mv ${f(s.groupsPerMove, 3)} maxGrp μ${f(s.largestGroupMean, 1)} (${s.largestGroupMax})` +
    ` streak μ${f(s.longestStreakMean, 1)} multi/g ${f(s.multiGroupPerGame, 1)} occ ${f(s.avgOccupancy * 100, 0)}%` +
    ` legal ${f(s.avgLegalMoves, 0)} capped ${f(s.cappedRate * 100, 0)}% early ${f(s.earlyEndRate * 100, 0)}%`;
}

const L = DEFAULT_CONFIG.leaves;
const CANDIDATES: Record<string, Partial<GameConfig>> = {
  'A: single-food pieces, no leaves (spec baseline)': { mixedChance: 0, leaves: { ...L, enabled: false } },
  'B: single-food pieces, leaves': { mixedChance: 0 },
  'C: 30% bundles, no leaves': { leaves: { ...L, enabled: false } },
  'D: 30% bundles, leaves (default)': {},
  'E: 45% bundles, leaves': { mixedChance: 0.45 },
  'F: 30% bundles, faster leaves': { leaves: { ...L, growEvery: 3 } },
  'G: 30% bundles, gentle leaves': { leaves: { ...L, firstRound: 4, growEvery: 7, maxPerFall: 3 } },
  'H: 30% bundles, 6x6': { width: 6, height: 6 },
  'I: 30% bundles, untelegraphed leaves': { leaves: { ...L, telegraph: false } },
  'J: 20% bundles, leaves': { mixedChance: 0.2 },
  'K: 40% bundles, faster leaves': { mixedChance: 0.4, leaves: { ...L, growEvery: 4 } },
  'L: 35% bundles, leaves every round, grow/4, max 3': { mixedChance: 0.35, leaves: { ...L, growEvery: 4, maxPerFall: 3 } },
  'M: 30% bundles, leaves grow/4 max 8': { leaves: { ...L, growEvery: 4, maxPerFall: 8 } },
  'N: bundles 25%->60% (+1.5%/rd), leaves grow/4 max 8': { mixedChance: 0.25, mixedRamp: 0.015, mixedMax: 0.6, leaves: { ...L, growEvery: 4, maxPerFall: 8 } },
  'O: bundles 25%->60% (+1.5%/rd), leaves grow/3 max 8': { mixedChance: 0.25, mixedRamp: 0.015, mixedMax: 0.6, leaves: { ...L, growEvery: 3, maxPerFall: 8 } },
  'P: bundles 20%->70% (+2%/rd), leaves grow/5 max 8': { mixedChance: 0.2, mixedRamp: 0.02, mixedMax: 0.7, leaves: { ...L, growEvery: 5, maxPerFall: 8 } },
  'Q: bundles 25%->50% (+1%/rd), leaves grow/4 max 8, streak window 3': { mixedChance: 0.25, mixedRamp: 0.01, mixedMax: 0.5, leaves: { ...L, growEvery: 4, maxPerFall: 8 } },
  'R: Q + streak window 2': { mixedChance: 0.25, mixedRamp: 0.01, mixedMax: 0.5, leaves: { ...L, growEvery: 4, maxPerFall: 8 }, scoring: { ...DEFAULT_CONFIG.scoring, streakWindow: 2 } },
  'S: Q + streak window 1 (back-to-back)': { mixedChance: 0.25, mixedRamp: 0.01, mixedMax: 0.5, leaves: { ...L, growEvery: 4, maxPerFall: 8 }, scoring: { ...DEFAULT_CONFIG.scoring, streakWindow: 1 } },
};

{
  const args = process.argv.slice(2);
  const games = Number(args[args.indexOf('--games') + 1]) || 60;
  const jsonOut = args.includes('--json') ? args[args.indexOf('--json') + 1] : null;
  const results: Record<string, Summary[]> = {};
  const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
  const stratNames = args.includes('--strategies') ? args[args.indexOf('--strategies') + 1].split(',') : null;
  const strategies = STRATEGIES.filter((s) => !stratNames || stratNames.includes(s.name));
  let configs: Record<string, Partial<GameConfig>> = args.includes('--sweep') ? CANDIDATES : { 'default': {} };
  if (only) configs = Object.fromEntries(Object.entries(CANDIDATES).filter(([k]) => k.startsWith(only + ':')));
  for (const [name, ov] of Object.entries(configs)) {
    results[name] = [];
    for (const strat of strategies) {
      const t0 = Date.now();
      const [res] = runConfig(makeConfig(ov), games, [strat]);
      results[name].push(res);
      console.log(`${name.padEnd(36)} ${fmt(res)}  (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
    }
  }
  if (jsonOut) {
    writeFileSync(jsonOut, JSON.stringify({ games, maxMoves: MAX_MOVES, results }, null, 2));
    console.log(`\nwrote ${jsonOut}`);
  }
}
