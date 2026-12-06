/**
 * Food prototypes: one merged, vertex-coloured, normalised geometry per food.
 *
 * - Acorn:    Poly by Google "Acorn" (CC-BY 3.0), baked + warmed.
 * - Chestnut: procedural (no suitable free model found).
 * - Mushroom: procedural toadstool (free models were too crude at this size).
 * - Pinecone: Poly by Google "Pinecone" (CC-BY 3.0), baked + tinted olive.
 * - Berries:  Kenney Food Kit "grapes" (CC0), baked + shifted to elderberry.
 *
 * Each has a distinct silhouette so they can be told apart without colour.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { adjustHSL, bakeGeometry, loadGLB, normalizeGeometry } from './assets';

export const FOOD_FOOTPRINT = 0.74;

export const FOOD_ASSETS = {
  acorn: 'food/acorn.glb',
  pinecone: 'food/pinecone.glb',
  berries: 'food/berries.glb',
};

function colorize(geo: THREE.BufferGeometry, fn: (p: THREE.Vector3, n: THREE.Vector3, c: THREE.Color) => void): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.computeVertexNormals();
  const pos = g.attributes.position, nor = g.attributes.normal;
  const colors = new Float32Array(pos.count * 3);
  const p = new THREE.Vector3(), n = new THREE.Vector3(), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i); n.fromBufferAttribute(nor, i);
    fn(p, n, c);
    colors.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.deleteAttribute('uv');
  return g;
}

function lathe(profile: [number, number][], segments: number): THREE.BufferGeometry {
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments);
}

const C = (hex: string) => new THREE.Color(hex);

/** Glossy chestnut: plump teardrop, pale flat base, pointed tip with tuft. */
export function buildChestnut(): THREE.BufferGeometry {
  const body = lathe([
    [0.0, 0.0], [0.24, 0.0], [0.33, 0.03], [0.38, 0.1], [0.40, 0.2], [0.39, 0.32], [0.35, 0.43],
    [0.28, 0.53], [0.19, 0.62], [0.1, 0.69], [0.04, 0.74], [0.0, 0.76],
  ], 11);
  body.scale(1, 1, 0.8); // chestnuts are flattened on one side
  const deep = C('#4a2414'), mid = C('#6a3420'), hi = C('#a2603a'), base = C('#d8bf93'), baseDark = C('#bfa071');
  const b = colorize(body, (p, n, c) => {
    if (p.y < 0.11) c.copy(p.y < 0.03 ? baseDark : base);
    else {
      c.copy(mid).lerp(deep, THREE.MathUtils.clamp((0.35 - p.y) * 1.4, 0, 0.55));
      // glossy highlight facing the light
      const h = Math.max(0, -n.x * 0.45 + n.y * 0.35 + n.z * 0.5 - 0.3);
      c.lerp(hi, Math.min(0.75, h * 1.4));
    }
  });
  const tuft = colorize(new THREE.ConeGeometry(0.045, 0.12, 5).translate(0, 0.8, 0), (_p, _n, c) => c.copy(C('#cdb487')));
  return mergeGeometries([b, tuft])!;
}

/** Storybook toadstool: domed terracotta cap with cream spots. */
export function buildMushroom(): THREE.BufferGeometry {
  const stem = lathe([[0.0, 0], [0.17, 0], [0.19, 0.04], [0.16, 0.16], [0.14, 0.3], [0.13, 0.36], [0, 0.36]], 9);
  const s = colorize(stem, (p, _n, c) => c.copy(C('#efe0c2')).lerp(C('#d9c4a0'), THREE.MathUtils.clamp(0.25 - p.y, 0, 0.25) * 2));
  const cap = lathe([
    [0.0, 0.3], [0.2, 0.31], [0.4, 0.3], [0.47, 0.33], [0.47, 0.38], [0.42, 0.48], [0.32, 0.57], [0.17, 0.63], [0.0, 0.65],
  ], 12);
  const capRed = C('#c4553a'), capDeep = C('#a8402d'), gills = C('#ead2ab');
  const cp = colorize(cap, (p, n, c) => {
    if (n.y < -0.3 || p.y < 0.315) c.copy(gills);
    else c.copy(capRed).lerp(capDeep, THREE.MathUtils.clamp((0.5 - p.y) * 2.2, 0, 0.5));
  });
  const spots: THREE.BufferGeometry[] = [];
  const spotDirs = [[0, 1], [0.95, 0.55], [2.1, 0.62], [3.3, 0.5], [4.4, 0.6], [5.5, 0.55], [1.5, 0.25], [3.9, 0.22]];
  for (const [ang, h] of spotDirs) {
    const g = new THREE.IcosahedronGeometry(h === 1 ? 0.075 : 0.06, 0);
    g.scale(1, 0.35, 1);
    // place on the cap surface: parametric approx of the dome
    const r = h === 1 ? 0 : 0.42 * Math.cos(h * 1.1);
    const y = h === 1 ? 0.645 : 0.38 + 0.25 * Math.sin(h * 1.1);
    const obj = new THREE.Object3D();
    obj.position.set(Math.cos(ang) * r, y, Math.sin(ang) * r);
    obj.lookAt(obj.position.clone().multiplyScalar(2).setY(y + 0.6));
    obj.rotateX(Math.PI / 2);
    obj.updateMatrix();
    g.applyMatrix4(obj.matrix);
    spots.push(colorize(g, (_p, _n, c) => c.copy(C('#f6ead2'))));
  }
  return mergeGeometries([s, cp, ...spots])!;
}

export interface FoodProtos {
  geometries: THREE.BufferGeometry[]; // indexed by FoodType
}

export async function buildFoodProtos(): Promise<FoodProtos> {
  const [acornG, pineG, berryG] = await Promise.all([
    loadGLB(FOOD_ASSETS.acorn), loadGLB(FOOD_ASSETS.pinecone), loadGLB(FOOD_ASSETS.berries),
  ]);

  const acorn = bakeGeometry(acornG.scene, {
    tint: (_n, c) => adjustHSL(c, 0.0, -0.05, 0.02),
  })!;
  const pinecone = bakeGeometry(pineG.scene, {
    // warm brown -> dusty olive-brown so it doesn't read as chestnut/acorn
    tint: (_n, c) => adjustHSL(c, 0.06, -0.12, 0.06),
  })!;
  const berries = bakeGeometry(berryG.scene, {
    tint: (_n, c) => {
      const hsl = { h: 0, s: 0, l: 0 };
      c.getHSL(hsl, THREE.SRGBColorSpace);
      if (hsl.h > 0.6 && hsl.h < 0.9) adjustHSL(c, -0.03, -0.18, -0.04); // purple fruit -> muted elderberry
      else if (hsl.h > 0.2 && hsl.h < 0.5) adjustHSL(c, -0.05, -0.3, 0.0); // leaf -> sage
      else adjustHSL(c, 0, -0.2, 0);
    },
  })!;

  const geos = [
    normalizeGeometry(acorn, FOOD_FOOTPRINT * 0.95),
    normalizeGeometry(buildChestnut(), FOOD_FOOTPRINT * 0.98),
    normalizeGeometry(buildMushroom(), FOOD_FOOTPRINT * 1.0),
    normalizeGeometry(pinecone, FOOD_FOOTPRINT * 0.92),
    normalizeGeometry(berries, FOOD_FOOTPRINT * 0.96),
  ];
  // Pinecones read better lying slightly tilted; acorns upright.
  return { geometries: geos };
}
