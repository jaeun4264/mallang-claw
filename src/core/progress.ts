// "한 판 더" 규칙: 솜, 금색, 주문, 도장. 저장 모양만 다루고 화면과 물리를 모른다. 서버도 이 파일로 검사한다.
import { COLLECTIBLES, COTTON, GOLD, LIGHTS, MACHINE_KINDS, ORDERS, ORDER_LOOP_FROM, ORDER_SLOTS } from '../config/balance.ts';
import type { LightTheme, MachineKind, OrderSpec } from '../config/balance.ts';
import type { MissStage, Progress, RoundFacts } from './types.ts';

const IDS: ReadonlySet<string> = new Set(COLLECTIBLES.map((d) => d.id));
const MAX = 1_000_000;
const int = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi ? v : d);
const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
export const orderSpec = (id: string): OrderSpec => ORDERS.find((o) => o.id === id)!;
const step = (i: number) => (i + 1 >= ORDERS.length ? ORDER_LOOP_FROM : i + 1);

/** 다음 주문을 꺼낸다. 걸려 있는 것과, 이미 기계 주문이 있을 때의 기계 주문은 건너뛴다 */
function takeNext(p: { nextOrder: number }, others: string[], leaving = ''): string {
  const machineTaken = others.some((id) => orderSpec(id).machine);
  for (let k = 0; k < ORDERS.length * 2; k++) {
    const o = ORDERS[p.nextOrder];
    p.nextOrder = step(p.nextOrder);
    if (others.includes(o.id) || o.id === leaving || (o.machine && machineTaken)) continue;
    return o.id;
  }
  throw new Error('주문 목록이 너무 짧다');
}

/** 무엇이 들어와도 쓸 수 있는 값으로 만든다. 깨진 필드만 기본값이 된다 */
export function normalizeProgress(raw: unknown): Progress {
  const o = obj(raw), golden = obj(o.golden), gold: Record<string, number> = {};
  for (const [k, v] of Object.entries(obj(o.gold))) if (IDS.has(k) && int(v, 1, MAX, 0)) gold[k] = v as number;
  const p: Progress = {
    cotton: int(o.cotton, 0, COTTON.need - 1, COTTON.start), gold,
    golden: Object.fromEntries(MACHINE_KINDS.map((k) => [k, int(golden[k], 0, GOLD.max[k], 0)])) as Record<MachineKind, number>,
    orders: [], nextOrder: int(o.nextOrder, 0, ORDERS.length - 1, ORDER_SLOTS), skippedAt: int(o.skippedAt, -1, MAX, -1), ordersDone: int(o.ordersDone, 0, MAX, 0),
  };
  if (!Array.isArray(o.orders)) { p.orders = ORDERS.slice(0, ORDER_SLOTS).map((x) => ({ id: x.id, n: 0 })); return p; }
  const seen = new Set<string>();
  const slots = Array.from({ length: ORDER_SLOTS }, (_, i) => {
    const e = obj((o.orders as unknown[])[i]), spec = ORDERS.find((x) => x.id === e.id);
    if (!spec || seen.has(spec.id)) return null;
    seen.add(spec.id);
    return { id: spec.id, n: int(e.n, 0, spec.count - 1, 0) };
  });
  slots.forEach((s, i) => { if (!s) slots[i] = { id: takeNext(p, slots.flatMap((x) => (x ? [x.id] : []))), n: 0 }; });
  p.orders = slots as Progress['orders'];
  return p;
}

const base = (id: string) => id.replace(/^big_/, '');
/** 이 판에서 주문이 몇 칸 오르나 */
function orderGain(o: OrderSpec, f: RoundFacts): number {
  if (o.machine && o.machine !== f.machine) return 0;
  const kind = (id: string) => !o.doll || base(id) === o.doll;
  switch (o.goal) {
    case 'play': return 1;
    case 'lift': return f.lifts.some((l) => kind(l.doll) && (!o.part || l.part.endsWith(o.part))) ? 1 : 0;
    case 'carry': return f.carried ? 1 : 0;
    case 'win': return f.won.filter(kind).length;
  }
}

export interface RoundReport {
  machine: MachineKind;
  /** 멀리 간 만큼 받은 솜 (주문 보상은 빼고) */
  gain: number;
  cottonBefore: number; cotton: number;
  /** 금색으로 바꿔야 할 인형 수 */
  turns: number;
  /** 금색 대신 받은 코인 */
  overflow: number;
  done: { slot: number; spec: OrderSpec }[];
  /** 주문과 금색 대신으로 받는 코인. 99에서 자르는 것은 저장소가 한다 */
  coins: number;
}
/** 판이 끝났을 때. p를 직접 고친다 */
export function applyRound(p: Progress, f: RoundFacts): RoundReport {
  const gain = COTTON.gain[f.won.length ? 'won' : (f.miss ?? 'empty') as MissStage], r: RoundReport = { machine: f.machine, gain, cottonBefore: p.cotton, cotton: 0, turns: 0, overflow: 0, done: [], coins: 0 };
  p.cotton += gain;
  p.orders.forEach((o, slot) => { const spec = orderSpec(o.id); o.n += orderGain(spec, f); if (o.n >= spec.count) r.done.push({ slot, spec }); });
  // 다 세고 나서 바꾼다. 새 주문은 이 판의 결과로 오르지 않는다
  for (const { slot, spec } of r.done) {
    p.cotton += spec.cotton ?? 0; r.coins += spec.coins ?? 0; p.ordersDone++;
    p.orders[slot] = { id: takeNext(p, p.orders.filter((_, i) => i !== slot).map((x) => x.id), spec.id), n: 0 };
  }
  while (p.cotton >= COTTON.need) {
    p.cotton -= COTTON.need;
    if (p.golden[f.machine] < GOLD.max[f.machine]) { p.golden[f.machine]++; r.turns++; } else { r.overflow += GOLD.overflowCoins; r.coins += GOLD.overflowCoins; }
  }
  r.cotton = p.cotton;
  return r;
}
export function skipOrder(p: Progress, slot: number, plays: number): boolean {
  if (plays <= p.skippedAt || !p.orders[slot]) return false;
  p.orders[slot] = { id: takeNext(p, p.orders.filter((_, i) => i !== slot).map((x) => x.id), p.orders[slot].id), n: 0 };
  p.skippedAt = plays;
  return true;
}

type Counts = { collection: Record<string, number>; progress?: Progress };
const kinds = (c: Record<string, number>) => Object.entries(c).filter(([k, n]) => IDS.has(k) && n > 0).length;
export const stamps = (s: Counts) => kinds(s.collection) + kinds(s.progress?.gold ?? {});
/** 고른 조명. 모르는 값이거나 아직 안 열렸으면 기본 */
export function activeLight(id: string, s: Counts): LightTheme { const l = LIGHTS.find((x) => x.id === id); return l && stamps(s) >= l.need ? l : LIGHTS[0]; }
