/**
 * Top-level application: boots the renderer and assets, owns the current
 * Game and mode, wires input / UI / audio / persistence, and drives the
 * frame loop.
 */
import * as THREE from 'three';
import { AudioEngine } from '../audio/audio';
import { Game, type GameMode, type MoveResult } from '../core/game';
import { dailySeed, randomSeedCode, utcDateKey } from '../core/rng';
import { buildChallengeUrl, buildShareText } from '../core/share';
import { Persistence, type Settings } from '../persist/storage';
import { loadGLB } from '../render/assets';
import { createBoard, type BoardModel } from '../render/boardModel';
import { Effects } from '../render/effects';
import { createEnvironment, type Environment } from '../render/environment';
import { buildFoodProtos } from '../render/foodModels';
import { FoodRenderer } from '../render/foodRenderer';
import { Squirrel } from '../render/squirrel';
import { Stage, type Quality } from '../render/stage';
import { UI } from '../ui/ui';
import { Rng } from '../core/rng';
import { greedyStrategy, plannerStrategy, randomStrategy } from '../sim/strategies';
import { GameView, LIFT, touchOffset } from './GameView';
import { pieceCells, shapeBounds } from '../core/pieces';
import { TUTORIAL_STEPS, makeTutorialGame } from './tutorial';
import {
  MILESTONES, TRAY_STYLES, applyGameEnd, applyMove, availableCosmetics, newlyCompleted, normalizeTotals,
  type Milestone, type PantryTotals,
} from '../meta/pantry';
import type { Cosmetics } from '../persist/storage';
import { Analytics, scoreBucket, shouldTrack } from '../meta/analytics';

const SQUIRREL_ASSET = 'characters/squirrel.glb';

export class App {
  private ui!: UI;
  private persist = new Persistence();
  private audio = new AudioEngine();
  private settings: Settings = this.persist.getSettings();
  private stage!: Stage;
  private env!: Environment;
  private board!: BoardModel;
  private food!: FoodRenderer;
  private effects!: Effects;
  private squirrel!: Squirrel;
  private view!: GameView;
  game!: Game;
  mode: GameMode = 'classic';
  private seedCode = '';
  private dateKey = utcDateKey();
  private tutorialStep = -1;
  private gameOverShown = false;
  private gameOverTimer: number | null = null;
  private clock = new THREE.Timer();
  private frameTimes: number[] = [];
  private lastQualityStep = 0;
  private autoQualityChecked = false;
  private paused = false;
  private lastInputAt = performance.now();
  readonly testMode = new URLSearchParams(location.search).has('test');
  private analytics = new Analytics((import.meta.env.VITE_GOATCOUNTER as string | undefined) || null, () => shouldTrack({
    code: import.meta.env.VITE_GOATCOUNTER as string | undefined,
    optedOut: this.settings.stats === 'off',
    testMode: this.testMode,
    hostname: location.hostname,
    doNotTrack: navigator.doNotTrack === '1' || (navigator as { globalPrivacyControl?: boolean }).globalPrivacyControl === true,
  }));
  private botRng = new Rng('test-bot');
  // Pantry book
  private pantry: PantryTotals = this.persist.getPantry();
  private unlocked: string[] = this.persist.getUnlocked();
  private cosmetics: Cosmetics = this.persist.getCosmetics();
  /** Milestones completed during the current game (listed on the game-over card). */
  private gameMilestones: Milestone[] = [];

