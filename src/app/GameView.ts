/**
 * GameView: the visual + interactive layer for one Game.
 *
 * The Game (pure logic) is authoritative and updates synchronously on every
 * placement. This view mirrors it with FoodItems and runs short, interruptible
 * animations; the player can keep acting while animations play.
 *
 * Input: drag & drop (mouse / touch / pen), tap-to-select + tap-to-place with
 * a confirming second tap (touch) or hover-and-click (mouse), rotation (tap selected piece, button, R key, wheel,
 * right-click, second finger), cancel (Esc, drop off-board, pointercancel).
 */
import * as THREE from 'three';
import { EMPTY, LEAF } from '../core/board';
import type { Game, MoveResult } from '../core/game';
import { pieceCells, shapeBounds, type Cell, type Piece } from '../core/pieces';
import type { AudioEngine } from '../audio/audio';
import { bakeGeometry, loadGLB, normalizeGeometry } from '../render/assets';
import { buildLeafGeometry, makeWoodTexture, type BoardModel } from '../render/boardModel';
import type { Effects } from '../render/effects';
import { componentAt } from '../core/board';
import type { FoodItem, FoodRenderer } from '../render/foodRenderer';
import { FOOD_COLORS } from '../render/palette';
import type { Squirrel } from '../render/squirrel';
import type { Layout, Stage } from '../render/stage';

export type PopupKind = 'score' | 'label' | 'big' | 'small';

export interface GameViewEvents {
  onMove(result: MoveResult): void;
  onPopup(text: string, world: THREE.Vector3, kind: PopupKind, delay?: number): void;
  onTrayScreen(slots: { x: number; y: number; r: number; empty: boolean; mode: Layout['mode'] }[]): void;
  onGesture(): void;
  onSelection(slot: number | null): void;
}

interface Tween { t: number; dur: number; delay: number; update: (k: number) => void; done?: () => void }

interface DragState {
  slot: number;
  pointerId: number;
  pointerType: string;
  startX: number; startY: number;
  active: boolean;
  target: THREE.Vector3;
  snap: { x: number; y: number; valid: boolean; near: boolean } | null;
  /** Mouse click-to-carry: the piece follows the cursor with no button held; the next click drops it. */
  sticky: boolean;
}

export const LIFT = 0.95;
export const touchOffset = (mode: 'portrait' | 'landscape') => (mode === 'portrait' ? 2.0 : 1.7);
const ease = {
  outBack: (k: number) => { const c1 = 1.5, c3 = c1 + 1; return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2); },
  outCubic: (k: number) => 1 - Math.pow(1 - k, 3),
  inOutSine: (k: number) => -(Math.cos(Math.PI * k) - 1) / 2,
  inQuad: (k: number) => k * k,
};

