// 인형 상자. models-glb/box_<id>.glb가 있으면 그것을 쓰고, 없으면 코드로 만든 임시 상자에 기본 인형을 줄여 담는다.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BOXES } from '../config/balance.ts';
import type { DollSpec } from '../config/balance.ts';
import { glbUrl } from './dollMesh.ts';
import type { DollAsset, RigidLayer } from './dollMesh.ts';

const FONT = '"Pretendard","Apple SD Gothic Neo","Malgun Gothic",sans-serif';
const CELL = 256, COLS = 3, ROWS = 2;
const TRIM = { common: '#FFF4E0', rare: '#7CC6B2', legend: '#F9C846' } as const;
const windowMat = new THREE.MeshStandardMaterial({ color: '#dff3ff', transparent: true, opacity: 0.16, roughness: 0.06, metalness: 0, depthWrite: false });

/** 면마다 실제 비율(mm)로 그린 포장지: 0 앞, 1 옆, 2 뒤, 3 아래, 4 안쪽, 5 위 */
function wrap(spec: DollSpec, w: number, h: number, d: number): THREE.CanvasTexture {
  const cv = document.createElement('canvas'); cv.width = CELL * COLS; cv.height = CELL * ROWS;
  const c = cv.getContext('2d')!, { main, belly, accent } = spec.colors, ink = '#1E2A38', trim = TRIM[spec.rarity];
  const face = (i: number, fw: number, fh: number, draw: () => void) => { c.save(); c.translate((i % COLS) * CELL, Math.floor(i / COLS) * CELL); c.beginPath(); c.rect(0, 0, CELL, CELL); c.clip(); c.scale(CELL / fw, CELL / fh); draw(); c.restore(); };
  const text = (s: string, x: number, y: number, size: number, max: number, color: string) => { c.fillStyle = color; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `900 ${size}px ${FONT}`; c.fillText(s, x, y, max); };
  const dots = (fw: number, fh: number) => { c.fillStyle = main; c.fillRect(0, 0, fw, fh); c.fillStyle = belly; c.globalAlpha = 0.5; for (let y = 0, r = 0; y < fh + 8; y += 11, r++) for (let x = (r % 2) * 6.5; x < fw + 8; x += 13) { c.beginPath(); c.arc(x, y, 2.1, 0, 7); c.fill(); } c.globalAlpha = 1; };
  const strip = (fw: number, fh: number, s: string) => { c.fillStyle = accent; c.fillRect(0, fh - 21, fw, 21); c.fillStyle = trim; c.fillRect(0, fh - 19, fw, 19); text(s, fw / 2, fh - 9, 12, fw - 8, ink); };
  face(0, w, h, () => { dots(w, h); strip(w, h, spec.name); });
  face(1, d, h, () => { dots(d, h); strip(d, h, '말랑'); });
  face(2, w, h, () => { dots(w, h); c.fillStyle = trim; c.fillRect(8, h * 0.28, w - 16, h * 0.4); text(spec.name, w / 2, h * 0.48, 15, w - 24, ink); });
  face(3, w, d, () => { c.fillStyle = main; c.fillRect(0, 0, w, d); c.fillStyle = trim; c.fillRect(0, d / 2 - 10, w, 20); text(spec.name, w / 2, d / 2 + 1, 13, w - 10, ink); });
  face(5, w, d, () => { c.fillStyle = trim; c.fillRect(0, 0, w, d); });
  face(4, 1, 1, () => { c.fillStyle = belly; c.fillRect(0, 0, 1, 1); });
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function toCell(g: THREE.BufferGeometry, i: number) {
  const uv = g.getAttribute('uv'), m = 1.5 / CELL; // 옆 칸 색이 번지지 않게
  for (let k = 0; k < uv.count; k++) uv.setXY(k, ((i % COLS) + m + uv.getX(k) * (1 - 2 * m)) / COLS, 1 - (Math.floor(i / COLS) + m + (1 - uv.getY(k)) * (1 - 2 * m)) / ROWS);
  return g;
}

function buildBox(spec: DollSpec, doll: DollAsset): DollAsset {
  const b = spec.box!, [x, y, z] = b.half, t = 0.0015, PI = Math.PI;
  const plane = (w: number, h: number, i: number, rx: number, ry: number, px: number, py: number, pz: number) => toCell(new THREE.PlaneGeometry(w, h), i).rotateX(rx).rotateY(ry).translate(px, py, pz).toNonIndexed();
  // 둥근 창을 뚫은 판. 앞과 위에 있어 상자가 누워도 안이 보인다
  const framed = (hw: number, hh: number, cell: number, bottom: number) => {
    const s = new THREE.Shape().moveTo(-hw, -hh).lineTo(hw, -hh).lineTo(hw, hh).lineTo(-hw, hh).closePath();
    const wx = hw - 0.007, y0 = -hh + bottom, y1 = hh - 0.007, r = 0.01, hole = new THREE.Path();
    hole.moveTo(-wx + r, y0).lineTo(wx - r, y0).quadraticCurveTo(wx, y0, wx, y0 + r).lineTo(wx, y1 - r).quadraticCurveTo(wx, y1, wx - r, y1).lineTo(-wx + r, y1).quadraticCurveTo(-wx, y1, -wx, y1 - r).lineTo(-wx, y0 + r).quadraticCurveTo(-wx, y0, -wx + r, y0);
    s.holes.push(hole);
    const g = new THREE.ShapeGeometry(s, 6), uv = g.getAttribute('uv'), p = g.getAttribute('position');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (p.getX(i) + hw) / (2 * hw), (p.getY(i) + hh) / (2 * hh));
    return toCell(g, cell).toNonIndexed();
  };
  const shell = mergeGeometries([
    framed(x, y, 0, 0.023).translate(0, 0, z), framed(x, z, 5, 0.007).rotateX(-PI / 2).translate(0, y, 0),
    plane(2 * z, 2 * y, 1, 0, PI / 2, x, 0, 0), plane(2 * z, 2 * y, 1, 0, -PI / 2, -x, 0, 0), plane(2 * x, 2 * y, 2, 0, PI, 0, 0, -z),
    plane(2 * x, 2 * z, 3, PI / 2, 0, 0, -y, 0),
    // 안쪽
    plane(2 * z, 2 * y, 4, 0, -PI / 2, x - t, 0, 0), plane(2 * z, 2 * y, 4, 0, PI / 2, -x + t, 0, 0), plane(2 * x, 2 * y, 4, 0, 0, 0, 0, -z + t),
    plane(2 * x, 2 * z, 4, -PI / 2, 0, 0, -y + t, 0),
  ])!;
  const id = new THREE.Matrix4();
  const inv = new THREE.Matrix4().makeTranslation(...b.offset).multiply(new THREE.Matrix4().makeRotationY(b.yaw)).multiply(new THREE.Matrix4().makeScale(b.scale, b.scale, b.scale));
  const rigid: RigidLayer[] = [
    { geo: shell, mat: new THREE.MeshStandardMaterial({ map: wrap(spec, x * 2000, y * 2000, z * 2000), roughness: 0.55 }), inv: id, shadow: true },
    { geo: mergeGeometries([new THREE.PlaneGeometry(2 * x - 0.008, 2 * y - 0.008).translate(0, 0, z - 0.0008), new THREE.PlaneGeometry(2 * x - 0.008, 2 * z - 0.008).rotateX(-PI / 2).translate(0, y - 0.0008, 0)])!, mat: windowMat, inv: id, shadow: false },
    ...doll.layers.map((l) => ({ geo: l.geo, mat: l.boxMat, inv, shadow: false })),
  ];
  return { spec, layers: [], restInv: [id], rigid };
}

