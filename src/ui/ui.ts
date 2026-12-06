/**
 * DOM user interface: HUD, tray rotate buttons, score popups, modals
 * (settings, help, game over), tutorial coach marks, loading screen, toasts.
 * Purely presentational: all actions are reported through callbacks.
 */
import type { GameMode, GameStats } from '../core/game';
import type { Settings } from '../persist/storage';
import { FOOD_SVG, ICONS, LOGO, gridIllustration } from './icons';

export interface UIHandlers {
  onRestart(): void;
  onMode(mode: GameMode): void;
  onRotate(slot: number): void;
  onSettings(s: Settings): void;
  onReplayTutorial(): void;
  onModalOpen(open: boolean): void;
  onShare(): void;
  onPlayAgain(): void;
  onUiSound(): void;
}

export interface GameOverInfo {
  mode: GameMode;
  score: number;
  best: number;
  newRecord: boolean;
  stats: GameStats;
  dateKey: string;
  seed: string;
  attempts?: number;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, html?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
};

const fmt = (n: number) => n.toLocaleString('en-US');

export class UI {
  readonly root = el('div', 'ui-root');
  private scoreEl!: HTMLElement;
  private bestEl!: HTMLElement;
  private modeEl!: HTMLElement;
  private streakChip!: HTMLElement;
  private leafChip!: HTMLElement;
  private modeChip!: HTMLElement;
  private seg!: HTMLElement;
  private rotBtns: HTMLButtonElement[] = [];
  private popups = el('div', 'popups');
  private backdrop = el('div', 'modal-backdrop');
  private modal = el('div', 'modal plaque');
  private toastEl = el('div', 'toast plaque');
  private loadingEl = el('div', 'loading');
  private coachEl: HTMLElement | null = null;
  private handEl: HTMLElement | null = null;
  private live = el('div', 'sr-only');
  private lastScore = 0;
  private modalOpen: string | null = null;
  private onModalClose: (() => void) | null = null;

  constructor(private h: UIHandlers) {
    document.body.appendChild(this.root);
    this.buildLoading();
    this.buildHud();
    for (let i = 0; i < 3; i++) {
      const b = el('button', 'rot-btn plaque hidden', ICONS.rotate) as HTMLButtonElement;
      b.setAttribute('aria-label', `Rotate piece ${i + 1}`);
      b.title = 'Rotate (R)';
      b.addEventListener('pointerdown', (e) => e.stopPropagation());
      b.addEventListener('click', () => this.h.onRotate(i));
      this.root.appendChild(b);
      this.rotBtns.push(b);
    }
    this.root.appendChild(this.popups);
    this.backdrop.appendChild(this.modal);
    this.backdrop.addEventListener('pointerdown', (e) => { if (e.target === this.backdrop && this.modalOpen !== 'gameover') this.closeModal(); });
    this.root.appendChild(this.backdrop);
    this.root.appendChild(this.toastEl);
    this.live.setAttribute('aria-live', 'polite');
    this.root.appendChild(this.live);
  }

  // ------------------------------------------------------------------ loading

  private buildLoading(): void {
    this.loadingEl.innerHTML = `<div class="loading-inner">${LOGO}<h1>Autumn Pantry</h1><div class="bar"><i></i></div><div class="err" hidden></div></div>`;
    document.body.appendChild(this.loadingEl);
  }
  setLoading(p: number): void { (this.loadingEl.querySelector('.bar i') as HTMLElement).style.width = `${Math.round(p * 100)}%`; }
  loadingError(msg: string): void {
    const e = this.loadingEl.querySelector('.err') as HTMLElement;
    e.hidden = false;
    e.textContent = msg;
  }
  loadingDone(): void { this.loadingEl.classList.add('done'); setTimeout(() => this.loadingEl.remove(), 700); }

  // ------------------------------------------------------------------ HUD

