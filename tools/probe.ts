// 손으로 물리를 들여다보는 도구: node tools/probe.ts [시드]
import { ClawSim, initPhysics } from '../src/claw/sim.ts';
await initPhysics();
const s = new ClawSim(Number(process.argv[2] ?? 1));
let t = performance.now();
s.fill(); console.log('fill ms', performance.now() - t | 0);
const ys = s.dolls.map((d) => { const p = d.bodies[0].translation(); return `${d.spec.id}(${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)})${d.bodies[0].isSleeping() ? 'z' : ''}`; });
console.log(ys.join(' '));
const target = [...s.dolls].sort((a, b) => b.bodies[0].translation().y - a.bodies[0].translation().y)[0];
s.start();
let n = 0; t = performance.now();
while (s.phase !== 'idle' && n < 3600) {
  const p = target.bodies.length ? target.bodies[0].translation() : { x: 0, y: 0, z: 0 };
  if (s.phase === 'aim') { const dx = p.x - s.carriage.x, dz = p.z - s.carriage.z; s.input = { x: Math.max(-1, Math.min(1, dx * 8)), z: Math.max(-1, Math.min(1, dz * 8)) }; if (Math.hypot(dx, dz) < 0.004 && s.phaseTime > 1) s.drop(); }
  s.step(); n++;
  for (const e of s.drain()) console.log((n / 60).toFixed(2), JSON.stringify(e));
  if (n % 20 === 0) { const h = s.head.translation(), q = s.head.rotation(); console.log((n / 60).toFixed(2), s.phase, 'cable', s.cable.toFixed(2), 'head', h.x.toFixed(3), h.y.toFixed(3), h.z.toFixed(3), 'tilt', (Math.acos(1 - 2 * (q.x ** 2 + q.z ** 2)) * 57.3).toFixed(1), 'fing', [0, 1, 2].map((i) => s.fingerAngle(i).toFixed(2)).join(','), 'doll', target.spec.id, p.y.toFixed(2)); }
}
console.log('ms/tick', ((performance.now() - t) / n).toFixed(2));
