// 봉제 인형 메시. 물리 충돌 캡슐들을 부드럽게 이은 거리함수(SDF)를 surface nets로 메시로 바꾸고, 부위마다 뼈를 물려 물리 몸체를 따라 휘게 한다.
// game/models-glb/<id>.glb 가 있으면 그것을 같은 크기로 맞춰 자동으로 뼈를 물린다.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BIG_DOLLS, DOLLS, GOLD } from '../config/balance.ts';
import type { Capsule, DollSpec } from '../config/balance.ts';
import { LOOKS } from './looks.ts';
import type { Look } from './looks.ts';
import { plushify, plushMaterial } from './plush.ts';
import { goldMaterial, Sparkle } from './gold.ts';

/** 천 두께: 보이는 표면이 충돌 모양보다 이만큼 나온다. 집게가 이만큼 파고들어 눌린 듯 보인다 */
const FLUFF = 0.0035;
const CELL = 0.0068;

interface Prim { part: number; cap: Capsule; color: THREE.Color }
/** 휘지 않는 조각 (상자). inv는 몸체 기준 자리 */
export interface RigidLayer { geo: THREE.BufferGeometry; mat: THREE.Material; inv: THREE.Matrix4; shadow: boolean }
/** boxMat: 상자 안에 담을 때 쓰는 재질. restInv는 대형 인형도 기본 크기 기준이고, 뼈를 키워 맞춘다 */
export interface DollAsset { spec: DollSpec; layers: { geo: THREE.BufferGeometry; mat: THREE.Material; boxMat: THREE.Material }[]; restInv: THREE.Matrix4[]; rigid?: RigidLayer[] }

function capDist(c: Capsule, x: number, y: number, z: number): number {
  const ax = x - c.a[0], ay = y - c.a[1], az = z - c.a[2], bx = c.b[0] - c.a[0], by = c.b[1] - c.a[1], bz = c.b[2] - c.a[2];
  const l = bx * bx + by * by + bz * bz, t = l > 0 ? Math.max(0, Math.min(1, (ax * bx + ay * by + az * bz) / l)) : 0;
  return Math.hypot(ax - bx * t, ay - by * t, az - bz * t) - c.r;
}
const smin = (a: number, b: number, k: number) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };

function makeSdf(prims: Prim[]) {
  return (x: number, y: number, z: number) => {
    let d = 1;
    for (const p of prims) d = smin(d, capDist(p.cap, x, y, z), 0.016);
    return d - FLUFF;
  };
}

/** 부위 가중치: 가장 가까운 부위와 그 부모·자식만 섞는다 (팔과 다리가 서로 붙어 늘어나지 않게) */
function skinWeights(spec: DollSpec, caps: Capsule[][], x: number, y: number, z: number, idx: number[], wgt: number[]) {
  const d = caps.map((cs) => Math.min(...cs.map((c) => capDist(c, x, y, z))));
  let m = 0;
  d.forEach((v, i) => { if (v < d[m]) m = i; });
  const pid = spec.parts[m].parent;
  const w: [number, number][] = d.map((v, i) => {
    const near = i === m || spec.parts[i].id === pid || spec.parts[i].parent === spec.parts[m].id;
    return [i, near ? Math.exp(-(v - d[m]) / 0.0055) : 0] as [number, number];
  }).sort((a, b) => b[1] - a[1]).slice(0, 4);
  while (w.length < 4) w.push([0, 0]);
  const s = w.reduce((a, b) => a + b[1], 0);
  for (const [i, v] of w) { idx.push(i); wgt.push(v / s); }
  return m;
}

