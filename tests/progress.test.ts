import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COTTON, GOLD, ORDERS, ORDER_LOOP_FROM } from '../src/config/balance.ts';
import { activeLight, applyRound, normalizeProgress, orderSpec, skipOrder, stamps } from '../src/core/progress.ts';
import type { RoundFacts } from '../src/core/types.ts';
import { parseSave, repairSave } from '../shared/api.ts';
import { ClawSim, initPhysics } from '../src/claw/sim.ts';
const facts = (p: Partial<RoundFacts> = {}): RoundFacts => ({ machine: 'plush', won: [], miss: null, lifts: [], carried: false, ...p });
const quiet = [{ id: 'whale', n: 0 }, { id: 'star', n: 0 }, { id: 'elephant', n: 0 }];

test('멀리 간 실패일수록 솜이 많고 0은 없다', () => {
  const g = (['empty', 'touch', 'lift', 'top', 'return', 'chute'] as const).map((miss) => applyRound(normalizeProgress({ cotton: 0, orders: quiet }), facts({ miss })).gain);
  assert.deepEqual([...g].sort((a, b) => a - b), g); assert.ok(g[0] >= 1);
});
test('솜이 가득 차면 금색이 늘고, 꽉 찼으면 코인을 준다', () => {
  const p = normalizeProgress({ cotton: COTTON.need - 1, orders: quiet });
  assert.equal(applyRound(p, facts({ miss: 'return' })).turns, 1); assert.equal(p.golden.plush, 1); assert.equal(p.cotton, COTTON.gain.return - 1);
  const q = normalizeProgress({ cotton: COTTON.need - 1, orders: quiet, golden: { big: GOLD.max.big } }), r = applyRound(q, facts({ machine: 'big', miss: 'empty' }));
  assert.equal(r.turns, 0); assert.equal(r.coins, GOLD.overflowCoins); assert.equal(q.golden.big, GOLD.max.big);
});
test('주문 조건: 종류, 부위, 기계', () => {
  const n = (id: string, f: Partial<RoundFacts>) => { const p = normalizeProgress({ orders: [{ id, n: 0 }, ...quiet.slice(0, 2)] }); const r = applyRound(p, facts(f)); return r.done.some((d) => d.spec.id === id) ? orderSpec(id).count : p.orders[0].n; };
  assert.equal(n('bear', { lifts: [{ doll: 'big_bear', part: '머리' }, { doll: 'bear', part: '몸통' }] }), 1);
  assert.equal(n('bear', { lifts: [{ doll: 'frog', part: '몸통' }] }), 0);
  assert.equal(n('ear1', { lifts: [{ doll: 'bunny', part: '왼쪽 귀' }] }), 1);
  assert.equal(n('ear1', { lifts: [{ doll: 'bunny', part: '머리' }] }), 0);
  assert.equal(n('box3', { lifts: [{ doll: 'bear', part: '상자' }] }), 0);
  assert.equal(n('box3', { machine: 'box', lifts: [{ doll: 'bear', part: '상자' }] }), 1);
  assert.equal(n('win2', { won: ['bear', 'frog'] }), 2);
});
test('주문은 끝없이 돌고, 겹치지 않고, 기계 주문은 한 장뿐이다', () => {
  const p = normalizeProgress(undefined), seen = new Set<string>();
  for (let i = 1; i <= 300; i++) {
    assert.ok(skipOrder(p, i % 3, i)); assert.equal(skipOrder(p, 0, i), false);
    const ids = p.orders.map((o) => o.id); ids.forEach((x) => seen.add(x));
    assert.equal(new Set(ids).size, 3); assert.ok(ids.filter((x) => orderSpec(x).machine).length <= 1);
  }
  for (const o of ORDERS.slice(ORDER_LOOP_FROM)) assert.ok(seen.has(o.id), o.id);
});
test('깨진 progress가 코인과 도감을 잃게 하지 않는다', () => {
  const ok = { version: 1, coins: 7, refillAt: 0, bonusDay: '', collection: { bear: 2, frog: 1, star: 1 }, plays: 5, wins: 4, streak: 0, bestStreak: 1 };
  for (const progress of [null, 'x', [], { cotton: -4, gold: { gone: 3, bear: 'a', frog: 2 }, golden: { plush: 99 }, orders: [{ id: 'bear', n: 99 }, { id: 'bear' }, 5], nextOrder: 1e9 }]) {
    for (const s of [parseSave({ ...ok, progress }), repairSave({ ...ok, wins: 99, progress })]) {
      assert.equal(s?.coins, 7); assert.deepEqual(s?.collection, ok.collection); assert.equal(new Set(s!.progress!.orders.map((o) => o.id)).size, 3);
      assert.deepEqual(normalizeProgress(s!.progress), s!.progress);
    }
  }
  assert.equal('progress' in parseSave(ok)!, false);
  assert.equal(stamps(parseSave(ok)!), 3); assert.equal(activeLight('mint', ok).id, 'mint'); assert.equal(activeLight('gold', ok).id, 'base');
});
test('금색은 물리를 바꾸지 않는다: 같은 시드면 같은 결과', async () => {
  await initPhysics();
  const run = (gold: boolean) => {
    const s = new ClawSim(21); s.fill();
    if (gold) for (let i = 0; i < 3; i++) assert.ok(s.gild({}));
    const t = s.dolls[5].bodies[0].translation(); s.start(); s.teleport(t.x, t.z); s.drop();
    for (let i = 0; i < 900 && s.phase !== 'idle'; i++) s.step();
    if (gold) assert.ok(s.dolls.filter((d) => d.gold).length >= 2);
    const out = s.dolls.map((d) => ({ id: d.spec.id, ...d.bodies[0].translation() })); s.dispose(); return out;
  };
  assert.deepEqual(run(true), run(false));
});
