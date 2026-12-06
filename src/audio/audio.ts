/**
 * Procedural audio: every sound is synthesised with the Web Audio API, so the
 * game ships no third-party audio and has no licensing obligations for it.
 *
 * Buses: sfx, music, ambience -> master. The context is created/resumed only
 * after a user gesture (browser autoplay policy).
 */

type Bus = 'sfx' | 'music' | 'ambience';

const PENTA = [0, 2, 4, 7, 9]; // major pentatonic degrees
const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private buses = {} as Record<Bus, GainNode>;
  private volumes: Record<Bus, number> = { sfx: 0.8, music: 0.45, ambience: 0.5 };
  private noiseBuf: AudioBuffer | null = null;
  private musicTimer: number | null = null;
  private ambienceNodes: AudioNode[] = [];
  private birdTimer: number | null = null;
  private started = false;
  private lastPlay = new Map<string, number>();
  muted = false;

  setVolume(bus: Bus, v: number): void {
    this.volumes[bus] = v;
    if (this.ctx) this.buses[bus].gain.setTargetAtTime(v * this.busScale(bus), this.ctx.currentTime, 0.05);
  }

  getVolume(bus: Bus): number { return this.volumes[bus]; }

  private busScale(bus: Bus): number { return bus === 'sfx' ? 0.9 : bus === 'music' ? 0.32 : 0.4; }

  /** Must be called from a user gesture handler. */
  unlock(): void {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.9;
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -18; comp.ratio.value = 3; comp.attack.value = 0.01; comp.release.value = 0.2;
      this.master.connect(comp).connect(this.ctx.destination);
      for (const b of ['sfx', 'music', 'ambience'] as Bus[]) {
        const g = this.ctx.createGain();
        g.gain.value = this.volumes[b] * this.busScale(b);
        g.connect(this.master);
        this.buses[b] = g;
      }
      this.noiseBuf = this.makeNoise();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    if (!this.started) {
      this.started = true;
      this.startAmbience();
      this.startMusic();
    }
  }

  suspend(): void { if (this.ctx && this.ctx.state === 'running') void this.ctx.suspend(); }
  resume(): void { if (this.ctx && this.ctx.state === 'suspended' && this.started) void this.ctx.resume(); }

  private makeNoise(): AudioBuffer {
    const ctx = this.ctx!;
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = buf.getChannelData(0);
    // pinkish noise (Paul Kellet's economy filter)
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913;
      d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.18;
    }
    return buf;
  }

  private throttle(key: string, ms: number): boolean {
    const now = performance.now();
    if ((this.lastPlay.get(key) ?? 0) + ms > now) return false;
    this.lastPlay.set(key, now);
    return true;
  }

  private env(g: GainNode, t: number, a: number, peak: number, d: number): void {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }

  private tone(freq: number, opts: { type?: OscillatorType; a?: number; d?: number; gain?: number; when?: number; bus?: Bus; glide?: number; detune?: number }): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + (opts.when ?? 0);
    const o = this.ctx.createOscillator();
    o.type = opts.type ?? 'sine';
    o.frequency.setValueAtTime(freq, t);
    if (opts.glide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * opts.glide), t + (opts.a ?? 0.01) + (opts.d ?? 0.2));
    if (opts.detune) o.detune.value = opts.detune;
    const g = this.ctx.createGain();
    this.env(g, t, opts.a ?? 0.005, opts.gain ?? 0.2, opts.d ?? 0.25);
    o.connect(g).connect(this.buses[opts.bus ?? 'sfx']);
    o.start(t);
    o.stop(t + (opts.a ?? 0.005) + (opts.d ?? 0.25) + 0.05);
  }

  private noise(opts: { type?: BiquadFilterType; freq?: number; q?: number; a?: number; d?: number; gain?: number; when?: number; bus?: Bus; sweep?: number }): void {
    if (!this.ctx || !this.noiseBuf) return;
    const t = this.ctx.currentTime + (opts.when ?? 0);
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = opts.type ?? 'bandpass';
    f.frequency.setValueAtTime(opts.freq ?? 1200, t);
    if (opts.sweep) f.frequency.exponentialRampToValueAtTime(opts.freq! * opts.sweep, t + (opts.a ?? 0.01) + (opts.d ?? 0.2));
    f.Q.value = opts.q ?? 1;
    const g = this.ctx.createGain();
    this.env(g, t, opts.a ?? 0.005, opts.gain ?? 0.2, opts.d ?? 0.15);
    src.connect(f).connect(g).connect(this.buses[opts.bus ?? 'sfx']);
    src.start(t, Math.random() * 1.5);
    src.stop(t + (opts.a ?? 0.005) + (opts.d ?? 0.15) + 0.05);
  }

  // ---------------------------------------------------------------- SFX

  pickup(): void {
    if (!this.throttle('pickup', 60)) return;
    this.tone(520, { type: 'sine', d: 0.09, gain: 0.07, glide: 1.4 });
    this.noise({ freq: 3200, q: 2, d: 0.05, gain: 0.03 });
  }

  /** Soft wooden tap; pitch varies with how many items were placed. */
  place(cells: number): void {
    if (!this.throttle('place', 40)) return;
    const base = 190 + Math.random() * 20;
    for (let i = 0; i < cells; i++) {
      const w = i * 0.045;
      this.tone(base * (1 + i * 0.12), { type: 'triangle', d: 0.12, gain: 0.16, glide: 0.7, when: w });
      this.noise({ type: 'bandpass', freq: 1500 + i * 200, q: 3, d: 0.05, gain: 0.08, when: w });
    }
    // soft body thump as the piece hits the tray
    this.tone(95 + cells * 6, { type: 'sine', d: 0.16, gain: 0.14, glide: 0.55, when: 0.14 });
    this.noise({ type: 'lowpass', freq: 420, q: 0.7, d: 0.09, gain: 0.07, when: 0.14 });
  }

  /** Scratchy little dig / pat sound. */
  dig(): void {
    if (!this.throttle('dig', 90)) return;
    this.noise({ type: 'bandpass', freq: 900 + Math.random() * 500, q: 1.4, d: 0.07, gain: 0.045, sweep: 0.7 });
  }

  /** Milestone chime: a warm bell-like major arpeggio. */
  milestone(): void {
    if (!this.throttle('milestone', 400)) return;
    [0, 4, 7, 12, 16].forEach((st, i) => {
      this.tone(523.25 * 2 ** (st / 12), { type: 'triangle', d: 0.5, gain: 0.07, when: i * 0.07 });
      this.tone(523.25 * 2 ** (st / 12) * 2, { type: 'sine', d: 0.35, gain: 0.025, when: i * 0.07 + 0.01 });
    });
  }

  /** Little rising "pop" when a placed piece links up with matching food (no collection). */
  connect(links: number): void {
    if (!this.throttle('connect', 60)) return;
    const notes = [0, 4, 7, 12];
    for (let i = 0; i < Math.min(links, 3); i++) {
      this.tone(784 * 2 ** (notes[i] / 12), { type: 'sine', d: 0.12, gain: 0.045, glide: 1.02, when: 0.2 + i * 0.05 });
    }
  }

  invalid(): void {
    if (!this.throttle('invalid', 120)) return;
    this.tone(220, { type: 'sine', d: 0.16, gain: 0.08, glide: 0.8 });
    this.tone(180, { type: 'sine', d: 0.2, gain: 0.06, glide: 0.8, when: 0.08 });
  }

  rotate(): void {
    if (!this.throttle('rotate', 50)) return;
    this.noise({ type: 'bandpass', freq: 2400, q: 4, d: 0.06, gain: 0.05, sweep: 1.5 });
    this.tone(660, { type: 'sine', d: 0.05, gain: 0.04 });
  }

  /** Collection chime: rising pentatonic arpeggio, longer for bigger clears. */
  collect(items: number, groups: number, streak: number): void {
    const root = 72 + Math.min(5, Math.max(0, streak - 1)) * 2;
    const notes = Math.min(7, 3 + Math.floor((items - 4) / 2) + (groups - 1) * 2);
    for (let i = 0; i < notes; i++) {
      const deg = PENTA[i % 5] + 12 * Math.floor(i / 5);
      const f = midi(root + deg);
      this.tone(f, { type: 'sine', a: 0.004, d: 0.5, gain: 0.09, when: i * 0.06 });
      this.tone(f * 2, { type: 'sine', a: 0.004, d: 0.25, gain: 0.025, when: i * 0.06 });
    }
    // little rustle of food being scooped
    this.noise({ type: 'highpass', freq: 3000, d: 0.18, gain: 0.04 });
  }

  basket(): void {
    if (!this.throttle('basket', 70)) return;
    this.tone(140 + Math.random() * 30, { type: 'triangle', d: 0.1, gain: 0.08, glide: 0.6 });
    this.noise({ type: 'bandpass', freq: 900, q: 1.5, d: 0.07, gain: 0.05 });
  }

  bigCombo(): void {
    [0, 4, 7, 12].forEach((s, i) => this.tone(midi(79 + s), { type: 'sine', a: 0.01, d: 0.9, gain: 0.05, when: 0.25 + i * 0.09 }));
  }

  leafFall(): void {
    if (!this.throttle('leaf', 150)) return;
    this.noise({ type: 'bandpass', freq: 2600, q: 0.8, a: 0.12, d: 0.5, gain: 0.07, sweep: 0.6 });
  }

  leafSweep(): void {
    this.noise({ type: 'bandpass', freq: 1800, q: 0.7, a: 0.03, d: 0.35, gain: 0.08, sweep: 2 });
  }

  /** Small squirrel chirp: quick FM blips. */
  chirp(excited = false): void {
    if (!this.throttle('chirp', 200)) return;
    const n = excited ? 4 : 2;
    for (let i = 0; i < n; i++) {
      const f = 2200 + Math.random() * 600 + (excited ? 300 : 0);
      this.tone(f, { type: 'sine', a: 0.004, d: 0.05, gain: 0.05, when: i * 0.075, glide: 1.25 });
    }
  }

  uiClick(): void {
    if (!this.throttle('ui', 40)) return;
    this.tone(880, { type: 'sine', d: 0.05, gain: 0.05 });
  }

  deal(): void {
    [0, 0.07, 0.14].forEach((w, i) => this.tone(400 + i * 60, { type: 'triangle', d: 0.07, gain: 0.05, when: w, glide: 0.8 }));
  }

  gameOver(): void {
    [67, 64, 60, 55].forEach((n, i) => this.tone(midi(n), { type: 'sine', a: 0.02, d: 1.1, gain: 0.06, when: i * 0.28 }));
  }

  newRecord(): void {
    [60, 64, 67, 72, 76].forEach((n, i) => this.tone(midi(n + 12), { type: 'sine', a: 0.01, d: 0.8, gain: 0.05, when: i * 0.1 }));
  }

  // ---------------------------------------------------------------- ambience

  private startAmbience(): void {
    if (!this.ctx || !this.noiseBuf) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf; src.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 500; lp.Q.value = 0.3;
    const g = ctx.createGain(); g.gain.value = 0.35;
    // slow gusts
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain(); lfoGain.gain.value = 0.18;
    lfo.connect(lfoGain).connect(g.gain);
    const lfo2 = ctx.createOscillator(); lfo2.frequency.value = 0.11;
    const lfo2Gain = ctx.createGain(); lfo2Gain.gain.value = 220;
    lfo2.connect(lfo2Gain).connect(lp.frequency);
    src.connect(lp).connect(g).connect(this.buses.ambience);
    src.start(); lfo.start(); lfo2.start();
    this.ambienceNodes.push(src, lfo, lfo2);
    const bird = () => {
      this.birdTimer = window.setTimeout(bird, 4000 + Math.random() * 9000);
      if (!this.ctx || this.ctx.state !== 'running') return;
      const base = 2600 + Math.random() * 1600;
      const n = 2 + Math.floor(Math.random() * 4);
      for (let i = 0; i < n; i++) {
        this.tone(base * (1 + (Math.random() - 0.5) * 0.15), { type: 'sine', a: 0.01, d: 0.07 + Math.random() * 0.05, gain: 0.03, when: i * (0.09 + Math.random() * 0.05), glide: 0.82 + Math.random() * 0.4, bus: 'ambience' });
      }
    };
    this.birdTimer = window.setTimeout(bird, 3000);
  }

  // ---------------------------------------------------------------- music

  /**
   * Gentle generative music: Karplus-Strong-ish plucks over a slow chord
   * progression in a major pentatonic, with lots of rests.
   */
  private startMusic(): void {
    if (!this.ctx) return;
    const chords = [[48, 55, 64], [45, 52, 60], [41, 48, 57], [43, 50, 59]]; // C Am F G (low voicings)
    let step = 0;
    const beat = 0.62;
    const scale = [60, 62, 64, 67, 69, 72, 74, 76];
    let melodyIdx = 3;
    const tick = () => {
      if (!this.ctx) return;
      if (this.ctx.state === 'running' && this.volumes.music > 0.001) {
        const bar = Math.floor(step / 8) % chords.length;
        const pos = step % 8;
        if (pos === 0) chords[bar].forEach((n, i) => this.pluck(midi(n), i * 0.04, 0.05, 2.6));
        if (pos === 4) this.pluck(midi(chords[bar][1] + 12), 0, 0.03, 1.6);
        if (Math.random() < (pos % 2 === 0 ? 0.45 : 0.2)) {
          melodyIdx = Math.max(0, Math.min(scale.length - 1, melodyIdx + Math.round((Math.random() - 0.5) * 3)));
          this.pluck(midi(scale[melodyIdx]), Math.random() * 0.03, 0.035, 1.2);
        }
      }
      step++;
      this.musicTimer = window.setTimeout(tick, beat * 1000 / 2);
    };
    this.musicTimer = window.setTimeout(tick, 1500);
  }

  private pluck(freq: number, when: number, gain: number, decay: number): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + when;
    // two slightly detuned triangles through a closing lowpass = soft nylon-ish pluck
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(Math.min(6000, freq * 6), t);
    f.frequency.exponentialRampToValueAtTime(Math.max(200, freq * 1.2), t + decay * 0.6);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    for (const det of [-4, 5]) {
      const o = this.ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = freq;
      o.detune.value = det;
      o.connect(f);
      o.start(t); o.stop(t + decay + 0.05);
    }
    f.connect(g).connect(this.buses.music);
  }

  dispose(): void {
    if (this.musicTimer) clearTimeout(this.musicTimer);
    if (this.birdTimer) clearTimeout(this.birdTimer);
    this.ambienceNodes.forEach((n) => { try { (n as AudioScheduledSourceNode).stop(); } catch { /* already stopped */ } });
    void this.ctx?.close();
  }
}
