import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { BOARD } from '../src/config/balance.ts';
import type { BoardRemote, Change, PlayerDoc } from '../src/core/board.ts';

const mem = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) },
  addEventListener: () => {}, document: { hidden: false, addEventListener: () => {} },
});
Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true });
const { Board, RemoteError, allowance, nameProblem, rankRows, suggestName } = await import('../src/core/board.ts');
const { Ledger } = await import('../src/core/ledger.ts');
mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_800_000_000_000 });
const settle = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
const pass = async (sec: number) => { for (let i = 0; i < sec; i++) { mock.timers.tick(1000); await settle(); } };

/** 규칙까지 흉내 내는 서버. 여러 기기가 하나를 같이 쓴다 */
class Server {
  docs = new Map<string, PlayerDoc>(); writes = 0;
  /** lost: 저장은 됐는데 답이 안 온다, down: 닿지 않는다 */
  mode: 'ok' | 'lost' | 'down' = 'ok';
  remote(login: string, signedIn = false): BoardRemote {
    let tell: (u: string | null) => void = () => {};
    return {
      onUser(cb) { tell = cb; cb(signedIn ? login : null); },
      login: async () => { tell(login); return login; }, logout: async () => { tell(null); },
      get: async (u) => this.reach(this.docs.get(u) ?? null),
      change: async (u, fn) => {
        this.reach(null);
        const old = this.docs.get(u) ?? null, c = fn(old);
        if (!c) return old;
        this.apply(u, old, c); this.writes++;
        if (this.mode === 'lost') throw new RemoteError('offline');
        return this.docs.get(u) ?? null;
      },
      watch: () => () => {}, countAbove: async () => 0,
    };
  }
  private reach<T>(v: T): T { if (this.mode === 'down') throw new RemoteError('offline'); return v; }
  private apply(uid: string, old: PlayerDoc | null, c: Change) {
    const at = Date.now();
    if (c.type === 'remove') this.docs.delete(uid);
    else if (c.type === 'create') { if (old || c.total > BOARD.stepMax) throw new RemoteError('denied'); this.docs.set(uid, { uid, name: c.name, total: c.total, at, acks: c.acks }); }
    else if (c.type === 'rename') this.docs.set(uid, { ...old!, name: c.name });
    else {
      const sec = Math.floor((at - old!.at) / 1000), more = c.total - old!.total;
      if (sec < BOARD.ruleGap || more < 1 || more > Math.min(BOARD.stepMax, BOARD.burst + Math.floor(sec / BOARD.secondsPerDoll))) throw new RemoteError('denied');
      this.docs.set(uid, { ...old!, total: c.total, at, acks: c.acks });
    }
  }
}
/** 새 브라우저나 새로고침. storage를 주면 그 브라우저를 이어 쓴다 */
const boot = async (sv: Server, login: string, collected: number, signedIn = false) => { const b = new Board(collected, async () => sv.remote(login, signedIn)); await settle(); return b; };

