// 화면: 장면, 조명, 카메라, 물리 결과 보간.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MACHINE } from '../config/balance.ts';
import type { LightTheme, MachineKind } from '../config/balance.ts';
import { TICK } from '../claw/sim.ts';
import type { ClawSim, Doll } from '../claw/sim.ts';
import { ClawView } from '../models/clawModel.ts';
import { DollView } from '../models/dollMesh.ts';
import type { DollAsset } from '../models/dollMesh.ts';
import { MachineView } from '../models/machine.ts';
import { Confetti } from '../models/confetti.ts';
import type { ViewMode } from './types.ts';

interface Track { body: { translation(): THREE.Vector3Like; rotation(): THREE.QuaternionLike }; p0: THREE.Vector3; p1: THREE.Vector3; q0: THREE.Quaternion; q1: THREE.Quaternion }
const FWD = new THREE.Vector3(0, 0, 1), P = new THREE.Vector3(), Q = new THREE.Quaternion();

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(32, 1, 0.1, 12);
  readonly machine = new MachineView();
  readonly claw = new ClawView();
  readonly confetti = new Confetti();
  mode: ViewMode = 'front';
  /** 카메라 좌우 각도 (조이스틱 방향을 화면 기준으로 돌릴 때 쓴다) */
  yaw = 0;
  private yawT = 0; private pitch = 0.2; private pitchT = 0.2; private dist = 3; private look = new THREE.Vector3(0, 0.45, 0);
  private drag = { x: 0, y: 0 };
  private views = new Map<number, { doll: Doll; view: DollView; tracks: Track[]; flash: boolean }>();
  private clawTracks: Track[] = [];
  private rail = { x0: 0, x1: 0, z0: 0, z1: 0, c0: 0, c1: 0 };
  private dot: THREE.Mesh;
  private shake = 0;
  private focus = 0;

  private assets: Partial<Record<MachineKind, Map<string, DollAsset>>>;
  constructor(canvas: HTMLCanvasElement, assets: Partial<Record<MachineKind, Map<string, DollAsset>>>) {
    this.assets = assets;
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }));
    r.setPixelRatio(Math.min(devicePixelRatio, 2));
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.02;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    const env = new THREE.PMREMGenerator(r);
    this.scene.environment = env.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.42;
    this.scene.background = new THREE.Color('#16202d');
    const key = new THREE.SpotLight('#FFF0D6', 3.1, 4, 1.02, 0.6, 0.9);
    key.position.set(0.1, MACHINE.ceilingY - 0.015, 0.24); key.target.position.set(0, 0, -0.02);
    key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.camera.near = 0.1; key.shadow.camera.far = 2.2; key.shadow.bias = -0.0004; key.shadow.normalBias = 0.004; key.shadow.radius = 4;
    const fill = new THREE.PointLight('#FFE3C0', 0.8, 3, 1.5); fill.position.set(-0.2, 0.95, 0.75);
    const street = new THREE.DirectionalLight('#8fb4e0', 0.55); street.position.set(-2, 2, 3);
    this.scene.add(key, key.target, fill, street, this.machine.group, this.claw.group, this.confetti.mesh);
    // 조준점: 흔들리는 집게 머리가 지금 가리키는 자리
    this.dot = new THREE.Mesh(new THREE.RingGeometry(0.009, 0.0135, 28), new THREE.MeshBasicMaterial({ color: '#ff2f2f', transparent: true, opacity: 0.9, depthTest: false, side: THREE.DoubleSide, toneMapped: false }));
    this.dot.add(new THREE.Mesh(new THREE.CircleGeometry(0.0035, 16), this.dot.material));
    this.dot.renderOrder = 8; this.dot.visible = false; this.scene.add(this.dot);
    this.resize();
    addEventListener('resize', () => this.resize());
    // 화면을 끌어 둘러보기
    let id = -1, lx = 0, ly = 0;
    canvas.addEventListener('pointerdown', (e) => { id = e.pointerId; lx = e.clientX; ly = e.clientY; canvas.setPointerCapture(id); });
    canvas.addEventListener('pointermove', (e) => { if (e.pointerId !== id) return; this.drag.x = THREE.MathUtils.clamp(this.drag.x - (e.clientX - lx) * 0.006, -1.2, 1.2); this.drag.y = THREE.MathUtils.clamp(this.drag.y + (e.clientY - ly) * 0.004, -0.2, 0.7); lx = e.clientX; ly = e.clientY; });
    const up = (e: PointerEvent) => { if (e.pointerId === id) id = -1; };
    canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
  setMode(m: ViewMode) { this.mode = m; this.drag.x = this.drag.y = 0; }

  private track(body: Track['body']): Track { const t = body.translation(), q = body.rotation(); const p = new THREE.Vector3(t.x, t.y, t.z), r = new THREE.Quaternion(q.x, q.y, q.z, q.w); return { body, p0: p, p1: p.clone(), q0: r, q1: r.clone() }; }
  /** 새 물리 세계를 연결한다 */
  attach(sim: ClawSim) {
    for (const [uid] of this.views) this.drop(uid);
    this.machine.setKind(sim.kind); this.claw.setMachine(sim.cfg);
    this.clawTracks = [this.track(sim.head), ...sim.fingers.map((f) => this.track(f))];
    this.sync(sim); this.sync(sim);
  }
  private drop(uid: number) { const v = this.views.get(uid)!; this.scene.remove(v.view.group); v.view.dispose(); this.views.delete(uid); }

  /** 물리 한 틱마다 부른다 */
  sync(sim: ClawSim) {
    const live = new Set(sim.dolls.map((d) => d.uid));
    for (const uid of [...this.views.keys()]) if (!live.has(uid)) this.drop(uid);
    for (const d of sim.dolls) if (!this.views.has(d.uid)) {
      const view = new DollView(this.assets[sim.kind]!.get(d.spec.id)!, d.gold);
      this.scene.add(view.group);
      this.views.set(d.uid, { doll: d, view, tracks: d.bodies.map((b) => this.track(b)), flash: false });
    }
    const go = (t: Track) => { t.p0.copy(t.p1); t.q0.copy(t.q1); t.p1.copy(t.body.translation()); const q = t.body.rotation(); t.q1.set(q.x, q.y, q.z, q.w); };
    this.clawTracks.forEach(go);
    for (const v of this.views.values()) v.tracks.forEach(go);
    const r = this.rail; r.x0 = r.x1; r.z0 = r.z1; r.c0 = r.c1; r.x1 = sim.carriage.x; r.z1 = sim.carriage.z; r.c1 = sim.cable;
  }

  /** 방금 금색이 된 인형을 다시 그린다. flash면 번쩍인다 */
  regild(d: Doll, flash: boolean) {
    const v = this.views.get(d.uid); if (!v) return;
    this.scene.remove(v.view.group); v.view.dispose();
    v.view = new DollView(v.view.asset, d.gold); v.flash = flash; this.scene.add(v.view.group);
  }
  setLight(l: LightTheme) { this.machine.setLight(l.bulbs); (this.dot.material as THREE.MeshBasicMaterial).color.set(l.laser); }
  bump(a: number) { this.shake = Math.max(this.shake, a); }

  render(alpha: number, t: number, dt: number, sim: ClawSim, input: { x: number; z: number }, pressed: boolean, reduced: boolean, laser: boolean) {
    const [h, ...f] = this.clawTracks;
    this.claw.head.position.lerpVectors(h.p0, h.p1, alpha); this.claw.head.quaternion.slerpQuaternions(h.q0, h.q1, alpha);
    f.forEach((k, i) => { this.claw.fingers[i].position.lerpVectors(k.p0, k.p1, alpha); this.claw.fingers[i].quaternion.slerpQuaternions(k.q0, k.q1, alpha); });
    const r = this.rail, m = THREE.MathUtils.lerp;
    this.claw.update(m(r.x0, r.x1, alpha), m(r.z0, r.z1, alpha), m(r.c0, r.c1, alpha));
    for (const v of this.views.values()) { v.tracks.forEach((k, i) => v.view.setBone(i, P.lerpVectors(k.p0, k.p1, alpha), Q.slerpQuaternions(k.q0, k.q1, alpha))); v.view.shine(t, reduced, v.flash); }
    this.confetti.update(dt);
    this.dot.visible = laser && (sim.phase === 'aim' || (sim.phase === 'lower' && sim.cable < 0.5));
    if (this.dot.visible) {
      const hp = this.claw.head.position, hit = sim.castDown(hp.x, hp.y - 0.22 * sim.cfg.clawScale, hp.z);
      this.dot.position.set(hp.x, hit.y + 0.003, hp.z); P.set(hit.nx, hit.ny, hit.nz); this.dot.quaternion.setFromUnitVectors(FWD, P);
    }
    this.machine.update(t, dt, input, pressed, reduced);
    this.moveCamera(dt, sim, reduced);
    this.renderer.render(this.scene, this.camera);
  }

  private moveCamera(dt: number, sim: ClawSim, reduced: boolean) {
    const asp = this.camera.aspect, tall = asp < 0.8;
    const base = { front: [0, 0.2], left: [-Math.PI / 2, 0.14], right: [Math.PI / 2, 0.14], top: [0, 1.32] }[this.mode];
    this.yawT = base[0] + this.drag.x; this.pitchT = base[1] + this.drag.y;
    const k = 1 - Math.exp(-dt * (reduced ? 30 : 7));
    this.yaw += (this.yawT - this.yaw) * k; this.pitch += (this.pitchT - this.pitch) * k;
    // 세로 화면은 폭, 가로 화면은 높이가 기준
    const half = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const want = Math.max((tall ? 0.52 : 0.61) / half, (tall ? 0.56 : 0.6) / (half * asp)) + 0.36;
    const busy = sim.phase === 'close' || sim.phase === 'lift' || sim.phase === 'top';
    this.focus += ((busy && !reduced ? 1 : 0) - this.focus) * (1 - Math.exp(-dt * 2.6));
    this.dist += (want * (1 - 0.13 * this.focus) - this.dist) * k;
    const hp = this.claw.head.position, ly = (tall ? 0.36 : 0.44) - (this.mode === 'top' ? 0.16 : 0);
    P.set(hp.x * 0.35 * this.focus, ly + (hp.y - 0.1 - ly) * 0.3 * this.focus, hp.z * 0.3 * this.focus);
    this.look.lerp(P, k);
    const cp = Math.cos(this.pitch);
    this.camera.position.set(Math.sin(this.yaw) * cp, Math.sin(this.pitch), Math.cos(this.yaw) * cp).multiplyScalar(this.dist).add(this.look);
    this.camera.lookAt(this.look);
    const above = this.pitch > 0.62;
    this.machine.setRoof(!above); this.claw.setRails(!above);
    this.shake *= Math.exp(-dt * 9);
    if (!reduced && this.shake > 1e-4) { this.camera.position.x += (Math.random() - 0.5) * this.shake; this.camera.position.y += (Math.random() - 0.5) * this.shake; }
  }

  /** 도감 그림 */
  thumbnail(id: string, boxed = false): string {
    const S = 320, rt = new THREE.WebGLRenderTarget(S, S, { samples: 4 }), sc = new THREE.Scene();
    sc.environment = this.scene.environment; sc.environmentIntensity = 0.5;
    const l = new THREE.DirectionalLight('#FFF3E0', 1.9); l.position.set(1, 2, 2.4); sc.add(l);
    const v = new DollView((boxed ? this.assets.box! : this.assets.plush!.get(id) ? this.assets.plush! : this.assets.big!).get(id)!); v.rest(); sc.add(v.group);
    const b = new THREE.Box3(), bs = v.asset.spec.box; if (bs) b.set(new THREE.Vector3(...bs.half).negate(), new THREE.Vector3(...bs.half));
    for (const y of v.asset.layers) { y.geo.computeBoundingBox(); b.union(y.geo.boundingBox!); }
    b.min.multiplyScalar(v.asset.spec.big?.scale ?? 1); b.max.multiplyScalar(v.asset.spec.big?.scale ?? 1);
    const c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3()), cam = new THREE.PerspectiveCamera(24, 1, 0.05, 5);
    cam.position.copy(c).add(new THREE.Vector3(0.42, 0.3, 1).normalize().multiplyScalar(Math.max(s.x, s.y, s.z) * 3.2)); cam.lookAt(c);
    const r = this.renderer, old = r.getRenderTarget(), bg = new THREE.Color(), ba = r.getClearAlpha(); r.getClearColor(bg);
    // 렌더 타깃에는 톤매핑과 sRGB가 적용되지 않으므로 직접 바꾼다
    r.setRenderTarget(rt); r.setClearColor(0, 0); r.clear(); r.render(sc, cam);
    const px = new Uint8Array(S * S * 4); r.readRenderTargetPixels(rt, 0, 0, S, S, px);
    r.setRenderTarget(old); r.setClearColor(bg, ba); rt.dispose(); v.dispose();
    const cv = document.createElement('canvas'); cv.width = cv.height = S; const x = cv.getContext('2d')!, im = x.createImageData(S, S);
    const g = (n: number) => { const u = n / 255; return 255 * (u <= 0.0031308 ? 12.92 * u : 1.055 * u ** (1 / 2.4) - 0.055); };
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const a = ((S - 1 - j) * S + i) * 4, o = (j * S + i) * 4, al = px[a + 3] / 255 || 1; for (let q = 0; q < 3; q++) im.data[o + q] = g(Math.min(255, px[a + q] / al)); im.data[o + 3] = px[a + 3]; }
    x.putImageData(im, 0, 0);
    return cv.toDataURL('image/png');
  }
}
export { TICK, MACHINE };