/** GPT가 만든 완성 상자 (안의 인형 포함). 충돌 모양과 정확히 같은 크기로 맞춘다 */
async function buildBoxGlb(spec: DollSpec, url: string): Promise<DollAsset> {
  const { scene } = await new GLTFLoader().loadAsync(url);
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene), size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3()), [x, y, z] = spec.box!.half;
  const fit = new THREE.Matrix4().makeScale((2 * x) / size.x, (2 * y) / size.y, (2 * z) / size.z).multiply(new THREE.Matrix4().makeTranslation(mid.negate()));
  const rigid: RigidLayer[] = [];
  scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { const mat = [m.material].flat()[0]; rigid.push({ geo: m.geometry, mat, inv: new THREE.Matrix4().multiplyMatrices(fit, m.matrixWorld), shadow: !mat.transparent }); } });
  if (!rigid.length) throw new Error('메시가 없음');
  return { spec, layers: [], restInv: [new THREE.Matrix4()], rigid };
}

export async function loadBoxAssets(dolls: Map<string, DollAsset>): Promise<Map<string, DollAsset>> {
  const out = new Map<string, DollAsset>();
  for (const spec of BOXES) {
    const url = glbUrl('box_' + spec.id);
    let a: DollAsset | null = null;
    if (url) try { a = await buildBoxGlb(spec, url); } catch (e) { console.warn(`box_${spec.id}.glb를 읽지 못해 임시 상자를 씁니다`, e); }
    out.set(spec.id, a ?? buildBox(spec, dolls.get(spec.id)!));
  }
  return out;
}
