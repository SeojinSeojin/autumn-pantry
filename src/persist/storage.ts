/**
 * Local persistence: records, daily records, settings, tutorial state and an
 * in-progress game save. Uses localStorage when available; falls back to
 * memory (e.g. private mode or blocked storage) without throwing.
 */
import type { SerializedGame } from '../core/game';
import { normalizeTotals, type AccessoryId, type PantryTotals, type TrayStyleId } from '../meta/pantry';

export interface KV {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

export class MemoryKV implements KV {
  private m = new Map<string, string>();
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}

export interface Settings {
  sfx: number;
  music: number;
  ambience: number;
  quality: 'auto' | 'low' | 'medium' | 'high';
  reducedMotion: 'auto' | 'on' | 'off';
  /** Anonymous play stats (GoatCounter). Only sent when configured at build time. */
  stats: 'on' | 'off';
}

export const DEFAULT_SETTINGS: Settings = { sfx: 0.8, music: 0.45, ambience: 0.5, quality: 'auto', reducedMotion: 'auto', stats: 'on' };

export interface Cosmetics { tray: TrayStyleId; accessory: AccessoryId }

export interface DailyRecord { best: number; attempts: number; lastScore: number }

export interface LifetimeStats { gamesPlayed: number; itemsCollected: number; bestStreak: number; biggestGroup: number }

const PREFIX = 'autumn-pantry:';

export class Persistence {
  private kv: KV;

  constructor(kv?: KV) {
    if (kv) this.kv = kv;
    else {
      let ls: KV | null = null;
      try {
        ls = window.localStorage;
        const probe = `${PREFIX}probe`;
        ls.setItem(probe, '1');
        ls.removeItem(probe);
      } catch {
        ls = null;
      }
      this.kv = ls ?? new MemoryKV();
    }
  }

  private read<T>(key: string, fallback: T): T {
    try {
      const raw = this.kv.getItem(PREFIX + key);
      return raw == null ? fallback : (JSON.parse(raw) as T);
    } catch {
      return fallback;
    }
  }

  private write(key: string, value: unknown): void {
    try { this.kv.setItem(PREFIX + key, JSON.stringify(value)); } catch { /* quota or disabled */ }
  }

  getSettings(): Settings { return { ...DEFAULT_SETTINGS, ...this.read<Partial<Settings>>('settings', {}) }; }
  setSettings(s: Settings): void { this.write('settings', s); }

  getBest(): number { return this.read<number>('best.classic', 0); }
  /** Records a classic score; returns true when it is a new personal best. */
  submitClassic(score: number): boolean {
    const best = this.getBest();
    if (score > best) { this.write('best.classic', score); return true; }
    return false;
  }

  getDaily(dateKey: string): DailyRecord {
    return this.read<DailyRecord>(`daily.${dateKey}`, { best: 0, attempts: 0, lastScore: 0 });
  }
  /** Records a daily attempt; returns true for a new daily best. */
  submitDaily(dateKey: string, score: number): boolean {
    const rec = this.getDaily(dateKey);
    const isBest = score > rec.best;
    this.write(`daily.${dateKey}`, { best: Math.max(rec.best, score), attempts: rec.attempts + 1, lastScore: score });
    return isBest;
  }

  isTutorialDone(): boolean { return this.read<boolean>('tutorial.done', false); }
  setTutorialDone(v: boolean): void { this.write('tutorial.done', v); }

  /** In-progress game per mode (classic / daily), so switching modes never loses a game. */
  getSave(mode: 'classic' | 'daily'): SerializedGame | null { return this.read<SerializedGame | null>(`save.${mode}`, null); }
  setSave(mode: 'classic' | 'daily', s: SerializedGame | null): void {
    if (s) this.write(`save.${mode}`, s);
    else try { this.kv.removeItem(`${PREFIX}save.${mode}`); } catch { /* ignore */ }
  }

  getStats(): LifetimeStats {
    return { gamesPlayed: 0, itemsCollected: 0, bestStreak: 0, biggestGroup: 0, ...this.read<Partial<LifetimeStats>>('stats', {}) };
  }
  addGameToStats(items: number, streak: number, group: number): LifetimeStats {
    const s = this.getStats();
    const n = {
      gamesPlayed: s.gamesPlayed + 1, itemsCollected: s.itemsCollected + items,
      bestStreak: Math.max(s.bestStreak, streak), biggestGroup: Math.max(s.biggestGroup, group),
    };
    this.write('stats', n);
    return n;
  }

  // ---- Pantry book
  getPantry(): PantryTotals { return normalizeTotals(this.read<Partial<PantryTotals> | null>('pantry', null)); }
  setPantry(t: PantryTotals): void { this.write('pantry', t); }
  getUnlocked(): string[] { const v = this.read<unknown>('pantry.unlocked', []); return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []; }
  setUnlocked(ids: string[]): void { this.write('pantry.unlocked', ids); }
  getCosmetics(): Cosmetics { return { tray: 'honey', accessory: 'none', ...this.read<Partial<Cosmetics>>('pantry.cosmetics', {}) }; }
  setCosmetics(c: Cosmetics): void { this.write('pantry.cosmetics', c); }
}
