// 저장: localStorage가 원본이고, 서버가 켜져 있으면 백업한다.
import { DOLLS, ECONOMY } from '../config/balance.ts';
import { parseSave } from '../../shared/api.ts';
import type { SaveData, Settings } from './types.ts';

const KEY = 'malang.save', AUTH = 'malang.auth', SET = 'malang.settings';
const read = (k: string): unknown => { try { return JSON.parse(localStorage.getItem(k) ?? 'null'); } catch { return null; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 저장 공간이 없거나 막힘: 이번 실행 동안만 유지 */ } };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export class Store {
  data: SaveData;
  settings: Settings;
  private subs = new Set<(s: SaveData) => void>();
  private auth: { id: string; token: string } | null = null;
  private timer = 0;

  constructor() {
    const s = parseSave(read(KEY));
    this.data = s ?? { version: 1, coins: ECONOMY.startCoins, refillAt: 0, bonusDay: '', collection: {}, plays: 0, wins: 0, streak: 0, bestStreak: 0 };
    const t = read(SET) as Partial<Settings> | null, n = (v: unknown, d: number) => (typeof v === 'number' && v >= 0 && v <= 1 ? v : d);
    this.settings = { sound: n(t?.sound, 0.8), music: n(t?.music, 0.35), haptics: t?.haptics !== false, reducedMotion: typeof t?.reducedMotion === 'boolean' ? t.reducedMotion : matchMedia('(prefers-reduced-motion: reduce)').matches };
    this.refill();
    setInterval(() => this.refill(), 1000);
    void this.connect(s === null);
  }
  on(cb: (s: SaveData) => void) { this.subs.add(cb); return () => { this.subs.delete(cb); }; }
  private changed() {
    write(KEY, this.data);
    for (const c of this.subs) c(this.data);
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.push(), 800);
  }
  saveSettings(p: Partial<Settings>) { Object.assign(this.settings, p); write(SET, this.settings); }

  private refill() {
    const d = this.data, now = Date.now(), step = ECONOMY.refillSeconds * 1000;
    if (d.coins >= ECONOMY.refillBelow) { if (d.refillAt) { d.refillAt = 0; this.changed(); } return; }
    // 시계가 뒤로 가거나 너무 먼 미래면 다시 센다
    if (!d.refillAt || d.refillAt > now + step) { d.refillAt = now + step; this.changed(); return; }
    let hit = false;
    while (d.coins < ECONOMY.refillBelow && now >= d.refillAt) { d.coins++; d.refillAt += step; hit = true; }
    if (d.coins >= ECONOMY.refillBelow) d.refillAt = 0;
    if (hit) this.changed();
  }
  spend(): boolean {
    if (this.data.coins < ECONOMY.costPerPlay) return false;
    this.data.coins -= ECONOMY.costPerPlay;
    this.data.plays++;
    this.refill(); this.changed();
    return true;
  }
  finish(won: string[]) {
    const d = this.data;
    if (!won.length) d.streak = 0;
    else {
      d.wins++; d.streak++; d.bestStreak = Math.max(d.bestStreak, d.streak);
      for (const id of won) {
        const spec = DOLLS.find((x) => x.id === id)!, n = d.collection[id] ?? 0;
        if (n > 0) d.coins = Math.min(ECONOMY.maxCoins, d.coins + ECONOMY.duplicateRefund[spec.rarity]);
        d.collection[id] = n + 1;
      }
    }
    this.changed();
  }
  claimBonus(): number {
    if (this.data.bonusDay === today()) return 0;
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
    if (import.meta.env.DEV || !location.protocol.startsWith('http')) return;
    try {
      const a = read(AUTH) as { id?: unknown; token?: unknown } | null;
      if (typeof a?.id === 'string' && typeof a.token === 'string') this.auth = { id: a.id, token: a.token };
      else { this.auth = (await this.call('POST', '/api/players', {})) as { id: string; token: string }; write(AUTH, this.auth); }
      this.online = true;
      if (fresh && a) { const r = (await this.call('GET', '/api/save')) as { save: unknown }, s = parseSave(r.save); if (s && this.data.plays === 0) { this.data = s; this.changed(); } }
      else void this.push();
    } catch { this.online = false; }
  }
  private async push() { if (this.online) try { await this.call('PUT', '/api/save', { save: this.data }); } catch { /* 다음 저장 때 다시 시도 */ } }
}