  async start(): Promise<void> {
    this.ui = new UI({
      onRestart: () => this.restart(),
      onMode: (m) => this.switchMode(m),
      onRotate: (s) => { this.audio.unlock(); this.view.rotate(s); },
      onSettings: (s) => this.applySettings(s, true),
      onReplayTutorial: () => this.startTutorial(),
      onModalOpen: (open) => this.onModal(open),
      onShare: () => void this.share(),
      onPlayAgain: () => this.restart(),
      onUiSound: () => { this.audio.unlock(); this.audio.uiClick(); },
      onPantry: () => this.openPantry(),
    });
    this.ui.bindSettingsButton(() => this.ui.openSettings(this.settings, this.mode));

    try {
      this.stage = new Stage(document.body, this.resolveQuality());
    } catch (e) {
      console.error(e);
      this.ui.loadingError('Your browser could not start WebGL. Please try another browser or enable hardware acceleration.');
      return;
    }
    this.updateInsets();

    // Load everything in parallel with combined progress.
    const progress = { env: 0, food: 0, sq: 0 };
    const report = () => this.ui.setLoading(progress.env * 0.6 + progress.food * 0.25 + progress.sq * 0.15);
    try {
      const [env, protos, sqGltf] = await Promise.all([
        createEnvironment((d, t) => { progress.env = d / t; report(); }),
        buildFoodProtos().then((p) => { progress.food = 1; report(); return p; }),
        loadGLB(SQUIRREL_ASSET).then((g) => { progress.sq = 1; report(); return g; }),
      ]);
      this.env = env;
      this.stage.scene.add(env.group);
      this.board = createBoard(7, 7);
      this.stage.scene.add(this.board.group, this.board.groundShadow);
      this.stage.setBoardHalf(this.board.halfExtent);
      this.food = new FoodRenderer(protos.geometries);
      this.stage.scene.add(this.food.group);
      this.effects = new Effects();
      this.stage.scene.add(this.effects.group);
      this.squirrel = new Squirrel(sqGltf, 2.3);
      this.stage.scene.add(this.squirrel.root);
    } catch (e) {
      console.error(e);
      this.ui.loadingError(`Some woodland pieces failed to load (${(e as Error).message}). Please refresh to try again.`);
      return;
    }

    this.view = new GameView(this.stage, this.board, this.food, this.squirrel, this.audio, this.effects, {
      onMove: (r) => this.onMove(r),
      onPopup: (text, world, kind, delay) => {
        const p = this.stage.toScreen(world);
        this.ui.popup(text, p.x, p.y, kind, delay);
      },
      onTrayScreen: (slots) => this.ui.positionRotateButtons(slots, this.view?.selectedSlot ?? null),
      onGesture: () => { this.audio.unlock(); this.lastInputAt = performance.now(); },
      onSelection: () => this.view && this.view.emitTrayScreen(),
    });
    this.applySettings(this.settings, false);
    this.applyCosmetics();
    this.view.allowIdleScripts = !this.testMode;
    this.stage.resize();

    this.bindInput();
    this.analytics.pageview(document.title, referrerOrigin(), { w: screen.width, h: screen.height, scale: window.devicePixelRatio || 1 });
    this.chooseInitialGame();
    // Compile shaders behind the loading screen to avoid a first-frame hitch.
    try { await this.stage.renderer.compileAsync(this.stage.scene, this.stage.camera); } catch { /* optional */ }
    this.stage.renderer.setAnimationLoop((t) => this.frame(t));
    this.ui.loadingDone();
    if (!this.persist.isTutorialDone() && !this.testMode) setTimeout(() => this.startTutorial(), 500);
    if (this.testMode) this.exposeTestHooks();
  }

  // ------------------------------------------------------------------ settings & quality

  private resolveQuality(): Quality {
    if (this.settings.quality !== 'auto') return this.settings.quality;
    const nav = navigator as Navigator & { deviceMemory?: number };
    const lowEnd = (nav.hardwareConcurrency ?? 8) <= 2 || (nav.deviceMemory ?? 8) <= 2;
    const coarse = matchMedia('(pointer: coarse)').matches;
    return lowEnd ? 'low' : coarse ? 'medium' : 'high';
  }

