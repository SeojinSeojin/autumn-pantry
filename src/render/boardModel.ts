/**
 * The wooden puzzle tray: frame, recessed cells, placement highlights,
 * fallen leaves and announced-leaf markers. Cell (x, y) is centred at
 * world (x - (W-1)/2, 0, y - (H-1)/2); the cell floor is at y = 0.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const CELL = 1;

/** Procedural, subtle wood-grain texture (tileable along U). */
export function makeWoodTexture(seed = 1, size = 256): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = size; c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#d8d0c4';
  ctx.fillRect(0, 0, size, size);
  let s = seed * 9301 + 49297;
  const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < 70; i++) {
    const y0 = rnd() * size;
    const amp = 2 + rnd() * 6;
    const freq = 0.01 + rnd() * 0.02;
    const phase = rnd() * 10;
    ctx.strokeStyle = `rgba(${90 + rnd() * 40}, ${60 + rnd() * 30}, ${40 + rnd() * 20}, ${0.05 + rnd() * 0.12})`;
    ctx.lineWidth = 0.6 + rnd() * 2.2;
    ctx.beginPath();
    for (let x = 0; x <= size; x += 4) {
      const y = y0 + Math.sin(x * freq + phase) * amp + Math.sin(x * freq * 3.1 + phase) * amp * 0.25;
      if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // a couple of soft knots
  for (let i = 0; i < 3; i++) {
    const x = rnd() * size, y = rnd() * size, r = 4 + rnd() * 6;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r * 2);
    g.addColorStop(0, 'rgba(80,50,30,0.18)');
    g.addColorStop(1, 'rgba(80,50,30,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.ellipse(x, y, r * 2.4, r, 0, 0, Math.PI * 2); ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function tintGeometry(geo: THREE.BufferGeometry, color: THREE.Color): THREE.BufferGeometry {
  const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) arr.set([color.r, color.g, color.b], i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

/** Soft radial blob texture used for contact shadows and glows. */
export function makeBlobTexture(inner = 'rgba(0,0,0,0.55)', outer = 'rgba(0,0,0,0)'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, inner);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Rounded-square outline/fill texture for cell highlights. */
function makeCellHighlightTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const r = 26;
  const path = (inset: number) => {
    const a = inset, b = 128 - inset;
    ctx.beginPath();
    ctx.moveTo(a + r, a); ctx.lineTo(b - r, a); ctx.quadraticCurveTo(b, a, b, a + r);
    ctx.lineTo(b, b - r); ctx.quadraticCurveTo(b, b, b - r, b); ctx.lineTo(a + r, b);
    ctx.quadraticCurveTo(a, b, a, b - r); ctx.lineTo(a, a + r); ctx.quadraticCurveTo(a, a, a + r, a);
    ctx.closePath();
  };
  path(8);
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.fill();
  ctx.lineWidth = 9;
  ctx.strokeStyle = 'rgba(255,255,255,1)';
  path(10);
  ctx.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A small maple-ish autumn leaf. */
export function buildLeafGeometry(size = 0.8): THREE.BufferGeometry {
  const s = new THREE.Shape();
  // 5-lobed outline in polar form
  const pts: [number, number][] = [];
  const N = 40;
  for (let i = 0; i <= N; i++) {
    const t = (i / N) * Math.PI * 2;
    const lobes = 0.62 + 0.38 * Math.pow(Math.abs(Math.cos(t * 2.5)), 0.6);
    const r = lobes * (0.85 + 0.15 * Math.sin(t)) * 0.5;
    pts.push([Math.cos(t + Math.PI / 2) * r, Math.sin(t + Math.PI / 2) * r]);
  }
  s.moveTo(pts[0][0], pts[0][1]);
  for (const [x, y] of pts.slice(1)) s.lineTo(x, y);
  const geo = new THREE.ShapeGeometry(s, 2);
  // fold along the midrib for a little volume
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i);
    pos.setZ(i, Math.abs(x) * 0.35 + y * y * 0.12);
  }
  geo.rotateX(-Math.PI / 2);
  geo.scale(size, size, size);
  // stem
  const stem = new THREE.CylinderGeometry(0.012, 0.018, 0.22, 4);
  stem.rotateX(Math.PI / 2);
  stem.translate(0, 0.03, 0.5 * size);
  const merged = mergeGeometries([geo.toNonIndexed(), stem.toNonIndexed()])!;
  merged.computeVertexNormals();
  return merged;
}

export interface BoardModel {
  group: THREE.Group;
  /** Soft shadow on the ground under the tray. Kept out of `group` so it stays put while the tray trembles. */
  groundShadow: THREE.Mesh;
  width: number;
  height: number;
  cellCenter(x: number, y: number, out?: THREE.Vector3): THREE.Vector3;
  /** Converts a world-space point on the board plane to fractional cell coords. */
  worldToCell(p: THREE.Vector3): { x: number; y: number };
  setHighlights(cells: readonly (readonly [number, number])[], valid: boolean): void;
  clearHighlights(): void;
  /** Tints the tray wood (Pantry cosmetics): multiply colour + a small emissive lift for pale woods. */
  setTrayStyle(mul: string, lift: string): void;
  /** Gentle pulse on cells (e.g. group about to collect). */
  update(dt: number, t: number): void;
  setLeafMarkers(cells: readonly (readonly [number, number])[]): void;
  leafMarkerPositions(): THREE.Vector3[];
  frameTopY: number;
  halfExtent: number;
}

export function createBoard(width: number, height: number): BoardModel {
  const group = new THREE.Group();
  group.name = 'board';
  const ox = (width - 1) / 2, oz = (height - 1) / 2;
  const frameMargin = 0.42;
  const W = width * CELL + frameMargin * 2;
  const D = height * CELL + frameMargin * 2;

  const woodTex = makeWoodTexture(3);
  woodTex.repeat.set(1, 1);
  const woodMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: woodTex, roughness: 0.82, metalness: 0 });

  // Frame: outer rounded box minus inner well (built as four rails + base slab).
  const parts: THREE.BufferGeometry[] = [];
  const frameCol = new THREE.Color('#946a48');
  const railH = 0.36, railTop = 0.2;
  const base = new RoundedBoxGeometry(W, 0.34, D, 3, 0.14);
  base.translate(0, -0.17 - 0.02, 0);
  parts.push(tintGeometry(base, new THREE.Color('#7f5a3c')));
  const railW = frameMargin + 0.06;
  const rails: [number, number, number, number][] = [
    [0, -D / 2 + railW / 2, W, railW], [0, D / 2 - railW / 2, W, railW],
    [-W / 2 + railW / 2, 0, railW, D - railW * 2 + 0.02], [W / 2 - railW / 2, 0, railW, D - railW * 2 + 0.02],
  ];
  for (const [x, z, w, d] of rails) {
    const r = new RoundedBoxGeometry(w, railH, d, 3, 0.1);
    r.translate(x, railTop - railH / 2, z);
    parts.push(tintGeometry(r, frameCol));
  }
  // Recessed cells: slightly raised rounded tiles with gentle tone variation.
  const tileA = new THREE.Color('#d8ac7a'), tileB = new THREE.Color('#cf9f6c');
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const t = new RoundedBoxGeometry(0.9, 0.08, 0.9, 2, 0.07);
      // rotate UVs of alternate tiles so the grain varies
      if ((x + y) % 2) t.rotateY(Math.PI / 2);
      t.translate(x - ox, -0.04, y - oz);
      const c = ((x + y) % 2 ? tileA : tileB).clone();
      c.offsetHSL((rnd() - 0.5) * 0.012, (rnd() - 0.5) * 0.04, (rnd() - 0.5) * 0.03);
      parts.push(tintGeometry(t, c));
    }
  }
  // Floor between tiles (the "dividers" read as dark grooves)
  const floor = new THREE.BoxGeometry(width * CELL + 0.1, 0.04, height * CELL + 0.1);
  floor.translate(0, -0.1, 0);
  parts.push(tintGeometry(floor, new THREE.Color('#6b4128')));
  const boardGeo = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))!;
  parts.forEach((p) => p.dispose());
  const boardMesh = new THREE.Mesh(boardGeo, woodMat);
  boardMesh.receiveShadow = true;
  boardMesh.castShadow = true;
  boardMesh.name = 'tray';
  group.add(boardMesh);

  // Soft ground shadow under the whole tray.
  const blobTex = makeBlobTexture('rgba(40,22,10,0.5)');
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.35, D * 1.35), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = -0.355;
  shadow.renderOrder = -1;

  // Highlight overlays (one per cell, pooled).
  const hlTex = makeCellHighlightTexture();
  const hlGeo = new THREE.PlaneGeometry(0.98, 0.98).rotateX(-Math.PI / 2);
  const validColor = new THREE.Color('#8fa845'); // soft olive, not white
  const invalidColor = new THREE.Color('#e0735a');
  const hlMat = new THREE.MeshBasicMaterial({ map: hlTex, transparent: true, depthWrite: false, opacity: 0.8, color: validColor });
  const highlights: THREE.Mesh[] = [];
  for (let i = 0; i < 9; i++) {
    const m = new THREE.Mesh(hlGeo, hlMat);
    m.visible = false;
    m.renderOrder = 2;
    group.add(m);
    highlights.push(m);
  }

  // Announced leaf markers: a hovering translucent leaf + faint shadow.
  const leafGeo = buildLeafGeometry(0.62);
  const markerMat = new THREE.MeshStandardMaterial({ color: '#e08a3c', transparent: true, opacity: 0.55, side: THREE.DoubleSide, roughness: 0.9 });
  const markerShadowMat = new THREE.MeshBasicMaterial({ map: makeBlobTexture('rgba(120,50,20,0.45)'), transparent: true, depthWrite: false });
  // Instanced: two draw calls total, however many leaves are announced.
  const markers: { cell: readonly [number, number] }[] = [];
  const shadowGeo = new THREE.PlaneGeometry(0.75, 0.75).rotateX(-Math.PI / 2);
  const markerLeaves = new THREE.InstancedMesh(leafGeo, markerMat, width * height);
  const markerShadows = new THREE.InstancedMesh(shadowGeo, markerShadowMat, width * height);
  markerShadows.renderOrder = 1;
  for (const im of [markerLeaves, markerShadows]) { im.count = 0; im.frustumCulled = false; group.add(im); }
  const dummy = new THREE.Object3D();

  const v = new THREE.Vector3();
  const model: BoardModel = {
    group, groundShadow: shadow, width, height,
    frameTopY: railTop,
    halfExtent: Math.max(W, D) / 2,
    cellCenter(x, y, out = new THREE.Vector3()) {
      return out.set(x - ox, 0, y - oz);
    },
    worldToCell(p) {
      return { x: p.x + ox, y: p.z + oz };
    },
    setHighlights(cells, valid) {
      hlMat.color.copy(valid ? validColor : invalidColor);
      hlMat.opacity = valid ? 0.85 : 0.75;
      highlights.forEach((h, i) => {
        const c = cells[i];
        if (!c || c[0] < 0 || c[1] < 0 || c[0] >= width || c[1] >= height) { h.visible = false; return; }
        h.visible = true;
        h.position.copy(model.cellCenter(c[0], c[1], v)).setY(0.012);
      });
    },
    setTrayStyle(mul, lift) {
      woodMat.color.set(mul);
      woodMat.emissive.set(lift);
    },
    clearHighlights() { highlights.forEach((h) => (h.visible = false)); },
    setLeafMarkers(cells) {
      markers.length = 0;
      for (const cell of cells) markers.push({ cell });
      markerLeaves.count = markerShadows.count = markers.length;
    },
    leafMarkerPositions() {
      return markers.map((m) => model.cellCenter(m.cell[0], m.cell[1]));
    },
    update(_dt, t) {
      if (!markers.length) return;
      markers.forEach((m, i) => {
        const ph = t * 1.3 + i * 1.7;
        model.cellCenter(m.cell[0], m.cell[1], dummy.position);
        dummy.position.y = 1.05 + Math.sin(ph) * 0.12;
        dummy.position.x += Math.sin(ph * 0.7) * 0.08;
        dummy.rotation.set(Math.sin(ph) * 0.35, ph * 0.4, Math.cos(ph * 0.8) * 0.3);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        markerLeaves.setMatrixAt(i, dummy.matrix);
        const s = 0.85 + Math.sin(ph) * 0.08;
        model.cellCenter(m.cell[0], m.cell[1], dummy.position).setY(0.015);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(s, 1, s);
        dummy.updateMatrix();
        markerShadows.setMatrixAt(i, dummy.matrix);
      });
      markerLeaves.instanceMatrix.needsUpdate = true;
      markerShadows.instanceMatrix.needsUpdate = true;
    },
  };
  return model;
}
