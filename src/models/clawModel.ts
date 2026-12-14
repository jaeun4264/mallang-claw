// 보이는 크레인: 레일 대차, 줄, 집게 머리, 발 3개. 위치는 물리 결과를 그대로 받는다.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MACHINE } from '../config/balance.ts';
import type { MachineConfig } from '../config/balance.ts';
import { CABLE_Y, FINGER_PAD, FINGER_PATH, HINGE_R, HINGE_Y } from '../claw/sim.ts';
import { glbUrl } from './dollMesh.ts';
import { dentUniforms } from './plush.ts';

const steel = () => new THREE.MeshStandardMaterial({ color: '#d9dde2', metalness: 0.95, roughness: 0.22 });

function fingerGeometry(): THREE.BufferGeometry {
  // 관절에서 발끝까지 휘는 띠. 위는 가는 팔, 아래는 넓은 판
  const curve = new THREE.CatmullRomCurve3(FINGER_PATH.map(([x, y]) => new THREE.Vector3(x, y, 0)), false, 'catmullrom', 0.35);
  const N = 28, pos: number[] = [], ind: number[] = [], ring = 8;
  for (let i = 0; i <= N; i++) {
    const t = i / N, p = curve.getPoint(t), tan = curve.getTangent(t), n = new THREE.Vector3(-tan.y, tan.x, 0);
    const w = THREE.MathUtils.lerp(0.0065, FINGER_PAD.halfW, THREE.MathUtils.smoothstep(t, 0.42, 0.72)) * (1 - 0.35 * THREE.MathUtils.smoothstep(t, 0.9, 1)), h = THREE.MathUtils.lerp(0.0055, 0.0032, t);
    for (let k = 0; k < ring; k++) {
      const a = (k / ring) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), sq = 0.55;
      const x = Math.sign(c) * Math.abs(c) ** sq * w, y = Math.sign(s) * Math.abs(s) ** sq * h;
      pos.push(p.x + n.x * y, p.y + n.y * y, x);
    }
  }
  for (let i = 0; i < N; i++) for (let k = 0; k < ring; k++) { const a = i * ring + k, b = i * ring + ((k + 1) % ring); ind.push(a, a + ring, b, b, a + ring, b + ring); }
  const e = N * ring; for (let k = 1; k < ring - 1; k++) { ind.push(0, k, k + 1); ind.push(e, e + k + 1, e + k); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(ind); g.computeVertexNormals();
  return g;
}
const cyl = (r0: number, r1: number, h: number, y: number, seg = 28) => new THREE.CylinderGeometry(r0, r1, h, seg).translate(0, y, 0);

export class ClawView {
  readonly group = new THREE.Group();
  readonly head = new THREE.Group();
  readonly fingers: THREE.Group[] = [];
  private bridge = new THREE.Group();
  private trolley = new THREE.Group();
  private cable: THREE.Mesh;
  private static SEG = 18;
  private k = 1;
  /** 기계에 맞는 집게 크기 */
  setMachine(cfg: MachineConfig) { this.k = cfg.clawScale; for (const g of [this.head, ...this.fingers]) g.scale.setScalar(this.k); }

