// 빌보드: 로그인 상태, 올리기, 순위 계산. Firebase는 BoardRemote 뒤에 있고 화면은 view()만 읽는다.
// 여기서 무엇이 실패해도 게임은 멈추지 않는다.
import { BOARD } from '../config/balance.ts';
import { LEDGER_KEY, Ledger } from './ledger.ts';

export interface PlayerDoc { uid: string; name: string; total: number; /** 총수가 바뀐 서버 시각 (ms) */ at: number; acks: string[] }
export type Fail = 'closed' | 'blocked' | 'offline' | 'denied' | 'quota' | 'failed';
/** 원격 오류는 모두 이것으로 바꿔 던진다 */
export class RemoteError extends Error { kind: Fail; constructor(kind: Fail, message = kind as string) { super(message); this.kind = kind; } }

export interface BoardRemote {
  onUser(cb: (uid: string | null) => void): void;
  login(): Promise<string>;
  logout(): Promise<void>;
  get(uid: string): Promise<PlayerDoc | null>;
  /** 한 사람의 문서를 읽고 고치기를 한 번에 한다. fn이 null이면 쓰지 않는다. 끝난 뒤의 모습을 돌려준다 */
  change(uid: string, fn: (d: PlayerDoc | null) => Change | null): Promise<PlayerDoc | null>;
  /** 위에서 n명. fresh가 false면 끊긴 동안 기억에 남은 목록이다 */
  watch(n: number, cb: (rows: PlayerDoc[], fresh: boolean) => void, fail: (k: Fail) => void): () => void;
  /** total보다 많은 사람 수. cap에서 멈춘다 */
  countAbove(total: number, cap: number): Promise<number>;
}
export type Change =
  | { type: 'create'; name: string; total: number; acks: string[] }
  | { type: 'add'; total: number; acks: string[] }
  | { type: 'rename'; name: string }
  | { type: 'remove' };

export interface BoardRow { uid: string; name: string; /** 같은 별명이 보일 때만 "#4821" */ tag: string; total: number; rank: number; mine: boolean }
export type ListState = 'loading' | 'ok' | 'empty' | 'offline' | 'quota';
export interface BoardView {
  /** wait: 로그인 도구를 받는 중, name: 로그인했지만 별명이 없음, in: 다 됨 */
  account: 'wait' | 'guest' | 'name' | 'in';
  /** 전에 게스트로 시작한 적이 있다 */
  returning: boolean;
  name: string; tag: string; total: number;
  /** 아직 서버에 안 올라간 개수 */
  pending: number;
  /** 별명을 정하면 더해질 개수 */
  loose: number;
  state: ListState; rows: BoardRow[];
  /** null: 아직 모름, Infinity: rankCap 밖 */
  rank: number | null;
}

const NAME = new RegExp(BOARD.namePattern);
export const cleanName = (s: string) => s.normalize('NFC').trim();
export function nameProblem(raw: string): 'length' | 'chars' | 'blocked' | null {
  const s = cleanName(raw);
  if (s.length < BOARD.nameMin || s.length > BOARD.nameMax) return 'length';
  if (!NAME.test(s)) return 'chars';
  const low = s.toLowerCase();
  return BOARD.nameBlock.some((w) => low.includes(w)) ? 'blocked' : null;
}
const pick = <T>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)];
export const suggestName = () => pick(BOARD.nameFront) + pick(BOARD.nameBack) + String(10 + Math.floor(Math.random() * 90));
/** uid로 만드는 네 자리 꼬리표 */
export function tagOf(uid: string): string { let n = 7; for (let i = 0; i < uid.length; i++) n = (n * 31 + uid.charCodeAt(i)) >>> 0; return '#' + String(1000 + (n % 9000)); }

/** 마지막으로 올린 뒤 지난 시간(초)에 한 번에 올릴 수 있는 양. 규칙과 같은 식에서 여유를 뺀 것 */
export const allowance = (seconds: number) => Math.min(BOARD.stepMax, BOARD.burst + Math.floor(Math.max(0, seconds - BOARD.clockSlack) / BOARD.secondsPerDoll));

/** 목록에 내 최신 개수를 끼워 넣고 순위를 매긴다. 개수가 같으면 같은 순위, 먼저 된 사람이 위 */
export function rankRows(docs: PlayerDoc[], me: { uid: string; name: string; total: number } | null): BoardRow[] {
  const list = docs.filter((d) => d.uid !== me?.uid).map((d) => ({ uid: d.uid, name: d.name, total: d.total, at: d.at }));
  if (me && me.total > 0) {
    const old = docs.find((d) => d.uid === me.uid);
    list.push({ ...me, at: old && old.total === me.total ? old.at : Infinity });
  }
  list.sort((a, b) => b.total - a.total || (a.at === b.at ? 0 : a.at - b.at));
  const names = new Map<string, number>();
  for (const d of list) names.set(d.name, (names.get(d.name) ?? 0) + 1);
  return list.map((d) => ({ uid: d.uid, name: d.name, total: d.total, mine: d.uid === me?.uid, tag: names.get(d.name)! > 1 ? tagOf(d.uid) : '', rank: 1 + list.filter((x) => x.total > d.total).length }));
}

