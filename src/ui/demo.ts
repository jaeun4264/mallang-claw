// 가짜 GameApi로 모든 화면을 본다. ?s=시나리오 (&bar=1 이면 시나리오 버튼이 보인다)
import { COLLECTIBLES } from '../config/balance.ts';
import type { MachineKind } from '../config/balance.ts';
import type { GameApi, GameEvent, MissStage, Phase, SaveData, Settings, ViewMode } from '../core/types.ts';
import { applyRound, normalizeProgress, skipOrder } from '../core/progress.ts';
import { LIGHTS } from '../config/balance.ts';
import { mountUI } from './ui.ts';

const q = new URLSearchParams(location.search);
const save: SaveData = { version: 1, coins: 7, refillAt: Date.now() + 41_000, bonusDay: '', collection: { bear: 3, bunny: 1, star: 1 }, plays: 5, wins: 5, streak: 3, bestStreak: 3, progress: normalizeProgress({ cotton: Number(q.get('cotton') ?? 8), gold: { bear: 1 } }) };
const settings: Settings = { sound: 0.7, music: 0.4, haptics: true, reducedMotion: false, laser: true, machine: 'plush', light: 'base' };
let machine: MachineKind = (q.get('machine') as MachineKind | null) ?? 'plush';
let phase: Phase = 'idle', timeLeft = 30, grip = 0, view: ViewMode = 'front';
let input = { x: 0, z: 0 };
const log: string[] = [];
const subs = new Set<(e: GameEvent) => void>(), saveSubs = new Set<(s: SaveData) => void>();
const emit = (e: GameEvent) => subs.forEach((f) => f(e));
const setPhase = (p: Phase) => { const prev = phase; phase = p; emit({ type: 'phase', phase: p, prev }); };
const pushSave = () => saveSubs.forEach((f) => f({ ...save, collection: { ...save.collection } }));
const timers: number[] = [];
const later = (ms: number, fn: () => void) => timers.push(window.setTimeout(fn, ms));
let outcome = q.get('out') ?? 'win';

const thumbs = new Map<string, string>();
function thumbnail(id: string): string {
  let t = thumbs.get(id);
  if (!t) {
    const d = COLLECTIBLES.find((x) => x.id === id)!;
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d')!;
    g.fillStyle = d.colors.main; g.beginPath(); g.arc(64, 74, 38, 0, 7); g.fill();
    g.beginPath(); g.arc(64, 36, 26, 0, 7); g.fill();
    g.fillStyle = d.colors.belly; g.beginPath(); g.arc(64, 82, 22, 0, 7); g.fill();
    g.fillStyle = d.colors.accent; g.beginPath(); g.arc(54, 32, 4, 0, 7); g.arc(74, 32, 4, 0, 7); g.fill();
    thumbs.set(id, (t = c.toDataURL()));
  }
  return t;
}

function finish() {
  setPhase('judge');
  const doll = q.get('doll') ?? 'bear';
  if (outcome === 'win') {
    save.collection[doll] = (save.collection[doll] ?? 0) + 1;
    emit({ type: 'won', doll, gold: q.has('gold') });
    pushSave();
    emit({ type: 'roundEnd', won: [doll], miss: null, part: 'head' });
  } else {
    emit({ type: 'roundEnd', won: [], miss: outcome as MissStage, part: outcome === 'empty' ? null : 'earL' });
  }
  const report = applyRound(save.progress!, { machine, won: outcome === 'win' ? [doll] : [], miss: outcome === 'win' ? null : outcome as MissStage, lifts: [{ doll, part: '머리' }], carried: q.has('carry') });
  save.coins += report.coins; pushSave();
  emit({ type: 'progress', report, turned: report.turns ? ['penguin'] : [], newLight: q.has('light') ? LIGHTS[2] : null, coinsFull: false });
  setPhase('idle');
}
function runDrop() {
  setPhase('lower');
  later(900, () => {
    if (phase !== 'lower') return;
    setPhase('close'); grip = 1;
    later(600, () => { setPhase('lift'); grip = 0.76; emit({ type: 'lifted', doll: 'bunny', part: 'earL' }); });
    later(1400, () => { setPhase('top'); grip = 0.5; });
    later(1900, () => { setPhase('return'); grip = 0.48; });
    later(2600, () => { setPhase('settle'); });
    later(3000, () => { setPhase('release'); grip = 0; });
    later(3500, () => { setPhase('judge'); });
    later(4300, finish);
  });
}

