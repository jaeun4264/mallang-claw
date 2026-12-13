// 이동을 멈춘 뒤 흔들림이 줄어드는 과정
import { ClawSim, initPhysics } from '../src/claw/sim.ts';
await initPhysics(); const s = new ClawSim(1); s.start(); s.input = { x: 1, z: 0 };
for (let i = 0; i < 80; i++) s.step(); s.input = { x: 0, z: 0 };
let o = ''; for (let i = 0; i < 260; i++) { s.step(); if (i % 8 === 0) o += ((s.head.translation().x - s.carriage.x) * 100).toFixed(1) + ' '; } console.log('cm/0.13s:', o);
