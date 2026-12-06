/**
 * Deterministic, seedable PRNG utilities. No dependency on Math.random so
 * games, daily challenges and simulations are fully reproducible.
 */

/** cyrb128 string hash -> four 32-bit seeds. */
export function hashString(str: string): [number, number, number, number] {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4; h2 ^= h1; h3 ^= h1; h4 ^= h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

/** Small fast counter-based generator (sfc32). State is serialisable. */
export class Rng {
  private a: number; private b: number; private c: number; private d: number;

  constructor(seed: string | [number, number, number, number]) {
    const s = typeof seed === 'string' ? hashString(seed) : seed;
    this.a = s[0] >>> 0; this.b = s[1] >>> 0; this.c = s[2] >>> 0; this.d = s[3] >>> 0;
    for (let i = 0; i < 15; i++) this.nextUint();
  }

  nextUint(): number {
    const t = (((this.a + this.b) | 0) + this.d) | 0;
    this.d = (this.d + 1) | 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) | 0;
    this.c = (this.c << 21) | (this.c >>> 11);
    this.c = (this.c + t) | 0;
    return t >>> 0;
  }

  /** Float in [0, 1). */
  next(): number { return this.nextUint() / 4294967296; }

  /** Integer in [0, n). */
  int(n: number): number { return Math.floor(this.next() * n); }

  /** Picks an index according to non-negative weights. */
  weighted(weights: readonly number[]): number {
    let total = 0;
    for (const w of weights) total += w;
    let r = this.next() * total;
    for (let i = 0; i < weights.length; i++) {
      r -= weights[i];
      if (r < 0) return i;
    }
    return weights.length - 1;
  }

  getState(): [number, number, number, number] { return [this.a, this.b, this.c, this.d]; }

  static fromState(state: [number, number, number, number]): Rng {
    const r = Object.create(Rng.prototype) as Rng;
    r.a = state[0]; r.b = state[1]; r.c = state[2]; r.d = state[3];
    return r;
  }
}

/** UTC date key, e.g. "2026-12-06". */
export function utcDateKey(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function dailySeed(dateKey: string): string {
  return `autumn-pantry-daily-${dateKey}`;
}

/** Short human-readable seed code for classic games (shareable). */
export function randomSeedCode(entropy: () => number): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 6; i++) s += alphabet[Math.floor(entropy() * alphabet.length)];
  return s;
}