const api: GameApi = {
  board: null,
  on: (cb) => { subs.add(cb); return () => subs.delete(cb); },
  startRound() {
    if (phase !== 'idle' || save.coins < 1) return false;
    save.coins--; timeLeft = 30; pushSave(); setPhase('aim');
    const tick = window.setInterval(() => { if (phase !== 'aim') clearInterval(tick); else if ((timeLeft -= 0.1) <= 0) { clearInterval(tick); runDrop(); } }, 100);
    return true;
  },
  drop() { if (phase === 'aim') runDrop(); else if (phase === 'lower') { /* 바로 집기 */ } },
  setInput(x, z) { input = { x, z }; (window as unknown as { __input: unknown }).__input = input; log.push(`${x},${z}`); },
  setView(v) { view = v; },
  view: () => view,
  machine: () => machine,
  async setMachine(k) { if (phase !== 'idle') return false; machine = k; return true; },
  reshuffle: () => phase === 'idle',
  claimBonus() { if (save.bonusDay === new Date().toDateString()) return 0; save.bonusDay = '2000-01-01'; save.coins += 5; pushSave(); return 5; },
  skipOrder(i) { const ok = skipOrder(save.progress!, i, save.plays); if (ok) pushSave(); return ok; },
  save: () => ({ ...save, collection: { ...save.collection } }),
  onSave: (cb) => { saveSubs.add(cb); return () => saveSubs.delete(cb); },
  settings: () => ({ ...settings }),
  setSettings: (p) => Object.assign(settings, p),
  live: () => ({ phase, timeLeft, grip, held: null }),
  thumbnail,
};
(window as unknown as { __api: GameApi; __log: string[] }).__api = api;
(window as unknown as { __log: string[] }).__log = log;

const root = document.getElementById('ui')!;
root.addEventListener('ui-sound', (e) => ((window as unknown as { __snd: string[] }).__snd ??= []).push((e as CustomEvent).detail));
mountUI(root, api);

const click = (sel: string) => (document.querySelector(sel) as HTMLElement | null)?.click();
const key = (code: string) => document.body.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
const scenarios: Record<string, () => void> = {
  start: () => {},
  idle: () => click('.start .btn-tomato'),
  aim: () => { click('.start .btn-tomato'); api.startRound(); },
  lower: () => { click('.start .btn-tomato'); api.startRound(); api.drop(); },
  grip: () => { click('.start .btn-tomato'); api.startRound(); phase = 'lift'; grip = 0.76; emit({ type: 'phase', phase: 'lift', prev: 'close' }); },
  gripLow: () => { scenarios.grip(); grip = 0.3; },
  win: () => { click('.start .btn-tomato'); outcome = 'win'; api.startRound(); finish(); },
  winnew: () => { click('.start .btn-tomato'); outcome = 'win'; save.collection = {}; api.startRound(); q.set('doll', 'star'); finish(); },
  winrare: () => { click('.start .btn-tomato'); outcome = 'win'; api.startRound(); q.set('doll', 'whale'); finish(); },
  miss: () => { click('.start .btn-tomato'); outcome = 'lift'; api.startRound(); finish(); },
  missTop: () => { click('.start .btn-tomato'); outcome = 'top'; api.startRound(); finish(); },
  missEmpty: () => { click('.start .btn-tomato'); outcome = 'empty'; api.startRound(); finish(); },
  missReturn: () => { click('.start .btn-tomato'); outcome = 'return'; api.startRound(); emit({ type: 'lifted', doll: 'bunny', part: '왼쪽 귀', gold: true }); emit({ type: 'dropped', doll: 'bunny', stage: 'return', gap: 0.083, gold: true }); finish(); },
  orders: () => { click('.start .btn-tomato'); key('KeyO'); },
  nocoin: () => { click('.start .btn-tomato'); save.coins = 0; pushSave(); },
  dex: () => { click('.start .btn-tomato'); key('KeyB'); },
  dexEmpty: () => { click('.start .btn-tomato'); save.collection = {}; key('KeyB'); },
  settings: () => { click('.start .btn-tomato'); click('.tr button:last-child'); },
};
const s = q.get('s') ?? 'start';
scenarios[s]?.();
if (q.get('bar')) {
  const bar = document.createElement('div'); bar.id = 'bar';
  for (const k of Object.keys(scenarios)) { const b = document.createElement('button'); b.textContent = k; b.onclick = () => (location.search = `?bar=1&s=${k}`); bar.append(b); }
  document.body.append(bar);
}
