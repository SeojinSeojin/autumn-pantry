/**
 * The woodland diorama around the pantry tray.
 *
 * Static props (Kenney Nature Kit, CC0) are baked into vertex colours with a
 * harmonised autumn palette and merged into two meshes: solid props and
 * foliage (which sways gently in a vertex shader). Ground, leaf litter,
 * falling leaves and dust motes are procedural.
 */
import * as THREE from 'three';
import { bakeGeometry, loadAll, makeBakedMaterial } from './assets';
import { buildLeafGeometry, makeBlobTexture } from './boardModel';
import { PALETTE } from './palette';

interface PropSpec { m: string; x: number; z: number; s: number; r?: number; y?: number }

// Hand-arranged composition. Zones used by gameplay in either layout are kept clear.
const PROPS: PropSpec[] = [
  // back row of autumn trees (whole crowns visible along the top edge)
  { m: 'tree_default_fall', x: -10.8, z: -7.6, s: 3.6, r: 0.4 },
  { m: 'tree_oak_fall', x: -3.0, z: -8.0, s: 4.0, r: 1.2 },
  { m: 'tree_fat_fall', x: 2.6, z: -7.9, s: 4.2, r: 2.0 },
  { m: 'tree_detailed_fall', x: 8.4, z: -8.0, s: 4.0, r: 0.7 },
  { m: 'tree_pineRoundA', x: 12.8, z: -6.6, s: 3.8, r: 0.2 },
  { m: 'tree_pineRoundA', x: -14.4, z: -5.0, s: 3.8, r: 1.4 },
  { m: 'tree_pineRoundA', x: -0.2, z: -10.2, s: 4.4, r: 0.8 },
  { m: 'tree_oak_fall', x: 5.6, z: -10.0, s: 4.0, r: 2.2 },
  { m: 'tree_default_fall', x: -6.6, z: -10.4, s: 4.0, r: 2.8 },
  { m: 'tree_oak_fall', x: 14.2, z: -1.6, s: 4.0, r: 2.6 },
  { m: 'tree_fat_fall', x: -14.2, z: 0.8, s: 4.0, r: 0.9 },
  { m: 'tree_default_fall', x: -13.4, z: 7.0, s: 3.4, r: 1.9 },
  { m: 'tree_detailed_fall', x: 13.6, z: 7.0, s: 3.6, r: 3.1 },
  // middle-ground details
  { m: 'stump_old', x: 5.4, z: -6.2, s: 3.6, r: 0.6 },
  { m: 'stump_roundDetailed', x: 9.6, z: -5.8, s: 3.6, r: 1.2 },
  { m: 'log_large', x: -10.0, z: 6.2, s: 2.6, r: 0.5 },
  { m: 'log', x: 10.2, z: -3.9, s: 3.2, r: 1.3 },
  { m: 'log_stack', x: 3.6, z: -5.6, s: 2.2, r: 0.1 },
  { m: 'fence_simple', x: 6.4, z: -6.6, s: 2.2, r: 0.0 },
  { m: 'fence_simple', x: 8.6, z: -6.7, s: 2.2, r: 0.05 },
  { m: 'fence_gate', x: 10.8, z: -6.5, s: 2.2, r: -0.08 },
  { m: 'crop_pumpkin', x: 10.0, z: -1.2, s: 3.6, r: 0.4 },
  { m: 'crop_pumpkin', x: 10.6, z: 1.3, s: 2.8, r: 1.5 },
  { m: 'campfire_logs', x: 11.0, z: 3.6, s: 1.0, r: 0.3 },
  { m: 'rock_largeA', x: 10.4, z: 8.2, s: 2.2, r: 0.9 },
  { m: 'rock_smallA', x: -8.6, z: 8.6, s: 3.0, r: 0.2 },
  { m: 'rock_smallC', x: 5.2, z: 9.4, s: 3.0, r: 1.2 },
  { m: 'stone_smallFlatA', x: -4.9, z: 8.8, s: 3.0, r: 0.2 },
  { m: 'plant_bushDetailed', x: -11.4, z: 1.6, s: 3.6, r: 0.3 },
  { m: 'plant_bushDetailed', x: 12.0, z: 3.0, s: 3.0, r: 1.1 },
  { m: 'plant_bush', x: -2.8, z: 10.6, s: 3.2, r: 0.5 },
  { m: 'plant_bushLarge', x: 3.6, z: 11.2, s: 2.6, r: 2.1 },
  { m: 'plant_bushSmall', x: -6.4, z: -8.2, s: 3.2, r: 0.5 },
  // mushrooms
  { m: 'mushroom_redGroup', x: -5.4, z: 5.2, s: 3.4, r: 0.6 },
  { m: 'mushroom_tanGroup', x: 4.9, z: -5.4, s: 3.0, r: 1.8 },
  { m: 'mushroom_redGroup', x: -8.8, z: -4.0, s: 3.0, r: 2.4 },
  { m: 'mushroom_tanGroup', x: 9.0, z: 5.6, s: 3.0, r: 0.2 },
  { m: 'mushroom_redTall', x: 4.75, z: 4.75, s: 3.0, r: 0.9 },
  { m: 'mushroom_tanTall', x: -4.75, z: -4.85, s: 2.6, r: 0.9 },
  { m: 'mushroom_red', x: -4.7, z: 4.6, s: 2.6, r: 2.9 },
];

