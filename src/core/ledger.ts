// 빌보드 장부: "아직 서버에 안 올린 개수"만 적는다. 같은 인형을 두 번 세지 않는 것이 전부다.
// 화면과 Firebase를 모른다. 바꾸기 직전에 늘 다시 읽어 다른 탭의 기록을 덮어쓰지 않는다.
import { BOARD } from '../config/balance.ts';

export const LEDGER_KEY = 'malang.board';
export interface Batch { id: string; n: number }
export interface Owed { n: number; batch?: Batch }
export interface Me { uid: string; name: string; total: number }
export interface LedgerData { v: 1; me: Me | null; /** 게스트로 뽑아 주인이 없는 개수 */ loose: number; owed: Record<string, Owed>; guest: boolean }

const obj = (v: unknown): Record<string, unknown> | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const count = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? Math.min(v, BOARD.totalMax) : 0);

/** 깨진 칸은 0으로 본다. 다시 세면 두 번 올라갈 수 있으므로 적게 세는 쪽을 고른다 */
export function parseLedger(raw: unknown): LedgerData {
  const o = obj(raw) ?? {}, m = obj(o.me), owed: Record<string, Owed> = {};
  for (const [uid, v] of Object.entries(obj(o.owed) ?? {})) {
    const e = obj(v), n = count(e?.n), b = obj(e?.batch), bn = count(b?.n);
    if (n) owed[uid] = { n, ...(typeof b?.id === 'string' && b.id && bn && bn <= n ? { batch: { id: b.id, n: bn } } : {}) };
  }
  return {
    v: 1, loose: count(o.loose), owed, guest: o.guest === true,
    me: m && typeof m.uid === 'string' && m.uid && typeof m.name === 'string' ? { uid: m.uid, name: m.name, total: count(m.total) } : null,
  };
}
function newId(): string {
  const abc = 'abcdefghijklmnopqrstuvwxyz0123456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(BOARD.ackLength)), (b) => abc[b % abc.length]).join('');
}

export class Ledger {
  data: LedgerData;
  /** collected: 지금까지 이 브라우저에서 뽑은 개수. 장부가 아예 없을 때 한 번만 쓴다 */
  constructor(collected: number) {
    let raw: string | null = null;
    try { raw = localStorage.getItem(LEDGER_KEY); } catch { /* 막힘: 이번 실행 동안만 */ }
    this.data = raw === null ? { ...parseLedger(null), loose: count(collected) } : this.parse(raw);
    this.write();
  }
  private parse(raw: string): LedgerData { try { return parseLedger(JSON.parse(raw)); } catch { return parseLedger(null); } }
  private write() { try { localStorage.setItem(LEDGER_KEY, JSON.stringify(this.data)); } catch { /* 막힘 */ } }
  read(): LedgerData {
    try { const raw = localStorage.getItem(LEDGER_KEY); if (raw !== null) this.data = this.parse(raw); } catch { /* 막힘 */ }
    return this.data;
  }
  private edit(fn: (d: LedgerData) => void) { this.read(); fn(this.data); this.write(); }

  win() { this.edit((d) => { if (d.me) (d.owed[d.me.uid] ??= { n: 0 }).n++; else d.loose++; }); }
  setGuest() { this.edit((d) => { d.guest = true; }); }
  /** 주인 없는 개수를 이 계정 몫으로 옮긴다. 한 번 옮긴 것은 다른 계정으로 가지 않는다 */
  claim(uid: string) { this.edit((d) => { if (d.loose) { (d.owed[uid] ??= { n: 0 }).n += d.loose; d.loose = 0; } }); }
  signIn(me: Me) { this.edit((d) => { d.me = me; }); }
  signOut() { this.edit((d) => { d.me = null; d.guest = true; }); }
  /** 기록을 지웠다. 안 올린 것도 함께 버린다 */
  forget(uid: string) { this.edit((d) => { delete d.owed[uid]; if (d.me?.uid === uid) d.me = null; }); }
  update(uid: string, p: Partial<Omit<Me, 'uid'>>) { this.edit((d) => { if (d.me?.uid === uid) Object.assign(d.me, p); }); }

  pending(uid: string): number { return this.data.owed[uid]?.n ?? 0; }
  /** 보낼 묶음. 결과를 모르는 묶음이 있으면 그것부터 다시 보낸다 */
  batch(uid: string, max: number): Batch | null {
    this.edit((d) => { const o = d.owed[uid]; if (o?.n) o.batch ??= { id: newId(), n: Math.max(1, Math.min(o.n, max)) }; });
    return this.data.owed[uid]?.batch ?? null;
  }
  /** 올라가지 않은 것이 확실한 묶음만 푼다. 개수는 그대로 남는다 */
  drop(uid: string, id: string) { this.edit((d) => { const o = d.owed[uid]; if (o?.batch?.id === id) delete o.batch; }); }
  /** 서버 문서를 읽을 때마다 부른다. 보낸 묶음이 들어가 있으면 장부에서 지운다. 몇 번 불러도 한 번만 빠진다 */
  settle(uid: string, acks: string[], total: number, exact = false) {
    this.edit((d) => {
      const o = d.owed[uid];
      if (o?.batch && acks.includes(o.batch.id)) { o.n -= o.batch.n; delete o.batch; if (o.n <= 0) delete d.owed[uid]; }
      if (d.me?.uid === uid) d.me.total = exact ? total : Math.max(d.me.total, total);
    });
  }
}
