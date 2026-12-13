// 잡은 부위에 따라 매달린 자세가 어떻게 다른지: 빈 바닥에 인형 하나를 놓고 부위별로 집는다
import { ClawSim, initPhysics } from '../src/claw/sim.ts';
import { DOLLS } from '../src/config/balance.ts';
import { makeRng } from '../src/core/rng.ts';
import { play } from './bot.ts';
await initPhysics();
for (const id of (process.argv[2] ?? 'bear,bunny,elephant,whale').split(',')) {
  const spec = DOLLS.find((d) => d.id === id)!;
  for (const part of spec.parts.filter((p) => !p.id.endsWith('R')).map((p) => p.id)) {
    let lift = 0, won = 0; const tilt: number[] = [], held = new Map<string, number>(); const N = 8;
    for (let k = 0; k < N; k++) {
      const s = new ClawSim(k + 1);
      s.home = () => ({ x: -0.3, z: 0.22 });
      const d = s.addDoll(spec, 0.12, 0.12, -0.06, { x: 0, y: Math.sin(k * 0.4), z: 0, w: Math.cos(k * 0.4) });
      for (let i = 0; i < 120; i++) s.step();
      const o = s.step.bind(s); let at = -1;
      s.step = () => { o(); if (s.phase === 'top' && s.held === d && at < 0) { at = 1; const q = d.bodies[0].rotation(); tilt.push(Math.acos(Math.max(-1, Math.min(1, 1 - 2 * (q.x ** 2 + q.z ** 2)))) * 57.3); } };
      // 채우기(refill)를 막아 이 인형만 남긴다
      const r = play(s, makeRng(k), { err: 0.002, wait: 2.5, target: d, part });
      if (r.events.some((e) => e.type === 'lifted')) lift++; if (r.won.includes(id)) won++;
      if (r.part) held.set(r.part, (held.get(r.part) ?? 0) + 1);
      s.dispose();
    }
    console.log(id.padEnd(9), part.padEnd(6), `들림 ${lift}/${N} 성공 ${won}/${N}`, '몸 기울기(도):', tilt.map((t) => t.toFixed(0)).join(' ') || '-', '|', [...held].map(([a, b]) => a + b).join(' '));
  }
}
