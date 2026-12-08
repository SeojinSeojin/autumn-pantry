/**
 * Renders every food item (board, tray, dragged, flying) with one
 * InstancedMesh per food type, plus translucent ghosts for placement
 * previews and instanced soft contact shadows.
 */
import * as THREE from 'three';
import { makeBlobTexture } from './boardModel';

export interface FoodItem {
  type: number;
  position: THREE.Vector3;
  /** Uniform scale (1 = board size). */
  scale: number;
  /** Extra squash/stretch on Y (1 = none). */
  stretch: number;
  rotY: number;
  tiltX: number;
  tiltZ: number;
  /** Height of the surface below the item, for the contact shadow. */
  groundY: number;
  visible: boolean;
  ghost: boolean;
  shadow: boolean;
}

const CAPACITY = 96;

export class FoodRenderer {
  readonly group = new THREE.Group();
  private solid: THREE.InstancedMesh[] = [];
  private ghosts: THREE.InstancedMesh[] = [];
  private shadows: THREE.InstancedMesh;
  private items = new Set<FoodItem>();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private s = new THREE.Vector3();
  private p = new THREE.Vector3();
  readonly material: THREE.MeshStandardMaterial;
  readonly ghostMaterial: THREE.MeshStandardMaterial;
  /** While the tray wobbles: its transform, applied to the items resting on it (and their shadows). */
  boardTransform: THREE.Matrix4 | null = null;
  boardItems: ReadonlySet<FoodItem> | null = null;

  constructor(geometries: THREE.BufferGeometry[]) {
    this.group.name = 'food';
    this.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0 });
    this.ghostMaterial = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.7, transparent: true, opacity: 0.5, depthWrite: false,
      
    });
    geometries.forEach((g) => {
      const mesh = new THREE.InstancedMesh(g, this.material, CAPACITY);
      // one shadow per item: the soft contact blob below (it also shows height while carried), no sun shadow
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.solid.push(mesh);
      const gm = new THREE.InstancedMesh(g, this.ghostMaterial, 12);
      gm.count = 0;
      gm.frustumCulled = false;
      gm.renderOrder = 3;
      this.ghosts.push(gm);
      this.group.add(mesh, gm);
    });
    const blob = new THREE.MeshBasicMaterial({ map: makeBlobTexture('rgba(45,25,12,0.6)'), transparent: true, depthWrite: false });
    this.shadows = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), blob, CAPACITY * 2);
    this.shadows.count = 0;
    this.shadows.frustumCulled = false;
    this.shadows.renderOrder = 1;
    this.group.add(this.shadows);
  }

  create(type: number, position?: THREE.Vector3): FoodItem {
    const item: FoodItem = {
      type, position: position ? position.clone() : new THREE.Vector3(), scale: 1, stretch: 1,
      rotY: 0, tiltX: 0, tiltZ: 0, groundY: 0, visible: true, ghost: false, shadow: true,
    };
    this.items.add(item);
    return item;
  }

  remove(item: FoodItem): void { this.items.delete(item); }

  clear(): void { this.items.clear(); }

  get size(): number { return this.items.size; }

  update(): void {
    const counts = new Array(this.solid.length).fill(0);
    const gcounts = new Array(this.solid.length).fill(0);
    let sc = 0;
    for (const it of this.items) {
      if (!it.visible || it.scale <= 0.001) continue;
      this.e.set(it.tiltX, it.rotY, it.tiltZ);
      this.q.setFromEuler(this.e);
      this.s.set(it.scale / Math.sqrt(it.stretch), it.scale * it.stretch, it.scale / Math.sqrt(it.stretch));
      this.m.compose(it.position, this.q, this.s);
      const onBoard = this.boardTransform !== null && this.boardItems !== null && this.boardItems.has(it);
      if (onBoard) this.m.premultiply(this.boardTransform!);
      if (it.ghost) {
        const mesh = this.ghosts[it.type];
        if (gcounts[it.type] < mesh.instanceMatrix.count) mesh.setMatrixAt(gcounts[it.type]++, this.m);
      } else {
        const mesh = this.solid[it.type];
        if (counts[it.type] < CAPACITY) mesh.setMatrixAt(counts[it.type]++, this.m);
      }
      if (it.shadow && !it.ghost && sc < CAPACITY * 2) {
        const h = Math.max(0, it.position.y - it.groundY);
        const fade = Math.max(0.25, 1 - h * 0.35);
        const size = it.scale * 0.95 * fade;
        this.p.set(it.position.x + h * 0.08, it.groundY + 0.006, it.position.z + h * 0.06);
        this.m.makeScale(size, 1, size).setPosition(this.p);
        if (onBoard) this.m.premultiply(this.boardTransform!);
        this.shadows.setMatrixAt(sc++, this.m);
      }
    }
    this.solid.forEach((mesh, i) => { mesh.count = counts[i]; mesh.instanceMatrix.needsUpdate = true; });
    this.ghosts.forEach((mesh, i) => { mesh.count = gcounts[i]; mesh.instanceMatrix.needsUpdate = true; });
    this.shadows.count = sc;
    this.shadows.instanceMatrix.needsUpdate = true;
  }
}