// Grass tufts and flowers are scattered procedurally (deterministic) in a ring.
const SCATTER = ['grass_large', 'grass_large', 'grass_leafsLarge', 'flower_yellowA', 'flower_redA', 'flower_purpleA', 'flower_yellowB', 'mushroom_tan', 'stone_smallA'];

const PROP_FILES = [...new Set([...PROPS.map((p) => p.m), ...SCATTER, 'stump_oldTall'])].map((m) => `environment/${m}.glb`);

/** Rectangles (x0, z0, x1, z1) kept free of props (gameplay areas in both layouts). */
const KEEP_CLEAR: [number, number, number, number][] = [
  [-4.6, -4.6, 4.6, 4.6], // board
  [5.0, -4.6, 8.6, 4.6], // landscape tray
  [-8.2, -3.0, -4.4, 3.4], // landscape squirrel + basket
  [-4.6, 4.4, 4.6, 7.6], // portrait tray
  [-4.2, -7.0, 1.6, -4.4], // portrait squirrel + basket
];

function isClear(x: number, z: number, pad = 0.4): boolean {
  return !KEEP_CLEAR.some(([x0, z0, x1, z1]) => x > x0 - pad && x < x1 + pad && z > z0 - pad && z < z1 + pad);
}

/** Art-directed replacement colours for Kenney material names (sRGB). */
const MATERIAL_COLORS: Record<string, string> = {
  grass: '#8a8f55',
  dirt: '#97795a',
  stone: '#aaa49a',
  woodBark: '#6c4a34',
  woodBarkDark: '#4f3a2c',
  woodInner: '#d8b98e',
  wood: '#9a6a46',
  woodDark: '#6b4831',
  woodBirch: '#e6dac4',
  leafsFall: '#d27b3b',
  leafsDark: '#5d6a46',
  colorRed: '#bf563f',
  colorTan: '#d8b58c',
  colorYellow: '#e1b24c',
  colorPurple: '#9c7fa6',
  _defaultMat: '#efe4d0',
};
const CROWN_VARIANTS = ['#d27b3b', '#dda04a', '#c45a34', '#d98c3e', '#b9633a'];

function harmonize(name: string, c: THREE.Color, mesh: THREE.Mesh): void {
  const hex = MATERIAL_COLORS[name];
  if (!hex) return;
  // per-prop variation from world position (deterministic)
  const wp = mesh.getWorldPosition(new THREE.Vector3());
  const h = Math.abs(Math.sin(wp.x * 12.9898 + wp.z * 78.233) * 43758.5453) % 1;
  if (name === 'leafsFall') c.set(CROWN_VARIANTS[Math.floor(h * CROWN_VARIANTS.length)]);
  else c.set(hex);
  c.offsetHSL((h - 0.5) * 0.02, 0, (h - 0.5) * 0.06);
}

const isFoliage = (name: string) => /leafs|grass/i.test(name);

function valueNoise(x: number, z: number): number {
  const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return s - Math.floor(s);
}
function smoothNoise(x: number, z: number): number {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = valueNoise(xi, zi), b = valueNoise(xi + 1, zi), c = valueNoise(xi, zi + 1), d = valueNoise(xi + 1, zi + 1);
  return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
}

