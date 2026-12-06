import { describe, expect, it } from 'vitest';
import { Game } from '../src/core/game';
import { legalPlacements } from '../src/core/board';
import { buildChallengeUrl, buildShareText } from '../src/core/share';
import { DEFAULT_SETTINGS, MemoryKV, Persistence } from '../src/persist/storage';

describe('persistence', () => {
  it('stores classic best only when improved', () => {
    const p = new Persistence(new MemoryKV());
    expect(p.getBest()).toBe(0);
    expect(p.submitClassic(120)).toBe(true);
    expect(p.submitClassic(80)).toBe(false);
    expect(p.getBest()).toBe(120);
    expect(p.submitClassic(121)).toBe(true);
  });

  it('tracks daily records per date with attempts', () => {
    const p = new Persistence(new MemoryKV());
    expect(p.submitDaily('2026-12-06', 300)).toBe(true);
    expect(p.submitDaily('2026-12-06', 200)).toBe(false);
    expect(p.getDaily('2026-12-06')).toEqual({ best: 300, attempts: 2, lastScore: 200 });
    expect(p.getDaily('2026-12-07').best).toBe(0);
  });

  it('round-trips settings with defaults for missing fields', () => {
    const kv = new MemoryKV();
    const p = new Persistence(kv);
    expect(p.getSettings()).toEqual(DEFAULT_SETTINGS);
    p.setSettings({ ...DEFAULT_SETTINGS, music: 0, quality: 'low' });
    expect(new Persistence(kv).getSettings().music).toBe(0);
    kv.setItem('autumn-pantry:settings', JSON.stringify({ sfx: 0.2 }));
    expect(new Persistence(kv).getSettings()).toEqual({ ...DEFAULT_SETTINGS, sfx: 0.2 });
  });

  it('survives corrupted JSON', () => {
    const kv = new MemoryKV();
    kv.setItem('autumn-pantry:best.classic', '{not json');
    expect(new Persistence(kv).getBest()).toBe(0);
  });

  it('saves and restores an in-progress game', () => {
    const p = new Persistence(new MemoryKV());
    const g = new Game('SAVE01');
    const slot = g.tray.findIndex((x) => x);
    const pl = legalPlacements(g.board, g.tray[slot]!)[0];
    g.place(slot, pl.rotation, pl.x, pl.y);
    p.setSave('classic', g.serialize());
    expect(p.getSave('daily')).toBeNull();
    const restored = Game.deserialize(p.getSave('classic')!);
    expect(restored.board.toRows()).toEqual(g.board.toRows());
    expect(restored.tray).toEqual(g.tray);
    p.setSave('classic', null);
    expect(p.getSave('classic')).toBeNull();
  });

  it('tutorial flag and lifetime stats', () => {
    const p = new Persistence(new MemoryKV());
    expect(p.isTutorialDone()).toBe(false);
    p.setTutorialDone(true);
    expect(p.isTutorialDone()).toBe(true);
    p.addGameToStats(10, 2, 6);
    const s = p.addGameToStats(5, 4, 5);
    expect(s).toEqual({ gamesPlayed: 2, itemsCollected: 15, bestStreak: 4, biggestGroup: 6 });
  });
});

describe('sharing', () => {
  it('builds a readable summary with challenge id', () => {
    const g = new Game('X');
    g.score = 1234;
    g.stats.itemsCollected = 20;
    g.stats.collectedByType = [8, 0, 12, 0, 0];
    g.stats.largestGroup = 7;
    g.stats.longestStreak = 3;
    const t = buildShareText({ mode: 'daily', score: g.score, stats: g.stats, id: '2026-12-06', url: 'https://x.test/?daily=2026-12-06' });
    expect(t).toContain('Daily 2026-12-06');
    expect(t).toContain('1,234');
    expect(t).toContain('12 mushrooms, 8 acorns');
    expect(t).toContain('https://x.test/?daily=2026-12-06');
  });
  it('builds challenge URLs', () => {
    expect(buildChallengeUrl('https://a.b/game/?foo=1#x', 'classic', 'ABC123')).toBe('https://a.b/game/?seed=ABC123');
    expect(buildChallengeUrl('https://a.b/game/', 'daily', '2026-12-06')).toBe('https://a.b/game/?daily=2026-12-06');
  });
});
