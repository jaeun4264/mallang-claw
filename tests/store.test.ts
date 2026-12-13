import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ECONOMY } from '../src/config/balance.ts';
// 브라우저 흉내: 저장소 하나를 두 탭이 함께 쓴다
const mem = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) },
  matchMedia: () => ({ matches: false }), addEventListener: () => {}, location: { protocol: 'file:' }, setInterval: () => 0,
});
const { Store } = await import('../src/core/store.ts');

test('한 판마다 코인이 1개씩 줄고, 다 쓰면 시작할 수 없다', () => {
  mem.clear();
  const s = new Store();
  for (let i = 1; i <= ECONOMY.startCoins; i++) { assert.equal(s.spend(), true); assert.equal(s.data.coins, ECONOMY.startCoins - i); }
  assert.equal(s.spend(), false);
  assert.equal(s.data.plays, ECONOMY.startCoins);
  assert.ok(s.data.refillAt > Date.now());
  assert.equal(new Store().data.coins, 0);
});
test('시간이 지나면 충전되고 무료 코인은 하루 한 번', () => {
  mem.clear();
  const a = new Store(); while (a.spend()) { /* 다 쓴다 */ }
  const raw = JSON.parse(mem.get('malang.save')!); raw.refillAt = Date.now() - ECONOMY.refillSeconds * 1000 * 1.5; mem.set('malang.save', JSON.stringify(raw));
  const s = new Store(); assert.equal(s.data.coins, 2);
  assert.equal(s.claimBonus(), ECONOMY.dailyBonus); assert.equal(s.claimBonus(), 0);
});
test('두 탭이 서로의 도감과 코인을 덮어쓰지 않는다', () => {
  mem.clear();
  const a = new Store(), b = new Store();
  b.spend(); b.win('bear'); b.finish(true); a.spend(); a.finish(false);
  assert.deepEqual(a.data.collection, { bear: 1 }); assert.equal(a.data.plays, 2); assert.equal(a.data.coins, ECONOMY.startCoins - 2);
});
test('이미 가진 인형은 코인을 돌려준다', () => {
  mem.clear();
  const s = new Store(); s.spend(); s.win('star'); const c = s.data.coins; s.win('star');
  assert.equal(s.data.coins, c + ECONOMY.duplicateRefund.legend); assert.equal(s.data.collection.star, 2);
});