  constructor() {
    const metal = steel(), dark = new THREE.MeshStandardMaterial({ color: '#39424d', metalness: 0.6, roughness: 0.45 }), red = new THREE.MeshStandardMaterial({ color: '#E4533D', roughness: 0.35, metalness: 0.1 });
    // 머리: 돔 + 몸통 + 관절 고리
    const dome = new THREE.Mesh(mergeGeometries([new THREE.SphereGeometry(0.037, 32, 14, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.62, 1).translate(0, 0.016, 0), cyl(0.037, 0.037, 0.018, 0.007)])!, red);
    const body = new THREE.Mesh(mergeGeometries([cyl(0.0385, 0.0385, 0.005, -0.003), cyl(0.03, 0.026, 0.03, -0.02), cyl(0.007, 0.01, 0.018, 0.044, 14), new THREE.TorusGeometry(0.007, 0.002, 8, 18).translate(0, 0.054, 0)])!, metal);
    this.head.add(dome, body);
    const fg = fingerGeometry();
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + Math.PI / 2;
      const knuckle = new THREE.Mesh(new THREE.CylinderGeometry(0.0075, 0.0075, 0.021, 14).rotateX(Math.PI / 2), dark);
      knuckle.position.set(Math.cos(a) * HINGE_R, HINGE_Y, -Math.sin(a) * HINGE_R); knuckle.rotation.y = a;
      this.head.add(knuckle);
      const f = new THREE.Group(); f.add(new THREE.Mesh(fg, metal)); this.fingers.push(f); this.group.add(f);
    }
    // 레일
    const { halfW: W, halfD: D, railY: Y } = MACHINE;
    const rails = new THREE.Mesh(mergeGeometries([new THREE.BoxGeometry(0.018, 0.022, D * 2), new THREE.BoxGeometry(0.018, 0.022, D * 2)].map((g, i) => g.translate(i ? W - 0.02 : -W + 0.02, Y + 0.045, 0)))!, metal);
    this.bridge.add(new THREE.Mesh(mergeGeometries([new THREE.BoxGeometry(W * 2 - 0.02, 0.016, 0.016).translate(0, Y + 0.045, 0.026), new THREE.BoxGeometry(W * 2 - 0.02, 0.016, 0.016).translate(0, Y + 0.045, -0.026)])!, metal));
    this.trolley.add(new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.036, 0.082).translate(0, Y + 0.038, 0), dark), new THREE.Mesh(cyl(0.016, 0.02, 0.016, Y + 0.013), metal));
    const cg = new THREE.BufferGeometry(), n = ClawView.SEG + 1;
    cg.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(n * 6 * 3), 3));
    cg.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(n * 6 * 3), 3));
    const ind: number[] = [];
    for (let i = 0; i < n - 1; i++) for (let k = 0; k < 6; k++) { const a = i * 6 + k, b = i * 6 + ((k + 1) % 6); ind.push(a, b, a + 6, b, b + 6, a + 6); }
    cg.setIndex(ind);
    this.cable = new THREE.Mesh(cg, new THREE.MeshStandardMaterial({ color: '#2b3138', roughness: 0.6 }));
    this.cable.frustumCulled = false;
    this.group.add(rails, this.bridge, this.trolley, this.head, this.cable);
    this.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    // 조명이 레일 바로 위에 있어 레일 그림자가 벽을 뒤덮는다
    for (const g of [rails, this.bridge, this.trolley]) g.traverse((o) => { o.castShadow = false; });
    void this.loadGlb();
  }

  private async loadGlb() {
    const swap = async (name: string, into: THREE.Group[]) => {
      const u = glbUrl(name);
      if (!u) return;
      try { const g = await new GLTFLoader().loadAsync(u); for (const t of into) { t.clear(); const c = g.scene.clone(true); c.traverse((o) => { o.castShadow = o.receiveShadow = true; }); t.add(c); } } catch (e) { console.warn(`${name}.glb를 읽지 못했습니다`, e); }
    };
    await swap('claw_head', [this.head]);
    await swap('claw_finger', this.fingers);
  }

  setRails(on: boolean) { this.bridge.visible = this.trolley.visible = on; }
  /** carriage: 레일 위치, cableLen: 풀린 줄 길이 */
  update(cx: number, cz: number, cableLen: number) {
    this.bridge.position.z = cz;
    this.trolley.position.set(cx, 0, cz);
    const top = V1.set(cx, MACHINE.railY, cz), end = V2.set(0, (CABLE_Y + 0.004) * this.k, 0).applyQuaternion(this.head.quaternion).add(this.head.position);
    const d = top.distanceTo(end), slack = Math.max(0, cableLen - d - 0.004), sag = Math.sqrt(slack * Math.max(d, 0.05) * 0.4) * Math.min(1, slack / 0.02);
    const pos = this.cable.geometry.getAttribute('position') as THREE.BufferAttribute, nor = this.cable.geometry.getAttribute('normal') as THREE.BufferAttribute;
    for (let i = 0; i <= ClawView.SEG; i++) {
      const t = i / ClawView.SEG, b = Math.sin(t * Math.PI) * sag;
      const x = top.x + (end.x - top.x) * t + b, y = top.y + (end.y - top.y) * t, z = top.z + (end.z - top.z) * t + b * 0.35;
      for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); pos.setXYZ(i * 6 + k, x + c * 0.0026, y, z + s * 0.0026); nor.setXYZ(i * 6 + k, c, 0, s); }
    }
    pos.needsUpdate = nor.needsUpdate = true;
    // 천이 눌리는 자리 = 발의 아래 세 마디
    this.fingers.forEach((f, i) => {
      for (let k = 0; k < 3; k++) {
        const a = FINGER_PATH[k + 1], b = FINGER_PATH[k + 2], j = i * 3 + k;
        dentUniforms.uDentA.value[j].set(a[0] * this.k, a[1] * this.k, 0).applyQuaternion(f.quaternion).add(f.position);
        dentUniforms.uDentB.value[j].set(b[0] * this.k, b[1] * this.k, 0).applyQuaternion(f.quaternion).add(f.position);
      }
    });
  }
}
const V1 = new THREE.Vector3(), V2 = new THREE.Vector3();