// 아래 셋은 쓰기 전에 던진다. 올라가지 않은 것이 확실하다
class Later extends Error {}   // 다른 기기가 방금 올렸다
class TooMuch extends Error {} // 묶음이 허용량보다 크다
class Full extends Error {}    // 총수가 최대

/** 초. 이만큼 답이 없으면 끊긴 것으로 본다 */
const WAIT = 12;
const limitTime = <T>(p: Promise<T>) => new Promise<T>((ok, no) => {
  const t = setTimeout(() => no(new RemoteError('offline')), WAIT * 1000);
  p.then((v) => { clearTimeout(t); ok(v); }, (e) => { clearTimeout(t); no(e); });
});
const kindOf = (e: unknown): Fail => (e instanceof RemoteError ? e.kind : 'failed');

export class Board {
  private ledger: Ledger;
  private remote: BoardRemote | null = null;
  private account: BoardView['account'] = 'wait';
  private uid: string | null = null;
  private subs = new Set<() => void>();

  /** collected: 지금까지 이 브라우저에서 뽑은 개수. 장부가 처음 생길 때만 쓴다 */
  constructor(collected: number, load: () => Promise<BoardRemote>) {
    this.ledger = new Ledger(collected);
    void this.connect(load);
    addEventListener('storage', (e) => { if (e.key === LEDGER_KEY || e.key === null) { this.ledger.read(); this.changed(); } });
    addEventListener('online', () => { this.retry = 0; this.retryAt = 0; if (!this.remote) void this.connect(load); this.flush(); });
    addEventListener('pointerdown', () => this.touch(), true);
    addEventListener('keydown', () => this.touch(), true);
    document.addEventListener('visibilitychange', () => { this.hiddenAt = document.hidden ? Date.now() : 0; if (!document.hidden) { this.touch(); this.flush(); } });
    setInterval(() => this.watchOrStop(), 5000);
  }
  on(cb: () => void) { this.subs.add(cb); return () => { this.subs.delete(cb); }; }
  private changed() { for (const c of this.subs) c(); }

  // ── 계정 ──
  private connecting = false;
  private async connect(load: () => Promise<BoardRemote>) {
    if (this.connecting) return;
    this.connecting = true;
    try {
      this.remote = await load();
      this.remote.onUser((uid) => void this.userChanged(uid));
      this.watchOrStop();
    } catch {
      this.state = 'offline';
      if (this.account === 'wait') this.account = 'guest';
      this.changed();
    } finally { this.connecting = false; }
  }
  private loggingIn = false;
  private async userChanged(uid: string | null) {
    this.uid = uid;
    const me = this.ledger.read().me;
    if (!uid) { if (me) this.ledger.signOut(); this.account = 'guest'; this.changed(); return; }
    if (this.loggingIn) return; // login()이 이어서 처리한다
    if (me?.uid === uid) { this.account = 'in'; this.changed(); }
    try { await this.enter(uid); } catch { if (this.account === 'wait') this.account = 'guest'; this.changed(); }
  }
  /** 문서를 읽어 별명이 있으면 들어가고, 없으면 별명 단계로 */
  private async enter(uid: string) {
    const doc = await limitTime(this.remote!.get(uid));
    if (this.uid !== uid) return;
    if (doc) this.adopt(doc);
    else { if (this.ledger.read().me?.uid === uid) this.ledger.signOut(); this.account = 'name'; }
    this.changed();
  }
  private adopt(doc: PlayerDoc) {
    this.ledger.signIn({ uid: doc.uid, name: doc.name, total: doc.total });
    this.ledger.claim(doc.uid);
    this.ledger.settle(doc.uid, doc.acks, doc.total, true);
    this.account = 'in';
    this.flush();
  }
  /** 클릭 안에서 바로 불러야 팝업이 막히지 않는다 */
  async login(): Promise<Fail | null> {
    if (!this.remote) return 'offline';
    this.loggingIn = true;
    try {
      if (!this.uid) this.uid = await this.remote.login();
      await this.enter(this.uid);
      return null;
    } catch (e) { return kindOf(e); } finally { this.loggingIn = false; }
  }
  /** 첫 별명. 뽑아 둔 개수도 함께 올린다 */
  async join(raw: string): Promise<Fail | null> {
    const uid = this.uid, name = cleanName(raw);
    if (!uid || !this.remote) return 'offline';
    this.ledger.claim(uid);
    const b = this.ledger.batch(uid, BOARD.stepMax);
    try {
      const doc = await limitTime(this.remote.change(uid, (d) => (d ? null : { type: 'create', name, total: b?.n ?? 0, acks: b ? [b.id] : [] })));
      if (!doc) return 'failed';
      this.lastSend = Date.now();
      this.adopt(doc); this.changed();
      return null;
    } catch (e) { if (b && kindOf(e) === 'denied') this.ledger.drop(uid, b.id); return kindOf(e); }
  }
  async rename(raw: string): Promise<Fail | null> {
    const uid = this.uid, name = cleanName(raw);
    if (!uid || !this.remote) return 'offline';
    try {
      const doc = await limitTime(this.remote.change(uid, (d) => (d && d.name !== name ? { type: 'rename', name } : null)));
      if (!doc) return 'failed';
      this.ledger.update(uid, { name: doc.name }); this.changed();
      return null;
    } catch (e) { return kindOf(e); }
  }
  async logout(): Promise<boolean> {
    try { await this.remote?.logout(); } catch { return false; }
    this.ledger.signOut(); this.uid = null; this.account = 'guest'; this.farRank = null; this.changed();
    return true;
  }
  async remove(): Promise<boolean> {
    const uid = this.uid;
    if (!uid || !this.remote) return false;
    try { await limitTime(this.remote.change(uid, (d) => (d ? { type: 'remove' } : null))); } catch { return false; }
    this.ledger.forget(uid); this.docs = this.docs.filter((d) => d.uid !== uid);
    return this.logout();
  }
  playAsGuest() { this.ledger.setGuest(); }

