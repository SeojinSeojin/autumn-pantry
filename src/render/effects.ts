/**
 * Small, tasteful effects: additive sparkles (collections), soft dust puffs and expanding
 * impact rings (placement landings). Fixed pools; no per-frame allocation.
 */
import * as THREE from 'three';

const POOL = 220;
const DUST = 160;
const RINGS = 12;

function sparkleTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,248,225,0.85)');
  g.addColorStop(1, 'rgba(255,240,200,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  // four-point star glint
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.beginPath();
  ctx.moveTo(32, 4); ctx.lineTo(35, 29); ctx.lineTo(60, 32); ctx.lineTo(35, 35);
  ctx.lineTo(32, 60); ctx.lineTo(29, 35); ctx.lineTo(4, 32); ctx.lineTo(29, 29); ctx.closePath();
  ctx.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function puffTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface Ring { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; t: number; dur: number; size: number }

export class Effects {
  /** Everything this module draws; add this to the scene. */
  readonly group = new THREE.Group();
  readonly points: THREE.Points;
  private pos = new Float32Array(POOL * 3);
  private col = new Float32Array(POOL * 3);
  private size = new Float32Array(POOL);
  private vel = new Float32Array(POOL * 3);
  private life = new Float32Array(POOL);
  private maxLife = new Float32Array(POOL);
  private baseCol = new Float32Array(POOL * 3);
  private next = 0;
  intensity = 1;

  // dust puffs (normal blending, so they read as dust on light wood rather than glow)
  readonly dust: THREE.Points;
  private dPos = new Float32Array(DUST * 3);
  private dCol = new Float32Array(DUST * 4);
  private dSize = new Float32Array(DUST);
  private dVel = new Float32Array(DUST * 3);
  private dLife = new Float32Array(DUST);
  private dMax = new Float32Array(DUST);
  private dBase = new Float32Array(DUST * 4);
  private dNext = 0;

  private rings: Ring[] = [];
  private ringNext = 0;

  constructor() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: sparkleTexture() }, scale: { value: 300 } },
      vertexShader: `
        attribute float size; attribute vec3 color; varying vec3 vColor;
        uniform float scale;
        void main() {
          vColor = color;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * scale / -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform sampler2D map; varying vec3 vColor;
        void main() {
          vec4 t = texture2D(map, gl_PointCoord);
          gl_FragColor = vec4(vColor * t.rgb, t.a * max(max(vColor.r, vColor.g), vColor.b));
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
    this.group.add(this.points);

    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(this.dPos, 3).setUsage(THREE.DynamicDrawUsage));
    dg.setAttribute('color', new THREE.BufferAttribute(this.dCol, 4).setUsage(THREE.DynamicDrawUsage));
    dg.setAttribute('size', new THREE.BufferAttribute(this.dSize, 1).setUsage(THREE.DynamicDrawUsage));
    const dm = new THREE.ShaderMaterial({
      uniforms: { map: { value: puffTexture() }, scale: { value: 300 } },
      vertexShader: `
        attribute float size; attribute vec4 color; varying vec4 vColor;
        uniform float scale;
        void main() {
          vColor = color;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * scale / -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform sampler2D map; varying vec4 vColor;
        void main() {
          vec4 t = texture2D(map, gl_PointCoord);
          float a = t.a * vColor.a;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vColor.rgb, a);
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
    });
    this.dust = new THREE.Points(dg, dm);
    this.dust.frustumCulled = false;
    this.dust.renderOrder = 9;
    this.group.add(this.dust);

    const ringGeo = new THREE.RingGeometry(0.78, 1, 40).rotateX(-Math.PI / 2);
    for (let i = 0; i < RINGS; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: '#fff3d6', transparent: true, opacity: 0, depthWrite: false });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 8;
      this.group.add(mesh);
      this.rings.push({ mesh, mat, t: 0, dur: 0, size: 1 });
    }
  }

  setViewportHeight(h: number): void {
    (this.points.material as THREE.ShaderMaterial).uniforms.scale.value = h * 0.5;
    (this.dust.material as THREE.ShaderMaterial).uniforms.scale.value = h * 0.5;
  }

  /** Low dust puff that spreads outward along the surface (an item landing). */
  puff(at: THREE.Vector3, color: THREE.ColorRepresentation, count: number, strength = 1): void {
    const c = new THREE.Color(color);
    const n = Math.max(1, Math.round(count * this.intensity));
    for (let k = 0; k < n; k++) {
      const i = this.dNext;
      this.dNext = (this.dNext + 1) % DUST;
      const a = (k / n) * Math.PI * 2 + Math.random() * 0.6;
      const sp = (1.5 + Math.random() * 1.1) * strength;
      this.dPos.set([at.x + Math.cos(a) * 0.18, at.y + 0.1, at.z + Math.sin(a) * 0.18], i * 3);
      this.dVel.set([Math.cos(a) * sp, 0.25 + Math.random() * 0.45, Math.sin(a) * sp], i * 3);
      const cc = c.clone().offsetHSL(0, 0, (Math.random() - 0.5) * 0.08);
      this.dBase.set([cc.r, cc.g, cc.b, 0.8 + Math.random() * 0.2], i * 4);
      this.dMax[i] = this.dLife[i] = 0.45 + Math.random() * 0.35;
      this.dSize[i] = 0.55 + Math.random() * 0.35;
    }
  }

  /** Flat ring that expands and fades on the surface. */
  ring(at: THREE.Vector3, color: THREE.ColorRepresentation, size = 0.6, dur = 0.42, opacity = 0.6): void {
    const r = this.rings[this.ringNext];
    this.ringNext = (this.ringNext + 1) % RINGS;
    r.mesh.position.set(at.x, at.y + 0.02, at.z);
    r.mat.color.set(color);
    r.mat.userData.peak = opacity * Math.min(1, 0.4 + this.intensity * 0.6);
    r.t = 0;
    r.dur = dur;
    r.size = size;
    r.mesh.visible = true;
  }

  burst(at: THREE.Vector3, color: THREE.ColorRepresentation, count: number, spread = 0.6): void {
    const c = new THREE.Color(color);
    const n = Math.round(count * this.intensity);
    for (let k = 0; k < n; k++) {
      const i = this.next;
      this.next = (this.next + 1) % POOL;
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * spread;
      this.pos.set([at.x + Math.cos(a) * r * 0.3, at.y + 0.3, at.z + Math.sin(a) * r * 0.3], i * 3);
      this.vel.set([Math.cos(a) * r * 1.6, 1.4 + Math.random() * 1.6, Math.sin(a) * r * 1.6], i * 3);
      const cc = c.clone().lerp(new THREE.Color('#fff6dc'), Math.random() * 0.6);
      this.baseCol.set([cc.r, cc.g, cc.b], i * 3);
      this.maxLife[i] = this.life[i] = 0.6 + Math.random() * 0.5;
      this.size[i] = 0.18 + Math.random() * 0.22;
    }
  }

  update(dt: number): void {
    for (let i = 0; i < POOL; i++) {
      if (this.life[i] <= 0) { if (this.col[i * 3] !== 0) { this.col[i * 3] = this.col[i * 3 + 1] = this.col[i * 3 + 2] = 0; } continue; }
      this.life[i] -= dt;
      const k = Math.max(0, this.life[i] / this.maxLife[i]);
      this.vel[i * 3 + 1] -= 2.6 * dt;
      this.vel[i * 3] *= 1 - 1.8 * dt;
      this.vel[i * 3 + 2] *= 1 - 1.8 * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      const fade = Math.sin(k * Math.PI) * 0.9;
      this.col[i * 3] = this.baseCol[i * 3] * fade;
      this.col[i * 3 + 1] = this.baseCol[i * 3 + 1] * fade;
      this.col[i * 3 + 2] = this.baseCol[i * 3 + 2] * fade;
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
    g.attributes.size.needsUpdate = true;

    let dustAlive = false;
    for (let i = 0; i < DUST; i++) {
      if (this.dLife[i] <= 0) { this.dCol[i * 4 + 3] = 0; continue; }
      dustAlive = true;
      this.dLife[i] -= dt;
      const k = Math.max(0, this.dLife[i] / this.dMax[i]); // 1 -> 0
      const drag = 1 - 3.6 * dt;
      this.dVel[i * 3] *= drag;
      this.dVel[i * 3 + 1] *= 1 - 3 * dt;
      this.dVel[i * 3 + 2] *= drag;
      this.dPos[i * 3] += this.dVel[i * 3] * dt;
      this.dPos[i * 3 + 1] += this.dVel[i * 3 + 1] * dt;
      this.dPos[i * 3 + 2] += this.dVel[i * 3 + 2] * dt;
      this.dSize[i] += dt * 1.1;
      this.dCol[i * 4] = this.dBase[i * 4];
      this.dCol[i * 4 + 1] = this.dBase[i * 4 + 1];
      this.dCol[i * 4 + 2] = this.dBase[i * 4 + 2];
      this.dCol[i * 4 + 3] = this.dBase[i * 4 + 3] * Math.min(1, (1 - k) * 6) * k;
    }
    this.dust.visible = dustAlive;
    if (dustAlive) {
      const d = this.dust.geometry;
      d.attributes.position.needsUpdate = true;
      d.attributes.color.needsUpdate = true;
      d.attributes.size.needsUpdate = true;
    }

    for (const r of this.rings) {
      if (!r.mesh.visible) continue;
      r.t += dt;
      const k = Math.min(1, r.t / r.dur);
      const e = 1 - (1 - k) ** 3;
      r.mesh.scale.setScalar(r.size * (0.35 + 0.75 * e));
      r.mat.opacity = (r.mat.userData.peak as number) * (1 - k) * (1 - k);
      if (k >= 1) r.mesh.visible = false;
    }
  }
}
