/**
 * Tiny, privacy-friendly play analytics via GoatCounter (https://www.goatcounter.com).
 *
 * - No third-party script: hits are plain GET requests to GoatCounter's documented `/count` pixel endpoint
 *   (params p, t, r, s, e, rnd — see https://www.goatcounter.com/help/pixel).
 * - No cookies, no identifiers, no personal data; only a page view plus a handful of coarse game events
 *   (score is bucketed, never exact).
 * - Off unless a site code is configured at build time (VITE_GOATCOUNTER), and never sent in test mode,
 *   from localhost, when the browser asks for Do Not Track / Global Privacy Control, or when the player
 *   turns "Anonymous play stats" off in Settings.
 */

export type AnalyticsEvent =
  | 'game-start' | 'game-over' | 'tutorial-start' | 'tutorial-finished' | 'milestone' | 'pantry-open' | 'share';

export interface TrackGate {
  code: string | null | undefined;
  optedOut: boolean;
  testMode: boolean;
  hostname: string;
  doNotTrack: boolean;
}

/** GoatCounter site codes are lowercase letters, digits and dashes. */
export function validCode(code: string | null | undefined): code is string {
  return typeof code === 'string' && /^[a-z0-9][a-z0-9-]{0,49}$/.test(code);
}

export function isLocalHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '' || hostname.endsWith('.local') || hostname === '[::1]'
    || /^127\./.test(hostname) || /^10\./.test(hostname) || /^192\.168\./.test(hostname)
    || /^172\.(1[6-9]|2\d|3[01])\./.test(hostname);
}

export function shouldTrack(g: TrackGate): boolean {
  return validCode(g.code) && !g.optedOut && !g.testMode && !g.doNotTrack && !isLocalHost(g.hostname);
}

export interface Hit {
  path: string;
  title?: string;
  event?: boolean;
  referrer?: string;
  screen?: { w: number; h: number; scale: number };
}

export function hitUrl(code: string, hit: Hit, rnd: string): string {
  const q = new URLSearchParams();
  // event names must not start with '/', page paths must
  q.set('p', hit.event ? hit.path.replace(/^\/+/, '') : `/${hit.path.replace(/^\/+/, '')}`);
  if (hit.title) q.set('t', hit.title.slice(0, 200));
  if (hit.event) q.set('e', '1');
  if (hit.referrer) q.set('r', hit.referrer);
  if (hit.screen) q.set('s', `${Math.round(hit.screen.w)},${Math.round(hit.screen.h)},${hit.screen.scale}`);
  q.set('rnd', rnd);
  return `https://${code}.goatcounter.com/count?${q.toString()}`;
}

/** Coarse score ranges so no exact score is ever reported. */
export function scoreBucket(score: number): string {
  const edges = [0, 100, 250, 500, 1000, 2000, 4000, 8000];
  for (let i = edges.length - 1; i >= 0; i--) {
    if (score >= edges[i]) return i === edges.length - 1 ? `${edges[i]}+` : `${edges[i]}-${edges[i + 1] - 1}`;
  }
  return '0-99';
}

export class Analytics {
  private sent = new Set<string>();

  constructor(
    private code: string | null,
    private gate: () => boolean,
    private send: (url: string) => void = (url) => { const img = new Image(); img.referrerPolicy = 'no-referrer'; img.src = url; },
  ) {}

  get configured(): boolean { return validCode(this.code); }

  pageview(title: string, referrer?: string, screen?: Hit['screen']): void {
    this.hit({ path: '/', title, referrer, screen });
  }

  /** Records a game event. `once` dedupes per page load (e.g. the same milestone twice). */
  track(event: AnalyticsEvent, title?: string, once = false): void {
    const key = `${event}|${title ?? ''}`;
    if (once && this.sent.has(key)) return;
    this.sent.add(key);
    this.hit({ path: event, title, event: true });
  }

  private hit(h: Hit): void {
    if (!validCode(this.code) || !this.gate()) return;
    try { this.send(hitUrl(this.code, h, Math.random().toString(36).slice(2, 10))); } catch { /* never break the game */ }
  }
}