function surfaceNets(f: (x: number, y: number, z: number) => number, box: THREE.Box3) {
  const n = box.getSize(new THREE.Vector3()).divideScalar(CELL).ceil().addScalar(1), o = box.min;
  const [nx, ny, nz] = [n.x, n.y, n.z];
  const g = new Float32Array(nx * ny * nz), at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) g[at(i, j, k)] = f(o.x + i * CELL, o.y + j * CELL, o.z + k * CELL);
  const vid = new Int32Array(g.length).fill(-1), pos: number[] = [], ind: number[] = [];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let sx = 0, sy = 0, sz = 0, c = 0;
    for (let e = 0; e < 12; e++) {
      const [a, b] = EDGES[e], va = g[at(i + (a & 1), j + ((a >> 1) & 1), k + (a >> 2))], vb = g[at(i + (b & 1), j + ((b >> 1) & 1), k + (b >> 2))];
      if (va < 0 === vb < 0) continue;
      const t = va / (va - vb);
      sx += (a & 1) + t * ((b & 1) - (a & 1)); sy += ((a >> 1) & 1) + t * (((b >> 1) & 1) - ((a >> 1) & 1)); sz += (a >> 2) + t * ((b >> 2) - (a >> 2)); c++;
    }
    if (!c) continue;
    vid[at(i, j, k)] = pos.length / 3;
    pos.push(o.x + (i + sx / c) * CELL, o.y + (j + sy / c) * CELL, o.z + (k + sz / c) * CELL);
  }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => (flip ? ind.push(a, c, b, a, d, c) : ind.push(a, b, c, a, c, d));
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const s = g[at(i, j, k)] < 0;
    if (s !== g[at(i + 1, j, k)] < 0) quad(vid[at(i, j - 1, k - 1)], vid[at(i, j, k - 1)], vid[at(i, j, k)], vid[at(i, j - 1, k)], !s);
    if (s !== g[at(i, j + 1, k)] < 0) quad(vid[at(i - 1, j, k - 1)], vid[at(i - 1, j, k)], vid[at(i, j, k)], vid[at(i, j, k - 1)], !s);
    if (s !== g[at(i, j, k + 1)] < 0) quad(vid[at(i - 1, j - 1, k)], vid[at(i, j - 1, k)], vid[at(i, j, k)], vid[at(i - 1, j, k)], !s);
  }
  return { pos, ind };
}
const EDGES: [number, number][] = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];

function buildProcedural(spec: DollSpec): DollAsset {
  const look = LOOKS[spec.id], main = new THREE.Color(spec.colors.main);
  const pi = (id: string) => spec.parts.findIndex((p) => p.id === id);
  const prims: Prim[] = [];
  spec.parts.forEach((p, i) => p.shapes.forEach((cap) => prims.push({ part: i, cap, color: look.partColor?.[p.id] ? new THREE.Color(look.partColor[p.id]) : main })));
  for (const e of look.extras ?? []) prims.push({ part: pi(e.part), cap: e.shape, color: e.color ? new THREE.Color(e.color) : main });
  const caps = spec.parts.map((_, i) => prims.filter((p) => p.part === i).map((p) => p.cap));
  const sdf = makeSdf(prims);
  const box = new THREE.Box3();
  for (const p of prims) for (const e of [p.cap.a, p.cap.b]) { box.expandByPoint(new THREE.Vector3(e[0] - p.cap.r, e[1] - p.cap.r, e[2] - p.cap.r)); box.expandByPoint(new THREE.Vector3(e[0] + p.cap.r, e[1] + p.cap.r, e[2] + p.cap.r)); }
  box.expandByScalar(FLUFF + CELL * 2.5);
  const { pos, ind } = surfaceNets(sdf, box);
  const nor: number[] = [], col: number[] = [], si: number[] = [], sw: number[] = [], gloss: number[] = [];
  const c = new THREE.Color();
  for (let i = 0; i < pos.length; i += 3) {
    const [x, y, z] = [pos[i], pos[i + 1], pos[i + 2]], e = 0.0012;
    const g = new THREE.Vector3(sdf(x + e, y, z) - sdf(x - e, y, z), sdf(x, y + e, z) - sdf(x, y - e, z), sdf(x, y, z + e) - sdf(x, y, z - e)).normalize();
    nor.push(g.x, g.y, g.z);
    skinWeights(spec, caps, x, y, z, si, sw);
    let w = 0; c.setRGB(0, 0, 0);
    let dm = 1; for (const p of prims) dm = Math.min(dm, capDist(p.cap, x, y, z));
    for (const p of prims) { const k = Math.exp(-(capDist(p.cap, x, y, z) - dm) / 0.0016); w += k; c.r += p.color.r * k; c.g += p.color.g * k; c.b += p.color.b * k; }
    col.push(c.r / w, c.g / w, c.b / w);
    gloss.push(0);
  }
  const body = geo(pos, nor, col, si, sw, gloss, ind);
  const merged = mergeGeometries([body, ...features(spec, look, sdf)])!;
  return { spec, layers: [{ geo: merged, mat: plushMaterial(look.paints), boxMat: plushMaterial(look.paints, false) }], restInv: restInverse(spec) };
}

