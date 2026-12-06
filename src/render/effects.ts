/**
 * Small, tasteful particle bursts (soft sparkles) for collections.
 * One Points object with a fixed pool; no per-frame allocation.
 */
import * as THREE from 'three';

const POOL = 220;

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

export class Effects {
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
  }

  setViewportHeight(h: number): void {
    (this.points.material as THREE.ShaderMaterial).uniforms.scale.value = h * 0.5;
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
  }
}