  // ── 올리기 ──
  private lastSend = 0; private retry = 0; private retryAt = 0; private timer = 0; private sending = false;
  /** 규칙이 한 번 거절했다. 시계가 빠른 기기일 수 있어 작은 묶음으로 보낸다 */
  private small = false;
  /** 인형 하나가 배출구로 떨어진 순간 */
  win() { this.ledger.win(); this.changed(); }
  /** 안 올린 것이 있으면 간격을 지켜 보낸다. 몇 번 불러도 된다 */
  flush() {
    clearTimeout(this.timer);
    const me = this.ledger.read().me;
    if (!this.remote || this.sending || this.account !== 'in' || !me || me.uid !== this.uid || !this.ledger.pending(me.uid)) return;
    const wait = Math.max(this.lastSend + BOARD.sendGap * 1000, this.retryAt) - Date.now();
    if (wait > 0) { this.timer = setTimeout(() => this.flush(), wait) as unknown as number; return; }
    this.sending = true;
    const locks = navigator.locks as LockManager | undefined;
    const run = locks
      ? locks.request('malang.board', { ifAvailable: true }, async (l) => { if (l) await this.send(me.uid); else this.retryAt = Date.now() + 5000; }) // 다른 탭이 보내는 중
      : this.send(me.uid);
    void Promise.resolve(run).catch(() => { this.retryAt = Date.now() + BOARD.retryMax * 1000; })
      .finally(() => { this.sending = false; this.changed(); this.flush(); });
  }
  private async send(uid: string) {
    const b = this.ledger.batch(uid, this.small ? BOARD.burst : BOARD.stepMax);
    if (!b) return;
    let room: number = BOARD.burst;
    try {
      const doc = await limitTime(this.remote!.change(uid, (d) => {
        if (!d || d.acks.includes(b.id)) return null;
        // 기기 시계가 느리면 음수가 나온다. 그때는 작은 묶음으로 보내고 판단은 규칙에 맡긴다
        const sec = (Date.now() - d.at) / 1000;
        if (sec >= 0 && sec < BOARD.ruleGap) throw new Later();
        room = Math.min(this.small ? BOARD.burst : allowance(sec), BOARD.totalMax - d.total);
        if (room <= 0) throw new Full();
        if (b.n > room) throw new TooMuch();
        return { type: 'add', total: d.total + b.n, acks: [...d.acks, b.id].slice(-BOARD.acksMax) };
      }));
      if (!doc) { this.ledger.signOut(); this.account = 'name'; return; } // 콘솔이나 다른 기기에서 지워졌다
      this.ledger.settle(uid, doc.acks, doc.total);
      this.lastSend = Date.now(); this.retry = 0; this.retryAt = 0; this.small = false;
    } catch (e) {
      const k = kindOf(e);
      if (e instanceof Later) this.retryAt = Date.now() + BOARD.sendGap * 1000;
      else if (e instanceof TooMuch) { this.ledger.drop(uid, b.id); this.ledger.batch(uid, room); } // 맞는 크기로 바로 다시
      else if (e instanceof Full) this.ledger.settle(uid, [b.id], BOARD.totalMax);
      else if (k === 'denied') {
        this.ledger.drop(uid, b.id);
        this.retryAt = Date.now() + (this.small ? BOARD.retryMax : BOARD.sendGap) * 1000; this.small = true;
      } else if (k === 'quota') this.retryAt = Date.now() + BOARD.retryQuota * 1000;
      else this.retryAt = Date.now() + Math.min(BOARD.retryMax, BOARD.retryFirst * 2 ** this.retry++) * 1000;
    }
  }

