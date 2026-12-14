import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSave, repairSave } from '../shared/api.ts';
const ok = { version: 1, coins: 7, refillAt: 0, bonusDay: '2026-12-14', collection: { bear: 2 }, plays: 5, wins: 2, streak: 0, bestStreak: 1 };
test('정상 저장은 그대로 읽는다', () => assert.deepEqual(parseSave(ok), ok));
test('일부가 깨져도 도감과 코인은 살린다', () => {
  const r = repairSave({ ...ok, wins: 99, collection: { bear: 2, gone: 3 } });
  assert.equal(r?.coins, 7); assert.deepEqual(r?.collection, { bear: 2 }); assert.equal(r?.wins, 5);
  assert.equal(repairSave('x'), null);
});
test('대형 인형도 저장된다', () => assert.deepEqual(parseSave({ ...ok, collection: { bear: 1, big_bear: 2 } })?.collection, { bear: 1, big_bear: 2 }));
