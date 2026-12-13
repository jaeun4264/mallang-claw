// 한 틱 시간과 잠든 인형 수
import { ClawSim, initPhysics } from '../src/claw/sim.ts';
await initPhysics(); const s = new ClawSim(3); s.fill();
for (let k = 0; k < 8; k++) { const t = performance.now(); for (let i = 0; i < 60; i++) s.step(); const b = s.dolls.flatMap((d) => d.bodies);
  const v = b.map((x) => { const l = x.linvel(), a = x.angvel(); return [Math.hypot(l.x, l.y, l.z), Math.hypot(a.x, a.y, a.z)]; });
  console.log(k, ((performance.now() - t) / 60).toFixed(2) + 'ms', 'sleep', b.filter((x) => x.isSleeping()).length + '/' + b.length, 'v', Math.max(...v.map((x) => x[0])).toFixed(3), 'w', Math.max(...v.map((x) => x[1])).toFixed(2), 'median w', v.map((x) => x[1]).sort((a, b) => a - b)[v.length >> 1].toFixed(3)); }
