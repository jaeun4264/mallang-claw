// 당첨 종이 조각. 인스턴스 메시 하나라 드로우콜은 1이다.
import * as THREE from 'three';

const MAX = 180, O = new THREE.Object3D(), C = new THREE.Color();
interface Bit { p: THREE.Vector3; v: THREE.Vector3; r: THREE.Vector3; w: THREE.Vector3; life: number }
export class Confetti {
  readonly mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.013, 0.019), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false }), MAX);
  private bits: (Bit | null)[] = Array.from({ length: MAX }, () => null);
  private next = 0;
  constructor() {
    this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 6;
    for (let i = 0; i < MAX; i++) { this.mesh.setColorAt(i, C.set('#fff')); this.hide(i); }
  }
  private hide(i: number) { this.bits[i] = null; O.position.set(0, -9, 0); O.scale.setScalar(0); O.updateMatrix(); this.mesh.setMatrixAt(i, O.matrix); }
  burst(x: number, y: number, z: number, n: number, seconds: number, colors: string[]) {
    const r = () => Math.random() - 0.5;
    for (let k = 0; k < n; k++) {
      const i = this.next; this.next = (i + 1) % MAX;
      const a = Math.random() * Math.PI * 2, s = 0.15 + Math.random() * 0.5;
      this.bits[i] = { p: new THREE.Vector3(x + r() * 0.1, y, z + r() * 0.1), v: new THREE.Vector3(Math.cos(a) * s, 1.3 + Math.random() * 1.3, Math.sin(a) * s), r: new THREE.Vector3(r() * 6, r() * 6, r() * 6), w: new THREE.Vector3(r() * 16, r() * 16, r() * 16), life: seconds * (0.7 + Math.random() * 0.5) };
      this.mesh.setColorAt(i, C.set(colors[k % colors.length]));
    }
    this.mesh.instanceColor!.needsUpdate = true; this.mesh.visible = true;
  }
  /** 다음 판을 시작하면 0.3초 만에 사라지게 한다 */
  fade() { for (const b of this.bits) if (b) b.life = Math.min(b.life, 0.3); }
  update(dt: number) {
    if (!this.mesh.visible) return;
    let live = 0;
    this.bits.forEach((b, i) => {
      if (!b) return;
      b.life -= dt;
      if (b.life <= 0) { this.hide(i); return; }
      live++;
      // 종이라서 올라갈 때는 빠르고 내려올 때는 팔랑거리며 느리다
      b.v.y = Math.max(-0.42, b.v.y - 3.4 * dt); b.v.x *= 1 - 1.4 * dt; b.v.z *= 1 - 1.4 * dt;
      b.p.addScaledVector(b.v, dt); b.r.addScaledVector(b.w, dt);
      O.position.copy(b.p); O.rotation.set(b.r.x, b.r.y, b.r.z); O.scale.setScalar(Math.min(1, b.life / 0.3)); O.updateMatrix();
      this.mesh.setMatrixAt(i, O.matrix);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    if (!live) this.mesh.visible = false;
  }
}
