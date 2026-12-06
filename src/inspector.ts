/**
 * Development-only asset inspector. Not included in production builds.
 * URL params: ?filter=<substring>  ?cols=<n>  ?anim=<clip>  ?bbox=1
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const files = Object.keys(import.meta.glob('/public/assets/**/*.glb')).map((k) => k.replace('/public', ''));
const params = new URLSearchParams(location.search);
const filter = params.get('filter') ?? '';
const list = files.filter((f) => f.includes(filter));
const cols = Number(params.get('cols')) || Math.ceil(Math.sqrt(list.length));

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#e9dcc3');
scene.add(new THREE.HemisphereLight('#fff4e0', '#8a6a4a', 1.4));
const sun = new THREE.DirectionalLight('#ffe2b8', 2.2);
sun.position.set(5, 10, 6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
const span = cols * 1.4;
Object.assign(sun.shadow.camera, { left: -span, right: span, top: span, bottom: -span });
scene.add(sun);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ color: '#d8c6a6' }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

const camera = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.1, 500);
const rows = Math.ceil(list.length / cols);
camera.position.set(0, rows * 1.6 + 2, rows * 1.6 + 3);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0, 0);
controls.update();

const loader = new GLTFLoader();
const labels = document.getElementById('labels')!;
const mixers: THREE.AnimationMixer[] = [];
const items: { obj: THREE.Object3D; el: HTMLDivElement }[] = [];
const panel = document.getElementById('panel')!;
panel.textContent = `${list.length} models`;

list.forEach((url, i) => {
  loader.load(url, (gltf) => {
    const root = gltf.scene;
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; }
    });
    const box = new THREE.Box3().setFromObject(root);
    const size = box.getSize(new THREE.Vector3());
    const s = 1 / Math.max(size.x, size.y, size.z);
    root.scale.setScalar(s);
    const c = box.getCenter(new THREE.Vector3());
    const holder = new THREE.Group();
    root.position.set(-c.x * s, -box.min.y * s, -c.z * s);
    holder.add(root);
    holder.position.set((i % cols - (cols - 1) / 2) * 1.4, 0, (Math.floor(i / cols) - (rows - 1) / 2) * 1.4);
    scene.add(holder);
    if (params.get('bbox')) scene.add(new THREE.BoxHelper(holder, 0xff0000));
    if (gltf.animations.length) {
      const mixer = new THREE.AnimationMixer(root);
      const clip = THREE.AnimationClip.findByName(gltf.animations, params.get('anim') ?? 'idle') ?? gltf.animations[0];
      mixer.clipAction(clip).play();
      mixers.push(mixer);
    }
    const el = document.createElement('div');
    el.textContent = `${url.split('/').pop()} ${size.x.toFixed(2)}×${size.y.toFixed(2)}×${size.z.toFixed(2)}${gltf.animations.length ? ' [' + gltf.animations.map((a) => a.name).join(',') + ']' : ''}`;
    labels.appendChild(el);
    items.push({ obj: holder, el });
  }, undefined, (e) => console.error('load fail', url, e));
});

const clock = new THREE.Timer();
const v = new THREE.Vector3();
renderer.setAnimationLoop(() => {
  clock.update();
  const dt = clock.getDelta();
  mixers.forEach((m) => m.update(dt));
  controls.update();
  renderer.render(scene, camera);
  for (const it of items) {
    v.copy(it.obj.position); v.z += 0.55;
    v.project(camera);
    it.el.style.left = `${(v.x * 0.5 + 0.5) * innerWidth}px`;
    it.el.style.top = `${(-v.y * 0.5 + 0.5) * innerHeight}px`;
  }
});
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight);
});
(window as unknown as { __ready: () => boolean }).__ready = () => items.length === list.length;