function geo(pos: ArrayLike<number>, nor: ArrayLike<number>, col: number[], si: number[], sw: number[], gloss: number[], ind: number[]) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(Array.from(pos), 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from(nor), 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setAttribute('gloss', new THREE.Float32BufferAttribute(gloss, 1));
  g.setIndex(ind);
  return g;
}

/** 눈, 코, 입: 정면에서 표면을 찾아 붙인다 */
function features(spec: DollSpec, look: Look, sdf: (x: number, y: number, z: number) => number): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const hit = (x: number, y: number) => { let z = 0.2; for (let i = 0; i < 80; i++) { const d = sdf(x, y, z); if (d < 2e-4) break; z -= Math.max(d * 0.9, 2e-4); } return z; };
  const place = (g: THREE.BufferGeometry, part: string, color: string, gl: number) => {
    const n = g.getAttribute('position').count, i = spec.parts.findIndex((p) => p.id === part), c = new THREE.Color(color);
    const col: number[] = [], si: number[] = [], sw: number[] = [], gs: number[] = [];
    for (let k = 0; k < n; k++) { col.push(c.r, c.g, c.b); si.push(i, 0, 0, 0); sw.push(1, 0, 0, 0); gs.push(gl + 0.001); }
    out.push(geo(g.getAttribute('position').array, g.getAttribute('normal').array, col, si, sw, gs, Array.from(g.getIndex()!.array)));
  };
  const basis = (x: number, y: number, rot = 0) => {
    const z = hit(x, y), e = 0.002;
    const n = new THREE.Vector3(sdf(x + e, y, z) - sdf(x - e, y, z), sdf(x, y + e, z) - sdf(x, y - e, z), sdf(x, y, z + e) - sdf(x, y, z - e)).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), rot));
    return { p: new THREE.Vector3(x, y, z), q, n };
  };
  for (const f of look.features) {
    const b = basis(f.x, f.y, f.rot);
    const s = new THREE.SphereGeometry(1, 14, 10);
    s.applyMatrix4(new THREE.Matrix4().compose(b.p, b.q, new THREE.Vector3(f.w, f.h, f.d)));
    place(s, f.part, f.color, f.gloss);
    if (f.shine) {
      const h = new THREE.SphereGeometry(1, 8, 6), off = new THREE.Vector3(-f.w * 0.32, f.h * 0.38, f.d * 0.82).applyQuaternion(b.q);
      h.applyMatrix4(new THREE.Matrix4().compose(b.p.clone().add(off), b.q, new THREE.Vector3(f.w * 0.26, f.w * 0.26, f.w * 0.12)));
      place(h, f.part, '#ffffff', 0.9);
    }
  }
  const m = look.mouth;
  if (m) {
    const pts: [number, number][] = [];
    if (m.kind === 'o') for (let i = 0; i <= 16; i++) pts.push([m.x + Math.cos((i / 16) * 6.283) * m.w * 0.6, m.y + Math.sin((i / 16) * 6.283) * m.w * 0.7]);
    else if (m.kind === 'smile') for (let i = 0; i <= 14; i++) { const t = i / 7 - 1; pts.push([m.x + t * m.w, m.y + t * t * m.w * 0.32 - m.w * 0.16]); }
    else for (let i = 0; i <= 20; i++) { const t = i / 10 - 1; pts.push([m.x + t * m.w * 0.9, m.y - Math.abs(Math.sin(t * Math.PI)) * m.w * 0.38]); }
    const curve = new THREE.CatmullRomCurve3(pts.map(([x, y]) => new THREE.Vector3(x, y, hit(x, y) + 0.0002)));
    place(new THREE.TubeGeometry(curve, 28, 0.00115, 5), m.part, m.color, 0.05);
  }
  return out;
}

