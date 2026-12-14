// 뽑기 기계와 주변 골목. cabinet.glb가 있으면 바깥 장식만 그것으로 바꾼다.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MACHINE, MACHINES } from '../config/balance.ts';
import type { MachineKind } from '../config/balance.ts';
import { glbUrl } from './dollMesh.ts';

const { halfW: W, halfD: D, ceilingY: H, chute: C, binY, baseY } = MACHINE;
/** 기계마다 다른 겉모습: 몸체 색, 간판, 뒷벽 */
const LOOK: Record<MachineKind, { body: string; sign: string; wall: string; top: string; low: string }> = {
  plush: { body: '#E4533D', sign: '말랑 뽑기방', wall: '말랑', top: '#BFE3DA', low: '#FFE2C4' },
  box: { body: '#2F8C7C', sign: '인형 상자 뽑기', wall: '상자', top: '#FBE3A0', low: '#FFE2C4' },
  big: { body: '#E09A1F', sign: '대형 인형 뽑기', wall: '대형', top: '#F6C3B4', low: '#FFF1DC' },
};
const rbox = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, r = 0.012) => {
  const g = new RoundedBoxGeometry(x1 - x0, y1 - y0, z1 - z0, 3, Math.min(r, (x1 - x0) / 2.01, (y1 - y0) / 2.01, (z1 - z0) / 2.01)).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return g;
};
const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
function canvasTex(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
const FONT = '"Pretendard","Apple SD Gothic Neo","Malgun Gothic",sans-serif';

export class MachineView {
  readonly group = new THREE.Group();
  private stick = new THREE.Group();
  private button: THREE.Mesh;
  private bulbs: THREE.InstancedMesh;
  private roof = new THREE.Group();
  private party = 0;
  private door: THREE.Mesh;
  private doorV = 0;
  private kind: MachineKind = 'plush';
  private bodyMats: THREE.MeshStandardMaterial[] = [];
  private signMats: { map: THREE.Texture | null; needsUpdate: boolean }[] = [];
  private wallMat = new THREE.MeshStandardMaterial({ roughness: 0.9 });
  private chutes = new Map<MachineKind, THREE.Group>();
  private tex = new Map<string, THREE.Texture>();
  /** 배출구 통로 자리. 하부장이 여기로 튀어나오면 그리지 않는다 */
  private holeLo = { value: new THREE.Vector3() }; private holeHi = { value: new THREE.Vector3() };

  constructor() {
    const red = new THREE.MeshStandardMaterial({ color: '#E4533D', roughness: 0.32, metalness: 0.05 });
    const cream = new THREE.MeshStandardMaterial({ color: '#FFF1DC', roughness: 0.75 });
    const chrome = new THREE.MeshStandardMaterial({ color: '#cfd4da', roughness: 0.25, metalness: 0.9 });
    const dark = new THREE.MeshStandardMaterial({ color: '#1E2A38', roughness: 0.7 });
    const add = (g: THREE.BufferGeometry, m: THREE.Material, cast = false, to: THREE.Object3D = this.group) => { const o = new THREE.Mesh(g, m); o.castShadow = cast; o.receiveShadow = true; to.add(o); return o; };
    const shell = new THREE.Group(); this.group.add(shell);

    // 안쪽: 바닥(배출구만 뚫림), 뒷벽, 통로
    const floorTex = canvasTex(256, 256, (c) => { c.fillStyle = '#F7DDB8'; c.fillRect(0, 0, 256, 256); c.fillStyle = '#F2CFA2'; for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if ((i + j) % 2) c.fillRect(i * 64, j * 64, 64, 64); });
    floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping; floorTex.repeat.set(2.4, 2);
    const floorMat = new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.85 }), duct = new THREE.MeshStandardMaterial({ color: '#8a6f63', roughness: 0.9 });
    const acrylic = new THREE.MeshStandardMaterial({ color: '#bfe9ff', transparent: true, opacity: 0.2, roughness: 0.08, depthWrite: false }), yellow = new THREE.MeshStandardMaterial({ color: '#F9C846', roughness: 0.4 });
    // 배출구 크기가 기계마다 달라 바닥, 통로, 칸막이(투명 아크릴 + 노란 테두리)를 따로 만든다
    for (const kind of ['plush', 'big'] as const) {
      const { chute: C, chuteWallH } = MACHINES[kind], g = new THREE.Group(); this.group.add(g); this.chutes.set(kind, g);
      add(mergeGeometries([box(C.maxX, W, -0.03, 0, -D, D), box(-W, C.maxX, -0.03, 0, -D, C.minZ)])!, floorMat, false, g);
      add(mergeGeometries([box(C.maxX, C.maxX + 0.01, binY, -0.03, C.minZ, D), box(-W, C.maxX, binY, -0.03, C.minZ - 0.01, C.minZ), box(-W - 0.01, -W, binY, 0, C.minZ, D), box(-W, C.maxX, binY - 0.02, binY, C.minZ, D)])!, duct, false, g);
      add(mergeGeometries([box(C.maxX, C.maxX + 0.012, 0, chuteWallH - 0.008, C.minZ, D), box(-W, C.maxX + 0.012, 0, chuteWallH - 0.008, C.minZ - 0.012, C.minZ)])!, acrylic, false, g).receiveShadow = false;
      add(mergeGeometries([rbox(C.maxX - 0.002, C.maxX + 0.014, chuteWallH - 0.012, chuteWallH, C.minZ - 0.014, D, 0.004), rbox(-W, C.maxX + 0.014, chuteWallH - 0.012, chuteWallH, C.minZ - 0.014, C.minZ + 0.002, 0.004)])!, yellow, true, g);
    }
    this.addBody(red);
    add(box(-W, W, -0.02, H, -D - 0.02, -D), this.wallMat);
    // 바깥: 기둥, 지붕, 하부장
    const p = 0.034, X = W + p, Z = D + p;
    add(mergeGeometries([
      rbox(-X, -W, -0.02, H, D, Z), rbox(W, X, -0.02, H, D, Z), rbox(-X, -W, -0.02, H, -Z, -D), rbox(W, X, -0.02, H, -Z, -D),
    ])!, red, true, shell);
    add(mergeGeometries([rbox(C.maxX + 0.01, X, baseY + 0.06, -0.03, -Z, D - 0.002, 0.02), rbox(-X, C.maxX + 0.02, baseY + 0.06, -0.03, -Z, C.minZ - 0.012, 0.02), rbox(-X, C.maxX + 0.02, baseY + 0.06, binY - 0.02, -Z, D - 0.002, 0.02), rbox(-X, -W - 0.01, baseY + 0.06, -0.03, -Z, D - 0.002, 0.01),
      // 앞판은 상품 출구 자리를 비운다
      rbox(C.maxX - 0.02, X, baseY + 0.06, -0.03, D, Z), rbox(-X, C.maxX + 0.01, baseY + 0.06, binY - 0.0, D, Z), rbox(-X, C.maxX + 0.01, -0.15, -0.03, D, Z), rbox(-X, C.minX + 0.03, binY - 0.02, -0.12, D, Z)])!, red, false, shell);
    add(rbox(-X - 0.015, X + 0.015, baseY, baseY + 0.08, -Z, Z + 0.015), dark, false, shell);
    add(rbox(-X - 0.02, X + 0.02, H, H + 0.2, -Z - 0.01, Z + 0.03, 0.03), red, false, this.roof);
    shell.add(this.roof);
    // 크롬 테
    add(mergeGeometries([rbox(-X - 0.004, X + 0.004, -0.034, -0.018, D + 0.004, Z + 0.006, 0.004)])!, chrome, false, shell);
    add(rbox(-X - 0.004, X + 0.004, H - 0.012, H + 0.004, D + 0.004, Z + 0.008, 0.004), chrome, false, this.roof);

    // 유리: 안이 잘 보이는 것이 먼저. 사선 반사만 옅게
    const glare = canvasTex(512, 512, (c) => { c.clearRect(0, 0, 512, 512); const g = c.createLinearGradient(0, 0, 512, 512); for (const [a, o] of [[0, 0], [0.16, 0], [0.19, 0.1], [0.3, 0.07], [0.33, 0], [0.37, 0], [0.385, 0.06], [0.42, 0.04], [0.43, 0], [1, 0]]) g.addColorStop(a, `rgba(255,255,255,${o})`); c.fillStyle = g; c.fillRect(0, 0, 512, 512); });
    const glass = new THREE.MeshBasicMaterial({ map: glare, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    const pane = (w: number, h: number, x: number, y: number, z: number, ry: number) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), glass); m.position.set(x, y, z); m.rotation.y = ry; m.renderOrder = 5; shell.add(m); };
    pane(W * 2, H, 0, H / 2, D + 0.016, 0); pane(D * 2, H, W + 0.016, H / 2, 0, Math.PI / 2); pane(D * 2, H, -W - 0.016, H / 2, 0, -Math.PI / 2);

    // 간판
    const signMat = new THREE.MeshBasicMaterial({ toneMapped: false }); this.signMats.push(signMat);
    const signM = add(new THREE.PlaneGeometry(W * 2 - 0.06, 0.142), signMat, false, this.roof);
    signM.position.set(0, H + 0.1, Z + 0.032);
    // 전구
    const pts: [number, number][] = [];
    for (let i = 0; i <= 15; i++) { const x = -W + 0.005 + (i / 15) * (W * 2 - 0.01); pts.push([x, H + 0.186], [x, H + 0.014]); }
    this.bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.0085, 12, 8), new THREE.MeshBasicMaterial({ toneMapped: false }), pts.length);
    pts.forEach(([x, y], i) => this.bulbs.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, y, Z + 0.032)));
    this.roof.add(this.bulbs);
    // 안쪽 조명 막대
    for (const s of [-1, 1]) add(rbox(s * (W - 0.012) - 0.006, s * (W - 0.012) + 0.006, 0.0, H, D - 0.02, D - 0.008, 0.005), new THREE.MeshBasicMaterial({ color: '#FFF6DF' }), false, shell);

    // 조작부
    const panel = new THREE.Group(); panel.position.set(0.12, -0.085, Z + 0.06); panel.rotation.x = 0.24; shell.add(panel);
    add(rbox(-0.33, 0.33, -0.05, 0, -0.07, 0.09, 0.02), cream, false, panel);
    add(new THREE.CylinderGeometry(0.036, 0.042, 0.01, 28).translate(-0.16, 0.004, 0.01), dark, false, panel);
    this.stick.position.set(-0.16, 0.006, 0.01); panel.add(this.stick);
    add(new THREE.CylinderGeometry(0.006, 0.007, 0.075, 12).translate(0, 0.036, 0), chrome, false, this.stick);
    add(new THREE.SphereGeometry(0.021, 24, 16).translate(0, 0.08, 0), new THREE.MeshStandardMaterial({ color: '#E4533D', roughness: 0.32 }), false, this.stick);
    add(new THREE.CylinderGeometry(0.046, 0.05, 0.012, 32).translate(0.13, 0.004, 0.01), chrome, false, panel);
    this.button = add(new THREE.SphereGeometry(0.038, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.62, 1), new THREE.MeshStandardMaterial({ color: '#F9C846', roughness: 0.25, emissive: '#F9A826', emissiveIntensity: 0.25 }), false, panel);
    this.button.position.set(0.13, 0.008, 0.01);

    // 상품 출구 문 (위쪽 경첩)
    const dw = C.maxX - C.minX - 0.04, dh = binY * -1 - 0.15;
    this.door = add(new THREE.BoxGeometry(dw, dh, 0.006).translate(0, -dh / 2, 0), new THREE.MeshStandardMaterial({ color: '#9fb7c4', transparent: true, opacity: 0.4, roughness: 0.15 }), false, shell);
    this.door.position.set((C.minX + C.maxX) / 2 + 0.01, -0.15, Z - 0.01);

    this.buildStreet();
    this.setBulbs(0);
    this.setKind('plush');
    const u = glbUrl('cabinet');
    if (u) new GLTFLoader().loadAsync(u).then(({ scene }) => {
      shell.visible = false;
      scene.traverse((o) => { o.receiveShadow = true; });
      this.group.add(scene, this.door, ...shell.children.filter(o => o.renderOrder === 5));
      // 내장 GLB의 움직이는 부품은 기존 피벗으로 옮겨 시점 전환과 조작을 유지한다.
      const meshes: THREE.Mesh[] = [];
      scene.traverse(o => { if (o instanceof THREE.Mesh) meshes.push(o); });
      const parts = (prefix: string) => meshes.filter(o => o.name.startsWith(prefix + '_'));
      if (parts('roof').length) {
        this.group.add(this.roof);
        this.roof.clear().add(...parts('roof'), this.bulbs);
        this.bulbs.position.z = 0.002;
      }
      if (parts('stick').length) {
        this.group.add(this.stick);
        this.stick.clear().position.set(-0.03, -0.071, 0.49);
        for (const o of parts('stick')) {
          o.position.sub(this.stick.position);
          this.stick.add(o);
        }
      }
      // 몸체 색과 간판은 기계마다 바뀐다. 조이스틱과 버튼은 늘 토마토색
      for (const o of [...parts('stick'), ...parts('button')]) o.material = (o.material as THREE.Material).clone();
      for (const o of meshes) {
        const m = o.material as THREE.MeshStandardMaterial;
        if (m.map) { if (!this.signMats.includes(m)) { this.glbSign = m.map; this.signMats.push(m); } }
        else if (o.name.startsWith('frame_') || o.name.startsWith('roof_')) { if (m.color.r > 0.6 && m.color.g < 0.2 && !this.bodyMats.includes(m)) this.addBody(m); }
      }
      this.setKind(this.kind);
      const button = parts('button')[0];
      if (button instanceof THREE.Mesh) {
        this.button = button;
        button.geometry.translate(0, -0.008, 0);
        button.position.y = 0.008;
      }
    }).catch((e) => console.warn('cabinet.glb를 읽지 못했습니다', e));
  }

  private addBody(m: THREE.MeshStandardMaterial) {
    this.bodyMats.push(m);
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { uHoleLo: this.holeLo, uHoleHi: this.holeHi });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n varying vec3 vHole;').replace('#include <project_vertex>', '#include <project_vertex>\n vHole = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n varying vec3 vHole; uniform vec3 uHoleLo, uHoleHi;').replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n if (all(greaterThan(vHole, uHoleLo)) && all(lessThan(vHole, uHoleHi))) discard;');
    };
    m.needsUpdate = true;
  }
  private glbSign: THREE.Texture | null = null;
  /** 그림은 처음 쓸 때 한 번만 그린다 */
  private cached(key: string, make: () => THREE.Texture) { let t = this.tex.get(key); if (!t) this.tex.set(key, (t = make())); return t; }
  setKind(kind: MachineKind) {
    this.kind = kind;
    const k = LOOK[kind];
    for (const [n, g] of this.chutes) g.visible = n === (kind === 'big' ? 'big' : 'plush');
    const ch = MACHINES[kind].chute;
    this.holeLo.value.set(ch.minX - 0.001, binY, ch.minZ - 0.001); this.holeHi.value.set(ch.maxX + 0.001, 0.01, D - 0.003);
    for (const m of this.bodyMats) m.color.set(k.body);
    this.wallMat.map = this.cached('wall' + kind, () => canvasTex(1024, 1024, (c) => {
      const g = c.createLinearGradient(0, 0, 0, 1024); g.addColorStop(0, k.top); g.addColorStop(0.62, '#FFF1DC'); g.addColorStop(1, k.low); c.fillStyle = g; c.fillRect(0, 0, 1024, 1024);
      // 햇살 무늬
      c.save(); c.translate(512, 620); c.fillStyle = 'rgba(255,255,255,.34)'; for (let i = 0; i < 18; i++) { c.rotate((Math.PI * 2) / 18); c.beginPath(); c.moveTo(0, 0); c.lineTo(900, -80); c.lineTo(900, 80); c.fill(); } c.restore();
      c.globalAlpha = 0.9; c.fillStyle = k.body; c.beginPath(); c.arc(512, 620, 150, 0, 7); c.fill(); c.globalAlpha = 1;
      c.fillStyle = '#FFF4E0'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `900 118px ${FONT}`; c.fillText(k.wall, 512, 626);
    }));
    this.wallMat.needsUpdate = true;
    this.signMats.forEach((m, i) => {
      // GLB 간판 그림은 '말랑 뽑기방'이다. 다른 기계는 같은 자리에 새로 그린다 (GLB는 그림 위아래가 반대)
      m.map = i > 0 && kind === 'plush' && this.glbSign ? this.glbSign : this.cached(`sign${kind}${i > 0}`, () => {
        const t = canvasTex(1024, i > 0 ? 160 : 190, (c) => {
          const h = c.canvas.height; c.fillStyle = '#FFF4E0'; c.fillRect(0, 0, 1024, h); c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `900 118px ${FONT}`;
          c.fillStyle = '#1E2A38'; c.fillText(k.sign, 518, h / 2 + 11); c.fillStyle = k.body; c.fillText(k.sign, 512, h / 2 + 5);
        });
        if (i > 0 && this.glbSign) { const s = this.glbSign; t.flipY = !s.flipY; t.wrapS = s.wrapS; t.wrapT = s.wrapT; t.repeat.copy(s.repeat); t.offset.copy(s.offset); t.channel = s.channel; }
        return t;
      });
      m.needsUpdate = true;
    });
  }

  private buildStreet() {
    // 보도블록 바닥과 밤 골목 배경
    const tile = canvasTex(512, 512, (c) => { c.fillStyle = '#46566a'; c.fillRect(0, 0, 512, 512); for (let j = 0; j < 8; j++) for (let i = -1; i < 5; i++) { const v = 78 + ((i * 37 + j * 71) % 17); c.fillStyle = `rgb(${v - 8},${v + 8},${v + 28})`; c.fillRect(i * 128 + (j % 2) * 64 + 2, j * 64 + 2, 124, 60); } });
    tile.wrapS = tile.wrapT = THREE.RepeatWrapping; tile.repeat.set(5, 5);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(4.5, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: tile, roughness: 0.95 }));
    ground.position.y = baseY; this.group.add(ground);
    const back = canvasTex(2048, 1024, (c) => {
      const g = c.createLinearGradient(0, 0, 0, 1024); g.addColorStop(0, '#16202d'); g.addColorStop(0.45, '#2c3d52'); g.addColorStop(0.62, '#6a5a64'); g.addColorStop(0.72, '#2a3647'); g.addColorStop(1, '#1b2532'); c.fillStyle = g; c.fillRect(0, 0, 2048, 1024);
      let r = 7; const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647);
      c.filter = 'blur(7px)';
      for (let i = 0; i < 30; i++) { const w = 70 + rnd() * 130, h = 180 + rnd() * 260, x = i * 70 - 20; c.fillStyle = `rgba(${22 + rnd() * 14},${30 + rnd() * 14},${42 + rnd() * 16},1)`; c.fillRect(x, 700 - h, w, h + 400); for (let k = 0; k < 5; k++) if (rnd() > 0.45) { c.fillStyle = ['rgba(249,200,70,.55)', 'rgba(255,236,200,.5)', 'rgba(124,198,178,.4)'][Math.floor(rnd() * 3)]; c.fillRect(x + 12 + rnd() * (w - 34), 720 - h + rnd() * h * 0.8, 14, 20); } }
      c.filter = 'blur(12px)';
      for (let i = 0; i < 26; i++) { c.fillStyle = ['rgba(249,200,70,.4)', 'rgba(228,83,61,.36)', 'rgba(255,240,210,.4)', 'rgba(124,198,178,.32)'][i % 4]; c.beginPath(); c.arc(rnd() * 2048, 560 + rnd() * 150, 12 + rnd() * 20, 0, 7); c.fill(); }
    });
    const sky = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 4.4, 6, 48, 1, true), new THREE.MeshBasicMaterial({ map: back, side: THREE.BackSide, fog: false, toneMapped: false }));
    sky.position.y = 0.9; this.group.add(sky);
  }

  private bulbColors = ['#FFF4E0', '#F9C846'];
  /** 인형을 옮긴 비율만큼 왼쪽부터 켠다. null이면 평소처럼 일렁인다 */
  fill: number | null = null;
  setLight(colors: string[]) { this.bulbColors = colors; this.setBulbs(0); }
  private setBulbs(t: number) {
    const c = new THREE.Color();
    for (let i = 0; i < this.bulbs.count; i++) {
      const k = this.fill !== null ? (Math.floor(i / 2) / 15 <= this.fill ? 1.15 : -0.25) : this.party > 0 ? (Math.floor(t * 12 + i) % 3 === 0 ? 1 : 0.3) : 0.62 + 0.38 * Math.sin(t * 1.6 + i * 0.8);
      this.bulbs.setColorAt(i, c.set(this.bulbColors[(i + Math.floor(i / 2)) % this.bulbColors.length]).multiplyScalar(0.45 + k * 0.75));
    }
    this.bulbs.instanceColor!.needsUpdate = true;
  }
  /** 위에서 내려다볼 때는 지붕을 걷어 안이 보이게 한다 */
  setRoof(on: boolean) { this.roof.visible = on; }
  celebrate(seconds: number) { this.party = seconds; this.doorV = -6; }
  update(t: number, dt: number, input: { x: number; z: number }, pressed: boolean, reduced: boolean) {
    this.party = Math.max(0, this.party - dt);
    if (!reduced) this.setBulbs(t);
    const k = 1 - Math.exp(-dt * 22);
    this.stick.rotation.x += (input.z * 0.42 - this.stick.rotation.x) * k; this.stick.rotation.z += (-input.x * 0.42 - this.stick.rotation.z) * k;
    this.button.position.y += ((pressed ? -0.004 : 0.008) - this.button.position.y) * k;
// 상품 문: 밀렸다가 스프링처럼 돌아와 덜렁거린다
    this.doorV += (-this.door.rotation.x * 90 - this.doorV * 4) * dt;
    this.door.rotation.x += this.doorV * dt;
  }
}
