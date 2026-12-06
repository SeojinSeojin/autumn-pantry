/**
 * Renderer, scene, lights, responsive layout and fixed-camera framing.
 */
import * as THREE from 'three';
import { PALETTE } from './palette';

export type Quality = 'low' | 'medium' | 'high';

export interface Layout {
  mode: 'portrait' | 'landscape';
  traySlots: THREE.Vector3[];
  trayScale: number;
  squirrelHome: THREE.Vector3;
  squirrelYaw: number;
  basket: THREE.Vector3;
  focus: THREE.Box3;
}

export interface ScreenInsets { top: number; bottom: number; left: number; right: number }

export function computeLayout(aspect: number, boardHalf: number): Layout {
  if (aspect >= 1.12) {
    const tx = boardHalf + 2.75;
    return {
      mode: 'landscape',
      traySlots: [new THREE.Vector3(tx, 0, -2.85), new THREE.Vector3(tx, 0, 0), new THREE.Vector3(tx, 0, 2.85)],
      trayScale: 0.72,
      squirrelHome: new THREE.Vector3(-boardHalf - 2.0, 0, -0.9),
      squirrelYaw: 0.75,
      basket: new THREE.Vector3(-boardHalf - 2.35, 0, 1.75),
      focus: new THREE.Box3(new THREE.Vector3(-boardHalf - 3.3, 0, -boardHalf - 0.4), new THREE.Vector3(tx + 1.55, 1.2, boardHalf + 0.3)),
    };
  }
  // Tall phones have vertical room to spare: give the tray bigger pieces.
  const tall = THREE.MathUtils.clamp((0.75 - aspect) / 0.2, 0, 1);
  const tz = boardHalf + 2.0 + tall * 0.45;
  const sx = 2.75;
  return {
    mode: 'portrait',
    traySlots: [new THREE.Vector3(-sx, 0, tz), new THREE.Vector3(0, 0, tz), new THREE.Vector3(sx, 0, tz)],
    trayScale: 0.6 + tall * 0.1,
    squirrelHome: new THREE.Vector3(-2.3, 0, -boardHalf - 1.25),
    squirrelYaw: 0.35,
    basket: new THREE.Vector3(-0.2, 0, -boardHalf - 1.35),
    focus: new THREE.Box3(new THREE.Vector3(-boardHalf - 0.05, 0, -boardHalf - 2.2), new THREE.Vector3(boardHalf + 0.05, 0.6, tz + 1.2 + tall * 0.2)),
  };
}

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  readonly canvas: HTMLCanvasElement;
  layout!: Layout;
  quality: Quality;
  insets: ScreenInsets = { top: 70, bottom: 12, left: 8, right: 8 };
  private boardHalf = 3.9;
  private cameraTarget = new THREE.Vector3();
  private onLayoutCbs: ((l: Layout) => void)[] = [];

  constructor(container: HTMLElement, quality: Quality) {
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', alpha: false });
    this.canvas = this.renderer.domElement;
    this.canvas.id = 'game-canvas';
    container.appendChild(this.canvas);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.shadowMap.enabled = quality !== 'low';
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene.background = new THREE.Color(PALETTE.fog);
    this.scene.fog = new THREE.Fog(PALETTE.fog, 26, 52);

    this.camera = new THREE.PerspectiveCamera(30, 1, 0.5, 120);

    this.hemi = new THREE.HemisphereLight('#fff3dc', '#9b7a55', 1.25);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight('#ffd7a3', 2.35);
    this.sun.position.set(-8, 16, 9);
    this.sun.castShadow = quality !== 'low';
    const size = quality === 'high' ? 2048 : 1024;
    this.sun.shadow.mapSize.set(size, size);
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.03;
    this.sun.shadow.radius = 3;
    const sc = this.sun.shadow.camera;
    sc.left = -15; sc.right = 15; sc.top = 13; sc.bottom = -13; sc.near = 1; sc.far = 50;
    this.scene.add(this.sun, this.sun.target);
    // a soft cool fill from the opposite side keeps shadows from going muddy
    const fill = new THREE.DirectionalLight('#cfe0ff', 0.35);
    fill.position.set(10, 6, -6);
    this.scene.add(fill);

    this.applyPixelRatio();
    this.resize();
  }

  setBoardHalf(h: number): void { this.boardHalf = h; this.resize(); }

  onLayout(cb: (l: Layout) => void): void { this.onLayoutCbs.push(cb); }

  setQuality(q: Quality): void {
    this.quality = q;
    this.renderer.shadowMap.enabled = q !== 'low';
    this.sun.castShadow = q !== 'low';
    const size = q === 'high' ? 2048 : 1024;
    if (this.sun.shadow.map && this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.map.dispose();
      this.sun.shadow.map = null as unknown as THREE.WebGLRenderTarget;
    }
    this.sun.shadow.mapSize.set(size, size);
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (m) m.needsUpdate = true;
    });
    this.applyPixelRatio();
    this.resize();
  }

  private applyPixelRatio(): void {
    const cap = this.quality === 'high' ? 2 : this.quality === 'medium' ? 1.5 : 1;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap));
  }

  resize(): void {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    const aspect = w / Math.max(1, h);
    this.layout = computeLayout(aspect, this.boardHalf);
    this.fitCamera(w, h);
    for (const cb of this.onLayoutCbs) cb(this.layout);
  }

  /** Fixed-direction camera that fits the gameplay focus box into the safe viewport. */
  private fitCamera(w: number, h: number): void {
    const portrait = this.layout.mode === 'portrait';
    const pitch = THREE.MathUtils.degToRad(portrait ? 62 : 53);
    const yaw = 0;
    this.camera.fov = portrait ? 30 : 28;
    this.camera.aspect = w / h;
    const dir = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    const box = this.layout.focus;
    const corners: THREE.Vector3[] = [];
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) corners.push(new THREE.Vector3(x, y, z));
    const target = box.getCenter(new THREE.Vector3());
    // Safe NDC window after HUD insets.
    const minX = -1 + (2 * this.insets.left) / w, maxX = 1 - (2 * this.insets.right) / w;
    const minY = -1 + (2 * this.insets.bottom) / h, maxY = 1 - (2 * this.insets.top) / h;
    const v = new THREE.Vector3();
    const extents = (dist: number) => {
      this.camera.position.copy(target).addScaledVector(dir, dist);
      this.camera.lookAt(target);
      this.camera.updateProjectionMatrix();
      this.camera.updateMatrixWorld(true);
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const c of corners) {
        v.copy(c).project(this.camera);
        x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
      }
      return { x0, x1, y0, y1 };
    };
    let dist = 30;
    for (let iter = 0; iter < 3; iter++) {
      let lo = 5, hi = 120;
      for (let i = 0; i < 30; i++) {
        const mid = (lo + hi) / 2;
        const e = extents(mid);
        const fits = (e.x1 - e.x0) <= (maxX - minX) && (e.y1 - e.y0) <= (maxY - minY);
        if (fits) hi = mid; else lo = mid;
      }
      dist = hi;
      // Recentre: shift target so the projected box is centred in the safe window.
      const e = extents(dist);
      const dx = ((maxX + minX) / 2 - (e.x0 + e.x1) / 2);
      const dy = ((maxY + minY) / 2 - (e.y0 + e.y1) / 2);
      const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
      const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
      const halfH = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * dist;
      const halfW = halfH * this.camera.aspect;
      target.addScaledVector(right, -dx * halfW).addScaledVector(up, -dy * halfH);
    }
    extents(dist);
    this.cameraTarget.copy(target);
    this.camera.far = dist + 60;
    this.camera.updateProjectionMatrix();
    // keep the fog relative to camera distance so the diorama edge fades consistently
    const fog = this.scene.fog as THREE.Fog;
    fog.near = dist + 4;
    fog.far = dist + 26;
  }

  /** Projects a world point to CSS pixel coordinates. */
  toScreen(p: THREE.Vector3, out = { x: 0, y: 0 }): { x: number; y: number } {
    const v = p.clone().project(this.camera);
    out.x = (v.x * 0.5 + 0.5) * window.innerWidth;
    out.y = (-v.y * 0.5 + 0.5) * window.innerHeight;
    return out;
  }

  /** Intersects a screen point's ray with the horizontal plane y = planeY. */
  screenToPlane(clientX: number, clientY: number, planeY: number, out = new THREE.Vector3()): THREE.Vector3 | null {
    const ndc = new THREE.Vector2((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -planeY);
    return ray.ray.intersectPlane(plane, out);
  }

  render(): void { this.renderer.render(this.scene, this.camera); }

  getRenderInfo(): { calls: number; triangles: number; geometries: number; textures: number } {
    const i = this.renderer.info;
    return { calls: i.render.calls, triangles: i.render.triangles, geometries: i.memory.geometries, textures: i.memory.textures };
  }
}