  private buildHud(): void {
    const hud = el('div', 'hud');
    const brand = el('div', 'brand plaque', `${LOGO}<div class="brand-text"><span class="brand-title">Autumn Pantry</span><span class="brand-mode">Classic</span></div>`);
    this.modeEl = brand.querySelector('.brand-mode')!;
    brand.title = 'Autumn Pantry';

    const score = el('div', 'score-col');
    const plaque = el('div', 'score-plaque plaque', `<div class="score-label">Score</div><div class="score-value" aria-live="off">0</div><div class="score-best">Best <b>0</b></div>`);
    this.scoreEl = plaque.querySelector('.score-value')!;
    this.bestEl = plaque.querySelector('.score-best b')!;
    const chips = el('div', 'chips');
    this.streakChip = el('span', 'chip streak hidden', `${ICONS.spark}<span>Streak ×1</span>`);
    this.leafChip = el('span', 'chip leaf hidden', `${ICONS.leaf}<span>Leaves next</span>`);
    this.modeChip = el('span', 'chip mode hidden', `${ICONS.calendar}<span>Daily</span>`);
    this.streakChip.title = 'Collect at least every other placement to keep your streak';
    this.leafChip.title = 'Leaves land on the marked spots when the next round starts. Fill a spot to block its leaf.';
    chips.append(this.modeChip, this.streakChip, this.leafChip);
    score.append(plaque, chips);

    const actions = el('div', 'hud-actions');
    this.seg = el('div', 'seg plaque hide-sm');
    this.seg.style.alignSelf = 'center';
    this.seg.innerHTML = `<button data-mode="classic" aria-pressed="true">Classic</button><button data-mode="daily" aria-pressed="false">Daily</button>`;
    this.seg.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { this.h.onUiSound(); this.h.onMode(b.dataset.mode as GameMode); }));
    const help = this.iconButton(ICONS.help, 'How to play (H)', () => this.openHelp());
    const settings = this.iconButton(ICONS.settings, 'Settings', () => this.h.onModalOpen(true) /* replaced by App */);
    settings.dataset.role = 'settings';
    const restart = this.iconButton(ICONS.restart, 'Restart', () => this.h.onRestart());
    restart.classList.add('hide-sm');
    actions.append(this.seg, help, settings, restart);
    hud.append(brand, score, actions);
    this.root.appendChild(hud);
  }

  private iconButton(icon: string, label: string, fn: () => void): HTMLButtonElement {
    const b = el('button', 'icon-btn plaque', icon) as HTMLButtonElement;
    b.setAttribute('aria-label', label);
    b.title = label;
    b.addEventListener('click', () => { this.h.onUiSound(); fn(); });
    return b;
  }

  /** The settings button opens the settings modal through App (needs current values). */
  bindSettingsButton(fn: () => void): void {
    const b = this.root.querySelector('[data-role="settings"]') as HTMLButtonElement;
    const clone = b.cloneNode(true) as HTMLButtonElement;
    b.replaceWith(clone);
    clone.addEventListener('click', () => { this.h.onUiSound(); fn(); });
  }

  setMode(mode: GameMode, dateKey: string): void {
    this.modeEl.textContent = mode === 'daily' ? `Daily · ${dateKey.slice(5).replace('-', '/')}` : 'Classic';
    this.modeChip.classList.toggle('hidden', mode !== 'daily');
    (this.modeChip.querySelector('span') as HTMLElement).textContent = `Daily ${dateKey.slice(5).replace('-', '/')}`;
    this.seg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
  }

  setScore(score: number, best: number, animate = true): void {
    if (score !== this.lastScore && animate) {
      const from = this.lastScore, to = score, t0 = performance.now();
      const step = () => {
        const k = Math.min(1, (performance.now() - t0) / 450);
        this.scoreEl.textContent = fmt(Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3))));
        if (k < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
      this.scoreEl.classList.add('bump');
      setTimeout(() => this.scoreEl.classList.remove('bump'), 160);
    } else {
      this.scoreEl.textContent = fmt(score);
    }
    this.lastScore = score;
    this.bestEl.textContent = fmt(Math.max(best, score));
  }

  setChips(streakMult: number, streak: number, leavesNext: number): void {
    this.streakChip.classList.toggle('hidden', streak < 2);
    (this.streakChip.querySelector('span') as HTMLElement).textContent = `Streak ×${streakMult}`;
    this.leafChip.classList.toggle('hidden', leavesNext <= 0);
    (this.leafChip.querySelector('span') as HTMLElement).textContent = `${leavesNext} ${leavesNext === 1 ? 'leaf' : 'leaves'} next${innerWidth > 720 ? ' round' : ''}`;
  }

  announce(text: string): void { this.live.textContent = text; }

  positionRotateButtons(slots: { x: number; y: number; r: number; empty: boolean; mode: 'portrait' | 'landscape' }[], selected: number | null): void {
    slots.forEach((s, i) => {
      const b = this.rotBtns[i];
      const portrait = s.mode === 'portrait';
      const x = portrait ? s.x + s.r * 0.78 : s.x + s.r * 1.02;
      const y = portrait ? s.y + s.r * 0.72 : s.y + s.r * 0.55;
      b.style.left = `${Math.round(x)}px`;
      b.style.top = `${Math.round(y)}px`;
      b.classList.toggle('hidden', s.empty);
      b.classList.toggle('active', selected === i);
    });
  }

  popup(text: string, x: number, y: number, kind: string, delay = 0): void {
    const p = el('div', `popup ${kind}`);
    p.textContent = text;
    p.style.left = `${x}px`;
    p.style.top = `${y}px`;
    p.style.animationDelay = `${delay}s`;
    p.style.opacity = '0';
    this.popups.appendChild(p);
    setTimeout(() => p.remove(), (1.2 + delay) * 1000 + 100);
  }

  toast(text: string): void {
    this.toastEl.textContent = text;
    this.toastEl.classList.add('show');
    clearTimeout((this.toastEl as unknown as { _t?: number })._t);
    (this.toastEl as unknown as { _t?: number })._t = window.setTimeout(() => this.toastEl.classList.remove('show'), 2200);
  }

  // ------------------------------------------------------------------ modals

  get isModalOpen(): boolean { return this.modalOpen != null; }
  get openModalName(): string | null { return this.modalOpen; }

  private open(name: string, html: string, closable = true, onClose?: () => void): void {
    this.modal.innerHTML = html + (closable ? `<button class="modal-close" aria-label="Close">${ICONS.close}</button>` : '');
    this.modal.setAttribute('role', 'dialog');
    this.modal.setAttribute('aria-modal', 'true');
    this.modal.querySelector('.modal-close')?.addEventListener('click', () => { this.h.onUiSound(); this.closeModal(); });
    this.backdrop.classList.add('open');
    const wasOpen = this.modalOpen != null;
    this.modalOpen = name;
    this.onModalClose = onClose ?? null;
    if (!wasOpen) this.h.onModalOpen(true);
    setTimeout(() => (this.modal.querySelector('.btn.primary, button, input') as HTMLElement | null)?.focus({ preventScroll: true }), 50);
  }

  closeModal(): void {
    if (!this.modalOpen) return;
    this.backdrop.classList.remove('open');
    this.modalOpen = null;
    const cb = this.onModalClose;
    this.onModalClose = null;
    cb?.();
    this.h.onModalOpen(false);
  }

  openSettings(s: Settings, mode: GameMode): void {
    const pct = (v: number) => `${Math.round(v * 100)}%`;
    this.open('settings', `
      <h2>Settings</h2>
      <p class="sub">The pantry waits while you're here.</p>
      <div class="section-title">Mode</div>
      <div style="display:flex;justify-content:center"><div class="seg" id="set-mode">
        <button data-mode="classic" aria-pressed="${mode === 'classic'}">Classic</button>
        <button data-mode="daily" aria-pressed="${mode === 'daily'}">Daily challenge</button>
      </div></div>
      <div class="section-title">Sound</div>
      <label class="setting"><span>Effects</span><input type="range" min="0" max="1" step="0.05" value="${s.sfx}" data-k="sfx"><output>${pct(s.sfx)}</output></label>
      <label class="setting"><span>Music</span><input type="range" min="0" max="1" step="0.05" value="${s.music}" data-k="music"><output>${pct(s.music)}</output></label>
      <label class="setting"><span>Forest sounds</span><input type="range" min="0" max="1" step="0.05" value="${s.ambience}" data-k="ambience"><output>${pct(s.ambience)}</output></label>
      <div class="section-title">Display</div>
      <label class="setting"><span>Graphics</span><select data-k="quality">
        ${['auto', 'low', 'medium', 'high'].map((q) => `<option value="${q}" ${s.quality === q ? 'selected' : ''}>${q[0].toUpperCase() + q.slice(1)}</option>`).join('')}
      </select></label>
      <label class="setting"><span>Reduced motion</span><select data-k="reducedMotion">
        ${[['auto', 'Follow system'], ['on', 'On'], ['off', 'Off']].map(([v, l]) => `<option value="${v}" ${s.reducedMotion === v ? 'selected' : ''}>${l}</option>`).join('')}
      </select></label>
      <div class="btn-row">
        <button class="btn" data-act="tutorial">Replay tutorial</button>
        <button class="btn" data-act="restart">${ICONS.restart} Restart</button>
      </div>
      <div class="btn-row"><button class="btn primary big" data-act="resume">${ICONS.play} Resume</button></div>
      <p class="small-print">Made with free & open assets — <a href="./ASSET_CREDITS.md" target="_blank" rel="noopener">credits</a>.<span class="kbd-only"><br>Shortcuts: <span class="kbd">1</span><span class="kbd">2</span><span class="kbd">3</span> pick · <span class="kbd">R</span> rotate · arrows move · <span class="kbd">Enter</span> place · <span class="kbd">Esc</span> cancel</span></p>
    `);
    const cur: Settings = { ...s };
    this.modal.querySelectorAll<HTMLInputElement>('input[type=range]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const k = inp.dataset.k as 'sfx' | 'music' | 'ambience';
        cur[k] = Number(inp.value);
        (inp.nextElementSibling as HTMLOutputElement).textContent = pct(cur[k]);
        this.h.onSettings({ ...cur });
      });
    });
    this.modal.querySelectorAll<HTMLSelectElement>('select').forEach((sel) => {
      sel.addEventListener('change', () => {
        (cur as unknown as Record<string, string>)[sel.dataset.k!] = sel.value;
        this.h.onSettings({ ...cur });
      });
    });
    this.modal.querySelectorAll<HTMLButtonElement>('#set-mode button').forEach((b) => b.addEventListener('click', () => {
      this.h.onUiSound(); this.closeModal(); this.h.onMode(b.dataset.mode as GameMode);
    }));
    this.modal.querySelector('[data-act=tutorial]')!.addEventListener('click', () => { this.h.onUiSound(); this.closeModal(); this.h.onReplayTutorial(); });
    this.modal.querySelector('[data-act=restart]')!.addEventListener('click', () => { this.h.onUiSound(); this.closeModal(); this.h.onRestart(); });
    this.modal.querySelector('[data-act=resume]')!.addEventListener('click', () => { this.h.onUiSound(); this.closeModal(); });
  }

  openHelp(): void {
    const C = { a: '#d7a03f', b: '#7b3a22', c: '#c4553a', d: '#8a8350', e: '#5b3f78', L: '#d27b3b', o: '#d7a03f' };
    this.open('help', `
      <h2>How to play</h2>
      <p class="sub">Help the squirrel stock the pantry before winter.</p>
      <div class="food-legend">${['Acorn', 'Chestnut', 'Mushroom', 'Pinecone', 'Berries'].map((n, i) => `<span>${FOOD_SVG[i]}${n}</span>`).join('')}</div>
      <ul class="rules">
        <li>${gridIllustration(['.....', '.aaao', '.....', '.....'], C)}<span><b>Drag</b> food from the stumps onto the tray, or <b>click</b> a piece to pick it up and click where it goes (on touch screens, tap the spot and tap again to confirm). Tap the selected piece (or <span class="kbd">R</span>) to rotate it.</span></li>
        <li>${gridIllustration(['aa...', '.aa..', '..cc.', '...cc'], C)}<span>Connect <b>4 or more</b> of the same food side by side and the squirrel collects them. Diagonals don't count.</span></li>
        <li>${gridIllustration(['aab..', 'a.bb.', '.cc..', 'ccL..'], C)}<span><b>Mixed bundles</b> can finish two groups at once for a bonus. Bigger groups and streaks score more.</span></li>
        <li>${gridIllustration(['..L..', '.....', 'L.aaa', '..a..'], C)}<span>Each round <b>leaves</b> drift down onto the marked spots. Fill a spot to block its leaf, or collect food next to a leaf to sweep it away.</span></li>
        <li>${gridIllustration(['abcde', 'cLabL', 'ed.ca', 'bacLd'], C)}<span>The game ends when none of your pieces fit anywhere — so keep space open. No timers: take your time.</span></li>
      </ul>
      <div class="btn-row"><button class="btn primary big" data-act="ok">Got it</button></div>
    `);
    this.modal.querySelector('[data-act=ok]')!.addEventListener('click', () => { this.h.onUiSound(); this.closeModal(); });
  }

  openGameOver(info: GameOverInfo, onClose?: () => void): void {
    const title = info.newRecord ? 'What a harvest!' : info.score > info.best * 0.75 ? 'A cozy haul' : 'Winter is here';
    const sub = info.mode === 'daily'
      ? `Daily challenge · ${info.dateKey}${info.attempts ? ` · attempt ${info.attempts}` : ''}`
      : `The squirrel curls up for a nap.`;
    this.open('gameover', `
      ${info.newRecord ? `<span class="ribbon">New ${info.mode === 'daily' ? 'daily ' : ''}record</span>` : ''}
      <h2>${title}</h2>
      <p class="sub">${sub}</p>
      <div class="go-score">${fmt(info.score)}</div>
      <div class="go-best">${info.mode === 'daily' ? 'Daily best' : 'Personal best'} ${fmt(Math.max(info.best, info.score))}</div>
      <div class="stats">
        <div class="stat"><b>${info.stats.itemsCollected}</b><span>Treats stored</span></div>
        <div class="stat"><b>${info.stats.largestGroup}</b><span>Biggest haul</span></div>
        <div class="stat"><b>${info.stats.longestStreak}</b><span>Longest streak</span></div>
        <div class="stat"><b>${info.stats.rounds}</b><span>Rounds</span></div>
      </div>
      <div class="btn-row"><button class="btn primary big" data-act="again">${ICONS.restart} Play again</button></div>
      <div class="btn-row">
        <button class="btn" data-act="share">${ICONS.share} Share</button>
        ${info.mode === 'daily' ? '<button class="btn" data-act="classic">Classic mode</button>' : '<button class="btn" data-act="daily">' + ICONS.calendar + ' Daily challenge</button>'}
      </div>
      <p class="small-print">${info.mode === 'daily' ? 'Everyone gets the same pieces today. New challenge at 00:00 UTC.' : `Seed ${info.seed} — share it to challenge a friend.`}</p>
    `, false, onClose);
    this.modal.querySelector('[data-act=again]')!.addEventListener('click', () => { this.h.onUiSound(); this.closeModal(); this.h.onPlayAgain(); });
    this.modal.querySelector('[data-act=share]')!.addEventListener('click', () => { this.h.onUiSound(); this.h.onShare(); });
    this.modal.querySelector('[data-act=classic]')?.addEventListener('click', () => { this.h.onUiSound(); this.closeModal(); this.h.onMode('classic'); });
    this.modal.querySelector('[data-act=daily]')?.addEventListener('click', () => { this.h.onUiSound(); this.closeModal(); this.h.onMode('daily'); });
  }

  // ------------------------------------------------------------------ tutorial coach

  coach(text: string, step: number, steps: number, position: 'top' | 'bottom', onSkip: () => void, onNext?: () => void): void {
    if (innerWidth / innerHeight < 1.12) position = 'bottom';
    if (!this.coachEl) {
      this.coachEl = el('div', 'coach plaque');
      this.root.appendChild(this.coachEl);
    }
    const c = this.coachEl;
    c.style.top = position === 'top' ? 'calc(118px + var(--safe-top))' : 'auto';
    c.style.bottom = position === 'bottom' ? 'calc(14px + var(--safe-bottom))' : 'auto';
    c.innerHTML = `<p>${text}</p><div class="coach-row"><div class="dots">${Array.from({ length: steps }, (_, i) => `<i class="${i === step ? 'on' : ''}"></i>`).join('')}</div>
      <div>${onNext ? '<button class="btn primary" data-act="next">Next</button>' : ''}<button class="link-btn" data-act="skip">${step === steps - 1 ? '' : 'Skip tutorial'}</button></div></div>`;
    c.querySelector('[data-act=skip]')!.addEventListener('click', () => { this.h.onUiSound(); onSkip(); });
    c.querySelector('[data-act=next]')?.addEventListener('click', () => { this.h.onUiSound(); onNext!(); });
    c.addEventListener('pointerdown', (e) => e.stopPropagation());
  }

  /** Animated pointing hand from one screen point to another (null hides it). */
  hand(from: { x: number; y: number } | null, to?: { x: number; y: number }): void {
    if (!from) { this.handEl?.remove(); this.handEl = null; return; }
    if (!this.handEl) {
      this.handEl = el('div', 'hand', `<svg viewBox="0 0 48 48"><path d="M18 44c-3-4-9-11-10-14-1-2 1-4 3-3l5 4V9c0-2 1.5-3 3-3s3 1 3 3v12l2-1c1.5-.5 3 .2 3.4 1.6l.6-.3c1.5-.5 3 .3 3.4 1.7l.6-.2c1.6-.4 3 .6 3 2.2V35c0 4-2 6-4 9Z" fill="#fff8ea" stroke="#4a3022" stroke-width="2.4" stroke-linejoin="round"/></svg>`);
      this.root.appendChild(this.handEl);
    }
    const hEl = this.handEl;
    const t = to ?? from;
    hEl.animate([
      { left: `${from.x}px`, top: `${from.y}px`, opacity: 0, transform: 'scale(1)' },
      { left: `${from.x}px`, top: `${from.y}px`, opacity: 1, transform: 'scale(0.9)', offset: 0.15 },
      { left: `${t.x}px`, top: `${t.y}px`, opacity: 1, transform: 'scale(0.9)', offset: 0.75 },
      { left: `${t.x}px`, top: `${t.y}px`, opacity: 0, transform: 'scale(1)' },
    ], { duration: 2000, iterations: Infinity, easing: 'ease-in-out' });
  }

  hideCoach(): void {
    this.coachEl?.remove(); this.coachEl = null;
    this.hand(null);
  }
}
