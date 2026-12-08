import { describe, expect, it } from 'vitest';
import { Analytics, hitUrl, isLocalHost, scoreBucket, shouldTrack, validCode } from '../src/meta/analytics';

const gate = { code: 'autumn-pantry', optedOut: false, testMode: false, hostname: 'seojinseojin.github.io', doNotTrack: false };

describe('analytics', () => {
  it('only tracks when configured, allowed and on a real host', () => {
    expect(shouldTrack(gate)).toBe(true);
    expect(shouldTrack({ ...gate, code: undefined })).toBe(false);
    expect(shouldTrack({ ...gate, code: '' })).toBe(false);
    expect(shouldTrack({ ...gate, code: 'Bad Code!' })).toBe(false);
    expect(shouldTrack({ ...gate, optedOut: true })).toBe(false);
    expect(shouldTrack({ ...gate, testMode: true })).toBe(false);
    expect(shouldTrack({ ...gate, doNotTrack: true })).toBe(false);
    for (const h of ['localhost', '127.0.0.1', '192.168.1.4', '10.0.0.2', '172.20.1.1', 'mac.local', '']) {
      expect(isLocalHost(h)).toBe(true);
      expect(shouldTrack({ ...gate, hostname: h })).toBe(false);
    }
    expect(isLocalHost('172.32.0.1')).toBe(false);
  });

  it('validates GoatCounter site codes', () => {
    expect(validCode('autumn-pantry')).toBe(true);
    expect(validCode('a1')).toBe(true);
    expect(validCode('-x')).toBe(false);
    expect(validCode('x.evil.com/')).toBe(false);
    expect(validCode(null)).toBe(false);
  });

  it('builds documented /count pixel URLs for page views and events', () => {
    const pv = new URL(hitUrl('autumn-pantry', { path: '/', title: 'Autumn Pantry', referrer: 'https://news.example', screen: { w: 1280, h: 800, scale: 2 } }, 'abc'));
    expect(pv.origin).toBe('https://autumn-pantry.goatcounter.com');
    expect(pv.pathname).toBe('/count');
    expect(pv.searchParams.get('p')).toBe('/');
    expect(pv.searchParams.get('t')).toBe('Autumn Pantry');
    expect(pv.searchParams.get('r')).toBe('https://news.example');
    expect(pv.searchParams.get('s')).toBe('1280,800,2');
    expect(pv.searchParams.get('e')).toBeNull();
    expect(pv.searchParams.get('rnd')).toBe('abc');
    const ev = new URL(hitUrl('autumn-pantry', { path: '/game-over', title: 'classic · score 500-999', event: true }, 'x'));
    expect(ev.searchParams.get('p')).toBe('game-over'); // event names must not start with '/'
    expect(ev.searchParams.get('e')).toBe('1');
    expect(ev.searchParams.get('t')).toBe('classic · score 500-999');
  });

  it('reports scores only as coarse buckets', () => {
    expect(scoreBucket(0)).toBe('0-99');
    expect(scoreBucket(99)).toBe('0-99');
    expect(scoreBucket(100)).toBe('100-249');
    expect(scoreBucket(777)).toBe('500-999');
    expect(scoreBucket(12345)).toBe('8000+');
  });

  it('sends nothing when the gate is closed or no code is configured, and dedupes `once` events', () => {
    const sent: string[] = [];
    let open = false;
    const a = new Analytics('autumn-pantry', () => open, (u) => sent.push(u));
    a.pageview('Autumn Pantry');
    a.track('game-start', 'classic');
    expect(sent).toEqual([]);
    open = true;
    a.track('game-start', 'classic');
    a.track('milestone', 'double', true);
    a.track('milestone', 'double', true);
    a.track('milestone', 'huge', true);
    expect(sent.length).toBe(3);
    const none: string[] = [];
    new Analytics(null, () => true, (u) => none.push(u)).track('share');
    expect(none).toEqual([]);
  });

  it('never throws into the game if sending fails', () => {
    const a = new Analytics('autumn-pantry', () => true, () => { throw new Error('blocked'); });
    expect(() => a.track('share')).not.toThrow();
  });
});
