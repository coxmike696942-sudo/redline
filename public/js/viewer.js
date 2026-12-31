// The turntable for the game's own vehicle and soldier models.
import { ACESFilmicToneMapping, AmbientLight, Box3, Color, DirectionalLight, Group, HemisphereLight, Mesh, CircleGeometry, PCFShadowMap, PerspectiveCamera, Scene, ShadowMaterial, SRGBColorSpace, Vector3, WebGLRenderer, GLTFLoader, OrbitControls } from '../vendor/three.js';

export class Viewer {
  constructor(canvas) {
    const r = this.r = new WebGLRenderer({ canvas, antialias: true, alpha: true });
    r.outputColorSpace = SRGBColorSpace; r.toneMapping = ACESFilmicToneMapping; r.toneMappingExposure = 1.35; r.shadowMap.enabled = true; r.shadowMap.type = PCFShadowMap;
    this.scene = new Scene(); this.cam = new PerspectiveCamera(28, 1, .1, 100); this.cam.position.set(4.6, 2.5, 5.4);
    this.scene.add(new HemisphereLight(new Color('#f4f7ea'), new Color('#4d5938'), 2.4), new AmbientLight('#ffffff', .4));
    const sun = new DirectionalLight('#fff3da', 4.2); sun.position.set(-4, 6, 3.5); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.radius = 5;
    Object.assign(sun.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3 }); this.scene.add(sun);
    const floor = new Mesh(new CircleGeometry(5, 48), new ShadowMaterial({ opacity: .38 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; this.scene.add(floor);
    this.stand = new Group(); this.scene.add(this.stand);
    this.hands = new OrbitControls(this.cam, canvas); Object.assign(this.hands, { enablePan: false, enableZoom: false, enableDamping: true, maxPolarAngle: 1.5, minPolarAngle: .5 });
    this.hands.target.set(0, .6, 0); this.hands.addEventListener('change', () => this.wake());
    canvas.style.touchAction = 'pan-y';
    this.kept = new Map(); this.loader = new GLTFLoader(); this.still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    new ResizeObserver(() => this.size()).observe(canvas.parentElement); this.size();
  }
  size() { const b = this.r.domElement.parentElement.getBoundingClientRect(); if (!b.width) return; this.r.setPixelRatio(Math.min(devicePixelRatio, 2)); this.r.setSize(b.width, b.height, false); this.cam.aspect = b.width / b.height; this.cam.fov = this.cam.aspect < 1.1 ? 24 : 18; this.cam.updateProjectionMatrix(); this.wake(); }
  // p: 0 before the section comes in, 1 when it has gone; the model drives in and the turntable follows the page
  pose(p) { this.stand.position.x = -5.5 * (1 - Math.min(1, p / .34)) ** 3; this.stand.rotation.y += (p - (this.p ?? p)) * 5; this.p = p; this.wake(); }
  turn(by) { this.stand.rotation.y += by; this.wake(); }
  async show(name) {
    this.want = name;
    if (!this.kept.has(name)) this.kept.set(name, this.loader.loadAsync(`/models/${name}.glb`).then(g => {
      const o = g.scene, box = new Box3().setFromObject(o), size = box.getSize(new Vector3()), k = 2.7 / Math.max(size.x, size.z, size.y * 1.45);
      o.scale.multiplyScalar(k); const b = new Box3().setFromObject(o), c = b.getCenter(new Vector3()); o.position.sub(new Vector3(c.x, b.min.y, c.z));
      o.traverse(m => { if (m.isMesh) { m.castShadow = m.receiveShadow = true; } }); o.userData.tall = size.y * k; return o;
    }).catch(e => { this.kept.delete(name); throw e; }));
    const o = await this.kept.get(name); if (this.want !== name) return;
    this.stand.clear(); this.stand.add(o); this.hands.target.set(0, o.userData.tall * .45, 0); this.wake();
  }
  wake() { if (!this.on) { this.on = true; requestAnimationFrame(() => { this.on = false; this.hands.update(); this.r.render(this.scene, this.cam); }); } }
}
