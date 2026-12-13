// 자동 플레이어. 화면과 똑같이 입력(이동, 하강)만 쓴다.
import { ClawSim } from '../src/claw/sim.ts';
import type { Doll } from '../src/claw/sim.ts';
import type { Rng } from '../src/core/rng.ts';
import type { GameEvent } from '../src/core/types.ts';
import { MACHINE, CLAW } from '../src/config/balance.ts';

export function com(d: Doll) {
  let m = 0, x = 0, y = 0, z = 0;
  d.bodies.forEach((b, i) => { const k = d.spec.parts[i].mass, t = b.worldCom(); m += k; x += t.x * k; y += t.y * k; z += t.z * k; });
  return { x: x / m, y: y / m, z: z / m };
}
/** 눈으로 고를 법한 인형: 위로 드러나 있고 벽에 붙지 않은 것 */
export function pickExposed(s: ClawSim, rng: Rng): Doll {
  const c = s.dolls.map((d) => {
    const p = com(d);
    let cover = 0;
    for (const o of s.dolls) if (o !== d) { const q = com(o); if (q.y > p.y + 0.02 && Math.hypot(q.x - p.x, q.z - p.z) < 0.14) cover++; }
    const wall = Math.min(MACHINE.halfW - CLAW.wallMargin - Math.abs(p.x), MACHINE.halfD - CLAW.wallMargin - Math.abs(p.z));
    return { d, v: p.y * 3 - cover * 0.5 + Math.min(0, wall) * 12 + rng() * 0.15 };
  });
  return c.sort((a, b) => b.v - a.v)[0].d;
}
export interface Plan { err: number; wait: number; target?: Doll; part?: string; picky?: boolean }
export interface Result { won: string[]; miss: string | null; part: string | null; events: GameEvent[]; secs: number; target: string; hung: boolean }
export function play(s: ClawSim, rng: Rng, plan: Plan): Result {
  // 새로 채운 인형이 떨어져 멎을 때까지 기다린다
  for (let i = 0; i < 150; i++) s.step();
  s.drain();
  const d = plan.target ?? (plan.picky === false ? s.dolls[Math.floor(rng() * s.dolls.length)] : pickExposed(s, rng));
  const a = rng() * Math.PI * 2, r = plan.err * Math.sqrt(-2 * Math.log(1 - rng() * 0.98));
  const ox = Math.cos(a) * r, oz = Math.sin(a) * r;
  const events: GameEvent[] = [];
  s.start();
  let n = 0, arrived = 0;
  const name = d.spec.id, pi = plan.part ? d.spec.parts.findIndex((p) => p.id === plan.part) : -1;
  const g = pi >= 0 ? d.bodies[pi].worldCom() : com(d);
  while (s.phase !== 'idle' && n < 60 * 60) {
    if (s.phase === 'aim') {
      const dx = g.x + ox - s.carriage.x, dz = g.z + oz - s.carriage.z;
      const c = (v: number) => (Math.abs(v) < 0.003 ? 0 : Math.max(-1, Math.min(1, v * 10)));
      s.input = { x: c(dx), z: c(dz) };
      const mx = MACHINE.halfW - CLAW.wallMargin - 0.002, mz = MACHINE.halfD - CLAW.wallMargin - 0.002;
      const doneX = Math.abs(dx) < 0.006 || Math.abs(s.carriage.x) >= mx, doneZ = Math.abs(dz) < 0.006 || Math.abs(s.carriage.z) >= mz;
      if (doneX && doneZ) { arrived += 1 / 60; s.input = { x: 0, z: 0 }; if (arrived >= plan.wait) s.drop(); }
    }
    s.step(); n++;
    events.push(...s.drain());
  }
  const end = events.find((e) => e.type === 'roundEnd');
  return { won: end?.type === 'roundEnd' ? end.won : [], miss: end?.type === 'roundEnd' ? end.miss : 'hung', part: end?.type === 'roundEnd' ? end.part : null, events, secs: n / 60, target: name, hung: s.phase !== 'idle' };
}