export class GameView {
  game!: Game;
  rotations = [0, 0, 0];
  inputEnabled = true;
  reducedMotion = false;
  private cellItems: (FoodItem | null)[] = [];
  /** Tray wobble after a drop: tilt springs (x, z), a vertical dip (y) and a fading high-frequency buzz. */
  private trayShake = { x: 0, z: 0, y: 0, vx: 0, vz: 0, vy: 0, buzz: 0 };
  private onBoard = new Set<FoodItem>();
  /** Fallen leaves on the tray (transform proxies; drawn by `leafInst`). */
  private leafMeshes = new Map<number, THREE.Object3D>();
  private trayItems: FoodItem[][] = [[], [], []];
  private coasters: THREE.Mesh[] = [];
  private coasterGlow: THREE.Mesh[] = [];
  private tweens: Tween[] = [];
  private drag: DragState | null = null;
  private press: { slot: number; x: number; y: number; id: number; type: string } | null = null;
  private selected: number | null = null;
  private preview: { x: number; y: number; valid: boolean } | null = null;
  private hoverSlot: number | null = null;
  /** Last mouse position over the canvas (for click-to-place hover previews). */
  private mouse: { x: number; y: number } | null = null;
  /** Cursor point on the lift plane while a click-selected piece follows the mouse over the tray. */
  private hoverPoint: THREE.Vector3 | null = null;
  /** Idle "scenes" (bury an acorn, chase a leaf) when the player is thinking; off in tests/tutorial. */
  allowIdleScripts = true;
  private nextScriptAt = 18 + Math.random() * 10;
  private scriptCleanup: (() => void) | null = null;
  private lastAlmost = -99;
  private lastNervous = -99;
  private wasCrowded = false;
  /** Per-item motion state while a piece is carried (velocity, wobble springs, tremble offset). */
  private carry = new Map<FoodItem, { px: number; pz: number; vx: number; vz: number; ax: number; az: number; wx: number; wz: number; jit: number; seed: number }>();
  private ghosts: FoodItem[] = [];
  private basket = new THREE.Group();
  private basketItems: FoodItem[] = [];
  private basketBounce = 0;
  private leafGeo = buildLeafGeometry(0.8);
  private leafColors = ['#c9612f', '#d98a3a', '#b5472b', '#dca444'].map((c) => new THREE.Color(c));
  /**
   * All leaves (fallen, swept, blown) render through one InstancedMesh: each leaf is a plain Object3D
   * proxy under `leafRoot` that animations move around, and its matrix is copied every frame. This keeps
   * the draw-call count constant however many leaves pile up late in a game.
   */
  private leafRoot = new THREE.Group();
  private leafInst = new THREE.InstancedMesh(this.leafGeo, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.95, side: THREE.DoubleSide }), 96);
  private static readonly ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
  private time = 0;
  /** True from the moment an item is thrown to the squirrel until it lands in the basket. */
  private carryActive = false;
  /** Items currently animating away (collected); removed on attach. */
  private transient = new Set<FoodItem>();
  /** Incremented on attach so late callbacks from a previous game are ignored. */
  private gen = 0;
  private pointers = new Set<number>();
  private v = new THREE.Vector3();

  constructor(
    private stage: Stage,
    private board: BoardModel,
    private food: FoodRenderer,
    private squirrel: Squirrel,
    private audio: AudioEngine,
    private effects: Effects,
    private events: GameViewEvents,
  ) {
    this.leafInst.castShadow = true;
    this.leafInst.receiveShadow = true;
    this.leafInst.frustumCulled = false;
    this.leafInst.count = 0;
    this.leafInst.setColorAt(0, this.leafColors[0]); // allocate instanceColor up front
    this.leafRoot.name = 'leaf-proxies';
    this.board.group.add(this.leafRoot, this.leafInst);
    this.squirrel.onDirt = (p, k) => {
      this.effects.puff(p, '#5e3f26', this.reducedMotion ? 3 : 6, 0.6 + k * 0.5);
      this.audio.dig();
    };
    // Tray coasters: tree-slice discs.
    const ringTex = this.makeRingTexture();
    const coasterGeo = new THREE.CylinderGeometry(1, 1.04, 0.16, 28);
    const sideMat = new THREE.MeshStandardMaterial({ color: '#6e4a33', roughness: 0.95, map: makeWoodTexture(9) });
    const topMat = new THREE.MeshStandardMaterial({ map: ringTex, roughness: 0.85 });
    const glowGeo = new THREE.RingGeometry(1.06, 1.22, 40).rotateX(-Math.PI / 2);
    const glowMat = new THREE.MeshBasicMaterial({ color: '#fff3c8', transparent: true, opacity: 0, depthWrite: false });
    for (let i = 0; i < 3; i++) {
      const c = new THREE.Mesh(coasterGeo, [sideMat, topMat, sideMat]);
      c.receiveShadow = true;
      c.castShadow = true;
      stage.scene.add(c);
      this.coasters.push(c);
      const g = new THREE.Mesh(glowGeo, glowMat.clone());
      g.renderOrder = 2;
      stage.scene.add(g);
      this.coasterGlow.push(g);
    }
    for (let i = 0; i < 3; i++) {
      const gi = food.create(0);
      gi.ghost = true; gi.visible = false; gi.shadow = false;
      this.ghosts.push(gi);
    }
    stage.scene.add(this.basket);
    void this.loadBasket();
    stage.onLayout((l) => this.applyLayout(l));
  }

  private makeRingTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
    g.addColorStop(0, '#e2c08f'); g.addColorStop(0.85, '#d2a670'); g.addColorStop(0.93, '#8a5a38'); g.addColorStop(1, '#5d3b25');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
    for (let r = 12; r < 112; r += 7 + Math.random() * 6) {
      ctx.strokeStyle = `rgba(120,78,44,${0.12 + Math.random() * 0.12})`;
      ctx.lineWidth = 1 + Math.random() * 1.5;
      ctx.beginPath();
      for (let a = 0; a <= Math.PI * 2 + 0.1; a += 0.1) {
        const rr = r + Math.sin(a * 3 + r) * 1.5;
        const x = 128 + Math.cos(a) * rr, y = 128 + Math.sin(a) * rr;
        if (a === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  private async loadBasket(): Promise<void> {
    try {
      const g = await loadGLB('furniture/basket.glb');
      const geo = bakeGeometry(g.scene, {
        tint: (_n, c) => {
          const hsl = { h: 0, s: 0, l: 0 };
          c.getHSL(hsl, THREE.SRGBColorSpace);
          // pink -> warm wicker; handle -> darker wood
          c.setHSL(0.085, 0.42, hsl.l > 0.8 ? 0.42 : THREE.MathUtils.clamp(hsl.l * 0.8, 0.35, 0.62), THREE.SRGBColorSpace);
        },
      });
      if (!geo) return;
      normalizeGeometry(geo, 1.45);
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true }));
      mesh.castShadow = true; mesh.receiveShadow = true;
      mesh.name = 'basket-mesh';
      this.basket.add(mesh);
    } catch (e) {
      console.warn('basket failed to load', e);
    }
  }

  // ------------------------------------------------------------------ setup

  attach(game: Game, animateIn = true): void {
    this.cancelInteraction();
    this.gen++;
    for (const it of this.transient) this.food.remove(it);
    this.transient.clear();
    this.abortScript();
    this.squirrel.carry(null);
    this.carryActive = false;
    this.squirrel.worry = 0;
    this.wasCrowded = false;
    this.game = game;
    for (const it of this.cellItems) if (it) this.food.remove(it);
    for (const slot of this.trayItems) for (const it of slot) this.food.remove(it);
    for (const m of this.leafMeshes.values()) this.leafRoot.remove(m);
    this.leafMeshes.clear();
    this.tweens.length = 0;
    this.trayItems = [[], [], []];
    this.rotations = [0, 0, 0];
    const { width, height } = game.board;
    this.cellItems = new Array(width * height).fill(null);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const v = game.board.get(x, y);
        if (v === EMPTY) continue;
        if (v === LEAF) this.addLeaf(x, y, false);
        else {
          const it = this.food.create(v, this.board.cellCenter(x, y));
          it.rotY = this.cellYaw(x, y);
          this.cellItems[y * width + x] = it;
          if (animateIn) this.popIn(it, (x + y) * 0.02);
        }
      }
    }
    for (let s = 0; s < 3; s++) this.buildTraySlot(s, animateIn ? 0.15 + s * 0.08 : -1);
    this.board.setLeafMarkers(game.pendingLeaves);
    this.events.onSelection(null);
    this.emitTrayScreen();
  }

  /** Gentle deterministic yaw variation so rows don't look stamped. */
  private cellYaw(x: number, y: number): number {
    return Math.sin(x * 12.99 + y * 78.23) * 0.5;
  }

  private applyLayout(l: Layout): void {
    l.traySlots.forEach((p, i) => {
      const r = 1.2 * (l.trayScale / 0.72);
      this.coasters[i].position.set(p.x, -0.28, p.z);
      this.coasters[i].scale.set(r, 1, r);
      this.coasterGlow[i].position.set(p.x, -0.19, p.z);
      this.coasterGlow[i].scale.set(r, 1, r);
    });
    this.basket.position.copy(l.basket).setY(-0.36);
    this.basket.rotation.y = l.mode === 'landscape' ? 0.4 : -0.3;
    this.layoutBasketItems();
    this.squirrel.setHome(l.squirrelHome.clone().setY(-0.36), l.squirrelYaw);
    this.squirrel.root.scale.setScalar(l.mode === 'portrait' ? 1.18 : 1);
    if (this.game) for (let s = 0; s < 3; s++) this.layoutTraySlot(s, false);
    this.emitTrayScreen();
  }

  emitTrayScreen(): void {
    const l = this.stage.layout;
    const out = l.traySlots.map((p, i) => {
      const c = this.stage.toScreen(p);
      const e = this.stage.toScreen(p.clone().add(new THREE.Vector3(1.2 * (l.trayScale / 0.72), 0, 0)));
      return { x: c.x, y: c.y, r: Math.abs(e.x - c.x), empty: !this.game?.tray[i], mode: l.mode };
    });
    this.events.onTrayScreen(out);
  }

  // ------------------------------------------------------------------ tray

  private pieceOffsets(piece: Piece, rotation: number): { cells: readonly Cell[]; cx: number; cy: number } {
    const cells = pieceCells(piece.shape, rotation);
    const b = shapeBounds(cells);
    return { cells, cx: (b.w - 1) / 2, cy: (b.h - 1) / 2 };
  }

  private buildTraySlot(slot: number, dropDelay: number): void {
    for (const it of this.trayItems[slot]) this.food.remove(it);
    this.trayItems[slot] = [];
    const piece = this.game.tray[slot];
    if (!piece) return;
    for (let i = 0; i < piece.types.length; i++) {
      const it = this.food.create(piece.types[i]);
      it.rotY = (i * 0.9) % 0.6 - 0.3;
      this.trayItems[slot].push(it);
    }
    this.layoutTraySlot(slot, false);
    if (dropDelay >= 0) {
      // Items exist immediately (so they can be grabbed at any time) but stay
      // hidden until their drop-in starts.
      const piece0 = piece;
      for (const it of this.trayItems[slot]) {
        it.visible = false;
        this.tween(0.45, dropDelay, (k) => {
          if (this.game.tray[slot] !== piece0 || (this.drag?.slot === slot) || (this.preview && this.selected === slot)) { it.visible = true; return; }
          it.visible = true;
          const targets: THREE.Vector3[] = [];
          this.trayTargets(slot, targets);
          const final = targets[this.trayItems[slot].indexOf(it)] ?? it.position;
          const e = ease.outCubic(k);
          it.position.set(final.x, final.y + (1 - e) * 3, final.z);
          it.stretch = 1 + (1 - k) * 0.25 - (k > 0.85 ? (k - 0.85) * 1.2 : 0);
        }, () => { it.stretch = 1; it.visible = true; });
      }
    }
  }

  /** Positions of a tray piece's items (centred on the coaster). */
  private trayTargets(slot: number, out: THREE.Vector3[]): void {
    const piece = this.game.tray[slot];
    if (!piece) return;
    const l = this.stage.layout;
    const s = l.trayScale;
    const { cells, cx, cy } = this.pieceOffsets(piece, this.rotations[slot]);
    const base = l.traySlots[slot];
    const lift = (this.selected === slot ? 0.45 : 0) + (this.hoverSlot === slot && this.selected !== slot ? 0.15 : 0);
    cells.forEach(([x, y], i) => {
      (out[i] ??= new THREE.Vector3()).set(base.x + (x - cx) * s, -0.2 + lift, base.z + (y - cy) * s);
    });
  }

  private layoutTraySlot(slot: number, animate: boolean): void {
    const items = this.trayItems[slot];
    if (!items.length || (this.drag && this.drag.slot === slot && this.drag.active)) return;
    if (this.preview && this.selected === slot) return;
    const targets: THREE.Vector3[] = [];
    this.trayTargets(slot, targets);
    const s = this.stage.layout.trayScale;
    items.forEach((it, i) => {
      it.groundY = -0.2;
      if (!animate) { it.position.copy(targets[i]); it.scale = s; return; }
      const from = it.position.clone(), fromS = it.scale, to = targets[i].clone();
      this.tween(0.22, 0, (k) => {
        if (this.hoverPoint && this.selected === slot) return; // the cursor owns it now
        const e = ease.outCubic(k);
        it.position.lerpVectors(from, to, e);
        it.scale = THREE.MathUtils.lerp(fromS, s, e);
      });
    });
  }

  // ------------------------------------------------------------------ input

  private slotAt(clientX: number, clientY: number): number | null {
    const l = this.stage.layout;
    let best: number | null = null, bestD = Infinity;
    l.traySlots.forEach((p, i) => {
      if (!this.game.tray[i]) return;
      const c = this.stage.toScreen(p);
      const e = this.stage.toScreen(p.clone().add(new THREE.Vector3(1.35 * (l.trayScale / 0.72), 0, 0)));
      const r = Math.abs(e.x - c.x);
      const d = Math.hypot(clientX - c.x, clientY - c.y);
      if (d < r && d < bestD) { best = i; bestD = d; }
    });
    return best;
  }

  private cellAt(clientX: number, clientY: number): { x: number; y: number } | null {
    const p = this.stage.screenToPlane(clientX, clientY, 0);
    if (!p) return null;
    const c = this.board.worldToCell(p);
    const x = Math.round(c.x), y = Math.round(c.y);
    if (x < 0 || y < 0 || x >= this.game.board.width || y >= this.game.board.height) return null;
    return { x, y };
  }

  pointerDown(e: PointerEvent): void {
    this.events.onGesture();
    this.pointers.add(e.pointerId);
    // A second finger while dragging rotates the held piece.
    if (this.drag && this.drag.pointerId !== e.pointerId) { this.rotate(this.drag.slot); return; }
    if (e.button === 2) { // right click rotates the active/hovered piece
      const s = this.drag?.slot ?? this.selected ?? this.slotAt(e.clientX, e.clientY);
      if (s != null) this.rotate(s);
      return;
    }
    if (this.drag?.sticky) {
      // carrying a clicked piece: this click drops it, swaps it, or puts it back
      const d = this.drag;
      this.updateDragTarget(e.clientX, e.clientY);
      const slot = this.slotAt(e.clientX, e.clientY);
      if (d.snap?.valid) { this.endDrag(true); return; }
      if (d.snap?.near) { this.audio.invalid(); this.squirrel.play('poke'); return; } // over the tray but blocked: keep carrying
      this.endDrag(false);
      if (slot != null && slot !== d.slot) this.press = { slot, x: e.clientX, y: e.clientY, id: e.pointerId, type: e.pointerType };
      return;
    }
    // Squirrel poke works even when the game is over.
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1), this.stage.camera);
    if (!this.inputEnabled || this.game.gameOver) {
      if (this.squirrel.hitTest(ray.ray)) this.pokeSquirrel();
      return;
    }
    const slot = this.slotAt(e.clientX, e.clientY);
    if (slot != null) {
      this.press = { slot, x: e.clientX, y: e.clientY, id: e.pointerId, type: e.pointerType };
      return;
    }
    if (this.squirrel.hitTest(ray.ray)) { this.pokeSquirrel(); return; }
    if (this.selected != null) {
      const cell = this.cellAt(e.clientX, e.clientY);
      if (!cell) this.select(null);
      else if (e.pointerType === 'mouse') this.clickCell(cell.x, cell.y);
      else this.tapCell(cell.x, cell.y);
    }
  }

  pointerMove(e: PointerEvent): void {
    if (this.press && e.pointerId === this.press.id && !this.drag) {
      const d = Math.hypot(e.clientX - this.press.x, e.clientY - this.press.y);
      if (d > (this.press.type === 'touch' ? 9 : 5)) this.beginDrag(this.press.slot, e);
    }
    if (this.drag && e.pointerId === this.drag.pointerId) {
      this.updateDragTarget(e.clientX, e.clientY);
      return;
    }
    if (e.pointerType === 'mouse') this.mouse = { x: e.clientX, y: e.clientY };
    if (!this.drag && !this.press && e.pointerType === 'mouse' && this.selected != null && this.inputEnabled && !this.game.gameOver) {
      this.hoverPlace(e.clientX, e.clientY);
    }
    if (!this.drag && !this.press && e.pointerType === 'mouse' && this.game && !this.game.gameOver) {
      const h = this.slotAt(e.clientX, e.clientY);
      if (h !== this.hoverSlot) {
        const prev = this.hoverSlot;
        this.hoverSlot = h;
        if (prev != null) this.layoutTraySlot(prev, true);
        if (h != null) this.layoutTraySlot(h, true);
        this.stage.canvas.style.cursor = h != null ? 'grab' : this.selected != null && this.preview ? 'pointer' : 'default';
      }
    }
  }

  pointerUp(e: PointerEvent): void {
    this.pointers.delete(e.pointerId);
    if (this.drag && e.pointerId === this.drag.pointerId) { if (!this.drag.sticky) this.endDrag(true); return; }
    if (this.press && e.pointerId === this.press.id) {
      const slot = this.press.slot;
      this.press = null;
      if (this.selected === slot) this.rotate(slot);
      else if (e.pointerType === 'mouse') this.beginDrag(slot, e, true);
      else this.select(slot);
    }
  }

  pointerCancel(e: PointerEvent): void {
    this.pointers.delete(e.pointerId);
    if (this.drag && e.pointerId === this.drag.pointerId && !this.drag.sticky) this.endDrag(false);
    if (this.press && e.pointerId === this.press.id) this.press = null;
  }

  wheel(e: WheelEvent): void {
    const s = this.drag?.slot ?? this.selected;
    if (s != null && Math.abs(e.deltaY) > 4) this.rotate(s);
  }

  /** Cancels drags, presses, selection and previews; returns pieces to the tray. */
  cancelInteraction(): void {
    if (this.drag) this.endDrag(false);
    this.press = null;
    if (this.selected != null) this.select(null);
  }

  private beginDrag(slot: number, e: PointerEvent, sticky = false): void {
    if (this.preview) this.clearPreview();
    if (this.selected != null && this.selected !== slot) { const prev = this.selected; this.selected = null; this.layoutTraySlot(prev, true); }
    this.selected = slot;
    this.drag = { slot, pointerId: e.pointerId, pointerType: e.pointerType, startX: e.clientX, startY: e.clientY, active: true, target: new THREE.Vector3(), snap: null, sticky };
    this.press = null;
    if (!sticky) { try { this.stage.canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ } }
    this.audio.pickup();
    for (const it of this.trayItems[slot]) it.visible = true;
    this.updateDragTarget(e.clientX, e.clientY);
    this.stage.canvas.style.cursor = 'grabbing';
    this.events.onSelection(slot);
  }

  private updateDragTarget(clientX: number, clientY: number): void {
    const d = this.drag!;
    // Project onto the lifted plane so the held piece sits exactly under the
    // cursor; the snap uses the point straight below it.
    const p = this.stage.screenToPlane(clientX, clientY, LIFT);
    if (!p) return;
    // Keep the piece visible above the finger on touch screens.
    if (d.pointerType === 'touch' || d.pointerType === 'pen') p.z -= touchOffset(this.stage.layout.mode);
    d.target.copy(p);
    const piece = this.game.tray[d.slot]!;
    const { cells, cx, cy } = this.pieceOffsets(piece, this.rotations[d.slot]);
    const fc = this.board.worldToCell(p);
    let ax = Math.round(fc.x - cx), ay = Math.round(fc.y - cy);
    const { width, height } = this.game.board;
    if (d.pointerType === 'mouse') {
      // with a mouse the cursor is the aim: anywhere over the tray keeps the whole piece on it
      const inside = (q: { x: number; y: number }) => { const ux = Math.round(q.x), uy = Math.round(q.y); return ux >= 0 && uy >= 0 && ux < width && uy < height; };
      const ground = this.stage.screenToPlane(clientX, clientY, 0);
      if (inside(fc) || (ground && inside(this.board.worldToCell(ground)))) {
        const b = shapeBounds(cells);
        ax = THREE.MathUtils.clamp(ax, 0, width - b.w);
        ay = THREE.MathUtils.clamp(ay, 0, height - b.h);
      }
    }
    const near = cells.some(([x, y]) => x + ax >= -1 && y + ay >= -1 && x + ax <= width && y + ay <= height);
    const valid = near && this.game.canPlace(d.slot, this.rotations[d.slot], ax, ay);
    const prev = d.snap;
    d.snap = { x: ax, y: ay, valid, near };
    if (!prev || prev.x !== ax || prev.y !== ay || prev.valid !== valid || prev.near !== near) this.showSnap(piece, this.rotations[d.slot], d.snap);
    this.squirrel.lookAt(p);
  }

  private showSnap(piece: Piece, rotation: number, snap: { x: number; y: number; valid: boolean; near: boolean } | null): void {
    if (!snap || !snap.near) {
      this.board.clearHighlights();
      this.ghosts.forEach((g) => (g.visible = false));
      return;
    }
    const cells = pieceCells(piece.shape, rotation).map(([x, y]) => [x + snap.x, y + snap.y] as const);
    this.board.setHighlights(cells, snap.valid);
    this.ghosts.forEach((g, i) => {
      const c = cells[i];
      g.visible = snap.valid && !!c;
      if (!c) return;
      g.type = piece.types[i];
      this.board.cellCenter(c[0], c[1], g.position);
      g.rotY = this.cellYaw(c[0], c[1]);
      g.scale = 1;
    });
  }

  private endDrag(commit: boolean): void {
    const d = this.drag!;
    this.drag = null;
    this.selected = null;
    this.stage.canvas.style.cursor = 'default';
    try { this.stage.canvas.releasePointerCapture(d.pointerId); } catch { /* ignore */ }
    this.board.clearHighlights();
    this.ghosts.forEach((g) => (g.visible = false));
    this.squirrel.lookAt(null);
    this.events.onSelection(null);
    if (commit && d.snap?.valid) {
      this.commitPlacement(d.slot, this.rotations[d.slot], d.snap.x, d.snap.y);
    } else {
      if (commit && d.snap?.near) { this.audio.invalid(); this.squirrel.play('poke'); }
      this.layoutTraySlot(d.slot, true);
    }
  }

  // ---- tap-to-select / tap-to-place

  select(slot: number | null): void {
    const prev = this.selected;
    if (this.preview) this.clearPreview();
    this.selected = slot;
    if (prev != null && prev !== slot) this.layoutTraySlot(prev, true);
    if (slot != null) {
      this.layoutTraySlot(slot, true);
      this.audio.pickup();
      this.squirrel.lookAt(this.stage.layout.traySlots[slot]);
    } else {
      this.squirrel.lookAt(null);
    }
    this.events.onSelection(slot);
  }

  get selectedSlot(): number | null { return this.drag?.slot ?? this.selected; }

  private tapCell(x: number, y: number): void {
    const slot = this.selected!;
    const piece = this.game.tray[slot]!;
    const rot = this.rotations[slot];
    const { cells } = this.pieceOffsets(piece, rot);
    // Second tap on the current valid preview confirms.
    if (this.preview && this.preview.valid) {
      const inside = cells.some(([dx, dy]) => dx + this.preview!.x === x && dy + this.preview!.y === y);
      if (inside) { this.confirmPreview(); return; }
    }
    const { ax, ay } = this.centredAnchor(x, y);
    this.setPreview(ax, ay);
  }

  /** Anchor that centres the selected piece on board cell (x, y), pushed inward to stay on the tray. */
  private centredAnchor(x: number, y: number): { ax: number; ay: number } {
    const slot = this.selected!;
    const { cells, cx, cy } = this.pieceOffsets(this.game.tray[slot]!, this.rotations[slot]);
    const b = shapeBounds(cells);
    const { width, height } = this.game.board;
    return {
      ax: THREE.MathUtils.clamp(x - Math.round(cx), 0, width - b.w),
      ay: THREE.MathUtils.clamp(y - Math.round(cy), 0, height - b.h),
    };
  }

  /** Mouse: the selected piece follows the cursor over the tray as a live preview. */
  private hoverPlace(clientX: number, clientY: number): void {
    const cell = this.cellAt(clientX, clientY);
    if (!cell) {
      if (this.preview) { this.clearPreview(); this.stage.canvas.style.cursor = 'default'; }
      return;
    }
    const p = this.stage.screenToPlane(clientX, clientY, LIFT);
    if (p) (this.hoverPoint ??= new THREE.Vector3()).copy(p);
    const { ax, ay } = this.centredAnchor(cell.x, cell.y);
    if (this.preview && this.preview.x === ax && this.preview.y === ay) return;
    this.setPreview(ax, ay, true, !this.hoverPoint);
    this.stage.canvas.style.cursor = 'pointer';
  }

  /** Mouse: one click on the tray places the selected piece (centred on the clicked cell). */
  private clickCell(x: number, y: number): void {
    const { ax, ay } = this.centredAnchor(x, y);
    if (!this.preview || this.preview.x !== ax || this.preview.y !== ay) this.setPreview(ax, ay, true, !this.hoverPoint);
    if (this.preview!.valid) {
      this.confirmPreview();
      this.stage.canvas.style.cursor = 'default';
    } else {
      this.audio.invalid();
      this.squirrel.play('poke');
    }
  }

  private setPreview(ax: number, ay: number, silent = false, float = true): void {
    const slot = this.selected!;
    const piece = this.game.tray[slot]!;
    const rot = this.rotations[slot];
    const valid = this.game.canPlace(slot, rot, ax, ay);
    this.preview = { x: ax, y: ay, valid };
    this.showSnap(piece, rot, { x: ax, y: ay, valid, near: true });
    // float the piece above its preview cells (the mouse hover follow does this per frame instead)
    const cells = pieceCells(piece.shape, rot);
    if (float) this.trayItems[slot].forEach((it, i) => {
      const to = this.board.cellCenter(cells[i][0] + ax, cells[i][1] + ay).setY(LIFT);
      const from = it.position.clone(), fromS = it.scale;
      it.groundY = 0;
      this.tween(0.18, 0, (k) => { const e = ease.outCubic(k); it.position.lerpVectors(from, to, e); it.scale = THREE.MathUtils.lerp(fromS, 1, e); });
    });
    this.squirrel.lookAt(this.board.cellCenter(ax, ay));
    if (!valid && !silent) this.audio.invalid();
  }

  private clearPreview(): void {
    const slot = this.selected;
    this.preview = null;
    this.hoverPoint = null;
    this.board.clearHighlights();
    this.ghosts.forEach((g) => (g.visible = false));
    if (slot != null) this.layoutTraySlot(slot, true);
  }

  private confirmPreview(): void {
    const slot = this.selected!;
    const p = this.preview!;
    this.preview = null;
    this.hoverPoint = null;
    this.selected = null;
    this.board.clearHighlights();
    this.ghosts.forEach((g) => (g.visible = false));
    this.events.onSelection(null);
    this.commitPlacement(slot, this.rotations[slot], p.x, p.y);
  }

  // ---- keyboard

  keySelect(slot: number): void {
    if (!this.inputEnabled || this.game.gameOver || !this.game.tray[slot]) return;
    if (this.selected === slot) this.rotate(slot);
    else {
      this.select(slot);
      this.setPreview(Math.floor(this.game.board.width / 2) - 1, Math.floor(this.game.board.height / 2) - 1);
    }
  }

  keyMove(dx: number, dy: number): void {
    if (this.selected == null) {
      const first = this.game.tray.findIndex((p) => p);
      if (first < 0) return;
      this.keySelect(first);
      return;
    }
    const piece = this.game.tray[this.selected]!;
    const b = shapeBounds(pieceCells(piece.shape, this.rotations[this.selected]));
    const cur = this.preview ?? { x: 2, y: 2 };
    this.setPreview(
      THREE.MathUtils.clamp(cur.x + dx, 0, this.game.board.width - b.w),
      THREE.MathUtils.clamp(cur.y + dy, 0, this.game.board.height - b.h),
    );
  }

  keyConfirm(): void {
    if (this.preview?.valid) this.confirmPreview();
    else if (this.preview) this.audio.invalid();
  }

  keyRotate(): void {
    const s = this.drag?.slot ?? this.selected ?? this.game.tray.findIndex((p) => p);
    if (s != null && s >= 0) this.rotate(s);
  }

  rotate(slot: number): void {
    if (!this.game.tray[slot] || this.game.gameOver) return;
    this.rotations[slot] = (this.rotations[slot] + 1) % 4;
    this.audio.rotate();
    if (this.drag && this.drag.slot === slot) {
      this.drag.snap = null;
      const sp = this.stage.toScreen(this.drag.target.clone().setY(LIFT).add(new THREE.Vector3(0, 0, this.drag.pointerType === 'touch' || this.drag.pointerType === 'pen' ? touchOffset(this.stage.layout.mode) : 0)));
      this.updateDragTarget(sp.x, sp.y);
    } else if (this.preview && this.selected === slot && this.mouse && this.cellAt(this.mouse.x, this.mouse.y)) {
      const c = this.cellAt(this.mouse.x, this.mouse.y)!;
      const { ax, ay } = this.centredAnchor(c.x, c.y);
      this.setPreview(ax, ay, true, !this.hoverPoint);
    } else if (this.preview && this.selected === slot) {
      const piece = this.game.tray[slot]!;
      const b = shapeBounds(pieceCells(piece.shape, this.rotations[slot]));
      this.setPreview(Math.min(this.preview.x, this.game.board.width - b.w), Math.min(this.preview.y, this.game.board.height - b.h));
    } else {
      // spin animation in the tray
      const items = this.trayItems[slot];
      const targets: THREE.Vector3[] = [];
      this.trayTargets(slot, targets);
      const base = this.stage.layout.traySlots[slot];
      items.forEach((it, i) => {
        const from = it.position.clone(), to = targets[i].clone();
        this.tween(0.2, 0, (k) => {
          const e = ease.outBack(k);
          // rotate around the slot centre for a "turning" feel
          const a = (1 - ease.outCubic(k)) * -Math.PI / 2;
          const fx = from.x - base.x, fz = from.z - base.z;
          const rx = fx * Math.cos(a) - fz * Math.sin(a), rz = fx * Math.sin(a) + fz * Math.cos(a);
          it.position.set(
            THREE.MathUtils.lerp(base.x + rx, to.x, e),
            to.y + Math.sin(k * Math.PI) * 0.25,
            THREE.MathUtils.lerp(base.z + rz, to.z, e),
          );
        });
      });
    }
  }

  private pokeSquirrel(): void {
    this.squirrel.play(this.squirrel.isSleeping ? 'stretch' : 'poke');
    if (!this.squirrel.isSleeping) this.audio.chirp(Math.random() < 0.3);
  }

  // ------------------------------------------------------------------ placement

  private commitPlacement(slot: number, rotation: number, x: number, y: number): void {
    const piece = this.game.tray[slot]!;
    let items = this.trayItems[slot];
    if (items.length !== piece.types.length) {
      // Defensive: rebuild visuals if they are out of sync with the piece.
      for (const it of items) this.food.remove(it);
      items = piece.types.map((t) => this.food.create(t, this.stage.layout.traySlots[slot]));
    }
    for (const it of items) { it.visible = true; it.stretch = 1; }
    this.trayItems[slot] = [];
    const cells = pieceCells(piece.shape, rotation).map(([dx, dy]) => [dx + x, dy + y] as const);
    const W = this.game.board.width;
    // Visual: snap items into their cells.
    items.forEach((it, i) => {
      const [cx, cy] = cells[i];
      this.cellItems[cy * W + cx] = it;
      const from = it.position.clone(), fromS = it.scale, fromYaw = it.rotY, fromTX = it.tiltX, fromTZ = it.tiltZ;
      const to = this.board.cellCenter(cx, cy);
      const toYaw = this.cellYaw(cx, cy);
      it.groundY = 0;
      const last = i === items.length - 1;
      const g = this.gen;
      // drop: a quick anticipation stretch while falling, then impact
      this.tween(0.16, i * 0.03, (k) => {
        const e = ease.inQuad(k);
        it.position.lerpVectors(from, to, ease.outCubic(k));
        it.position.y = THREE.MathUtils.lerp(from.y, 0, e);
        it.scale = THREE.MathUtils.lerp(fromS, 1, k);
        it.rotY = THREE.MathUtils.lerp(fromYaw, toYaw, k);
        it.tiltX = THREE.MathUtils.lerp(fromTX, 0, k);
        it.tiltZ = THREE.MathUtils.lerp(fromTZ, 0, k);
        it.stretch = 1 + 0.12 * e;
      }, () => {
        if (g !== this.gen) return;
        this.landImpact(it, to, cells.length);
        if (last) this.onPieceLanded(cells, collectedCells, g);
      });
    });
    this.audio.place(cells.length);

    // Authoritative state update.
    const result = this.game.place(slot, rotation, x, y);
    const collectedCells = new Set<number>();
    for (const grp of result.collected) for (const [cx, cy] of grp.cells) collectedCells.add(cy * W + cx);
    this.rotations[slot] = 0;
    this.applyResult(result);
    this.reactToBoard(result);
    this.events.onMove(result);
    this.emitTrayScreen();
  }

  /** Per-item landing: squash-and-bounce, dust puff and an impact ring on the tile. */
  private landImpact(it: FoodItem, at: THREE.Vector3, pieceSize: number): void {
    const rm = this.reducedMotion;
    const amp = rm ? 0.5 : 1;
    this.effects.puff(at, '#fff6e6', rm ? 4 : 9, 1 + pieceSize * 0.08);
    this.effects.ring(at, '#fff4da', 0.62, 0.4, 0.55);
    // items about to be collected only get a quick squash before their pop
    const flying = this.transient.has(it);
    this.tween(flying ? 0.14 : 0.42, 0, (k) => {
      // damped spring: instant squash on contact, a small rebound, settle
      it.stretch = flying ? 1 - 0.25 * amp * Math.sin(k * Math.PI) : 1 - 0.3 * amp * Math.exp(-6 * k) * Math.cos(k * 15);
      if (!rm && !flying && !this.transient.has(it)) {
        const hop = k > 0.12 && k < 0.62 ? Math.sin(((k - 0.12) / 0.5) * Math.PI) : 0;
        it.position.y = 0.09 * hop;
      }
    }, () => { it.stretch = 1; if (!this.transient.has(it)) it.position.y = 0; });
  }

  /**
   * The thump makes the tray tremble: it dips on the side the piece hit, rocks back and forth a couple of
   * times and buzzes briefly. Bigger pieces hit harder; reduced motion keeps it to a faint nudge.
   */
  private kickTray(cells: readonly (readonly [number, number])[]): void {
    const c = new THREE.Vector3();
    cells.forEach(([x, y]) => c.add(this.board.cellCenter(x, y)));
    c.divideScalar(Math.max(1, cells.length));
    const h = this.board.halfExtent || 1;
    const s = (this.reducedMotion ? 0.3 : 1) * (0.7 + cells.length * 0.1);
    const st = this.trayShake;
    // rotation.x > 0 lowers the +z side; rotation.z > 0 raises the +x side
    st.vx += (c.z / h) * 0.3 * s;
    st.vz -= (c.x / h) * 0.3 * s;
    st.vy -= 0.4 * s;
    st.buzz = Math.min(1, st.buzz + (this.reducedMotion ? 0 : 0.6 + cells.length * 0.1));
  }

  private updateTrayShake(dt: number): void {
    const st = this.trayShake;
    const K = 260, C = 9, KY = 420, CY = 15;
    st.vx += (-K * st.x - C * st.vx) * dt; st.x += st.vx * dt;
    st.vz += (-K * st.z - C * st.vz) * dt; st.z += st.vz * dt;
    st.vy += (-KY * st.y - CY * st.vy) * dt; st.y += st.vy * dt;
    st.buzz = Math.max(0, st.buzz - dt * 4.5);
    const g = this.board.group;
    const active = st.buzz > 0 || Math.abs(st.x) + Math.abs(st.z) + Math.abs(st.y) > 2e-5
      || Math.abs(st.vx) + Math.abs(st.vz) + Math.abs(st.vy) > 2e-4;
    if (!active) {
      if (this.food.boardTransform) {
        Object.assign(st, { x: 0, z: 0, y: 0, vx: 0, vz: 0, vy: 0 });
        g.position.set(0, 0, 0); g.rotation.set(0, 0, 0); g.updateMatrix();
        this.food.boardTransform = null;
      }
      return;
    }
    const b = st.buzz * st.buzz, t = this.time;
    g.rotation.set(st.x + b * 0.004 * Math.sin(t * 83), 0, st.z + b * 0.004 * Math.sin(t * 71 + 1.3));
    g.position.set(b * 0.012 * Math.sin(t * 67), st.y + b * 0.008 * Math.sin(t * 97 + 0.7), b * 0.012 * Math.sin(t * 59 + 2.1));
    g.updateMatrix();
    this.onBoard.clear();
    for (const it of this.cellItems) if (it) this.onBoard.add(it);
    this.food.boardItems = this.onBoard;
    this.food.boardTransform = g.matrix;
  }

  /**
   * After the whole piece lands: nearby food gets jostled by the thump, and same-food neighbours that the
   * piece now touches do a happy hop with a little glint, so connections read at a glance.
   */
  private onPieceLanded(cells: (readonly [number, number])[], collected: Set<number>, g: number): void {
    const W = this.game.board.width, H = this.game.board.height;
    this.kickTray(cells);
    const placed = new Set(cells.map(([x, y]) => y * W + x));
    const placedType = new Map<number, number>();
    for (const idx of placed) { const t = this.game.board.get(idx % W, Math.floor(idx / W)); if (t >= 0) placedType.set(idx, t); }
    const linked = new Set<number>();
    const near = new Map<number, number>(); // idx -> distance
    for (const [px, py] of cells) {
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const x = px + dx, y = py + dy;
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        const idx = y * W + x;
        if (placed.has(idx) || collected.has(idx)) continue;
        const d = Math.hypot(dx, dy);
        if (d > 2.3) continue;
        near.set(idx, Math.min(near.get(idx) ?? 9, d));
        if (Math.abs(dx) + Math.abs(dy) === 1 && this.game.board.get(x, y) === placedType.get(py * W + px)) linked.add(idx);
      }
    }
    // the placed piece itself may complete links; tiles that will be collected get their own show
    if (collected.size === 0 && linked.size > 0) {
      this.audio.connect(linked.size);
    }
    if (this.reducedMotion) return;
    for (const [idx, d] of near) {
      const it = this.cellItems[idx];
      if (!it || this.transient.has(it)) continue;
      const happy = linked.has(idx) && collected.size === 0;
      const h = happy ? 0.16 : 0.05 / d;
      const delay = happy ? 0.04 : d * 0.035;
      const at = this.board.cellCenter(idx % W, Math.floor(idx / W));
      if (happy) this.tween(0.01, delay, () => {}, () => { if (g === this.gen) this.effects.burst(at, FOOD_COLORS[it.type], 5, 0.5); });
      const tilt = happy ? 0 : (Math.random() - 0.5) * 0.12;
      this.tween(happy ? 0.34 : 0.24, delay, (k) => {
        if (g !== this.gen || this.cellItems[idx] !== it || this.transient.has(it)) return;
        const s = Math.sin(k * Math.PI);
        it.position.y = h * s;
        it.stretch = 1 + (happy ? 0.12 : 0.05) * s - (k > 0.85 ? 0.1 * Math.sin(((k - 0.85) / 0.15) * Math.PI) : 0);
        it.tiltZ = tilt * s;
      }, () => {
        if (this.cellItems[idx] !== it || this.transient.has(it)) return;
        it.position.y = 0; it.stretch = 1; it.tiltZ = 0;
      });
    }
  }

  private applyResult(r: MoveResult): void {
    const W = this.game.board.width;
    const l = this.stage.layout;
    const basketTarget = l.basket.clone().setY(0.55);
    let carried = false;
    const totalItems = r.collected.reduce((a, g) => a + g.cells.length, 0);
    const big = totalItems >= 7 || r.collected.length > 1 || r.streak >= 3;
    const baseDelay = 0.2;

    r.collected.forEach((g, gi) => {
      const centroid = new THREE.Vector3();
      g.cells.forEach(([x, y]) => centroid.add(this.board.cellCenter(x, y)));
      centroid.divideScalar(g.cells.length);
      const gDelay = baseDelay + gi * 0.12;
      this.tween(0.01, gDelay, () => {}, () => {
        this.effects.burst(centroid, FOOD_COLORS[g.type], 10 + g.cells.length * 2, 0.9);
      });
      // order items so the flight ripples from the newly placed piece outward
      const cells = [...g.cells].sort((a, b) => this.dist2(a, r.placed) - this.dist2(b, r.placed));
      cells.forEach(([x, y], i) => {
        const idx = y * W + x;
        const it = this.cellItems[idx];
        this.cellItems[idx] = null;
        if (!it) return;
        const delay = gDelay + i * (this.reducedMotion ? 0.015 : 0.04);
        const toSquirrel = !carried && !this.carryActive && !this.squirrel.isBusy && !this.squirrel.isSleeping && i === cells.length - 1;
        if (toSquirrel) { carried = true; this.carryActive = true; }
        this.flyCollected(it, delay, toSquirrel ? null : basketTarget);
      });
      this.events.onPopup(`+${Math.round(g.score * r.score.multiGroup * r.score.streak)}`, centroid.clone().setY(0.8), g.cells.length >= 7 ? 'big' : 'score', gDelay);
      if (g.cells.length >= 8) this.events.onPopup('Huge haul!', centroid.clone().setY(1.6), 'label', gDelay + 0.1);
      else if (g.cells.length >= 6) this.events.onPopup('Big haul!', centroid.clone().setY(1.6), 'label', gDelay + 0.1);
    });

    if (r.collected.length) {
      const c = this.board.cellCenter(r.placed[0][0], r.placed[0][1]).setY(2.2);
      if (r.collected.length > 1) this.events.onPopup(r.collected.length === 2 ? 'Double!' : r.collected.length === 3 ? 'Triple!' : 'Feast!', c, 'label', 0.35);
      if (r.streak >= 2) this.events.onPopup(`Streak ×${r.score.streak}`, c.clone().setY(2.9), 'small', 0.45);
      this.audio.collect(totalItems, r.collected.length, r.streak);
      if (big) this.audio.bigCombo();
      // squirrel reaction
      if (big) { this.squirrel.play('celebrate'); this.audio.chirp(true); }
      else if (!carried) this.squirrel.play('happy');
    }

    // leaves swept by the collection
    r.leavesSwept.forEach(([x, y], i) => this.sweepLeaf(x, y, baseDelay + 0.1 + i * 0.06));
    if (r.leavesSwept.length) {
      this.audio.leafSweep();
      const c = this.board.cellCenter(r.leavesSwept[0][0], r.leavesSwept[0][1]).setY(1.2);
      this.events.onPopup(`+${r.score.leaves} leaves swept`, c, 'small', 0.5);
    }

    if (r.dealt) {
      const dealDelay = r.collected.length ? 0.55 : 0.25;
      for (let s = 0; s < 3; s++) this.buildTraySlot(s, dealDelay + s * 0.07);
      this.tween(0.01, dealDelay, () => {}, () => { this.audio.deal(); this.emitTrayScreen(); });
      r.leavesBlown.forEach(([x, y]) => this.blowMarker(x, y, dealDelay));
      r.leavesFell.forEach(([x, y], i) => this.addLeaf(x, y, true, dealDelay + 0.1 + i * 0.18));
      if (r.leavesFell.length) {
        this.tween(0.01, dealDelay + 0.1, () => {}, () => { this.audio.leafFall(); this.squirrel.lookAt(this.board.cellCenter(r.leavesFell[0][0], r.leavesFell[0][1]).setY(3)); });
        this.tween(0.01, dealDelay + 1.6, () => {}, () => this.squirrel.lookAt(null));
      }
      this.tween(0.01, dealDelay + 0.05, () => {}, () => this.board.setLeafMarkers(this.game.pendingLeaves));
    }
  }

  private dist2(a: Cell, placed: Cell[]): number {
    return Math.min(...placed.map(([x, y]) => (x - a[0]) ** 2 + (y - a[1]) ** 2));
  }

  /** Pop + arc flight to the basket (or into the squirrel's paws). */
  private flyCollected(it: FoodItem, delay: number, basketTarget: THREE.Vector3 | null): void {
    const start = it.position.clone();
    const gen = this.gen;
    this.transient.add(it);
    const finish = () => {
      this.transient.delete(it);
      this.food.remove(it);
      if (gen === this.gen) this.addToBasket(it.type);
    };
    it.shadow = true;
    // anticipation pop
    this.tween(0.14, delay, (k) => {
      it.position.y = start.y + Math.sin(k * Math.PI * 0.5) * 0.45;
      it.scale = 1 + Math.sin(k * Math.PI) * 0.2;
      it.rotY += 0.15;
    }, () => {
      const from = it.position.clone();
      if (basketTarget) {
        const to = basketTarget.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.4, 0, (Math.random() - 0.5) * 0.3));
        const h = 1.6 + from.distanceTo(to) * 0.18;
        const dur = this.reducedMotion ? 0.3 : 0.48 + from.distanceTo(to) * 0.025;
        this.tween(dur, 0, (k) => {
          it.position.lerpVectors(from, to, ease.inOutSine(k));
          it.position.y += Math.sin(k * Math.PI) * h;
          it.scale = THREE.MathUtils.lerp(1, 0.62, k);
          it.groundY = THREE.MathUtils.lerp(0, -0.36, k);
          it.rotY += 0.12;
        }, finish);
      } else {
        // the squirrel catches this one and carries it to the basket
        const sq = this.squirrel;
        const paw = sq.pawWorld();
        const dur = this.reducedMotion ? 0.3 : 0.5;
        sq.faceTowards(from);
        this.tween(dur, 0, (k) => {
          sq.pawWorld(paw);
          it.position.lerpVectors(from, paw, ease.inOutSine(k));
          it.position.y += Math.sin(k * Math.PI) * 1.4;
          it.scale = THREE.MathUtils.lerp(1, 0.7, k);
          it.groundY = -0.36;
        }, () => {
          it.shadow = false;
          sq.carry({ update: (p) => { it.position.copy(p); } });
          sq.play('happy');
          this.audio.chirp();
          const b = this.stage.layout.basket.clone().setY(-0.36);
          const dir = sq.root.position.clone().sub(b).setY(0).normalize();
          const stand = b.clone().addScaledVector(dir, 0.95);
          sq.hopTo(stand, () => {
            if (gen !== this.gen) return;
            sq.faceTowards(b);
            sq.play('eat');
            this.tween(0.35, 0.15, (k) => {
              const p = sq.pawWorld();
              sq.carry(null);
              it.position.lerpVectors(p, b.clone().setY(0.55), k);
              it.position.y += Math.sin(k * Math.PI) * 0.4;
            }, () => {
              sq.carry(null);
              finish();
              this.carryActive = false;
              this.tween(0.01, 0.5, () => {}, () => sq.goHome());
            });
          });
        });
      }
    });
  }

  private addToBasket(type: number): void {
    this.audio.basket();
    this.basketBounce = 1;
    const it = this.food.create(type);
    it.shadow = false;
    it.scale = 0.42;
    this.basketItems.push(it);
    if (this.basketItems.length > 14) this.food.remove(this.basketItems.shift()!);
    this.layoutBasketItems();
  }

  /** Clears the basket pile (new game). */
  clearBasket(): void {
    for (const it of this.basketItems) this.food.remove(it);
    this.basketItems = [];
  }

  private layoutBasketItems(): void {
    const b = this.stage.layout?.basket;
    if (!b) return;
    this.basketItems.forEach((it, i) => {
      const ring = i < 6 ? 0 : i < 12 ? 1 : 2;
      const k = ring === 0 ? i : ring === 1 ? i - 6 : i - 12;
      const n = ring === 0 ? 6 : ring === 1 ? 6 : 3;
      const a = (k / n) * Math.PI * 2 + ring * 0.5;
      const r = ring === 2 ? 0.12 : 0.36 - ring * 0.14;
      it.position.set(b.x + Math.cos(a) * r, 0.18 + ring * 0.13, b.z + Math.sin(a) * r * 0.8);
      it.rotY = a * 2;
      it.groundY = 0;
    });
  }

  // ------------------------------------------------------------------ leaves

  private addLeaf(x: number, y: number, animate: boolean, delay = 0): void {
    const idx = y * this.game.board.width + x;
    const old = this.leafMeshes.get(idx);
    if (old) this.leafRoot.remove(old);
    const m = new THREE.Object3D();
    m.userData.color = (x * 7 + y * 3) % this.leafColors.length;
    const final = this.board.cellCenter(x, y).setY(0.03);
    const yaw = Math.sin(x * 4.1 + y * 2.3) * Math.PI;
    m.position.copy(final);
    m.rotation.set(0, yaw, 0);
    this.leafRoot.add(m);
    this.leafMeshes.set(idx, m);
    if (!animate) return;
    m.visible = false;
    const sx = (Math.random() - 0.5) * 3, sz = (Math.random() - 0.5) * 2;
    const dur = this.reducedMotion ? 0.4 : 1.25;
    this.tween(dur, delay, (k) => {
      m.visible = true;
      const e = ease.outCubic(k);
      m.position.set(final.x + sx * (1 - e) + Math.sin(k * 9) * 0.4 * (1 - k), final.y + (1 - e) * 6, final.z + sz * (1 - e));
      m.rotation.set(Math.sin(k * 11) * 0.8 * (1 - k), yaw + (1 - k) * 4, Math.cos(k * 9) * 0.7 * (1 - k));
    }, () => {
      m.position.copy(final); m.rotation.set(0, yaw, 0);
      this.tween(0.25, 0, (k) => { m.scale.set(1 + Math.sin(k * Math.PI) * 0.12, 1, 1 + Math.sin(k * Math.PI) * 0.12); });
    });
  }

  private sweepLeaf(x: number, y: number, delay: number): void {
    const idx = y * this.game.board.width + x;
    const m = this.leafMeshes.get(idx);
    if (!m) return;
    this.leafMeshes.delete(idx);
    const from = m.position.clone();
    const dir = new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5).normalize().multiplyScalar(6);
    this.tween(0.9, delay, (k) => {
      m.position.set(from.x + dir.x * ease.inQuad(k), from.y + Math.sin(k * Math.PI) * 2.5 + k * 2, from.z + dir.z * ease.inQuad(k));
      m.rotation.x += 0.2; m.rotation.z += 0.15;
      m.scale.setScalar(1 - k * 0.6);
    }, () => this.leafRoot.remove(m));
  }

  private blowMarker(x: number, y: number, delay: number): void {
    // a little leaf that was announced but blocked: drifts away
    const m = new THREE.Object3D();
    m.userData.color = 1;
    m.scale.setScalar(0.75);
    const from = this.board.cellCenter(x, y).setY(1.1);
    m.position.copy(from);
    this.leafRoot.add(m);
    this.tween(1.1, delay, (k) => {
      m.position.set(from.x + k * 7, from.y + k * 3 + Math.sin(k * 10) * 0.3, from.z - k * 3);
      m.rotation.set(k * 6, k * 4, k * 5);
    }, () => this.leafRoot.remove(m));
  }

  // ------------------------------------------------------------------ helpers

  /**
   * Motion for a carried item: follows (x, z) with slight per-item lag (so multi-cell pieces trail like a
   * little chain), leans into its velocity on an underdamped spring (it wobbles when you stop), trembles
   * more the faster it moves, and squashes on sharp acceleration.
   */
  private carryMotion(it: FoodItem, i: number, tx: number, tz: number, dt: number): void {
    const M = THREE.MathUtils;
    let st = this.carry.get(it);
    if (!st) {
      st = { px: it.position.x, pz: it.position.z, vx: 0, vz: 0, ax: 0, az: 0, wx: it.tiltX, wz: it.tiltZ, jit: 0, seed: Math.random() * 10 };
      this.carry.set(it, st);
    }
    const h = Math.max(dt, 1 / 240);
    // follow with a little trailing per item
    it.position.x = M.damp(it.position.x, tx, 22 - Math.min(i, 3) * 3, dt);
    it.position.z = M.damp(it.position.z, tz, 22 - Math.min(i, 3) * 3, dt);
    // smoothed velocity / acceleration (world units per second)
    const vx = (it.position.x - st.px) / h, vz = (it.position.z - st.pz) / h;
    st.px = it.position.x; st.pz = it.position.z;
    const nvx = M.damp(st.vx, vx, 18, dt), nvz = M.damp(st.vz, vz, 18, dt);
    st.ax = M.damp(st.ax, (nvx - st.vx) / h, 12, dt);
    st.az = M.damp(st.az, (nvz - st.vz) / h, 12, dt);
    st.vx = nvx; st.vz = nvz;
    const speed = Math.hypot(st.vx, st.vz);
    const accel = Math.hypot(st.ax, st.az);
    const rm = this.reducedMotion;
    // lean: target tilt from velocity (+ a kick from acceleration), on a springy joint
    const wantX = M.clamp(st.vz * 0.035 + st.az * 0.002, -0.42, 0.42);
    const wantZ = M.clamp(-st.vx * 0.035 - st.ax * 0.002, -0.42, 0.42);
    if (rm) {
      it.tiltX = M.damp(it.tiltX, wantX * 0.6, 10, dt);
      it.tiltZ = M.damp(it.tiltZ, wantZ * 0.6, 10, dt);
    } else {
      const K = 170, C = 9; // underdamped: overshoots and wobbles back when you stop
      st.wx += (-K * (it.tiltX - wantX) - C * st.wx) * h;
      st.wz += (-K * (it.tiltZ - wantZ) - C * st.wz) * h;
      it.tiltX = M.clamp(it.tiltX + st.wx * h, -0.6, 0.6);
      it.tiltZ = M.clamp(it.tiltZ + st.wz * h, -0.6, 0.6);
    }
    // tremble: faint when hovering still, stronger as it speeds up
    const amp = rm ? 0 : 0.012 + Math.min(speed, 14) * 0.009;
    const t = this.time;
    const jit = amp * (Math.sin(t * 47 + st.seed) * 0.6 + Math.sin(t * 71 + st.seed * 2.3) * 0.4);
    it.rotY += jit - st.jit;
    st.jit = jit;
    const bob = Math.sin(t * 4 + i) * 0.04;
    const shakeY = rm ? 0 : amp * 0.35 * Math.sin(t * 59 + st.seed * 1.7);
    it.position.y = M.damp(it.position.y, LIFT + bob + shakeY, 16, dt);
    // squash on sharp starts/stops, slight stretch while moving fast
    const squash = rm ? 0 : M.clamp(accel * 0.0012, 0, 0.14);
    const stretchUp = rm ? 0 : M.clamp(speed * 0.006, 0, 0.06);
    it.stretch = M.damp(it.stretch, 1 - squash + stretchUp, 14, dt);
    it.scale = M.damp(it.scale, 1.05, 16, dt);
    it.groundY = 0;
  }

  /** Forget carry state for items no longer carried (so the next pickup starts from rest). */
  private pruneCarry(active: FoodItem[] | null): void {
    if (!this.carry.size) return;
    for (const [it, st] of this.carry) {
      if (active && active.includes(it)) continue;
      it.rotY -= st.jit; // remove the tremble offset
      this.carry.delete(it);
    }
  }

  // ------------------------------------------------------------------ squirrel personality

  /**
   * Near-miss reactions: "so close!" when a placement makes a group of three, a nervous glance when the
   * tray first gets crowded, a sigh of relief when a collection clears a crowded tray. Also keeps the
   * squirrel's persistent worry level in step with how full the tray is.
   */
  private reactToBoard(r: MoveResult): void {
    if (!this.allowIdleScripts && !this.reactionsInTests) return;
    const b = this.game.board;
    let filled = 0;
    for (let y = 0; y < b.height; y++) for (let x = 0; x < b.width; x++) if (b.get(x, y) !== EMPTY) filled++;
    const fill = filled / (b.width * b.height);
    this.squirrel.worry = THREE.MathUtils.smoothstep(fill, 0.5, 0.8);
    const crowded = fill >= 0.66;
    const sq = this.squirrel;
    const free = !sq.scripted && !sq.isSleeping;
    if (r.collected.length) {
      const freed = r.collected.reduce((a, g) => a + g.cells.length, 0);
      const big = freed >= 7 || r.collected.length > 1 || r.streak >= 3;
      if (free && this.wasCrowded && freed >= 5 && !big) sq.after(1.0, () => { if (!sq.isSleeping) sq.play('relief'); });
    } else if (free) {
      if (crowded && !this.wasCrowded && this.time - this.lastNervous > 15) {
        this.lastNervous = this.time;
        sq.after(0.45, () => sq.play('nervous'));
      } else if (this.time - this.lastAlmost > 8 && Math.random() < 0.5) {
        for (const [x, y] of r.placed) {
          const t = b.get(x, y);
          if (t < 0 || t > 4) continue;
          const comp = componentAt(b, x, y);
          if (comp.length === 3) {
            this.lastAlmost = this.time;
            const c = new THREE.Vector3();
            comp.forEach(([cx, cy]) => c.add(this.board.cellCenter(cx, cy)));
            c.divideScalar(3);
            sq.after(0.35, () => { sq.play('almost'); sq.lookAt(c); });
            sq.after(1.6, () => sq.lookAt(null));
            break;
          }
        }
      }
    }
    this.wasCrowded = crowded;
  }
  /** Lets e2e tests exercise near-miss reactions without enabling idle scenes. */
  reactionsInTests = false;

  private maybeIdleScript(): void {
    if (!this.allowIdleScripts || this.time < this.nextScriptAt) return;
    const sq = this.squirrel;
    if (!this.inputEnabled || this.game.gameOver || this.drag || this.selected != null || sq.isBusy || sq.isSleeping || this.tweens.length > 6) {
      this.nextScriptAt = this.time + 3;
      return;
    }
    this.nextScriptAt = this.time + 24 + Math.random() * 18;
    this.runIdleScript(Math.random() < 0.5 ? 'bury' : 'leaf');
  }

  /** Starts an idle scene now (also a test hook). Returns false when there is no visible spot for it. */
  runIdleScript(kind: 'bury' | 'leaf'): boolean {
    const spot = this.pickScriptSpot();
    if (!spot) return false;
    if (kind === 'bury') this.buryAcorn(spot); else this.chaseLeaf(spot);
    return true;
  }

  abortScript(): void {
    const c = this.scriptCleanup;
    this.scriptCleanup = null;
    if (!c) return;
    c();
    this.squirrel.cancelScript();
    this.squirrel.lookAt(null);
    this.squirrel.goHome();
  }

  /** A patch of ground beside the squirrel's home, away from the basket and inside the view. */
  private pickScriptSpot(): THREE.Vector3 | null {
    const l = this.stage.layout;
    const home = l.squirrelHome.clone().setY(-0.36);
    const away = home.clone().setY(0).normalize();
    const side = new THREE.Vector3(-away.z, 0, away.x);
    const basket = l.basket.clone().setY(-0.36);
    const cands: THREE.Vector3[] = [];
    for (const d of [1.4, 1.1, 0.85]) for (const sgn of [1, -1]) cands.push(home.clone().addScaledVector(side, sgn * d).addScaledVector(away, 0.25));
    cands.sort((a, b) => b.distanceTo(basket) - a.distanceTo(basket));
    const W = innerWidth, H = innerHeight;
    for (const c of cands) {
      const sp = this.stage.toScreen(c.clone().setY(0.8));
      const sp2 = this.stage.toScreen(c);
      const inView = sp.x > 40 && sp.x < W - 40 && sp.y > 130 && sp2.y < H - 30;
      const clear = Math.abs(c.x) > this.board.halfExtent + 0.6 || Math.abs(c.z) > this.board.halfExtent + 0.6;
      if (inView && clear) return c;
    }
    return null;
  }

  /** The squirrel fetches an acorn, hops aside, digs a hole, buries it and pats the ground down. */
  private buryAcorn(spot: THREE.Vector3): void {
    const sq = this.squirrel, g = this.gen;
    sq.scripted = true;
    const acorn = this.food.create(0, sq.pawWorld());
    acorn.scale = 0.5; acorn.shadow = false;
    this.transient.add(acorn);
    let alive = true;
    const cleanup = () => {
      if (!alive) return;
      alive = false;
      this.transient.delete(acorn);
      this.food.remove(acorn);
      sq.carry(null);
    };
    this.scriptCleanup = cleanup;
    sq.carry({ update: (p) => acorn.position.copy(p) });
    sq.play('happy');
    sq.after(0.5, () => sq.hopTo(spot, () => {
      if (g !== this.gen || !alive) return;
      sq.carry(null);
      const front = new THREE.Vector3(0, 0, 0.55).applyMatrix4(sq.root.matrixWorld).setY(-0.3);
      const from = acorn.position.clone();
      this.tween(0.22, 0, (k) => { acorn.position.lerpVectors(from, front, k); acorn.position.y += Math.sin(k * Math.PI) * 0.2; });
      sq.play('dig');
      this.audio.chirp(false);
      this.tween(1.5, 0.35, (k) => {
        if (!alive) return;
        acorn.position.y = front.y - k * 0.3;
        acorn.scale = 0.5 * (1 - k * 0.85);
        acorn.rotY += 0.02;
      });
      sq.after(2.0, () => {
        if (!alive) return;
        cleanup();
        this.scriptCleanup = null;
        sq.play('pat');
        sq.after(1.0, () => { sq.goHome(() => { sq.scripted = false; }); });
      });
    }));
  }

  /** A leaf drifts down nearby; the squirrel watches it, pounces, shows off its catch and lets it go. */
  private chaseLeaf(spot: THREE.Vector3): void {
    const sq = this.squirrel, g = this.gen;
    sq.scripted = true;
    const leaf = new THREE.Object3D();
    leaf.userData.color = Math.floor(Math.random() * this.leafColors.length);
    this.leafRoot.add(leaf);
    let alive = true;
    const cleanup = () => { if (!alive) return; alive = false; this.leafRoot.remove(leaf); sq.carry(null); };
    this.scriptCleanup = cleanup;
    const land = spot.clone().setY(-0.36);
    const catchAt = land.clone().setY(0.55);
    const side = new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5).normalize();
    const start = catchAt.clone().addScaledVector(side, 1.4).setY(5.2);
    const dur = this.reducedMotion ? 1.6 : 3.0;
    const leap = this.reducedMotion ? 0.4 : 0.74; // crouch + leap
    sq.play('lookAround');
    this.tween(dur, 0, (k) => {
      if (!alive) return;
      const e = 1 - (1 - k) * (1 - k) * 0.4 - (1 - k) * 0.6; // slow-ish then steady
      leaf.position.lerpVectors(start, catchAt, Math.min(1, e));
      leaf.position.addScaledVector(side, Math.sin(k * 7.5) * 0.55 * (1 - k));
      leaf.rotation.set(Math.sin(k * 9) * 0.9, k * 5, Math.cos(k * 7) * 0.8);
      sq.lookAt(leaf.position);
    });
    sq.after(Math.max(0.2, dur - leap), () => {
      if (g !== this.gen || !alive) return;
      sq.pounceTo(land, () => {
        if (!alive) return;
        sq.carry({ update: (p) => { leaf.position.copy(p).add(new THREE.Vector3(0, 0.06, 0)); leaf.rotation.set(0.3, sq.root.rotation.y, 0.2); } });
        this.effects.puff(land, '#fff6e6', 6, 0.9);
        this.audio.chirp(true);
        sq.lookAt(null);
        sq.play('happy');
        sq.after(1.3, () => {
          if (!alive) return;
          sq.carry(null);
          const from = leaf.position.clone();
          const wind = new THREE.Vector3(1.6, 0, -1.2);
          this.tween(1.4, 0, (k) => {
            leaf.position.copy(from).addScaledVector(wind, k * 3).setY(from.y + k * 2.5 + Math.sin(k * 9) * 0.25);
            leaf.rotation.set(k * 6, k * 4, k * 5);
          }, () => { cleanup(); if (this.scriptCleanup === cleanup) this.scriptCleanup = null; });
          sq.goHome(() => { sq.scripted = false; });
        });
      });
    });
  }

  /** Copies leaf proxy transforms into the leaf InstancedMesh. */
  private syncLeaves(): void {
    const kids = this.leafRoot.children;
    const inst = this.leafInst;
    const n = Math.min(kids.length, inst.instanceMatrix.count);
    for (let i = 0; i < n; i++) {
      const o = kids[i];
      if (o.visible) { o.updateMatrix(); inst.setMatrixAt(i, o.matrix); } else inst.setMatrixAt(i, GameView.ZERO);
      inst.setColorAt(i, this.leafColors[(o.userData.color as number) ?? 0]);
    }
    if (inst.count !== n || n > 0) {
      inst.count = n;
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    }
  }

  private popIn(it: FoodItem, delay: number): void {
    const s0 = it.scale;
    it.scale = 0.001;
    this.tween(0.3, delay, (k) => { it.scale = s0 * ease.outBack(k); });
  }

  private tween(dur: number, delay: number, update: (k: number) => void, done?: () => void): void {
    this.tweens.push({ t: 0, dur: Math.max(0.001, dur), delay, update, done });
  }

  /** Number of food items currently mapped to board cells (for consistency checks). */
  visualBoardCount(): { food: number; leaves: number; orphans: number } {
    const board = this.cellItems.filter((x) => x).length;
    const tray = this.trayItems.reduce((a, s) => a + s.length, 0);
    const accounted = board + tray + this.ghosts.length + this.basketItems.length + this.transient.size;
    return { food: board, leaves: this.leafMeshes.size, orphans: this.food.size - accounted };
  }

  /** True while any animation is running (used by tests / screenshots). */
  get animating(): boolean { return this.tweens.length > 0 || this.squirrel.isBusy; }

  update(dt: number): void {
    this.time += dt;
    this.maybeIdleScript();
    // tweens (may push new tweens in callbacks)
    const list = this.tweens;
    this.tweens = [];
    for (const tw of list) {
      if (tw.delay > 0) { tw.delay -= dt; this.tweens.push(tw); continue; }
      tw.t += dt;
      const k = Math.min(1, tw.t / tw.dur);
      tw.update(k);
      if (k >= 1) tw.done?.();
      else this.tweens.push(tw);
    }
    // carry state belongs only to the piece currently carried (drag or mouse hover-follow)
    const carried = this.drag ? this.trayItems[this.drag.slot] : this.hoverPoint && this.selected != null && this.preview ? this.trayItems[this.selected] : null;
    this.pruneCarry(carried);
    // drag follow
    if (this.drag && this.game.tray[this.drag.slot]) {
      const d = this.drag;
      const piece = this.game.tray[d.slot]!;
      const { cells, cx, cy } = this.pieceOffsets(piece, this.rotations[d.slot]);
      const items = this.trayItems[d.slot];
      items.forEach((it, i) => {
        const tx = d.target.x + (cells[i][0] - cx), tz = d.target.z + (cells[i][1] - cy);
        const target = this.v.set(tx, LIFT, tz);
        if (d.snap?.valid) {
          // gentle magnet towards the snapped cell for precision feel
          const sc = this.board.cellCenter(cells[i][0] + d.snap.x, cells[i][1] + d.snap.y);
          target.x = THREE.MathUtils.lerp(target.x, sc.x, 0.35);
          target.z = THREE.MathUtils.lerp(target.z, sc.z, 0.35);
        }
        this.carryMotion(it, i, target.x, target.z, dt);
      });
    }
    // click-selected piece following the mouse over the tray: rides the cursor, pulled firmly onto
    // the previewed cells so it reads where it will land
    if (!this.drag && this.hoverPoint && this.selected != null && this.preview && this.game.tray[this.selected]) {
      const slot = this.selected;
      const hp = this.hoverPoint, pv = this.preview;
      const { cells, cx, cy } = this.pieceOffsets(this.game.tray[slot]!, this.rotations[slot]);
      this.trayItems[slot].forEach((it, i) => {
        const sc = this.board.cellCenter(cells[i][0] + pv.x, cells[i][1] + pv.y);
        const free = this.v.set(hp.x + (cells[i][0] - cx), LIFT, hp.z + (cells[i][1] - cy));
        const pull = pv.valid ? 0.72 : 0.45;
        const tx = THREE.MathUtils.lerp(free.x, sc.x, pull), tz = THREE.MathUtils.lerp(free.z, sc.z, pull);
        this.carryMotion(it, i, tx, tz, dt);
      });
    }
    // idle bob of tray pieces + selection glow
    for (let s = 0; s < 3; s++) {
      const glow = this.coasterGlow[s].material as THREE.MeshBasicMaterial;
      const active = this.selectedSlot === s;
      glow.opacity = THREE.MathUtils.damp(glow.opacity, active ? 0.75 + Math.sin(this.time * 5) * 0.15 : 0, 10, dt);
      if (this.drag?.slot === s || (this.hoverPoint && this.selected === s)) continue;
      for (const it of this.trayItems[s]) {
        it.tiltX = THREE.MathUtils.damp(it.tiltX, 0, 8, dt);
        it.tiltZ = THREE.MathUtils.damp(it.tiltZ, 0, 8, dt);
      }
    }
    this.syncLeaves();
    // basket squash
    this.basketBounce = Math.max(0, this.basketBounce - dt * 4);
    const bb = Math.sin(this.basketBounce * Math.PI) * 0.08;
    this.basket.scale.set(1 + bb, 1 - bb, 1 + bb);
    this.updateTrayShake(dt);
    this.board.update(dt, this.time);
  }
}
