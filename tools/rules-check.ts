// firestore.rules를 진짜 Firestore 에뮬레이터에서 검사한다. 에뮬레이터(127.0.0.1:8181, 프로젝트 demo-malang)가 켜져 있어야 한다.
// 사용: firebase emulators:exec --project demo-malang "node tools/rules-check.ts"  (Java 21 이상 필요)
import { initializeApp } from 'firebase/app';
import { collection, connectFirestoreEmulator, deleteDoc, doc, getCountFromServer, getDoc, getDocs, initializeFirestore, limit, orderBy, query, serverTimestamp, setDoc, setLogLevel, terminate, updateDoc, where } from 'firebase/firestore';
import type { Firestore } from 'firebase/firestore';
import { BOARD } from '../src/config/balance.ts';

setLogLevel('silent');
const REST = 'http://127.0.0.1:8181/v1/projects/demo-malang/databases/(default)/documents', OWNER = { authorization: 'Bearer owner', 'content-type': 'application/json' };
const open: Firestore[] = [];
function as(uid: string | null, provider = 'google.com'): Firestore {
  const db = initializeFirestore(initializeApp({ projectId: 'demo-malang', apiKey: 'demo' }, `${uid}-${provider}-${open.length}`), {});
  connectFirestoreEmulator(db, '127.0.0.1', 8181, uid ? { mockUserToken: { sub: uid, firebase: { sign_in_provider: provider as 'google.com', identities: {} } } } : {});
  open.push(db);
  return db;
}
/** 규칙을 건너뛰고 과거 시각의 문서를 심는다 */
async function seed(uid: string, total: number, agoSec: number, nameAgo = agoSec) {
  const t = (s: number) => ({ timestampValue: new Date(Date.now() - s * 1000).toISOString() });
  const r = await fetch(`${REST}/players/${uid}`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: { name: { stringValue: '심은곰' }, total: { integerValue: String(total) }, at: t(agoSec), nameAt: t(nameAgo), acks: { arrayValue: {} } } }) });
  if (!r.ok) throw new Error(await r.text());
}
let bad = 0;
async function expect(ok: boolean, what: string, fn: () => Promise<unknown>) {
  let got = true, why = '';
  try { await fn(); } catch (e) { got = false; why = (e as { code?: string }).code ?? String(e); if (!ok && why !== 'permission-denied') { bad++; console.log(`실패  ${what}: 거절 이유가 ${why}`); return; } }
  if (got !== ok) bad++;
  console.log(`${got === ok ? '통과' : '실패'}  ${ok ? '허용' : '거절'}  ${what}${got === ok ? '' : ` (${why || '허용됨'})`}`);
}
const now = serverTimestamp, fresh = (p: object = {}) => ({ name: '말랑이', total: 12, at: now(), nameAt: now(), acks: ['abcdefghijkl'], ...p });

await fetch('http://127.0.0.1:8181/emulator/v1/projects/demo-malang/databases/(default)/documents', { method: 'DELETE' });
const me = as('me'), guest = as(null), other = as('other'), anon = as('anon', 'anonymous');
const at = (db: Firestore, uid: string) => doc(db, 'players', uid);

await expect(false, '로그인 없이 만들기', () => setDoc(at(guest, 'me'), fresh()));
await expect(false, '익명 로그인으로 만들기', () => setDoc(at(anon, 'anon'), fresh()));
await expect(false, '남의 문서 만들기', () => setDoc(at(other, 'me'), fresh()));
await expect(false, '첫 개수 301', () => setDoc(at(me, 'me'), fresh({ total: 301 })));
await expect(false, '음수', () => setDoc(at(me, 'me'), fresh({ total: -1 })));
await expect(false, '소수', () => setDoc(at(me, 'me'), fresh({ total: 1.5 })));
await expect(false, '필드 더하기(email)', () => setDoc(at(me, 'me'), fresh({ email: 'x@y.z' })));
await expect(false, '기기 시각 쓰기', () => setDoc(at(me, 'me'), fresh({ at: new Date(0) })));
for (const name of ['곰', '가나다라마바사아자차카', 'ㅋㅋㅋ', '곰 돌이', '<b>x', 'xADMINx', '운영자님', 7]) await expect(false, `별명 ${name}`, () => setDoc(at(me, 'me'), fresh({ name })));
await expect(false, 'acks 6개', () => setDoc(at(me, 'me'), fresh({ acks: ['1', '2', '3', '4', '5', '6'] })));
await expect(false, 'acks가 너무 김', () => setDoc(at(me, 'me'), fresh({ acks: ['x'.repeat(81)] })));
await expect(true, '첫 문서, 열 글자 별명, 300개', () => setDoc(at(me, 'me'), fresh({ name: '가나다라마바사아자차', total: 300 })));
await expect(false, '10초 안에 또 올리기', () => updateDoc(at(me, 'me'), { total: 301, at: now(), acks: ['b'] }));
await expect(false, '10분 안에 별명 바꾸기', () => updateDoc(at(me, 'me'), { name: '새이름', nameAt: now() }));

await seed('me', 50, 60);
await expect(false, '60초에 17개', () => updateDoc(at(me, 'me'), { total: 67, at: now(), acks: ['b'] }));
await expect(false, '줄이기', () => updateDoc(at(me, 'me'), { total: 49, at: now(), acks: ['b'] }));
await expect(false, '남의 개수 올리기', () => updateDoc(at(other, 'me'), { total: 51, at: now(), acks: ['b'] }));
await expect(false, '개수와 별명을 한 번에', () => updateDoc(at(me, 'me'), { total: 51, at: now(), acks: ['b'], name: '새이름' }));
await expect(true, '60초에 16개', () => updateDoc(at(me, 'me'), { total: 66, at: now(), acks: ['b'] }));
await seed('me', 50, 86400);
await expect(false, '하루 뒤 301개', () => updateDoc(at(me, 'me'), { total: 351, at: now(), acks: ['b'] }));
await expect(true, '하루 뒤 300개', () => updateDoc(at(me, 'me'), { total: 350, at: now(), acks: ['b'] }));
await seed('me', BOARD.totalMax, 86400);
await expect(false, '최대 넘기', () => updateDoc(at(me, 'me'), { total: BOARD.totalMax + 1, at: now(), acks: ['b'] }));
await expect(false, '나쁜 별명으로 바꾸기', () => updateDoc(at(me, 'me'), { name: 'FuCk', nameAt: now() }));
await expect(true, '10분 뒤 별명 바꾸기', () => updateDoc(at(me, 'me'), { name: '새이름', nameAt: now() }));

const players = (db: Firestore) => collection(db, 'players');
await expect(true, '로그인 없이 목록 10', () => getDocs(query(players(guest), where('total', '>', 0), orderBy('total', 'desc'), limit(10))));
await expect(true, '로그인 없이 하나 읽기', () => getDoc(at(guest, 'me')));
await expect(true, '개수 세기 limit 1000', () => getCountFromServer(query(players(me), where('total', '>', 5), limit(BOARD.rankCap))));
await expect(false, '목록 limit 1001', () => getDocs(query(players(guest), limit(1001))));
await expect(false, '목록 limit 없음', () => getDocs(players(guest)));
await expect(false, '다른 모음 쓰기', () => setDoc(doc(me, 'etc', 'x'), { a: 1 }));
await expect(false, '남의 문서 지우기', () => deleteDoc(at(other, 'me')));
await expect(true, '내 문서 지우기', () => deleteDoc(at(me, 'me')));

await Promise.all(open.map((d) => terminate(d)));
console.log(bad ? `\n${bad}개 실패` : '\n모두 통과');
process.exit(bad ? 1 : 0);
