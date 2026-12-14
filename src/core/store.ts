// 저장: localStorage가 원본이고, 서버가 켜져 있으면 백업한다.
import { COLLECTIBLES, ECONOMY, LIGHTS, MACHINE_KINDS } from '../config/balance.ts';
import type { LightTheme, MachineKind } from '../config/balance.ts';
import { parseSave, repairSave } from '../../shared/api.ts';
import { applyRound, normalizeProgress, skipOrder, stamps } from './progress.ts';
import type { RoundReport } from './progress.ts';
import type { Progress, RoundFacts, SaveData, Settings } from './types.ts';

const KEY = 'malang.save', AUTH = 'malang.auth', SET = 'malang.settings';
const read = (k: string): unknown => { try { return JSON.parse(localStorage.getItem(k) ?? 'null'); } catch { return null; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 저장 공간이 없거나 막힘: 이번 실행 동안만 유지 */ } };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** 이 기능이 없던 저장에 솜과 주문을 채운다 */
const filled = (s: SaveData): FullSave => ({ ...s, progress: s.progress ?? normalizeProgress(undefined) });
type FullSave = SaveData & { progress: Progress };

export class Store {
  data: FullSave;
  settings: Settings;
  private subs = new Set<(s: SaveData) => void>();
  private auth: { id: string; token: string } | null = null;
  private timer = 0;

