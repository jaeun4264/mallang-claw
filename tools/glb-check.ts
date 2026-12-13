// GLB가 요청서와 맞는지: node tools/glb-check.ts
import { readFileSync, readdirSync } from 'node:fs';
import { DOLLS } from '../src/config/balance.ts';
const dir = new URL('../models-glb/', import.meta.url);
for (const f of readdirSync(dir).filter((f) => f.endsWith('.glb'))) {
  const b = readFileSync(new URL(f, dir)), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n).toString());
  const lo = [9, 9, 9], hi = [-9, -9, -9]; let tri = 0;
  for (const m of j.meshes ?? []) for (const p of m.primitives) { const a = j.accessors[p.attributes.POSITION]; a.min.forEach((v: number, i: number) => (lo[i] = Math.min(lo[i], v))); a.max.forEach((v: number, i: number) => (hi[i] = Math.max(hi[i], v))); tri += (p.indices !== undefined ? j.accessors[p.indices].count : a.count) / 3; }
  const d = DOLLS.find((d) => d.id + '.glb' === f), wl = [9, 9, 9], wh = [-9, -9, -9];
  for (const p of d?.parts ?? []) for (const s of p.shapes) for (const e of [s.a, s.b]) for (let i = 0; i < 3; i++) { wl[i] = Math.min(wl[i], e[i] - s.r); wh[i] = Math.max(wh[i], e[i] + s.r); }
  const c = (v: number[]) => v.map((x) => (x * 100).toFixed(1)).join(',');
  console.log(f.padEnd(16), (b.length / 1024 | 0) + 'KB', 'tri', tri, 'mesh', j.meshes?.length, 'mat', j.materials?.map((m: { name: string }) => m.name).join('/'), 'img', j.images?.length ?? 0, 'anim', j.animations?.length ?? 0, 'ext', j.extensionsRequired?.join() ?? '-', 'xf', (j.nodes ?? []).filter((n: object) => 'matrix' in n || 'scale' in n || 'rotation' in n || 'translation' in n).length, `\n   [${c(lo)}]~[${c(hi)}]`, d ? `기대 [${c(wl)}]~[${c(wh)}]` : '');
}