function buildGround(): THREE.Mesh {
  const size = 90, seg = 90;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg).rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const moss = new THREE.Color('#8e8a5c'), earth = new THREE.Color('#a68a62'), earth2 = new THREE.Color('#957754');
  const edge = new THREE.Color(PALETTE.fog);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const r = Math.hypot(x * 0.85, z);
    const n = smoothNoise(x * 0.35, z * 0.35) * 0.6 + smoothNoise(x * 1.1, z * 1.1) * 0.4;
    c.copy(moss).lerp(earth, THREE.MathUtils.smoothstep(r, 5, 12));
    c.lerp(earth2, Math.max(0, n - 0.55) * 1.4);
    c.lerp(moss, Math.max(0, 0.35 - n) * 0.9 * (r < 14 ? 1 : 0));
    c.lerp(edge, THREE.MathUtils.smoothstep(r, 17, 30));
    colors.set([c.r, c.g, c.b], i * 3);
    // gentle undulation away from the play area
    pos.setY(i, (n - 0.5) * 0.25 * THREE.MathUtils.smoothstep(r, 6, 12));
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }));
  mesh.position.y = -0.36;
  mesh.receiveShadow = true;
  mesh.name = 'ground';
  return mesh;
}

/** Sway shader patch: displaces foliage vertices by height. */
function addSway(mat: THREE.MeshStandardMaterial, uniforms: { uTime: { value: number }; uSway: { value: number } }): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uSway = uniforms.uSway;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uSway;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 swWorld = modelMatrix * vec4(position, 1.0);
        float swH = max(0.0, swWorld.y + 0.3);
        float swA = uSway * swH * swH * 0.012;
        transformed.x += sin(uTime * 1.3 + swWorld.x * 0.45 + swWorld.z * 0.3) * swA;
        transformed.z += cos(uTime * 1.05 + swWorld.z * 0.5) * swA * 0.6;`);
  };
}

export interface Environment {
  group: THREE.Group;
  update(dt: number, t: number): void;
  /** 0 = deep autumn, 1 = first snow. */
  setSeason(s: number): void;
  setReducedMotion(r: boolean): void;
  setQualityParticles(enabled: boolean): void;
}

export async function createEnvironment(onProgress?: (d: number, t: number) => void): Promise<Environment> {
  const group = new THREE.Group();
  group.name = 'environment';
  const ground = buildGround();
  group.add(ground);

  const { models } = await loadAll(PROP_FILES, onProgress);

  // Build a temporary scene graph of placed props, then bake + merge.
  const placed = new THREE.Group();
  const add = (m: string, x: number, z: number, s: number, r = 0, y = -0.36) => {
    const g = models.get(`environment/${m}.glb`);
    if (!g) return;
    const o = g.scene.clone(true);
    o.position.set(x, y, z);
    o.rotation.y = r;
    o.scale.setScalar(s);
    placed.add(o);
  };
  for (const p of PROPS) add(p.m, p.x, p.z, p.s, p.r ?? 0, p.y ?? -0.36);

  // Hollow-tree home (big old stump) at the back-left.
  add('stump_oldTall', -7.6, -6.6, 6.5, 0.5);

  // Deterministic scatter of grass + flowers.
  let seed = 12345;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let scattered = 0;
  for (let i = 0; i < 400 && scattered < 70; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 4.9 + Math.pow(rnd(), 0.8) * 10;
    const x = Math.cos(a) * r * 1.25, z = Math.sin(a) * r;
    if (!isClear(x, z, 0.3)) continue;
    const m = SCATTER[Math.floor(rnd() * SCATTER.length)];
    add(m, x, z, 2.4 + rnd() * 1.4, rnd() * Math.PI * 2);
    scattered++;
  }
  placed.updateMatrixWorld(true);
  const container = new THREE.Group();
  container.add(placed);

  const solidGeo = bakeGeometry(placed, { tint: harmonize, include: (_m, name) => !isFoliage(name) });
  const foliageGeo = bakeGeometry(placed, { tint: harmonize, include: (_m, name) => isFoliage(name) });

  const solidMat = makeBakedMaterial({ flat: true, roughness: 0.9 });
  const foliageMat = makeBakedMaterial({ flat: true, roughness: 0.95 });
  const sway = { uTime: { value: 0 }, uSway: { value: 1 } };
  addSway(foliageMat, sway);
  if (solidGeo) {
    const m = new THREE.Mesh(solidGeo, solidMat);
    m.castShadow = true; m.receiveShadow = true; m.name = 'props';
    group.add(m);
  }
  if (foliageGeo) {
    const m = new THREE.Mesh(foliageGeo, foliageMat);
    m.castShadow = true; m.receiveShadow = true; m.name = 'foliage';
    group.add(m);
  }
  // Release the source model clones (geometry is shared with the GLTF cache).
  placed.clear();

  // Hollow-tree doorway + a tiny wooden porch so it reads as a home.
  const door = new THREE.Mesh(new THREE.CircleGeometry(0.55, 20), new THREE.MeshStandardMaterial({ color: '#2e1a10', roughness: 1 }));
  door.scale.set(0.82, 1.15, 1);
  door.position.set(-7.6 + Math.sin(0.5) * 1.03, 0.62, -6.6 + Math.cos(0.5) * 1.03);
  door.rotation.y = 0.5;
  group.add(door);
  const porch = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.08, 0.5), new THREE.MeshStandardMaterial({ color: '#8b5a36', roughness: 0.9 }));
  porch.position.set(-7.6 + Math.sin(0.5) * 1.3, 0.04, -6.6 + Math.cos(0.5) * 1.3);
  porch.rotation.y = 0.5;
  porch.castShadow = true; porch.receiveShadow = true;
  group.add(porch);

  // Leaf litter on the ground (instanced, per-instance colour).
  const leafGeo = buildLeafGeometry(0.42);
  const litterMat = new THREE.MeshStandardMaterial({ roughness: 1, side: THREE.DoubleSide });
  const LITTER = 260;
  const litter = new THREE.InstancedMesh(leafGeo, litterMat, LITTER);
  const leafColors = ['#c8632f', '#d9893a', '#b8472c', '#e0a640', '#a8542a', '#cf7a35'].map((h) => new THREE.Color(h));
  const tmp = new THREE.Object3D();
  let li = 0;
  for (let i = 0; i < 2000 && li < LITTER; i++) {
    const x = (rnd() - 0.5) * 34, z = (rnd() - 0.5) * 26;
    if (!isClear(x, z, 0.1) || Math.hypot(x * 0.85, z) > 17) continue;
    tmp.position.set(x, -0.34 + rnd() * 0.02, z);
    tmp.rotation.set((rnd() - 0.5) * 0.4, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.4);
    tmp.scale.setScalar(0.7 + rnd() * 0.8);
    tmp.updateMatrix();
    litter.setMatrixAt(li, tmp.matrix);
    litter.setColorAt(li, leafColors[Math.floor(rnd() * leafColors.length)].clone().offsetHSL(0, -0.1, (rnd() - 0.5) * 0.08));
    li++;
  }
  litter.count = li;
  litter.receiveShadow = true;
  group.add(litter);

  // Falling leaves (and snowflakes late in the season).
  const FALL = 18;
  const fallMat = new THREE.MeshStandardMaterial({ roughness: 1, side: THREE.DoubleSide, transparent: true });
  const falling = new THREE.InstancedMesh(buildLeafGeometry(0.34), fallMat, FALL);
  falling.frustumCulled = false;
  const fallers = Array.from({ length: FALL }, () => ({
    p: new THREE.Vector3((rnd() - 0.5) * 30, rnd() * 14, (rnd() - 0.5) * 22),
    v: 0.35 + rnd() * 0.35, ph: rnd() * 10, spin: 0.6 + rnd(), col: leafColors[Math.floor(rnd() * leafColors.length)],
  }));
  fallers.forEach((f, i) => falling.setColorAt(i, f.col));
  group.add(falling);

  // Dust motes drifting in the sunlight.
  const DUST = 50;
  const dustGeo = new THREE.BufferGeometry();
  const dustPos = new Float32Array(DUST * 3);
  for (let i = 0; i < DUST; i++) dustPos.set([(rnd() - 0.5) * 24, 0.5 + rnd() * 6, (rnd() - 0.5) * 18], i * 3);
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({
    size: 0.12, map: makeBlobTexture('rgba(255,244,214,0.9)', 'rgba(255,244,214,0)'), transparent: true,
    depthWrite: false, opacity: 0.5, sizeAttenuation: true,
  }));
  group.add(dust);

  // Snow cover that fades in late in the season (soft white patches).
  const snowTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    const ctx = c.getContext('2d')!;
    for (let i = 0; i < 420; i++) {
      const x = rnd() * 512, y = rnd() * 512, r = 10 + rnd() * 46;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(255,255,255,${0.35 + rnd() * 0.4})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(3, 3);
    return t;
  })();
  // Lambert (not PBR): this layer covers most of the screen in winter, so per-pixel cost matters.
  const snowMat = new THREE.MeshLambertMaterial({ color: '#f7f9fc', alphaMap: snowTex, transparent: true, opacity: 0, depthWrite: false });
  const snowLayer = new THREE.Mesh(new THREE.CircleGeometry(30, 48).rotateX(-Math.PI / 2), snowMat);
  snowLayer.position.y = -0.335;
  snowLayer.receiveShadow = true;
  snowLayer.renderOrder = -2;
  snowLayer.visible = false;
  group.add(snowLayer);

  let reduced = false;
  let particles = true;
  let season = 0;
  const groundBase = new THREE.Color('#ffffff');
  const frost = new THREE.Color('#dfe6ee');
  const snow = new THREE.Color('#f4f6f8');
  const tmpM = new THREE.Matrix4(), tq = new THREE.Quaternion(), te = new THREE.Euler(), ts = new THREE.Vector3();

  return {
    group,
    setReducedMotion(r) { reduced = r; sway.uSway.value = r ? 0.15 : 1; },
    setQualityParticles(e) { particles = e; falling.visible = e; dust.visible = e; },
    setSeason(s) {
      season = THREE.MathUtils.clamp(s, 0, 1);
      const frostAmt = THREE.MathUtils.smoothstep(season, 0.35, 1);
      (ground.material as THREE.MeshStandardMaterial).color.copy(groundBase).lerp(frost, frostAmt * 0.5);
      foliageMat.color.copy(groundBase).lerp(frost, frostAmt * 0.45);
      foliageMat.emissive.set('#ffffff').multiplyScalar(frostAmt * 0.1);
      solidMat.emissive.set('#ffffff').multiplyScalar(frostAmt * 0.05);
      litterMat.color.copy(groundBase).lerp(frost, frostAmt * 0.5);
      snowMat.opacity = THREE.MathUtils.smoothstep(season, 0.5, 1) * 0.9;
      snowLayer.visible = snowMat.opacity > 0.01;
    },
    update(dt, t) {
      sway.uTime.value = t;
      if (!particles) return;
      const speed = reduced ? 0.25 : 1;
      const snowAmt = THREE.MathUtils.smoothstep(season, 0.6, 1);
      fallers.forEach((f, i) => {
        f.p.y -= f.v * dt * speed;
        f.p.x += Math.sin(t * 0.7 + f.ph) * dt * 0.4 * speed;
        f.p.z += Math.cos(t * 0.5 + f.ph) * dt * 0.2 * speed;
        if (f.p.y < -0.3) {
          f.p.set((rnd() - 0.5) * 30, 12 + rnd() * 3, (rnd() - 0.5) * 22);
          // late season: some leaves become snowflakes
          falling.setColorAt(i, rnd() < snowAmt ? snow : f.col);
          if (falling.instanceColor) falling.instanceColor.needsUpdate = true;
        }
        te.set(Math.sin(t * f.spin + f.ph) * 1.2, t * f.spin * 0.6 + f.ph, Math.cos(t * f.spin * 0.8 + f.ph) * 0.9);
        tq.setFromEuler(te);
        ts.setScalar(1);
        tmpM.compose(f.p, tq, ts);
        falling.setMatrixAt(i, tmpM);
      });
      falling.instanceMatrix.needsUpdate = true;
      const dp = dustGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < DUST; i++) {
        let y = dp.getY(i) + dt * 0.05 * speed;
        if (y > 6.5) y = 0.5;
        dp.setY(i, y);
        dp.setX(i, dp.getX(i) + Math.sin(t * 0.3 + i) * dt * 0.05 * speed);
      }
      dp.needsUpdate = true;
      (dust.material as THREE.PointsMaterial).opacity = 0.35 + Math.sin(t * 0.4) * 0.12;
    },
  };
}