const restInverse = (spec: DollSpec) => spec.parts.map((p) => new THREE.Matrix4().makeTranslation(-p.joint[0], -p.joint[1], -p.joint[2]));

/** 사용자가 넣은 GLB: 인형 크기에 맞추고 자동으로 뼈를 물린다 */
async function buildFromGlb(spec: DollSpec, url: string): Promise<DollAsset> {
  const gltf = await new GLTFLoader().loadAsync(url);
  gltf.scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(gltf.scene), size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
  const want = new THREE.Box3();
  for (const p of spec.parts) for (const c of p.shapes) for (const e of [c.a, c.b]) { want.expandByPoint(new THREE.Vector3(e[0] - c.r, e[1] - c.r, e[2] - c.r)); want.expandByPoint(new THREE.Vector3(e[0] + c.r, e[1] + c.r, e[2] + c.r)); }
  want.expandByScalar(FLUFF);
  const ws = want.getSize(new THREE.Vector3()), k = Math.min(ws.x / size.x, ws.y / size.y, ws.z / size.z) * 0.35 + Math.max(...ws.toArray()) / Math.max(...size.toArray()) * 0.65;
  const fit = new THREE.Matrix4().makeTranslation(want.getCenter(new THREE.Vector3())).multiply(new THREE.Matrix4().makeScale(k, k, k)).multiply(new THREE.Matrix4().makeTranslation(mid.negate()));
  const caps = spec.parts.map((p) => p.shapes), layers: DollAsset['layers'] = [];
  gltf.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const g = m.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(fit, m.matrixWorld));
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const p = g.getAttribute('position'), si: number[] = [], sw: number[] = [];
    for (let i = 0; i < p.count; i++) skinWeights(spec, caps, p.getX(i), p.getY(i), p.getZ(i), si, sw);
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    const src = [m.material].flat()[0], std = src as THREE.MeshStandardMaterial;
    // 거친 재질은 천으로 보고 눌림과 털결을 입힌다. 눈처럼 반짝이는 것은 그대로 둔다
    if (std.isMeshStandardMaterial && std.roughness > 0.6) {
      g.setAttribute('gloss', new THREE.Float32BufferAttribute(new Float32Array(p.count), 1));
      layers.push({ geo: g, mat: plushify(std.clone()), boxMat: plushify(std.clone(), [], false) });
    } else layers.push({ geo: g, mat: src, boxMat: src });
  });
  if (!layers.length) throw new Error('메시가 없음');
  return { spec, layers, restInv: restInverse(spec) };
}

const GLB = import.meta.glob('../../models-glb/*.glb', { query: '?url', import: 'default', eager: true }) as Record<string, string>;
export const glbUrl = (name: string): string | undefined => Object.entries(GLB).find(([k]) => k.endsWith(`/${name}.glb`))?.[1];

export async function loadDollAssets(onProgress: (done: number, all: number) => void): Promise<Map<string, DollAsset>> {
  const out = new Map<string, DollAsset>();
  for (const spec of DOLLS) {
    const url = glbUrl(spec.id);
    let a: DollAsset | null = null;
    if (url) try { a = await buildFromGlb(spec, url); } catch (e) { console.warn(`${spec.id}.glb를 읽지 못해 기본 인형을 씁니다`, e); }
    out.set(spec.id, a ?? buildProcedural(spec));
    onProgress(out.size, DOLLS.length);
    await new Promise((r) => setTimeout(r));
  }
  return out;
}

/** 대형 인형: big_<id>.glb가 있으면 그것을, 없으면 기본 인형을 키워 쓴다 */
export async function loadBigAssets(dolls: Map<string, DollAsset>): Promise<Map<string, DollAsset>> {
  const out = new Map<string, DollAsset>();
  for (const spec of BIG_DOLLS) {
    const base = dolls.get(spec.big!.of)!, url = glbUrl(spec.id);
    let a = base;
    if (url) try { a = await buildFromGlb(base.spec, url); } catch (e) { console.warn(`${spec.id}.glb를 읽지 못해 기본 인형을 키워 씁니다`, e); }
    out.set(spec.id, { ...a, spec });
  }
  return out;
}

