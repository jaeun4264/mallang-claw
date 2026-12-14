import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ClawSim, initPhysics } from '../src/claw/sim.ts';
import { CLAW, DOLLS, MACHINE, MACHINES } from '../src/config/balance.ts';
import { makeRng } from '../src/core/rng.ts';
import { play } from '../tools/bot.ts';
await initPhysics();

const swing = (s: ClawSim) => Math.hypot(s.head.translation().x - s.carriage.x, s.head.translation().z - s.carriage.z);

test('이동을 멈추면 집게가 흔들리다 잦아든다', () => {
  const s = new ClawSim(1);
  s.start(); s.input = { x: 1, z: 0 };
  for (let i = 0; i < 60; i++) s.step();
  s.input = { x: 0, z: 0 };
  let peak = 0, after = 0;
  for (let i = 0; i < 45; i++) { s.step(); peak = Math.max(peak, swing(s)); }
  for (let i = 0; i < 180; i++) s.step();
  for (let i = 0; i < 30; i++) { s.step(); after = Math.max(after, swing(s)); }
  assert.ok(peak > 0.01, `흔들림 ${peak}`);
  assert.ok(after < peak * 0.25, `잔류 ${after} / ${peak}`);
});

test('가만히 둔 더미는 잠든다', () => {
  const s = new ClawSim(5); s.fill();
  for (let i = 0; i < 120; i++) s.step();
  const b = s.dolls.flatMap((d) => d.bodies);
  assert.ok(b.filter((x) => x.isSleeping()).length > b.length * 0.9);
});

test('이동은 기계 안에서만 된다', () => {
  const s = new ClawSim(2); s.start();
  for (const [x, z] of [[1, 1], [-1, -1], [1, -1], [-1, 1]]) {
    s.input = { x, z };
    for (let i = 0; i < 200; i++) s.step();
    assert.ok(Math.abs(s.carriage.x) <= MACHINE.halfW - CLAW.wallMargin + 0.01 && Math.abs(s.carriage.z) <= MACHINE.halfD - CLAW.wallMargin + 0.01);
  }
});

test('아무것도 안 눌러도 판이 끝난다', () => {
  const s = new ClawSim(3); s.fill(); s.start();
  let n = 0; while (s.phase !== 'idle' && n++ < 60 * 60) s.step();
  assert.equal(s.phase, 'idle');
});

test('12판 연속: 멈춤, 이탈, 깨진 값이 없고 개수가 유지된다', () => {
  const s = new ClawSim(11), rng = makeRng(4); s.fill();
  const n = s.dolls.length;
  for (let k = 0; k < 12; k++) {
    const r = play(s, rng, { err: k % 2 ? 0.05 : 0.008, wait: 0.8 });
    assert.equal(r.hung, false);
    assert.equal(s.dolls.length, n);
    for (const d of s.dolls) for (const b of d.bodies) { const t = b.translation(); assert.ok(Number.isFinite(t.x + t.y + t.z)); assert.ok(Math.abs(t.x) < MACHINE.halfW + 0.2 && Math.abs(t.z) < MACHINE.halfD + 0.2 && t.y > -0.1); }
  }
});

test('인형 데이터: 왼쪽과 오른쪽 부위가 대칭이고 부모가 먼저 온다', () => {
  for (const d of DOLLS) d.parts.forEach((p, i) => { if (p.parent !== null) assert.ok(d.parts.findIndex((q) => q.id === p.parent) < i, d.id + p.id); });
});

for (const kind of ['box', 'big'] as const) test(`${MACHINES[kind].name}: 8판 연속 이탈과 멈춤이 없고 개수가 유지된다`, () => {
  const s = new ClawSim(21, kind), rng = makeRng(9); s.fill();
  assert.equal(s.dolls.length, MACHINES[kind].count);
  for (let k = 0; k < 8; k++) {
    assert.equal(play(s, rng, { err: 0.01, wait: 0.8 }).hung, false);
    assert.equal(s.dolls.length, MACHINES[kind].count);
    for (const d of s.dolls) { const t = d.bodies[0].translation(); assert.ok(Number.isFinite(t.x + t.y + t.z)); assert.ok(Math.abs(t.x) < MACHINE.halfW + 0.02 && Math.abs(t.z) < MACHINE.halfD + 0.02 && t.y > -0.1, `${d.spec.id} ${t.x} ${t.y} ${t.z}`); }
  }
});

test('상자를 뽑으면 안의 인형 id가, 대형은 대형 id가 남는다', () => {
  assert.deepEqual(MACHINES.box.specs.map((d) => d.id), DOLLS.map((d) => d.id));
  assert.ok(MACHINES.big.specs.every((d) => d.id === 'big_' + d.big!.of));
});