test('첫 로그인 때 전에 뽑은 개수가 한 번만 올라가고, 다시 들어와도 더해지지 않는다', async () => {
  mem.clear(); const sv = new Server();
  const a = await boot(sv, 'u1', 12);
  assert.equal(a.view().account, 'guest');
  assert.equal(await a.login(), null); assert.equal(a.view().account, 'name'); assert.equal(a.view().loose, 12);
  assert.equal(await a.join(' 말랑이 '), null);
  assert.equal(sv.docs.get('u1')!.total, 12); assert.equal(sv.docs.get('u1')!.name, '말랑이'); assert.equal(a.view().total, 12);
  await a.logout(); assert.equal(await a.login(), null); await pass(60);
  const b = await boot(sv, 'u1', 12, true); await pass(60);
  assert.equal(b.view().account, 'in'); assert.equal(sv.docs.get('u1')!.total, 12);
});
test('같은 브라우저에서 계정을 바꿔도 앞 계정의 개수가 옮겨 가지 않는다', async () => {
  mem.clear(); const sv = new Server();
  const a = await boot(sv, 'u1', 5); await a.login(); await a.join('하나'); a.win(); await a.logout();
  a.win(); // 게스트로 하나
  const b = await boot(sv, 'u2', 7); await b.login(); await b.join('둘둘'); await pass(60);
  assert.equal(sv.docs.get('u1')!.total, 5); assert.equal(sv.docs.get('u2')!.total, 1);
  await b.logout();
  const c = await boot(sv, 'u1', 7); await c.login(); await pass(60);
  assert.equal(sv.docs.get('u1')!.total, 6, '로그아웃 전에 못 올린 하나는 원래 계정으로');
});
test('두 기기에서 뽑은 개수가 합쳐진다', async () => {
  mem.clear(); const sv = new Server();
  const a = await boot(sv, 'u1', 3); await a.login(); await a.join('나나'); await pass(30);
  const phoneA = new Map(mem); mem.clear();
  const b = await boot(sv, 'u1', 4); await b.login(); await pass(60);
  assert.equal(sv.docs.get('u1')!.total, 7);
  b.win(); b.flush(); await pass(30);
  mem.clear(); for (const [k, v] of phoneA) mem.set(k, v);
  a.win(); a.flush(); await pass(60);
  assert.equal(sv.docs.get('u1')!.total, 9);
});
test('저장은 됐는데 답이 안 온 묶음은 다시 보내도 두 번 더해지지 않는다', async () => {
  mem.clear(); const sv = new Server();
  const a = await boot(sv, 'u1', 0); await a.login(); await a.join('나나'); await pass(30);
  sv.mode = 'lost'; a.win(); a.win(); a.flush(); await settle();
  assert.equal(sv.docs.get('u1')!.total, 2); assert.equal(a.view().pending, 2);
  sv.mode = 'ok'; a.win(); await pass(120);
  assert.equal(sv.docs.get('u1')!.total, 3); assert.equal(a.view().pending, 0); assert.equal(a.view().total, 3);
});
test('끊긴 동안 뽑은 것은 새로고침해도 남고, 많아도 규칙 안에서 나눠 전부 올라간다', async () => {
  mem.clear(); const sv = new Server();
  const a = await boot(sv, 'u1', 450); await a.login(); await a.join('나나');
  assert.equal(sv.docs.get('u1')!.total, 300, '첫 문서는 300까지');
  sv.mode = 'down'; for (let i = 0; i < 40; i++) a.win(); a.flush(); await pass(30);
  const b = await boot(sv, 'u1', 490, true); assert.equal(b.view().pending, 190); assert.equal(b.view().total, 490);
  sv.mode = 'ok'; const c = await boot(sv, 'u1', 490, true); await pass(1200);
  assert.equal(sv.docs.get('u1')!.total, 490); assert.equal(c.view().pending, 0);
});
test('연달아 뽑으면 20초에 한 번만 쓴다', async () => {
  mem.clear(); const sv = new Server();
  const a = await boot(sv, 'u1', 0); await a.login(); await a.join('나나'); await pass(30);
  const before = sv.writes;
  for (let i = 0; i < 4; i++) { a.win(); a.flush(); await pass(4); }
  assert.equal(sv.writes - before, 1); await pass(20); assert.equal(sv.writes - before, 2); assert.equal(sv.docs.get('u1')!.total, 4);
});
test('지우면 문서와 안 올린 개수가 사라지고 다시 만들면 0부터다', async () => {
  mem.clear(); const sv = new Server();
  const a = await boot(sv, 'u1', 9); await a.login(); await a.join('나나'); a.win();
  assert.equal(await a.remove(), true); assert.equal(sv.docs.size, 0); assert.equal(a.view().account, 'guest');
  await a.login(); assert.equal(a.view().account, 'name'); assert.equal(a.view().loose, 0);
});
test('깨진 장부는 다시 세지 않는다', () => {
  mem.clear(); mem.set('malang.board', '{oops'); assert.equal(new Ledger(50).data.loose, 0);
  mem.set('malang.board', JSON.stringify({ v: 1, loose: -3, owed: { u: { n: 2, batch: { id: 'x', n: 9 } } }, me: { uid: 'u' } }));
  const l = new Ledger(50); assert.equal(l.data.loose, 0); assert.equal(l.data.me, null); assert.deepEqual(l.data.owed, { u: { n: 2 } });
});
test('순위: 같은 개수는 같은 순위, 먼저 된 사람이 위, 겹친 별명에만 꼬리표', () => {
  const d = (uid: string, name: string, total: number, at: number): PlayerDoc => ({ uid, name, total, at, acks: [] });
  const r = rankRows([d('a', '곰', 9, 5), d('b', '곰', 4, 9), d('c', '펭', 4, 3), d('e', '끝', 1, 1)], { uid: 'me', name: '나나', total: 4 });
  assert.deepEqual(r.map((x) => [x.uid, x.rank]), [['a', 1], ['c', 2], ['b', 2], ['me', 2], ['e', 5]]);
  assert.match(r[0].tag, /^#\d{4}$/); assert.equal(r[1].tag, '');
});
test('별명 규칙', () => {
  for (const s of ['말랑', '  Bear7 ', '가나다라마바사아자차']) assert.equal(nameProblem(s), null, s);
  assert.equal(nameProblem('곰'), 'length'); assert.equal(nameProblem('가나다라마바사아자차카'), 'length');
  for (const s of ['ㅋㅋㅋ', '곰 돌이', '<b>x</b>', '곰🐻곰']) assert.equal(nameProblem(s), 'chars', s);
  assert.equal(nameProblem('xAdMiNx'), 'blocked');
  for (let i = 0; i < 300; i++) { const s = suggestName(); assert.equal(nameProblem(s), null, s); }
  assert.equal(allowance(0), 10); assert.equal(allowance(105), 20); assert.equal(allowance(1e9), 300);
});
test('보안 규칙의 숫자와 금지어가 BOARD와 같다', () => {
  const r = fs.readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
  for (const s of [
    `matches('${BOARD.namePattern}')`, `.*(${BOARD.nameBlock.join('|')}).*`, `a.size() <= ${BOARD.acksMax}`, `.size() <= ${BOARD.acksChars}`,
    `total <= ${BOARD.totalMax}`, `sec >= ${BOARD.ruleGap} `, `more <= ${BOARD.stepMax} `, `more <= ${BOARD.burst} + sec / ${BOARD.secondsPerDoll}`,
    `>= ${BOARD.nameGap}`, `limit <= ${BOARD.rankCap}`, `total <= ${BOARD.stepMax}\n`,
  ]) assert.ok(r.replaceAll('\r\n', '\n').includes(s), s);
  assert.ok(BOARD.acksMax * BOARD.ackLength <= BOARD.acksChars);
});