  // ── 목록 구독 ──
  private docs: PlayerDoc[] = [];
  private state: ListState = 'loading';
  /** 목록을 한 번이라도 받았다 */
  private loaded = false;
  private wanted = false; private stop: (() => void) | null = null; private slow = 0; private listRetryAt = 0;
  private lastInput = Date.now(); private hiddenAt = 0;
  private touch() { this.lastInput = Date.now(); if (this.wanted && !this.stop) this.watchOrStop(); }
  /** 순위를 보여 주는 화면이 있을 때만 켠다 */
  want(on: boolean) { if (this.wanted === on) return; this.wanted = on; if (on) this.lastInput = Date.now(); this.watchOrStop(); }
  private watchOrStop() {
    const now = Date.now();
    const on = this.wanted && !!this.remote && !(this.hiddenAt && now - this.hiddenAt > BOARD.hiddenStop * 1000) && now - this.lastInput < BOARD.idleStop * 1000;
    if (!on) { this.stop?.(); this.stop = null; clearTimeout(this.slow); return; }
    if (this.stop || now < this.listRetryAt) return;
    const late = () => { this.state = 'offline'; this.changed(); };
    const wait = () => { clearTimeout(this.slow); this.slow = setTimeout(late, BOARD.loadTimeout * 1000) as unknown as number; };
    wait();
    this.stop = this.remote!.watch(BOARD.top, (rows, fresh) => {
      if (!fresh) { wait(); return; }
      clearTimeout(this.slow);
      this.docs = rows; this.loaded = true; this.state = 'ok';
      const mine = rows.find((d) => d.uid === this.uid);
      if (mine) this.ledger.settle(mine.uid, mine.acks, mine.total);
      this.changed();
    }, (k) => {
      clearTimeout(this.slow); this.stop = null;
      this.listRetryAt = Date.now() + (k === 'quota' ? BOARD.retryQuota : BOARD.retryFirst) * 1000;
      this.state = k === 'quota' ? 'quota' : 'offline'; this.changed();
    });
    if (!this.loaded) { this.state = 'loading'; this.changed(); }
  }

  private farRank: { rank: number | null; total: number; when: number } | null = null;
  private asking = false;
  /** 10위 밖일 때만 서버에 묻는다 */
  private async askRank(total: number) {
    const f = this.farRank;
    if (this.asking || !this.remote || !this.stop || (f && (f.total === total || Date.now() - f.when < BOARD.rankGap * 1000))) return;
    this.asking = true;
    try {
      const n = await limitTime(this.remote.countAbove(total, BOARD.rankCap));
      this.farRank = { rank: n >= BOARD.rankCap ? Infinity : n + 1, total, when: Date.now() };
    } catch { this.farRank = { rank: f?.rank ?? null, total: -1, when: Date.now() }; }
    this.asking = false; this.changed();
  }

  view(): BoardView {
    const d = this.ledger.data, me = d.me, pending = me ? this.ledger.pending(me.uid) : 0, total = me ? me.total + pending : 0;
    const all = this.loaded ? rankRows(this.docs, me && { uid: me.uid, name: me.name, total }) : [], mine = all.find((r) => r.mine);
    // 목록이 다 차지 않았거나 꼴찌 이상이면 목록만으로 순위가 정확하다
    const exact = this.docs.length < BOARD.top || total >= this.docs.at(-1)!.total;
    if (mine && !exact) void this.askRank(total);
    const rank = !mine ? null : exact ? mine.rank : this.farRank?.rank ?? null;
    const rows = (exact ? all : all.filter((r) => !r.mine)).slice(0, BOARD.top);
    return {
      account: me && this.account !== 'name' ? 'in' : this.account, returning: d.guest,
      name: me?.name ?? '', tag: me ? tagOf(me.uid) : '', total, pending, loose: d.loose + (this.uid && !me ? this.ledger.pending(this.uid) : 0),
      state: this.state === 'ok' && !rows.length ? 'empty' : this.state, rows, rank,
    };
  }
}