  constructor() {
    const raw = read(KEY);
    let s = parseSave(raw);
    // 깨진 저장은 원본을 따로 남기고 살릴 수 있는 것만 살린다
    if (!s && raw !== null) { write(KEY + '.bak', raw); s = repairSave(raw); }
    this.data = filled(s ?? { version: 1, coins: ECONOMY.startCoins, refillAt: 0, bonusDay: '', collection: {}, plays: 0, wins: 0, streak: 0, bestStreak: 0 });
    this.stampsBefore = stamps(this.data);
    const t = read(SET) as Partial<Settings> | null, n = (v: unknown, d: number) => (typeof v === 'number' && v >= 0 && v <= 1 ? v : d);
    this.settings = { sound: n(t?.sound, 0.8), music: n(t?.music, 0.35), haptics: t?.haptics !== false, laser: t?.laser !== false, machine: MACHINE_KINDS.find((k) => k === t?.machine) ?? 'plush', light: LIGHTS.find((l) => l.id === t?.light)?.id ?? LIGHTS[0].id, reducedMotion: typeof t?.reducedMotion === 'boolean' ? t.reducedMotion : matchMedia('(prefers-reduced-motion: reduce)').matches };
    this.refill();
    setInterval(() => this.refill(), 1000);
    // 다른 탭에서 바뀐 내용을 따라간다
    addEventListener('storage', (e) => { if (e.key === KEY && this.sync()) for (const c of this.subs) c(this.data); });
    void this.connect(s === null);
  }
  on(cb: (s: SaveData) => void) { this.subs.add(cb); return () => { this.subs.delete(cb); }; }
  /** 바꾸기 직전에 최신 저장을 읽는다. 다른 탭이 저장한 코인과 도감을 덮어쓰지 않기 위해서다 */
  private sync(): boolean { const s = parseSave(read(KEY)); if (s) this.data = filled(s); return s !== null; }
  private changed() {
    write(KEY, this.data);
    for (const c of this.subs) c(this.data);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.push(), 800) as unknown as number;
  }
  saveSettings(p: Partial<Settings>) { Object.assign(this.settings, p); write(SET, this.settings); }

  private refill() {
    this.sync();
    const d = this.data, now = Date.now(), step = ECONOMY.refillSeconds * 1000;
    if (d.coins >= ECONOMY.refillBelow) { if (d.refillAt) { d.refillAt = 0; this.changed(); } return; }
    // 시계가 뒤로 가거나 너무 먼 미래면 다시 센다
    if (!d.refillAt || d.refillAt > now + step) { d.refillAt = now + step; this.changed(); return; }
    let hit = false;
    while (d.coins < ECONOMY.refillBelow && now >= d.refillAt) { d.coins++; d.refillAt += step; hit = true; }
    if (d.coins >= ECONOMY.refillBelow) d.refillAt = 0;
    if (hit) this.changed();
  }
  private stampsBefore = 0;
  spend(): boolean {
    this.sync();
    this.stampsBefore = stamps(this.data);
    if (this.data.coins < ECONOMY.costPerPlay) return false;
    this.data.coins -= ECONOMY.costPerPlay;
    this.data.plays++;
    // 먼저 저장한다. refill()은 저장된 값을 다시 읽으므로 순서가 바뀌면 차감이 사라진다
    this.changed(); this.refill();
    return true;
  }
  /** 배출구로 떨어진 순간 바로 기록한다. 결과 화면 전에 창을 닫아도 남는다 */
  win(id: string, gold = false, machine: MachineKind = 'plush') {
    this.sync();
    const d = this.data, spec = COLLECTIBLES.find((x) => x.id === id)!, n = d.collection[id] ?? 0;
    if (n > 0) d.coins = Math.min(ECONOMY.maxCoins, d.coins + ECONOMY.duplicateRefund[spec.rarity]);
    d.collection[id] = n + 1;
    if (gold) { const p = d.progress; p.gold[id] = (p.gold[id] ?? 0) + 1; p.golden[machine] = Math.max(0, p.golden[machine] - 1); }
    this.changed();
  }
  /** 판이 끝났을 때 한 번. 기록, 솜, 주문을 함께 저장한다 */
  finish(f: RoundFacts): { report: RoundReport; newLight: LightTheme | null; coinsFull: boolean } {
    this.sync();
    const d = this.data, won = f.won.length > 0, report = applyRound(d.progress, f), sum = d.coins + report.coins, now = stamps(d);
    d.coins = Math.min(ECONOMY.maxCoins, sum);
    if (won) { d.wins = Math.min(d.plays, d.wins + 1); d.streak++; d.bestStreak = Math.max(d.bestStreak, d.streak); } else d.streak = 0;
    this.changed();
    const newLight = LIGHTS.filter((l) => l.need > this.stampsBefore && l.need <= now).at(-1) ?? null;
    this.stampsBefore = now;
    return { report, newLight, coinsFull: report.coins > 0 && sum > ECONOMY.maxCoins };
  }
  skipOrder(slot: number): boolean {
    this.sync();
    if (!skipOrder(this.data.progress, slot, this.data.plays)) return false;
    this.changed();
    return true;
  }
  claimBonus(): number {
    this.sync();
    // 코인이 가득이면 오늘 몫을 쓰지 않고 남겨 둔다
    if (this.data.bonusDay === today() || this.data.coins >= ECONOMY.maxCoins) return 0;
    this.data.bonusDay = today();
    this.data.coins = Math.min(ECONOMY.maxCoins, this.data.coins + ECONOMY.dailyBonus);
    this.changed();
    return ECONOMY.dailyBonus;
  }

  // 서버는 있으면 쓰고 없으면 조용히 지나간다. 개발 서버처럼 API가 없는 곳에서는 시도하지 않는다
  private async call(method: string, path: string, body?: unknown) {
    const r = await fetch(path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(this.auth ? { authorization: `Bearer ${this.auth.token}` } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(4000) });
    if (!r.ok) throw new Error(String(r.status));
    return r.json();
  }
  private online = false;
  private async connect(fresh: boolean) {
    // 저장 서버는 이 PC에서 켰을 때만 있다. 웹에 배포된 곳에서는 브라우저 저장만 쓴다
    if (import.meta.env?.DEV || !/^(localhost|127\.0\.0\.1)$/.test(location.hostname ?? '')) return;
    try {
      const a = read(AUTH) as { id?: unknown; token?: unknown } | null;
      if (typeof a?.id === 'string' && typeof a.token === 'string') this.auth = { id: a.id, token: a.token };
      else { this.auth = (await this.call('POST', '/api/players', {})) as { id: string; token: string }; write(AUTH, this.auth); }
      this.online = true;
      if (fresh && a) { const r = (await this.call('GET', '/api/save')) as { save: unknown }, s = parseSave(r.save); if (s && this.data.plays === 0) { this.data = filled(s); this.changed(); } }
      else void this.push();
    } catch { this.online = false; this.retryAt = Date.now() + 600000; }
  }
  private retryAt = 0;
  private async push() {
    if (!this.online) {
      // 서버가 나중에 켜졌을 수 있다. 10분에 한 번만 다시 잇는다
      if (Date.now() > this.retryAt) { this.retryAt = Date.now() + 600000; await this.connect(false); }
      return;
    }
    try { await this.call('PUT', '/api/save', { save: this.data }); } catch (e) {
      this.online = false;
      this.retryAt = Date.now() + 600000;
      // 서버 DB가 초기화되어 토큰이 거절되면 새로 받는다
      if ((e as Error).message === '401') { this.auth = null; this.retryAt = 0; try { localStorage.removeItem(AUTH); } catch { /* 막힘 */ } }
    }
  }
}
