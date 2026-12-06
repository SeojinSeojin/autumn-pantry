/**
 * Asset loading and preparation.
 *
 * Models from different sources (Kenney, Poly by Google, Grab3D) use
 * different material setups (unlit, palette textures, PBR). To unify the
 * look and minimise draw calls, static props are "baked": material colour and
 * texture colour are sampled into a per-vertex colour attribute and geometry
 * is merged, so dozens of props render with one shared matte material.
 */
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const loader = new GLTFLoader();
const cache = new Map<string, Promise<GLTF>>();

export function assetUrl(path: string): string {
  return `${import.meta.env.BASE_URL}assets/${path}`;
}

export function loadGLB(path: string): Promise<GLTF> {
  let p = cache.get(path);
  if (!p) {
    p = loader.loadAsync(assetUrl(path)).catch((err) => {
      cache.delete(path);
      throw new Error(`Failed to load ${path}: ${err?.message ?? err}`);
    });
    cache.set(path, p);
  }
  return p;
}

/** Progress-reporting batch loader; failures are collected, not fatal. */
export async function loadAll(
  paths: string[],
  onProgress?: (done: number, total: number) => void,
): Promise<{ models: Map<string, GLTF>; failed: string[] }> {
  const models = new Map<string, GLTF>();
  const failed: string[] = [];
  let done = 0;
  await Promise.all(paths.map(async (p) => {
    try {
      models.set(p, await loadGLB(p));
    } catch (e) {
      console.error(e);
      failed.push(p);
    }
    done++;
    onProgress?.(done, paths.length);
  }));
  return { models, failed };
}

// ---------------------------------------------------------------------------
// Texture sampling for colour baking

const imageDataCache = new WeakMap<object, ImageData | null>();

function getImageData(tex: THREE.Texture): ImageData | null {
  const img = tex.image as (CanvasImageSource & { width: number; height: number }) | undefined;
  if (!img) return null;
  if (imageDataCache.has(img)) return imageDataCache.get(img)!;
  let data: ImageData | null = null;
  try {
    const w = Math.min(256, img.width), h = Math.min(256, img.height);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, w, h);
    data = ctx.getImageData(0, 0, w, h);
  } catch {
    data = null;
  }
  imageDataCache.set(img, data);
  return data;
}

const _uv = new THREE.Vector2();
function sampleTexture(tex: THREE.Texture, data: ImageData, u: number, v: number, out: THREE.Color): void {
  _uv.set(u, v);
  tex.updateMatrix();
  _uv.applyMatrix3(tex.matrix);
  let x = _uv.x - Math.floor(_uv.x);
  let y = _uv.y - Math.floor(_uv.y);
  if (tex.flipY) y = 1 - y;
  const px = Math.min(data.width - 1, Math.floor(x * data.width));
  const py = Math.min(data.height - 1, Math.floor(y * data.height));
  const i = (py * data.width + px) * 4;
  out.setRGB(data.data[i] / 255, data.data[i + 1] / 255, data.data[i + 2] / 255, THREE.SRGBColorSpace);
}

export interface BakeOptions {
  /** Per-material colour override/tint. `mesh` allows per-prop variation. */
  tint?: (materialName: string, color: THREE.Color, mesh: THREE.Mesh) => void;
  /** Filter which meshes to include. */
  include?: (mesh: THREE.Mesh, materialName: string) => boolean;
}

/**
 * Converts an object hierarchy into a single non-indexed geometry with
 * position, normal and color attributes (world transforms applied relative
 * to `object`'s parent space).
 */