  private reducedMotion(): boolean {
    if (this.settings.reducedMotion === 'on') return true;
    if (this.settings.reducedMotion === 'off') return false;
    return matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  private applySettings(s: Settings, save: boolean): void {
    const qualityChanged = s.quality !== this.settings.quality;
    this.settings = s;
    this.audio.setVolume('sfx', s.sfx);
    this.audio.setVolume('music', s.music);
    this.audio.setVolume('ambience', s.ambience);
    const rm = this.reducedMotion();
    document.documentElement.classList.toggle('reduced-motion', rm);
    this.view.reducedMotion = rm;
    this.squirrel.reducedMotion = rm;
    this.env.setReducedMotion(rm);
    this.effects.intensity = rm ? 0.4 : 1;
    if (qualityChanged || !save) {
      const q = this.resolveQuality();
      if (q !== this.stage.quality) this.stage.setQuality(q);
      this.env.setQualityParticles(q !== 'low');
    }
    if (save) this.persist.setSettings(s);
  }

  /** Auto quality: if the first seconds run slowly, step quality down once. */
  /**
   * Auto quality: a first check after ~150 frames, then a rolling check for the rest of the session, so
   * a device that copes at the start but struggles later (more leaves, winter snow, a warm laptop) still
   * steps down instead of feeling laggy. Only ever steps down, at most once per ~8 s.
   */
  private checkAutoQuality(dt: number): void {
    if (this.settings.quality !== 'auto' || document.hidden || this.stage.quality === 'low') { this.frameTimes.length = 0; return; }
    if (dt > 0.25) return; // tab switches, debugger pauses
    this.frameTimes.push(dt);
    const need = this.autoQualityChecked ? 240 : 150;
    if (this.frameTimes.length < need) return;
    const sorted = [...this.frameTimes].sort((a, b) => a - b);
    this.frameTimes.length = 0;
    const median = sorted[Math.floor(sorted.length / 2)];
    const limit = this.autoQualityChecked ? 1 / 40 : 1 / 35;
    const now = performance.now();
    const first = !this.autoQualityChecked;
    this.autoQualityChecked = true;
    if (median > limit && (first || now - this.lastQualityStep > 8000)) {
      const next: Quality = this.stage.quality === 'high' ? 'medium' : 'low';
      console.info(`[autumn-pantry] auto quality: ${this.stage.quality} -> ${next} (median frame ${(median * 1000).toFixed(1)}ms)`);
      this.lastQualityStep = now;
      this.stage.setQuality(next);
      this.env.setQualityParticles(next !== 'low');
    }
  }

  private updateInsets(): void {
    const small = innerWidth <= 720 || innerHeight <= 520;
    const portrait = innerWidth / innerHeight < 1.12;
    this.stage.insets = {
      top: small ? (portrait ? 112 : 92) : 112,
      bottom: portrait ? 28 : 14,
      left: small ? 6 : 16,
      right: small ? 6 : 16,
    };
  }

  // ------------------------------------------------------------------ game lifecycle

  private newSeedCode(): string {
    const buf = new Uint32Array(6);
    crypto.getRandomValues(buf);
    let i = 0;
    return randomSeedCode(() => buf[i++] / 4294967296);
  }

  private chooseInitialGame(): void {
    const q = new URLSearchParams(location.search);
    const seed = q.get('seed');
    const daily = q.get('daily');
    if (daily && /^\d{4}-\d{2}-\d{2}$/.test(daily)) {
      this.dateKey = daily;
      this.startGame('daily', true);
    } else if (seed && /^[A-Z0-9]{3,12}$/i.test(seed)) {
      this.seedCode = seed.toUpperCase();
      this.startGame('classic', false, this.seedCode);
    } else {
      this.startGame('classic', true);
    }
  }

  /** Starts (or resumes) a game in `mode`. */
  private startGame(mode: GameMode, allowResume: boolean, seedCode?: string): void {
    this.cancelGameOver();
    this.gameMilestones = [];
    this.tutorialStep = -1;
    this.ui.hideCoach();
    this.mode = mode;
    if (mode === 'daily' && !new URLSearchParams(location.search).get('daily')) this.dateKey = utcDateKey();
    let game: Game | null = null;
    if (allowResume) {
      const save = this.persist.getSave(mode);
      if (save && !save.gameOver && (mode === 'classic' || save.seed === dailySeed(this.dateKey))) {
        try {
          game = Game.deserialize(save);
          if (mode === 'classic') this.seedCode = save.seed.replace(/^classic-/, '');
        } catch { game = null; }
      }
    }
    if (!game) {
      if (mode === 'daily') game = new Game(dailySeed(this.dateKey), 'daily');
      else {
        this.seedCode = seedCode ?? this.newSeedCode();
        game = new Game(`classic-${this.seedCode}`, 'classic');
      }
    }
    this.game = game;
    this.gameOverShown = false;
    this.view.inputEnabled = true;
    this.view.clearBasket();
    this.view.attach(game, true);
    this.analytics.track('game-start', `${mode}${game.stats.piecesPlaced > 0 ? ' (resumed)' : ''}`);
    if (this.squirrel.isSleeping) this.squirrel.wake();
    this.applySeason(game.round);
    this.ui.setMode(mode, this.dateKey);
    this.ui.setScore(game.score, this.bestFor(), false);
    this.updateChips();
    this.persistGame();
    if (game.gameOver) this.handleGameOver(0);
  }

  private bestFor(): number {
    return this.mode === 'daily' ? this.persist.getDaily(this.dateKey).best : this.persist.getBest();
  }

  private seasonFor(round: number): number { return Math.min(1, Math.max(0, (round - 4) / 30)); }

  /** Autumn -> first snow: environment tint plus cooler, softer light. */
  private applySeason(round: number): void {
    const s = this.seasonFor(round);
    this.env.setSeason(s);
    const f = THREE.MathUtils.smoothstep(s, 0.3, 1);
    this.stage.sun.color.lerpColors(new THREE.Color('#ffd7a3'), new THREE.Color('#eef1ff'), f);
    this.stage.hemi.color.lerpColors(new THREE.Color('#fff3dc'), new THREE.Color('#eef2fb'), f);
    const bg = new THREE.Color('#ecd3ad').lerp(new THREE.Color('#e6e4e2'), f);
    (this.stage.scene.background as THREE.Color).copy(bg);
    (this.stage.scene.fog as THREE.Fog).color.copy(bg);
    document.body.style.background = `#${bg.getHexString()}`;
  }

  restart(): void {
    if (this.tutorialStep >= 0) { this.finishTutorial(); return; }
    this.ui.closeModal();
    this.persist.setSave(this.mode, null);
    this.startGame(this.mode, false);
    this.ui.toast(this.mode === 'daily' ? 'Daily challenge restarted' : 'Fresh pantry, new pieces');
  }

  private switchMode(m: GameMode): void {
    if (this.tutorialStep >= 0) this.finishTutorial(false);
    if (m === this.mode && !this.game.gameOver) { this.ui.toast(m === 'daily' ? `Daily challenge · ${this.dateKey}` : 'Classic mode'); return; }
    this.persistGame();
    this.startGame(m, true);
    this.ui.toast(m === 'daily' ? `Daily challenge · ${this.dateKey} — same pieces for everyone` : 'Classic mode');
  }

  // ------------------------------------------------------------------ pantry book

  /** Saves new totals and announces milestones they complete (toast mid-game; listed at game over). */
  private recordPantry(next: PantryTotals, toast: boolean): void {
    this.pantry = next;
    this.persist.setPantry(next);
    const fresh = newlyCompleted(next, this.unlocked);
    if (!fresh.length) return;
    this.unlocked = [...this.unlocked, ...fresh.map((m) => m.id)];
    this.persist.setUnlocked(this.unlocked);
    this.gameMilestones.push(...fresh);
    for (const m of fresh) this.analytics.track('milestone', m.id, true);
    if (toast) {
      fresh.forEach((m, i) => setTimeout(() => { this.ui.milestoneToast(m); this.audio.milestone(); }, 900 + i * 3400));
    }
  }

  private openPantry(): void {
    if (this.tutorialStep >= 0) return;
    this.analytics.track('pantry-open', undefined, true);
    this.ui.openPantry({ totals: this.pantry, unlocked: this.unlocked, cosmetics: { ...this.cosmetics } }, (c) => {
      this.cosmetics = c;
      this.persist.setCosmetics(c);
      this.applyCosmetics();
      if (c.accessory !== 'none') this.squirrel.play('happy');
    });
  }

  /** Applies the chosen tray style / accessory (falls back to defaults if a choice is no longer unlocked). */
  private applyCosmetics(): void {
    const avail = availableCosmetics(this.unlocked);
    const tray = avail.trays.has(this.cosmetics.tray) ? this.cosmetics.tray : 'honey';
    const accessory = avail.accessories.has(this.cosmetics.accessory) ? this.cosmetics.accessory : 'none';
    const st = TRAY_STYLES.find((t) => t.id === tray)!;
    this.board.setTrayStyle(st.wood, st.lift);
    this.squirrel.setAccessory(accessory);
  }

  private persistGame(): void {
    if (this.tutorialStep >= 0 || !this.game) return;
    this.persist.setSave(this.mode, this.game.gameOver ? null : this.game.serialize());
  }

  private updateChips(): void {
    const g = this.game;
    const mult = g.streak >= 2 ? Math.min(g.config.scoring.streakMax, 1 + g.config.scoring.streakStep * (g.streak - 1)) : 1;
    this.ui.setChips(mult, g.streak, this.tutorialStep >= 0 ? 0 : g.pendingLeaves.length);
  }

  private onMove(r: MoveResult): void {
    this.lastInputAt = performance.now();
    this.ui.setScore(this.game.score, this.tutorialStep >= 0 ? 0 : this.bestFor());
    this.updateChips();
    if (r.dealt) this.applySeason(this.game.round);
    if (r.collected.length) this.ui.announce(`Collected ${r.collected.reduce((a, g) => a + g.cells.length, 0)} items. Score ${this.game.score}.`);
    if (this.tutorialStep >= 0) { this.onTutorialMove(r); return; }
    this.recordPantry(applyMove(this.pantry, r, this.game.streak), true);
    this.persistGame();
    if (r.gameOver) this.handleGameOver(r.collected.length ? 1400 : 1000);
  }

  private cancelGameOver(): void {
    if (this.gameOverTimer) { clearTimeout(this.gameOverTimer); this.gameOverTimer = null; }
  }

  private handleGameOver(delay: number): void {
    if (this.gameOverShown) return;
    this.gameOverShown = true;
    this.view.inputEnabled = false;
    this.view.cancelInteraction();
    const g = this.game;
    const prevBest = this.bestFor();
    let newRecord: boolean;
    let attempts: number | undefined;
    if (this.mode === 'daily') {
      newRecord = this.persist.submitDaily(this.dateKey, g.score);
      attempts = this.persist.getDaily(this.dateKey).attempts;
    } else newRecord = this.persist.submitClassic(g.score);
    newRecord = newRecord && g.score > 0;
    this.persist.addGameToStats(g.stats.itemsCollected, g.stats.longestStreak, g.stats.largestGroup);
    this.recordPantry(applyGameEnd(this.pantry, g.stats, g.score, this.mode), false);
    this.analytics.track('game-over', `${this.mode} · score ${scoreBucket(g.score)}`);
    const milestones = this.gameMilestones.slice();
    this.persist.setSave(this.mode, null);
    this.gameOverTimer = window.setTimeout(() => {
      this.gameOverTimer = null;
      this.view.abortScript();
      this.squirrel.sleep();
      this.audio.gameOver();
      if (newRecord) setTimeout(() => this.audio.newRecord(), 900);
      this.ui.openGameOver({
        mode: this.mode, score: g.score, best: prevBest, newRecord, stats: g.stats,
        dateKey: this.dateKey, seed: this.seedCode, attempts, milestones,
      });
      this.ui.setScore(g.score, this.bestFor(), false);
    }, delay);
  }

  private async share(): Promise<void> {
    this.analytics.track('share', this.mode);
    const id = this.mode === 'daily' ? this.dateKey : this.seedCode;
    const base = location.href.startsWith('http') ? location.href : 'https://example.invalid/';
    const url = buildChallengeUrl(base, this.mode, id);
    const text = buildShareText({ mode: this.mode, score: this.game.score, stats: this.game.stats, id, url });
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) {
        await navigator.share({ text });
        return;
      }
      await navigator.clipboard.writeText(text);
      this.ui.toast('Score copied — paste it to a friend!');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      this.ui.toast(ok ? 'Score copied — paste it to a friend!' : 'Could not copy automatically');
    }
  }

  // ------------------------------------------------------------------ tutorial

  startTutorial(): void {
    this.cancelGameOver();
    this.ui.closeModal();
    this.persistGame();
    this.tutorialStep = 0;
    this.analytics.track('tutorial-start', undefined, true);
    this.gameOverShown = false;
    this.view.inputEnabled = true;
    this.view.allowIdleScripts = false;
    if (this.squirrel.isSleeping) this.squirrel.wake();
    this.loadTutorialStep();
  }

  private loadTutorialStep(): void {
    const step = TUTORIAL_STEPS[this.tutorialStep];
    this.game = makeTutorialGame(step);
    this.view.attach(this.game, true);
    this.ui.setMode('classic', this.dateKey);
    this.ui.setScore(0, 0, false);
    this.updateChips();
    this.ui.coach(step.text, this.tutorialStep, TUTORIAL_STEPS.length + 1, 'top', () => this.finishTutorial());
    this.updateTutorialHand();
  }

  private updateTutorialHand(): void {
    const step = TUTORIAL_STEPS[this.tutorialStep];
    if (!step?.hint) { this.ui.hand(null); return; }
    const from = this.stage.toScreen(this.stage.layout.traySlots[step.hint.slot]);
    const to = this.stage.toScreen(this.board.cellCenter(step.hint.cell[0], step.hint.cell[1]));
    this.ui.hand(from, to);
  }

  private onTutorialMove(r: MoveResult): void {
    const step = TUTORIAL_STEPS[this.tutorialStep];
    if (!step.done(r)) {
      // Player placed somewhere else: gently reset the step.
      setTimeout(() => { if (this.tutorialStep >= 0) this.loadTutorialStep(); }, 900);
      return;
    }
    this.ui.hand(null);
    setTimeout(() => {
      if (this.tutorialStep < 0) return;
      this.tutorialStep++;
      if (this.tutorialStep < TUTORIAL_STEPS.length) this.loadTutorialStep();
      else {
        this.ui.coach('Lovely! Keep the tray from filling up — the game ends when no piece fits. <b>No timers</b>, so take your time.', TUTORIAL_STEPS.length, TUTORIAL_STEPS.length + 1, 'top', () => this.finishTutorial(), () => this.finishTutorial());
      }
    }, 1300);
  }

  private finishTutorial(startNew = true): void {
    if (this.tutorialStep >= 0) this.analytics.track('tutorial-finished', undefined, true);
    this.tutorialStep = -1;
    this.view.allowIdleScripts = !this.testMode;
    this.persist.setTutorialDone(true);
    this.ui.hideCoach();
    if (startNew) this.startGame(this.mode, true);
  }

  // ------------------------------------------------------------------ input

  private bindInput(): void {
    const c = this.stage.canvas;
    c.tabIndex = 0;
    c.setAttribute('aria-label', 'Autumn Pantry game board. Use keys 1 2 3 to pick a piece, arrows to move, R to rotate, Enter to place.');
    c.addEventListener('pointerdown', (e) => {
      if (this.ui.isModalOpen) return;
      e.preventDefault();
      c.focus({ preventScroll: true });
      this.view.pointerDown(e);
    });
    c.addEventListener('pointermove', (e) => this.view.pointerMove(e));
    c.addEventListener('pointerup', (e) => this.view.pointerUp(e));
    c.addEventListener('pointercancel', (e) => this.view.pointerCancel(e));
    c.addEventListener('lostpointercapture', (e) => this.view.pointerCancel(e));
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('wheel', (e) => { e.preventDefault(); this.view.wheel(e); }, { passive: false });
    document.addEventListener('touchmove', (e) => { if (!(e.target as HTMLElement).closest?.('.modal')) e.preventDefault(); }, { passive: false });
    document.addEventListener('gesturestart', (e) => e.preventDefault());
    window.addEventListener('blur', () => this.view.cancelInteraction());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { this.view.cancelInteraction(); this.audio.suspend(); this.persistGame(); }
      else this.audio.resume();
    });
    window.addEventListener('pagehide', () => this.persistGame());
    const onResize = () => {
      this.updateInsets();
      this.stage.resize();
      this.effects.setViewportHeight(innerHeight * Math.min(devicePixelRatio, 2));
      if (this.tutorialStep >= 0) this.updateTutorialHand();
    };
    window.addEventListener('resize', onResize);
    window.visualViewport?.addEventListener('resize', onResize);
    onResize();

    window.addEventListener('keydown', (e) => {
      if (e.repeat && !e.key.startsWith('Arrow')) return;
      if (e.key === 'Escape') {
        if (this.ui.isModalOpen) { if (this.ui.openModalName !== 'gameover') this.ui.closeModal(); }
        else this.view.cancelInteraction();
        return;
      }
      if (this.ui.isModalOpen) return;
      this.audio.unlock();
      const k = e.key.toLowerCase();
      if (k === '1' || k === '2' || k === '3') this.view.keySelect(Number(k) - 1);
      else if (k === 'r') this.view.keyRotate();
      else if (k === 'arrowleft') { e.preventDefault(); this.view.keyMove(-1, 0); }
      else if (k === 'arrowright') { e.preventDefault(); this.view.keyMove(1, 0); }
      else if (k === 'arrowup') { e.preventDefault(); this.view.keyMove(0, -1); }
      else if (k === 'arrowdown') { e.preventDefault(); this.view.keyMove(0, 1); }
      else if (k === 'enter' || k === ' ') { e.preventDefault(); this.view.keyConfirm(); }
      else if (k === 'h' || k === '?') this.ui.openHelp();
      else if (k === 'p') this.openPantry();
    });
  }

  private onModal(open: boolean): void {
    this.paused = open;
    if (open) this.view.cancelInteraction();
  }

  // ------------------------------------------------------------------ frame

  private frame(t: number): void {
    this.clock.update(t);
    const dt = Math.min(0.05, this.clock.getDelta());
    const time = this.clock.getElapsed();
    this.squirrel.update(dt);
    this.view.update(dt);
    this.env.update(dt, time);
    this.effects.update(dt);
    this.food.update();
    // soft changes in sunlight
    this.stage.sun.intensity = 2.35 + Math.sin(time * 0.05) * 0.18;
    // the squirrel dozes off if the player is away for a while
    if (!this.paused && !this.game.gameOver && performance.now() - this.lastInputAt > 45000 && !this.squirrel.isBusy) {
      this.lastInputAt = performance.now();
      this.squirrel.play(Math.random() < 0.5 ? 'yawn' : 'stretch');
    }
    this.stage.render();
    this.checkAutoQuality(dt);
  }

  // ------------------------------------------------------------------ test hooks

  private exposeTestHooks(): void {
    const w = window as unknown as Record<string, unknown>;
    w.__ap = {
      app: this,
      state: () => ({
        mode: this.mode, score: this.game.score, round: this.game.round, gameOver: this.game.gameOver,
        board: this.game.board.toRows(), tray: this.game.tray, seed: this.game.seed, stats: this.game.stats,
        animating: this.view.animating, pending: this.game.pendingLeaves, tutorial: this.tutorialStep,
        visualCount: this.view.visualBoardCount(),
        modal: this.ui.openModalName,
      }),
      render: () => this.stage.getRenderInfo(),
      cellScreen: (x: number, y: number, lift = 0) => this.stage.toScreen(this.board.cellCenter(x, y).setY(lift)),
      /** Screen point at which releasing a drag of `slot` snaps it to anchor (ax, ay). */
      anchorScreen: (slot: number, ax: number, ay: number, touch = false) => {
        const piece = this.game.tray[slot];
        if (!piece) return null;
        const cells = pieceCells(piece.shape, this.view.rotations[slot]);
        const b = shapeBounds(cells);
        const p = this.board.cellCenter(ax + (b.w - 1) / 2, ay + (b.h - 1) / 2).setY(LIFT);
        if (touch) p.z += touchOffset(this.stage.layout.mode);
        return this.stage.toScreen(p);
      },
      rotations: () => this.view.rotations.slice(),
      slotScreen: (i: number) => this.stage.toScreen(this.stage.layout.traySlots[i]),
      layout: () => this.stage.layout.mode,
      startTutorial: () => this.startTutorial(),
      setBoard: (rows: string[]) => {
        // dev helper: load a board state (for screenshots / tests)
        for (let y = 0; y < rows.length; y++) for (let x = 0; x < rows[y].length; x++) {
          const ch = rows[y][x];
          this.game.board.set(x, y, ch === '.' ? -1 : ch === 'L' ? 9 : Number(ch));
        }
        this.view.attach(this.game, false);
      },
      season: (round: number) => this.applySeason(round),
      forceGameOver: () => { this.game.gameOver = true; this.handleGameOver(10); },
      select: (i: number) => this.view.keySelect(i),
      /** Plays one move through the real view (animations, audio, events). */
      autoMove: (strategy: 'greedy' | 'random' = 'greedy') => {
        if (this.game.gameOver) return false;
        const m = (strategy === 'greedy' ? greedyStrategy : randomStrategy).choose(this.game, this.botRng);
        if (!m) return false;
        (this.view as unknown as { commitPlacement(s: number, r: number, x: number, y: number): void }).commitPlacement(m.slot, m.rotation, m.x, m.y);
        return true;
      },
      /** Chooses a move without playing it (used by the demo-video recorder to drive real drags). */
      planMove: (strategy: 'greedy' | 'random' | 'planner' = 'planner') => {
        if (this.game.gameOver) return null;
        const s = strategy === 'planner' ? plannerStrategy : strategy === 'greedy' ? greedyStrategy : randomStrategy;
        return s.choose(this.game, this.botRng);
      },
      rotate: (slot: number) => this.view.rotate(slot),
      pantry: () => ({ totals: this.pantry, unlocked: this.unlocked.slice(), cosmetics: { ...this.cosmetics } }),
      /** Test helper: replace lifetime totals (unlocks follow), e.g. to preview cosmetics. */
      setPantry: (t: Partial<PantryTotals>) => {
        this.pantry = normalizeTotals(t);
        this.unlocked = MILESTONES.filter((m) => { const p = m.progress(this.pantry); return p.value >= p.target; }).map((m) => m.id);
        this.persist.setPantry(this.pantry); this.persist.setUnlocked(this.unlocked);
      },
      /** Plays an idle scene now ('bury' | 'leaf'); returns false if no spot is visible. */
      squirrelScene: (kind: 'bury' | 'leaf') => this.view.runIdleScript(kind),
      shakeTray: () => this.view.kickTray([[0, 0], [1, 0], [0, 1], [1, 1]]),
      tray: () => { const g = this.board.group; return { rx: g.rotation.x, rz: g.rotation.z, y: g.position.y, x: g.position.x }; },
      squirrel: () => ({ scripted: this.squirrel.scripted, busy: this.squirrel.isBusy, worry: this.squirrel.worry }),
      setCosmetics: (c: Cosmetics) => { this.cosmetics = c; this.persist.setCosmetics(c); this.applyCosmetics(); },
    };
  }
}

/** Only the referring site's origin (never a full URL), and nothing for same-site navigation. */
function referrerOrigin(): string | undefined {
  try {
    if (!document.referrer) return undefined;
    const o = new URL(document.referrer).origin;
    return o === location.origin ? undefined : o;
  } catch { return undefined; }
}