/** 화면에 보이는 인형 하나. 뼈는 물리 몸체의 위치를 그대로 받는다 */
export class DollView {
  readonly group = new THREE.Group();
  readonly bones: THREE.Bone[];
  private rigid: { mesh: THREE.Mesh; inv: THREE.Matrix4 }[] = [];
  private sphere: THREE.Sphere;
  private scale: THREE.Vector3;
  readonly asset: DollAsset;
  /** 금색이면 이 인형만 쓰는 재질과 반짝이 */
  private goldMats: THREE.MeshStandardMaterial[] = [];
  private sparkle: Sparkle | null = null;
  private born = -1;
  constructor(asset: DollAsset, gold = false) {
    this.asset = asset;
    const mat = (m: THREE.Material, plush: boolean) => { if (!gold) return m; const g = goldMaterial(m, plush); if (g !== m) this.goldMats.push(g as THREE.MeshStandardMaterial); return g; };
    if (gold) { this.sparkle = new Sparkle(asset.spec.big?.scale ?? 1); this.group.add(this.sparkle.points); }
    this.scale = new THREE.Vector3().setScalar(asset.spec.big?.scale ?? 1);
    this.sphere = new THREE.Sphere(new THREE.Vector3(), 0.24 * this.scale.x);
    this.bones = asset.spec.parts.map(() => { const b = new THREE.Bone(); b.matrixAutoUpdate = false; b.matrixWorldAutoUpdate = false; return b; });
    const sk = new THREE.Skeleton(this.bones, asset.restInv);
    for (const l of asset.layers) {
      const m = new THREE.SkinnedMesh(l.geo, l.geo.getAttribute('gloss') ? mat(l.mat, true) : l.mat);
      m.bindMode = THREE.DetachedBindMode;
      m.bind(sk, new THREE.Matrix4());
      m.castShadow = m.receiveShadow = true;
      m.boundingSphere = this.sphere;
      this.group.add(m);
    }
    for (const l of asset.rigid ?? []) {
      const mesh = new THREE.Mesh(l.geo, mat(l.mat, !!l.geo.getAttribute('gloss')));
      mesh.matrixAutoUpdate = mesh.matrixWorldAutoUpdate = false;
      mesh.castShadow = mesh.receiveShadow = l.shadow;
      this.rigid.push({ mesh, inv: l.inv });
      this.group.add(mesh);
    }
  }
  setBone(i: number, p: THREE.Vector3, q: THREE.Quaternion) {
    const m = this.bones[i].matrixWorld.compose(p, q, this.scale);
    if (i === 0) { this.sphere.center.copy(p); for (const r of this.rigid) r.mesh.matrixWorld.multiplyMatrices(m, r.inv); }
  }
  /** 매 프레임: 반짝이를 돌리고, 막 금색이 됐으면 번쩍인다 */
  shine(t: number, reduced: boolean, flash: boolean) {
    if (!this.sparkle) return;
    if (this.born < 0) this.born = flash && !reduced ? t : -1e9;
    const k = (t - this.born) / GOLD.turnSeconds, lit = k >= 1 ? 1 : k < 0.35 ? (k / 0.35) * 3 : 3 - 2 * ((k - 0.35) / 0.65);
    for (const m of this.goldMats) m.emissiveIntensity = GOLD.glowPower * lit;
    this.sparkle.update(this.sphere.center, t, !reduced);
  }
  /** 물리 없이 기본 자세로 (도감, 결과 화면) */
  rest() { this.asset.spec.parts.forEach((p, i) => this.setBone(i, new THREE.Vector3(...p.joint), new THREE.Quaternion())); }
  dispose() { for (const m of this.goldMats) m.dispose(); this.sparkle?.dispose(); this.group.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) (o as THREE.SkinnedMesh).skeleton.dispose(); }); }
}