export function bakeGeometry(object: THREE.Object3D, opts: BakeOptions = {}): THREE.BufferGeometry | null {
  object.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4();
  if (object.parent) inv.copy(object.parent.matrixWorld).invert();
  const parts: THREE.BufferGeometry[] = [];
  const col = new THREE.Color();
  const texCol = new THREE.Color();
  object.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const src = mesh.geometry;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const groups = src.groups.length ? src.groups : [{ start: 0, count: src.index ? src.index.count : src.attributes.position.count, materialIndex: 0 }];
    for (const g of groups) {
      const mat = mats[g.materialIndex ?? 0] as THREE.MeshStandardMaterial;
      const name = mat?.name ?? '';
      if (opts.include && !opts.include(mesh, name)) continue;
      let geo = src.index ? src.toNonIndexed() : src.clone();
      // restrict to this group's range (indices map 1:1 after toNonIndexed)
      const start = g.start;
      const count = g.count;
      const sub = new THREE.BufferGeometry();
      for (const attrName of ['position', 'normal', 'uv', 'color']) {
        const a = geo.getAttribute(attrName) as THREE.BufferAttribute | undefined;
        if (!a) continue;
        const arr = new Float32Array(count * a.itemSize);
        for (let i = 0; i < count; i++) {
          for (let k = 0; k < a.itemSize; k++) {
            arr[i * a.itemSize + k] = a.getComponent(start + i, k);
          }
        }
        sub.setAttribute(attrName, new THREE.BufferAttribute(arr, a.itemSize));
      }
      geo.dispose();
      geo = sub;
      if (!geo.getAttribute('normal')) geo.computeVertexNormals();
      const m = new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld);
      geo.applyMatrix4(m);
      const n = geo.attributes.position.count;
      const colors = new Float32Array(n * 3);
      const base = new THREE.Color(1, 1, 1);
      if (mat && 'color' in mat && mat.color) base.copy(mat.color);
      const map = mat?.map ?? null;
      const data = map ? getImageData(map) : null;
      const uv = geo.getAttribute('uv');
      const vcol = geo.getAttribute('color');
      for (let i = 0; i < n; i++) {
        col.copy(base);
        if (map && data && uv) {
          sampleTexture(map, data, uv.getX(i), uv.getY(i), texCol);
          col.multiply(texCol);
        }
        if (vcol) col.multiply(texCol.setRGB(vcol.getX(i), vcol.getY(i), vcol.getZ(i)));
        opts.tint?.(name, col, mesh);
        colors[i * 3] = col.r; colors[i * 3 + 1] = col.g; colors[i * 3 + 2] = col.b;
      }
      const out = new THREE.BufferGeometry();
      out.setAttribute('position', geo.getAttribute('position'));
      out.setAttribute('normal', geo.getAttribute('normal'));
      out.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      parts.push(out);
    }
  });
  if (!parts.length) return null;
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

/**
 * Normalises a geometry: centres it on X/Z, puts its base on y=0 and scales
 * it so its largest horizontal extent equals `size` (or height when
 * `byHeight`).
 */
export function normalizeGeometry(geo: THREE.BufferGeometry, size: number, byHeight = false): THREE.BufferGeometry {
  geo.computeBoundingBox();
  const b = geo.boundingBox!;
  const c = b.getCenter(new THREE.Vector3());
  geo.translate(-c.x, -b.min.y, -c.z);
  const s = byHeight ? size / (b.max.y - b.min.y) : size / Math.max(b.max.x - b.min.x, b.max.z - b.min.z);
  geo.scale(s, s, s);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/** Shared matte material for all baked vertex-coloured geometry. */
export function makeBakedMaterial(opts: { flat?: boolean; roughness?: number } = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: opts.roughness ?? 0.85,
    metalness: 0,
    flatShading: opts.flat ?? false,
  });
}

/** Adjusts a colour in HSL space (used to harmonise asset palettes). */
export function adjustHSL(c: THREE.Color, dh: number, ds: number, dl: number): THREE.Color {
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl, THREE.SRGBColorSpace);
  c.setHSL((hsl.h + dh + 1) % 1, THREE.MathUtils.clamp(hsl.s + ds, 0, 1), THREE.MathUtils.clamp(hsl.l + dl, 0, 1), THREE.SRGBColorSpace);
  return c;
}

export function disposeObject(obj: THREE.Object3D): void {
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
    const mats = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
    for (const mat of mats) {
      for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
      mat.dispose();
    }
  });
}
