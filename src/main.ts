import { ClawSim, initPhysics, TICK } from './claw/sim.ts';
import { CHEER, CLAW, COLLECTIBLES, TENSION } from './config/balance.ts';
import type { MachineKind } from './config/balance.ts';
import { Stage } from './core/stage.ts';
import { Store } from './core/store.ts';
import { Board } from './core/board.ts';
import { FIREBASE } from './config/firebase.ts';
import { activeLight } from './core/progress.ts';
import type { GameApi, GameEvent, RoundFacts } from './core/types.ts';
import { loadBigAssets, loadDollAssets } from './models/dollMesh.ts';
import type { DollAsset } from './models/dollMesh.ts';
import { loadBoxAssets } from './models/boxMesh.ts';
import { createAudio } from './audio/audio.ts';
import { mountUI } from './ui/ui.ts';

const MAX_CATCH_UP = 5;
const loading = document.querySelector<HTMLElement>('#loading')!, bar = loading.querySelector<HTMLElement>('i')!;
const params = new URLSearchParams(location.search), debug = import.meta.env.DEV || params.has('debug');

async function boot() {
  const [plush] = await Promise.all([loadDollAssets((d, n) => { bar.style.transform = `scaleX(${(d / n) * 0.8})`; }), initPhysics()]);
  const newSeed = () => (params.has('seed') ? Number(params.get('seed')) : crypto.getRandomValues(new Uint32Array(1))[0]);
  const store = new Store(), audio = createAudio();
  // 개발 모드에서 ?emu를 붙이면 이 PC의 Firebase 에뮬레이터를 쓴다
  const emulator = import.meta.env.DEV && params.has('emu');
  const fire = emulator ? { apiKey: 'demo', authDomain: 'demo-malang.firebaseapp.com', projectId: 'demo-malang', appId: 'demo' } : FIREBASE;
  const board = fire && new Board(Object.values(store.data.collection).reduce((a, n) => a + n, 0), async () => (await import('./core/boardFirebase.ts')).createFirebase(fire, emulator));
  // 상자와 대형 모델은 합쳐서 30MB쯤이라 그 기계로 갈 때 받는다
  const assets: Partial<Record<MachineKind, Map<string, DollAsset>>> = { plush };
  const loadingKit = new Map<MachineKind, Promise<void>>();
  const need = (k: MachineKind) => {
    if (assets[k]) return Promise.resolve();
    let p = loadingKit.get(k);
    if (!p) loadingKit.set(k, (p = (k === 'box' ? loadBoxAssets : loadBigAssets)(plush).then((m) => { assets[k] = m; })));
    return p;
  };
  await need(store.settings.machine);
  // 기계마다 물리 세계가 따로 있다. 처음 갈 때 채우고, 떠나도 더미는 그대로 둔다
  const sims = new Map<MachineKind, ClawSim>();
  /** 저장된 수만큼 금색을 입힌다. 더미는 저장하지 않으므로 종류는 다시 고른다 */
  const gild = (s: ClawSim) => { for (let i = store.data.progress.golden[s.kind]; i > 0; i--) s.gild(store.data.progress.gold); };
  const simOf = (k: MachineKind) => { let s = sims.get(k); if (!s) { s = new ClawSim(newSeed(), k); s.fill(); gild(s); sims.set(k, s); } return s; };
  let sim = simOf(store.settings.machine);
  bar.style.transform = 'scaleX(1)';

  const stage = new Stage(document.querySelector('canvas')!, assets), canvas = stage.renderer.domElement;
  stage.attach(sim);
  const subs = new Set<(e: GameEvent) => void>(), thumbs = new Map<string, string>();
  const input = { x: 0, z: 0 };
  let pressedUntil = 0, wanted = 0;
  let light = '';
  const applySettings = () => {
    audio.setVolume(store.settings.sound, store.settings.music);
    const l = activeLight(store.settings.light, store.data);
    if (l.id !== light) { light = l.id; stage.setLight(l); }
  };
  applySettings();

  const api: GameApi = {
    board,
    on(cb) { subs.add(cb); return () => { subs.delete(cb); }; },
    startRound() { if (sim.phase !== 'idle' || !store.spend()) return false; sim.start(); return true; },
    // 코인 넣기를 연타했을 때 그 자리에서 바로 내려가지 않게 한다
    drop() { if ((sim.phase === 'aim' && sim.phaseTime > 0.4) || sim.phase === 'lower') { pressedUntil = performance.now() + 160; sim.drop(); } },
    setInput(x, z) { input.x = x; input.z = z; },
    setView(v) { stage.setMode(v); },
    view: () => stage.mode,
    machine: () => sim.kind,
    async setMachine(k) {
      const turn = ++wanted;
      if (k === sim.kind) return true;
      await need(k);
      // 받는 동안 다른 기계를 골랐거나 판을 시작했으면 그대로 둔다
      if (turn !== wanted || sim.phase !== 'idle') return false;
      sim = simOf(k); sim.input = { x: 0, z: 0 }; acc = 0;
      stage.attach(sim);
      store.saveSettings({ machine: k });
      if (!store.settings.reducedMotion) canvas.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: 'ease-out' });
      return true;
    },
    reshuffle() { if (sim.phase !== 'idle') return false; rebuild(newSeed()); return true; },
    claimBonus: () => store.claimBonus(),
    skipOrder: (i) => store.skipOrder(i),
    save: () => store.data,
    onSave: (cb) => store.on(cb),
    settings: () => ({ ...store.settings }),
    setSettings(p) { store.saveSettings(p); applySettings(); },
    live: () => ({ phase: sim.phase, timeLeft: sim.timeLeft, grip: sim.gripLevel(), held: sim.carrying()?.spec.name ?? null }),
    thumbnail(id, boxed = false) { const k = id + boxed; let t = thumbs.get(k); if (!t) thumbs.set(k, (t = stage.thumbnail(id, boxed))); return t; },
  };
  function rebuild(seed: number) { const k = sim.kind; sim.dispose(); sim = new ClawSim(seed, k); sim.fill(); gild(sim); sims.set(k, sim); stage.attach(sim); }

  const root = document.querySelector<HTMLElement>('#ui')!;
  root.addEventListener('ui-sound', (e) => audio.ui((e as CustomEvent).detail));
  const unlock = () => audio.unlock();
  addEventListener('pointerdown', unlock); addEventListener('keydown', unlock);
  mountUI(root, api);

  const buzz = (p: number | number[]) => { if (store.settings.haptics) navigator.vibrate?.(p); };
  // 이번 판에서 일어난 일. 판이 끝나면 솜과 주문을 여기서 센다
  let facts: Pick<RoundFacts, 'lifts' | 'carried'> = { lifts: [], carried: false }, cheered = 0, wins = 0;
  const emit = (e: GameEvent) => { audio.handle(e); for (const s of subs) s(e); };
  function cheer(id: string, gold: boolean) {
    const rarity = COLLECTIBLES.find((d) => d.id === id)!.rarity, level = gold || rarity === 'legend' || wins > 1 ? 3 : rarity === 'rare' || !store.data.collection[id] ? 2 : 1;
    if (level <= cheered) return;
    cheered = level;
    const c = CHEER[level], h = sim.home();
    stage.machine.celebrate(c.seconds); stage.bump(c.shake);
    if (!store.settings.reducedMotion) stage.confetti.burst(h.x, 0.25, h.z, c.confetti, c.seconds, activeLight(store.settings.light, store.data).bulbs);
    emit({ type: 'cheer', level });
  }
  function dispatch(e: GameEvent) {
    if (e.type === 'phase' && e.phase === 'aim') { facts = { lifts: [], carried: false }; cheered = wins = 0; stage.confetti.fade(); }
    if (e.type === 'phase' && e.phase === 'return') facts.carried = sim.carrying() !== null;
    if (e.type === 'lifted') facts.lifts.push({ doll: e.doll, part: e.part });
    if (e.type === 'won') { wins++; cheer(e.doll, !!e.gold); store.win(e.doll, e.gold, sim.kind); board?.win(); }
    const end = e.type === 'roundEnd' ? store.finish({ machine: sim.kind, won: e.won, miss: e.miss, ...facts }) : null;
    if (end) board?.flush();
    if (e.type === 'topBump') { stage.bump(0.012); buzz(18); }
    if (e.type === 'touch') { stage.bump(0.004); buzz(10); }
    if (e.type === 'thud') stage.bump(0.006 * e.strength);
    if (e.type === 'won') buzz([30, 40, 60]);
    emit(e);
    if (end) {
      const turned: string[] = [];
      for (let i = 0; i < end.report.turns; i++) { const d = sim.gild(store.data.progress.gold); if (d) { turned.push(d.spec.id); stage.regild(d, true); } }
      emit({ type: 'progress', ...end, turned });
    }
  }
  function tick() {
    // 입력은 화면 기준이므로 카메라 각도만큼 돌린다
    const c = Math.cos(stage.yaw), s = Math.sin(stage.yaw);
    sim.input = { x: input.x * c + input.z * s, z: -input.x * s + input.z * c };
    sim.step();
    stage.sync(sim);
    for (const e of sim.drain()) dispatch(e);
  }

  let last = performance.now(), acc = 0, manual = false, fps = 60;
  function frame(now: number) {
    requestAnimationFrame(frame);
    // rAF 시각은 performance.now()보다 이를 수 있다. 음수 간격이면 보간이 폭주한다
    const dt = Math.max(0, Math.min(0.25, (now - last) / 1000)); last = now;
    fps += (1 / Math.max(dt, 1e-3) - fps) * 0.05;
    if (!manual) {
      acc += dt;
      let n = 0;
      while (acc >= TICK && n < MAX_CATCH_UP) { tick(); acc -= TICK; n++; }
      if (n === MAX_CATCH_UP) acc = 0;
    }
    const cs = sim.carriage, v = sim.head.linvel(), moving = Math.hypot(cs.vx, cs.vz) / CLAW.moveSpeed;
    const winch = sim.phase === 'lower' ? -1 : sim.phase === 'lift' ? 1 : 0;
    const held = sim.carrying(), ratio = sim.carriedRatio(), tense = held && sim.phase !== 'release' && sim.phase !== 'judge' && sim.phase !== 'idle';
    const beat = !tense ? null : sim.phase === 'lift' || sim.phase === 'top' ? TENSION.liftBeat : TENSION.carryBeatFar + (TENSION.carryBeatNear - TENSION.carryBeatFar) * ratio;
    stage.machine.fill = tense ? ratio : null;
    audio.frame({ beat, moving: Math.min(1, moving), winch, swing: Math.min(1, Math.hypot(v.x - cs.vx, v.z - cs.vz) / 0.4) });
    stage.render(manual ? 1 : acc / TICK, now / 1000, Math.min(dt, 0.05), sim, sim.phase === 'aim' ? sim.input : { x: 0, z: 0 }, now < pressedUntil, store.settings.reducedMotion, store.settings.laser);
  }
  requestAnimationFrame(frame);

  if (debug) {
    (window as unknown as { __game: unknown }).__game = {
      ready: true, api,
      state: () => ({ machine: sim.kind, phase: sim.phase, timeLeft: sim.timeLeft, carriage: { ...sim.carriage }, cable: sim.cable, head: sim.head.translation(), held: sim.carrying()?.spec.id ?? null, heldPart: sim.carrying() ? sim.carrying()!.spec.parts[sim.heldPart].label : null, save: store.data }),
      /** 실제 시간 흐름을 멈추고 정확히 넘긴다. step(0)도 멈춘다. play()로 되돌린다 */
      step: (sec: number) => { manual = true; for (let i = 0; i < Math.round(sec * 60); i++) tick(); },
      play: () => { manual = false; acc = 0; },
      setSeed: (n: number) => rebuild(n),
      dolls: () => sim.dolls.map((d) => ({ uid: d.uid, id: d.spec.id, parts: d.spec.parts.map((p, i) => ({ id: p.id, pos: d.bodies[i].translation() })) })),
      /** 물리 세계 (검사용) */
      sim: () => sim,
      /** 집게를 부위 바로 위로 옮긴다 (검사용 순간이동, 흔들림 없음) */
      aimAt: (uid: number, part: string, dx = 0, dz = 0) => { const d = sim.dolls.find((x) => x.uid === uid)!, t = d.bodies[d.spec.parts.findIndex((p) => p.id === part)].worldCom(); sim.teleport(t.x + dx, t.z + dz); },
      stats: () => ({ fps: Math.round(fps), calls: stage.renderer.info.render.calls, triangles: stage.renderer.info.render.triangles, dolls: sim.dolls.length, cam: stage.camera.position.toArray().map((v) => +v.toFixed(2)), yaw: stage.yaw }),
    };
  }
  // 셰이더 준비와 첫 그림이 끝난 뒤에 로딩을 걷는다
  await stage.renderer.compileAsync(stage.scene, stage.camera);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  loading.classList.add('done');
  setTimeout(() => loading.remove(), 500);
}
boot().catch((e) => {
  console.error(e);
  loading.classList.add('fail');
  loading.querySelector('p')!.textContent = '3D 화면을 켜지 못했어요. 브라우저를 최신으로 올리거나 하드웨어 가속을 켜고 다시 열어 주세요.';
});
