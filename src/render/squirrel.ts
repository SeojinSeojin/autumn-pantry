/**
 * The squirrel companion.
 *
 * The chosen model (Grab3D "Cute Squirrel", CC0) is a static sculpt, so a
 * skeleton is built at runtime: bones are placed from the mesh's measured
 * anatomy and skin weights are computed with smooth falloffs (hips, chest,
 * head and a four-bone tail chain). Eyes are separate meshes attached to the
 * head bone so they can blink. All motion is procedural and layered:
 * breathing, tail sway, look-at, hops with squash & stretch, and one-shot
 * actions (eat, celebrate, poke, stretch, yawn, sleep).
 */
import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';

const smooth = (e0: number, e1: number, x: number) => {
  const t = THREE.MathUtils.clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
const damp = (a: number, b: number, lambda: number, dt: number) => THREE.MathUtils.damp(a, b, lambda, dt);

// Bind-pose joint positions in model space (metres of the source model).
const J = {
  hips: new THREE.Vector3(0, 0.045, -0.01),
  chest: new THREE.Vector3(0, 0.085, 0.0),
  head: new THREE.Vector3(0, 0.118, 0.0),
  tail: [
    new THREE.Vector3(0, 0.045, -0.078),
    new THREE.Vector3(0, 0.11, -0.115),
    new THREE.Vector3(0, 0.18, -0.122),
    new THREE.Vector3(0, 0.243, -0.106),
  ],
};
const TAIL_Y = [0.045, 0.11, 0.18, 0.243];
/** Where held food sits, in chest-bone space (model units). */
const PAW_LOCAL = new THREE.Vector3(0, -0.005, 0.085);

export type SquirrelAction = 'poke' | 'happy' | 'celebrate' | 'eat' | 'stretch' | 'yawn' | 'groom' | 'lookAround'
  | 'dig' | 'pat' | 'crouch' | 'almost' | 'nervous' | 'relief';

interface Hop { from: THREE.Vector3; to: THREE.Vector3; t: number; dur: number; height: number; leap?: boolean }

export class Squirrel {
  readonly root = new THREE.Group();
  private model = new THREE.Group();
  private contactShadow: THREE.Mesh | null = null;
  private bones: Record<'root' | 'hips' | 'chest' | 'head', THREE.Bone>;
  private tail: THREE.Bone[] = [];
  private eyes = new THREE.Group();
  private mesh!: THREE.SkinnedMesh;
  readonly scale: number;
  // behaviour state
  private home = new THREE.Vector3();
  private homeYaw = 0;
  private yaw = 0;
  private targetYaw = 0;
  private lookTarget: THREE.Vector3 | null = null;
  private lookYaw = 0; private lookPitch = 0; private headTilt = 0;
  private hops: Hop[] = [];
  private hopCb: (() => void) | null = null;
  private action: { kind: SquirrelAction; t: number; dur: number } | null = null;
  private blinkT = 2; private blinkPhase = 0;
  private idleT = 5;
  private sleeping = false; private sleepAmt = 0;
  private squash = 0; private squashV = 0;
  private carried: { update: (p: THREE.Vector3) => void } | null = null;
  private zzz: THREE.Sprite;
  private zzzT = 0;
  reducedMotion = false;
  private time = 0;
  private busyT = 0;
  /** 0..1: how crowded the tray is; makes idle posture a little tense (tail twitch, crouch). */
  worry = 0;
  /** True while GameView runs a scripted behaviour (bury, chase a leaf): no idle actions, no catching. */
  scripted = false;
  /** Called repeatedly while digging/patting with the ground point in front of the paws. */
  onDirt: ((p: THREE.Vector3, strength: number) => void) | null = null;
  private dirtT = 0;
  private run = 0; // 0..1 smoothed locomotion amount (tail streams back, ears... er, body pitches)
  private timers: { t: number; fn: () => void }[] = [];

  constructor(gltf: GLTF, heightWorld = 1.85) {
    const src = gltf.scene;
    src.updateMatrixWorld(true);
    let body: THREE.Mesh | null = null;
    const eyeMeshes: THREE.Mesh[] = [];
    src.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      if (/body/i.test(m.name) || /body/i.test((m.material as THREE.Material).name)) body = body ?? m;
      else eyeMeshes.push(m);
    });
    if (!body) throw new Error('Squirrel body mesh not found');
    const bodyMesh = body as THREE.Mesh;

    // --- skeleton -----------------------------------------------------------
    const mk = (name: string, worldPos: THREE.Vector3, parentWorld: THREE.Vector3) => {
      const b = new THREE.Bone();
      b.name = name;
      b.position.copy(worldPos).sub(parentWorld);
      return b;
    };
    const origin = new THREE.Vector3();
    const rootB = mk('root', origin, origin);
    const hips = mk('hips', J.hips, origin);
    const chest = mk('chest', J.chest, J.hips);
    const head = mk('head', J.head, J.chest);
    rootB.add(hips); hips.add(chest); chest.add(head);
    let parent: THREE.Bone = hips, parentPos = J.hips;
    J.tail.forEach((p, i) => {
      const b = mk(`tail${i}`, p, parentPos);
      parent.add(b);
      this.tail.push(b);
      parent = b; parentPos = p;
    });
    this.bones = { root: rootB, hips, chest, head };
    const boneList = [rootB, hips, chest, head, ...this.tail];

    // --- skin weights ---------------------------------------------------------
    const geo = bodyMesh.geometry.clone();
    geo.applyMatrix4(bodyMesh.matrixWorld);
    const pos = geo.attributes.position;
    const skinIndex = new Uint16Array(pos.count * 4);
    const skinWeight = new Float32Array(pos.count * 4);
    const w = new Float32Array(boneList.length);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      void x;
      w.fill(0);
      const tailW = smooth(-0.05, -0.074, z) * smooth(0.018, 0.05, y);
      const headW = smooth(0.098, 0.13, y) * (1 - tailW);
      const chestW = smooth(0.05, 0.085, y) * (1 - headW) * (1 - tailW);
      const hipsW = Math.max(0, 1 - tailW - headW - chestW);
      w[1] = hipsW; w[2] = chestW; w[3] = headW;
      if (tailW > 0) {
        // distribute along the tail chain by height
        const f = THREE.MathUtils.clamp((y - TAIL_Y[0]) / (TAIL_Y[3] - TAIL_Y[0]), 0, 1) * 3;
        const k = Math.min(2, Math.floor(f));
        const frac = f - k;
        w[4 + k] += tailW * (1 - frac);
        w[4 + k + 1] += tailW * frac;
      }
      // top 4
      const idx = Array.from(w.keys()).sort((a, b) => w[b] - w[a]).slice(0, 4);
      let sum = 0;
      for (const j of idx) sum += w[j];
      idx.forEach((j, k) => {
        skinIndex[i * 4 + k] = j;
        skinWeight[i * 4 + k] = sum > 0 ? w[j] / sum : (k === 0 ? 1 : 0);
      });
    }
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));

    const mat = (bodyMesh.material as THREE.MeshStandardMaterial).clone();
    mat.roughness = Math.max(0.75, mat.roughness ?? 0.8);
    mat.metalness = 0;
    const skinned = new THREE.SkinnedMesh(geo, mat);
    skinned.add(rootB);
    skinned.updateMatrixWorld(true);
    skinned.bind(new THREE.Skeleton(boneList));
    skinned.castShadow = false; // one shadow: the soft contact shadow below
    skinned.receiveShadow = true;
    skinned.frustumCulled = false;
    this.mesh = skinned;
    this.model.add(skinned);

    // --- eyes on the head bone ------------------------------------------------
    const eyeBox = new THREE.Box3();
    eyeMeshes.forEach((m) => eyeBox.expandByObject(m));
    const eyeCenter = eyeBox.getCenter(new THREE.Vector3());
    for (const m of eyeMeshes) {
      const g = m.geometry.clone();
      g.applyMatrix4(m.matrixWorld);
      g.translate(-eyeCenter.x, -eyeCenter.y, -eyeCenter.z);
      const em = new THREE.Mesh(g, m.material);
      this.eyes.add(em);
    }
    this.eyes.position.copy(eyeCenter).sub(J.head);
    head.add(this.eyes);

    this.scale = heightWorld / 0.274;
    this.model.scale.setScalar(this.scale);
    this.root.add(this.model);

    // soft contact shadow
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d')!;
    const grd = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    grd.addColorStop(0, 'rgba(40,22,10,0.55)'); grd.addColorStop(1, 'rgba(40,22,10,0)');
    ctx.fillStyle = grd; ctx.fillRect(0, 0, 64, 64);
    const st = new THREE.CanvasTexture(c); st.colorSpace = THREE.SRGBColorSpace;
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.6).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: st, transparent: true, depthWrite: false }));
    shadow.position.set(0, 0.01, -0.15);
    shadow.name = 'squirrel-shadow';
    this.root.add(shadow);
    this.contactShadow = shadow;

    // "Zzz" sprite for sleeping
    const zc = document.createElement('canvas');
    zc.width = 128; zc.height = 128;
    const zx = zc.getContext('2d')!;
    zx.font = '700 64px Fredoka, sans-serif';
    zx.fillStyle = '#fff6e4'; zx.strokeStyle = 'rgba(74,48,34,0.6)'; zx.lineWidth = 8;
    zx.textAlign = 'center'; zx.textBaseline = 'middle';
    zx.strokeText('z', 64, 64); zx.fillText('z', 64, 64);
    const zt = new THREE.CanvasTexture(zc); zt.colorSpace = THREE.SRGBColorSpace;
    this.zzz = new THREE.Sprite(new THREE.SpriteMaterial({ map: zt, transparent: true, depthWrite: false }));
    this.zzz.scale.setScalar(0.5);
    this.zzz.visible = false;
    this.root.add(this.zzz);
  }

  /** Bounding sphere (world) used for click picking. */
  hitTest(ray: THREE.Ray): boolean {
    const c = this.root.position.clone().add(new THREE.Vector3(0, 0.85, 0));
    return ray.distanceSqToPoint(c) < 0.85 * 0.85;
  }

  setHome(pos: THREE.Vector3, yaw: number, snap = false): void {
    this.home.copy(pos);
    this.homeYaw = yaw;
    if (snap || (!this.hops.length && !this.carried)) {
      this.hops.length = 0;
      this.root.position.copy(pos);
      this.yaw = this.targetYaw = yaw;
    }
  }

  get isBusy(): boolean { return this.hops.length > 0 || this.busyT > 0 || this.carried !== null || this.scripted; }
  get isSleeping(): boolean { return this.sleeping; }

  lookAt(p: THREE.Vector3 | null): void {
    if (p) (this.lookTarget ??= new THREE.Vector3()).copy(p);
    else this.lookTarget = null;
  }

  /**
   * Queue bounds to a destination. Short trips are hops; longer ones become a quicker, flatter bounding
   * run (squirrels move in bounds: body stretches in the air, nose dips on landing, tail streams back).
   */
  hopTo(dest: THREE.Vector3, onArrive?: () => void): void {
    const start = this.hops.length ? this.hops[this.hops.length - 1].to.clone() : this.root.position.clone();
    const d = start.distanceTo(dest);
    const running = d > 2.2;
    const step = running ? 1.05 : 0.75;
    const n = Math.max(1, Math.round(d / step));
    for (let i = 0; i < n; i++) {
      const a = start.clone().lerp(dest, i / n), b = start.clone().lerp(dest, (i + 1) / n);
      const dur = this.reducedMotion ? 0.3 : running ? 0.24 : 0.28;
      const height = this.reducedMotion ? 0.08 : running ? 0.26 : 0.32;
      this.hops.push({ from: a, to: b, t: 0, dur, height });
    }
    this.hopCb = onArrive ?? null;
  }

  /** Crouch, then one big leap to `dest` (catching a leaf). */
  pounceTo(dest: THREE.Vector3, onLand?: () => void): void {
    this.faceTowards(dest);
    this.play('crouch');
    this.after(this.reducedMotion ? 0.1 : 0.32, () => {
      const from = this.root.position.clone();
      this.hops.push({ from, to: dest.clone(), t: 0, dur: this.reducedMotion ? 0.3 : 0.42, height: this.reducedMotion ? 0.12 : 0.62, leap: true });
      this.hopCb = onLand ?? null;
    });
  }

  /** Runs `fn` after `sec` seconds of squirrel time (cleared by `cancelScript`). */
  after(sec: number, fn: () => void): void { this.timers.push({ t: sec, fn }); }

  /** Abort any scripted behaviour (new game, tutorial...). */
  cancelScript(): void {
    this.timers.length = 0;
    this.scripted = false;
    this.carried = null;
    this.hops.length = 0;
    this.hopCb = null;
    this.action = null;
  }

  goHome(onArrive?: () => void): void { this.hopTo(this.home, () => { this.targetYaw = this.homeYaw; onArrive?.(); }); }

  play(kind: SquirrelAction): void {
    if (this.sleeping && kind !== 'stretch') return;
    const dur: Record<SquirrelAction, number> = {
      poke: 0.7, happy: 0.9, celebrate: 1.6, eat: 2.2, stretch: 1.8, yawn: 2.0, groom: 1.8, lookAround: 2.6,
      dig: 2.0, pat: 0.9, crouch: 0.4, almost: 1.2, nervous: 1.5, relief: 1.5,
    };
    this.action = { kind, t: 0, dur: dur[kind] };
    if (kind === 'poke' || kind === 'happy') this.kickSquash(kind === 'poke' ? -0.22 : 0.18);
    this.idleT = 4 + Math.random() * 5;
  }

  sleep(): void { this.play('yawn'); this.sleeping = true; }
  wake(): void { this.sleeping = false; this.play('stretch'); }

  /** Attach something to the paws; the callback receives the paw world position each frame. */
  carry(target: { update: (p: THREE.Vector3) => void } | null): void { this.carried = target; }

  private emitDirt(strength: number): void {
    if (!this.onDirt) return;
    const p = new THREE.Vector3(0, 0, 0.55).applyMatrix4(this.root.matrixWorld);
    p.y = this.root.position.y;
    this.onDirt(p, strength);
  }

  pawWorld(out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(PAW_LOCAL).applyMatrix4(this.bones.chest.matrixWorld);
  }

  headWorld(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(0, 0.03, 0.02).applyMatrix4(this.bones.head.matrixWorld);
  }

  faceTowards(p: THREE.Vector3): void {
    const d = p.clone().sub(this.root.position);
    this.targetYaw = Math.atan2(d.x, d.z);
  }

  private kickSquash(v: number): void { this.squashV += v * 14; }

  update(dt: number): void {
    this.time += dt;
    const t = this.time;
    const rm = this.reducedMotion ? 0.35 : 1;
    this.busyT = Math.max(0, this.busyT - dt);
    if (this.timers.length) {
      const due: (() => void)[] = [];
      this.timers = this.timers.filter((tm) => { tm.t -= dt; if (tm.t <= 0) { due.push(tm.fn); return false; } return true; });
      due.forEach((fn) => fn());
    }

    // --- locomotion -------------------------------------------------------------
    let hopLift = 0, gaitPitch = 0, gaitStretch = 0;
    this.run = damp(this.run, this.hops.length ? 1 : 0, 6, dt);
    if (this.hops.length) {
      const h = this.hops[0];
      h.t += dt / h.dur;
      const k = Math.min(1, h.t);
      this.root.position.lerpVectors(h.from, h.to, k);
      hopLift = Math.sin(k * Math.PI) * h.height;
      // bound: nose up on take-off, body long and flat mid-air, nose dips into the landing
      gaitPitch = -Math.sin(k * Math.PI * 2) * (h.leap ? 0.42 : 0.26) * rm;
      gaitStretch = Math.sin(k * Math.PI) * (h.leap ? 0.22 : 0.14) * rm;
      const d = h.to.clone().sub(h.from);
      if (d.lengthSq() > 1e-6) this.targetYaw = Math.atan2(d.x, d.z);
      if (h.t >= 1) {
        this.hops.shift();
        this.kickSquash(-0.12);
        if (!this.hops.length) { const cb = this.hopCb; this.hopCb = null; cb?.(); }
      }
    }
    // shortest-angle damping of yaw
    let dy = this.targetYaw - this.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.yaw += dy * (1 - Math.exp(-8 * dt));
    this.root.rotation.y = this.yaw;

    // squash spring
    this.squashV += (-this.squash * 160 - this.squashV * 14) * dt;
    this.squash += this.squashV * dt;

    // --- idle micro-behaviours ---------------------------------------------------
    if (!this.sleeping && !this.action && !this.hops.length && !this.scripted) {
      this.idleT -= dt;
      if (this.idleT <= 0) {
        const r = Math.random();
        // a worried squirrel looks around more and naps less
        const wr = this.worry > 0.5;
        this.play(wr ? (r < 0.55 ? 'lookAround' : r < 0.8 ? 'nervous' : 'groom')
          : r < 0.3 ? 'lookAround' : r < 0.55 ? 'eat' : r < 0.75 ? 'groom' : r < 0.9 ? 'stretch' : 'yawn');
        this.idleT = 6 + Math.random() * 7;
      }
    }

    // --- action curves -------------------------------------------------------------
    let leanX = 0, headPitch = 0, headYawAdd = 0, headRoll = 0, bodyStretch = 0, spin = 0, extraLift = 0, eyesClosed = 0, tailFlick = 0;
    if (this.action) {
      const a = this.action;
      a.t += dt;
      const p = a.t / a.dur;
      const env = Math.sin(Math.min(1, p) * Math.PI);
      switch (a.kind) {
        case 'poke':
          headRoll = Math.sin(p * Math.PI) * 0.35; extraLift = Math.sin(Math.min(1, p * 1.6) * Math.PI) * 0.18 * rm; tailFlick = env;
          break;
        case 'happy':
          extraLift = Math.abs(Math.sin(p * Math.PI * 2)) * 0.22 * rm * (1 - p); tailFlick = env; headRoll = Math.sin(p * 12) * 0.08 * env;
          break;
        case 'celebrate':
          extraLift = Math.abs(Math.sin(p * Math.PI * 2)) * 0.38 * rm;
          spin = this.reducedMotion ? 0 : smooth(0.15, 0.85, p) * Math.PI * 2;
          tailFlick = 1.2 * env; eyesClosed = p > 0.3 && p < 0.7 ? 0.7 : 0;
          break;
        case 'eat':
          leanX = 0.22 * env; headPitch = 0.38 * env + Math.sin(t * 22) * 0.05 * env;
          break;
        case 'groom':
          headYawAdd = -1.2 * env; headPitch = 0.25 * env; headRoll = Math.sin(t * 9) * 0.1 * env; tailFlick = 0.4 * env;
          break;
        case 'lookAround':
          headYawAdd = Math.sin(p * Math.PI * 2) * 0.9 * env; headPitch = -0.12 * env; headRoll = Math.sin(p * Math.PI * 2) * 0.12;
          break;
        case 'stretch':
          bodyStretch = 0.14 * env; headPitch = -0.45 * env; eyesClosed = env > 0.6 ? 0.8 : 0;
          break;
        case 'yawn':
          headPitch = -0.5 * env; eyesClosed = env; bodyStretch = 0.05 * env;
          break;
        case 'dig': {
          // lean in, head down, fast scrabbling bob; dirt flies
          const e2 = smooth(0, 0.12, p) * (1 - smooth(0.88, 1, p));
          leanX = 0.62 * e2; headPitch = 0.55 * e2 + Math.sin(t * 30) * 0.06 * e2;
          extraLift = Math.abs(Math.sin(t * 15)) * 0.04 * e2 * rm; tailFlick = 0.9 * e2;
          this.dirtT -= dt;
          if (this.dirtT <= 0 && e2 > 0.5) { this.dirtT = 0.16; this.emitDirt(0.9); }
          break;
        }
        case 'pat': {
          const e2 = Math.sin(Math.min(1, p) * Math.PI);
          leanX = 0.5 * e2; headPitch = 0.4 * e2;
          extraLift = Math.max(0, Math.sin(p * Math.PI * 4)) * 0.05 * rm;
          if (Math.sin(p * Math.PI * 4) < -0.95 && this.dirtT <= 0) { this.dirtT = 0.2; this.emitDirt(0.45); }
          this.dirtT -= dt;
          break;
        }
        case 'crouch':
          leanX = 0.35 * smooth(0, 0.6, p); headPitch = -0.1; tailFlick = 1.2 * env;
          this.squash = THREE.MathUtils.lerp(this.squash, -0.2, 0.3);
          break;
        case 'almost':
          // "ooh, so close!": lean towards the tray, head tilted, eager tail
          leanX = 0.18 * env; headRoll = 0.38 * env; headPitch = 0.12 * env; tailFlick = 0.8 * env;
          extraLift = Math.abs(Math.sin(p * Math.PI * 3)) * 0.05 * rm * env;
          break;
        case 'nervous':
          // quick glances, a small crouch and a twitchy tail
          headYawAdd = Math.sin(p * Math.PI * 5) * 0.55 * env; headPitch = -0.05 * env;
          leanX = -0.1 * env; tailFlick = 1.4 * env;
          this.squash = THREE.MathUtils.lerp(this.squash, -0.08 * env, 0.2);
          break;
        case 'relief':
          // deep breath in... and out
          bodyStretch = 0.1 * Math.sin(Math.min(1, p * 1.6) * Math.PI) - 0.04 * smooth(0.6, 0.9, p) * (1 - smooth(0.9, 1, p));
          headPitch = -0.35 * Math.sin(Math.min(1, p * 1.6) * Math.PI) + 0.2 * smooth(0.6, 0.85, p) * (1 - smooth(0.9, 1, p));
          eyesClosed = p > 0.25 && p < 0.75 ? 0.85 : 0; tailFlick = 0.4 * env;
          break;
      }
      if (a.t >= a.dur) this.action = null;
    }

    // persistent worry: slight crouch and a twitchier tail when the tray is crowded
    if (!this.sleeping) { leanX += this.worry * 0.06; tailFlick = Math.max(tailFlick, this.worry * 0.5); }

    // --- sleeping ----------------------------------------------------------------
    this.sleepAmt = damp(this.sleepAmt, this.sleeping && (!this.action || this.action.kind !== 'yawn') ? 1 : 0, 2.2, dt);
    leanX += this.sleepAmt * 0.32;
    headPitch += this.sleepAmt * 0.55;
    headRoll += this.sleepAmt * 0.25;
    eyesClosed = Math.max(eyesClosed, this.sleepAmt);

    // --- look-at -----------------------------------------------------------------
    let ly = 0, lp = 0;
    if (this.lookTarget && !this.sleeping) {
      const local = this.root.worldToLocal(this.lookTarget.clone());
      const hp = new THREE.Vector3(0, 1.0, 0.05);
      const d = local.sub(hp);
      ly = THREE.MathUtils.clamp(Math.atan2(d.x, d.z), -1.1, 1.1);
      lp = THREE.MathUtils.clamp(-Math.atan2(d.y, Math.hypot(d.x, d.z)) * 0.8, -0.4, 0.55);
      // turn the whole body when the target is far to the side
      if (Math.abs(ly) > 0.9 && !this.hops.length) this.targetYaw = this.yaw + ly * 0.5;
    } else if (!this.hops.length && !this.carried) {
      this.targetYaw = damp(this.targetYaw, this.homeYaw, 1.5, dt);
    }
    this.lookYaw = damp(this.lookYaw, ly + headYawAdd, 7, dt);
    this.lookPitch = damp(this.lookPitch, lp + headPitch, 7, dt);
    this.headTilt = damp(this.headTilt, headRoll + (this.lookTarget ? Math.sin(t * 0.7) * 0.06 : 0), 6, dt);

    // --- blink ---------------------------------------------------------------------
    this.blinkT -= dt;
    if (this.blinkT <= 0) { this.blinkPhase = 0.14; this.blinkT = 2.2 + Math.random() * 4.5; }
    let blink = 0;
    if (this.blinkPhase > 0) { this.blinkPhase -= dt; blink = Math.sin((this.blinkPhase / 0.14) * Math.PI); }
    const closed = Math.max(blink, eyesClosed);
    this.eyes.scale.set(1, THREE.MathUtils.lerp(1, 0.12, closed), 1);

    // --- apply pose ------------------------------------------------------------------
    const breath = Math.sin(t * (this.sleeping ? 1.4 : 2.1)) * (this.sleeping ? 0.025 : 0.014);
    const { hips, chest, head } = this.bones;
    const sq = THREE.MathUtils.clamp(this.squash, -0.3, 0.3);
    this.model.scale.set(this.scale * (1 - sq * 0.5), this.scale * (1 + sq + bodyStretch - gaitStretch * 0.4), this.scale * (1 - sq * 0.5 + gaitStretch));
    this.model.position.y = hopLift + extraLift;
    if (this.contactShadow) this.contactShadow.scale.setScalar(Math.max(0.55, 1 - (hopLift + extraLift) * 0.8));
    this.model.rotation.y = spin;
    this.model.rotation.x = gaitPitch;
    hips.rotation.x = leanX * 0.4;
    chest.rotation.x = leanX * 0.6;
    chest.scale.setScalar(1 + breath);
    head.rotation.set(this.lookPitch, this.lookYaw, this.headTilt, 'YXZ');
    // tail: lagged sway + curl, livelier when happy
    const sway = (0.12 + tailFlick * 0.25) * (this.sleeping ? 0.3 : 1) * rm;
    const sp = 1.6 + tailFlick * 5;
    const run = this.run * rm;
    this.tail.forEach((b, i) => {
      b.rotation.z = Math.sin(t * sp - i * 0.7) * sway * (0.4 + i * 0.25) * (1 - run * 0.6);
      b.rotation.x = -0.04 * i + Math.sin(t * sp * 0.6 - i * 0.6) * 0.05 * rm - this.sleepAmt * 0.12 * (i === 0 ? 1 : 0.4)
        // while bounding the tail streams out behind and ripples
        - run * (0.32 + i * 0.1) + Math.sin(t * 16 - i * 1.1) * 0.14 * run;
    });

    this.root.updateMatrixWorld(true);
    if (this.carried) this.carried.update(this.pawWorld());

    // Zzz
    this.zzz.visible = this.sleepAmt > 0.6;
    if (this.zzz.visible) {
      this.zzzT = (this.zzzT + dt * 0.45) % 1;
      this.zzz.position.set(0.35 + this.zzzT * 0.4, 1.7 + this.zzzT * 0.9, 0.3);
      (this.zzz.material as THREE.SpriteMaterial).opacity = Math.sin(this.zzzT * Math.PI);
      this.zzz.scale.setScalar(0.3 + this.zzzT * 0.35);
    }
  }

  // ------------------------------------------------------------------ accessories

  private accessory: THREE.Object3D | null = null;
  private accessoryId = 'none';

  /**
   * Cosmetic accessories (unlocked in the Pantry book), built from primitives and parented to bones so
   * they follow every animation. Dimensions are in model units, fitted to the measured head/neck.
   */
  setAccessory(id: 'none' | 'scarf' | 'acornCap' | 'flower'): void {
    if (id === this.accessoryId) return;
    this.accessoryId = id;
    if (this.accessory) {
      this.accessory.parent?.remove(this.accessory);
      this.accessory.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } });
      this.accessory = null;
    }
    if (id === 'none') return;
    const g = new THREE.Group();
    const mat = (color: string, map?: THREE.Texture) => new THREE.MeshStandardMaterial({ color, map: map ?? null, roughness: 0.85 });
    const add = (geo: THREE.BufferGeometry, m: THREE.Material) => { const mesh = new THREE.Mesh(geo, m); g.add(mesh); return mesh; };
    if (id === 'scarf') {
      const stripes = stripeTexture(['#c4553a', '#c4553a', '#e9c27a', '#c4553a', '#c4553a', '#7a8a52']);
      const ring = add(new THREE.TorusGeometry(1, 0.28, 10, 28), mat('#ffffff', stripes));
      ring.scale.set(0.05, 0.052, 0.064);
      ring.rotation.x = Math.PI / 2 + 0.22;
      ring.position.set(0, 0.112, 0.022);
      const tailGeo = new THREE.BoxGeometry(0.028, 0.06, 0.012, 1, 3, 1);
      tailGeo.translate(0, -0.03, 0);
      const tail = add(tailGeo, mat('#ffffff', stripes));
      tail.position.set(0.024, 0.108, 0.078);
      tail.rotation.set(0.35, 0, -0.18);
      g.position.sub(J.chest); // authored in model space -> chest-bone space
      this.bones.chest.add(g);
    } else if (id === 'acornCap') {
      const capGeo = new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2);
      const cap = add(capGeo, mat('#ffffff', capTexture()));
      cap.scale.set(0.034, 0.022, 0.034);
      const brim = add(new THREE.TorusGeometry(1, 0.12, 6, 24), mat('#7a4a2a'));
      brim.scale.set(0.034, 0.034, 0.034);
      brim.rotation.x = Math.PI / 2;
      const stem = add(new THREE.CylinderGeometry(0.0035, 0.005, 0.016, 8), mat('#5c381e'));
      stem.position.set(0.002, 0.026, 0);
      stem.rotation.z = -0.4;
      g.position.set(0.004, 0.226, 0.048);
      g.rotation.set(0.28, 0, -0.2);
      g.scale.setScalar(0.95);
      g.position.sub(J.head);
      this.bones.head.add(g);
    } else if (id === 'flower') {
      const petalMat = mat('#e8913a');
      const petalGeo = new THREE.SphereGeometry(1, 10, 8);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const p = add(petalGeo, petalMat);
        p.scale.set(0.016, 0.006, 0.009);
        p.position.set(Math.cos(a) * 0.016, 0, Math.sin(a) * 0.016);
        p.rotation.y = -a;
      }
      const center = add(new THREE.SphereGeometry(0.009, 10, 8), mat('#6b3a1e'));
      center.position.y = 0.003;
      const leaf = add(new THREE.SphereGeometry(1, 8, 6), mat('#7d8c4e'));
      leaf.scale.set(0.017, 0.004, 0.008);
      leaf.position.set(-0.018, -0.004, 0.016);
      leaf.rotation.y = 0.8;
      g.position.set(0.05, 0.207, 0.05);
      g.rotation.set(1.05, 0, -0.55); // tucked beside the right ear, face turned forward
      g.position.sub(J.head);
      this.bones.head.add(g);
    }
    this.accessory = g;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

function stripeTexture(colors: string[]): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 8;
  const x = c.getContext('2d')!;
  const w = c.width / colors.length;
  colors.forEach((col, i) => { x.fillStyle = col; x.fillRect(i * w, 0, w + 1, c.height); });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 1);
  return t;
}

function capTexture(): THREE.CanvasTexture {
  // crosshatched acorn-cap scales
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d')!;
  x.fillStyle = '#8a5631'; x.fillRect(0, 0, 64, 64);
  x.strokeStyle = '#5f3a1f'; x.lineWidth = 3;
  for (let i = -64; i < 128; i += 12) {
    x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 64, 64); x.stroke();
    x.beginPath(); x.moveTo(i + 64, 0); x.lineTo(i, 64); x.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 1.5);
  return t;
}
