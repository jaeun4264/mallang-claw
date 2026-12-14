// 성공률 측정: node tools/winrate.ts [판 수=200] [일꾼=8] [시드=1000]   다른 기계: MACHINE=box 또는 MACHINE=big
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ClawSim, initPhysics } from '../src/claw/sim.ts';
import { makeRng } from '../src/core/rng.ts';
import { MACHINE, MACHINES } from '../src/config/balance.ts';
import type { MachineKind } from '../src/config/balance.ts';
import { play } from './bot.ts';
// 값을 바꿔 가며 재기: GRIP='{"lift":0.2}' node tools/winrate.ts
const KIND = (process.env.MACHINE ?? 'plush') as MachineKind;
if (process.env.GRIP) Object.assign(MACHINES[KIND].grip, JSON.parse(process.env.GRIP));
const PLANS = { aimed: { err: 0.008, wait: 3.2 }, novice: { err: 0.045, wait: 0.1, picky: false } };
export interface Row { plan: string; won: string[]; miss: string | null; target: string; secs: number; bad: number; ms: number; lifted: string | null; part: string | null }
if (process.send) {
  await initPhysics();
  const [, , seed0, n] = process.argv.map(Number);
  for (let i = 0; i < n; i += 4) {
    const s = new ClawSim(seed0 + i, KIND), rng = makeRng(seed0 + i + 7);
    s.fill();
    for (let k = 0; k < 4 && i + k < n; k++) for (const plan of ['aimed', 'novice'] as const) {
      const t = performance.now(), r = play(s, rng, PLANS[plan]);
      const bad = s.dolls.filter((d) => { const p = d.bodies[0].translation(); return !Number.isFinite(p.x) || Math.abs(p.x) > MACHINE.halfW + 0.01 || Math.abs(p.z) > MACHINE.halfD + 0.01 || p.y < -0.02; }).length + (r.hung ? 1 : 0);
      const l = r.events.find((e) => e.type === 'lifted');
      process.send({ plan, won: r.won, miss: r.miss, target: r.target, secs: r.secs, bad, ms: (performance.now() - t) / (r.secs * 60), lifted: l?.type === 'lifted' ? l.doll : null, part: r.part });
    }
    s.dispose();
  }
  process.exit(0);
} else {
  const n = Number(process.argv[2] ?? 200), w = Number(process.argv[3] ?? 8), seed = Number(process.argv[4] ?? 1000), rows: Row[] = [];
  await Promise.all(Array.from({ length: w }, (_, i) => new Promise((res) => { const c = fork(fileURLToPath(import.meta.url), [String(seed + i * 1000), String(Math.ceil(n / w))]); c.on('message', (m) => rows.push(m as Row)); c.on('exit', res); })));
  for (const plan of Object.keys(PLANS)) {
    const r = rows.filter((x) => x.plan === plan), c = new Map<string, number>();
    for (const x of r) c.set(x.miss ?? 'WON', (c.get(x.miss ?? 'WON') ?? 0) + 1);
    console.log(plan, r.length + '판', [...c].map(([k, v]) => `${k} ${((v / r.length) * 100).toFixed(1)}%`).join('  '), '| 평균', (r.reduce((s, x) => s + x.secs, 0) / r.length).toFixed(1) + '초', '| 이상', r.reduce((s, x) => s + x.bad, 0), '| ms/틱', (r.reduce((s, x) => s + x.ms, 0) / r.length).toFixed(2));
  }
  const by = new Map<string, [number, number]>();
  for (const x of rows.filter((x) => x.plan === 'aimed')) { const b = by.get(x.target) ?? [0, 0]; b[0]++; if (x.won.length) b[1]++; by.set(x.target, b); }
  console.log('조준 시 인형별:', [...by].map(([k, [a, b]]) => `${k} ${b}/${a}`).join('  '));
}
