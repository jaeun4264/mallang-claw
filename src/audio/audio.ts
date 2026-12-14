// WebAudio 합성 소리. 음원 파일 없음. 게임 로직은 건드리지 않고 이벤트만 듣는다.
import { TENSION } from '../config/balance.ts';
import type { GameEvent } from '../core/types.ts';

export interface AudioOut {
  unlock(): void;
  handle(e: GameEvent): void;
  /** beat: 인형을 들고 있을 때 심장 소리 간격(초). 아니면 null */
  frame(m: { moving: number; winch: number; swing: number; beat?: number | null }): void;
  setVolume(sound: number, music: number): void;
  ui(kind: 'tap' | 'coin' | 'open' | 'close'): void;
}

/** 검사용. 실제 게임은 인자 없이 부른다. */
export interface AudioOptions {
  /** 지정하면 새로 만들지 않고 이 컨텍스트를 쓴다 (OfflineAudioContext 측정용) */
  ctx?: BaseAudioContext;
  /** 오프라인일 때 배경음을 이 길이(초)만큼 미리 예약한다 */
  offlineMusicSeconds?: number;
}

const MAX_VOICES = 28;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

export function createAudio(opts: AudioOptions = {}): AudioOut {
  let ctx: BaseAudioContext | null = null;
  let offline = false;
  let sfx: GainNode, music: GainNode;
  let noiseBuf: AudioBuffer;
  let voices = 0;
  let sound = 0.8, musicVol = 0.5;
  let paused = false;
  let visHooked = false;
  // 지속음
  let motorG: GainNode, motorOsc: OscillatorNode, motorLp: BiquadFilterNode;
  let winchG: GainNode, winchOsc: OscillatorNode;
  let creakG: GainNode, creakBp: BiquadFilterNode;
  // 배경음
  let musicTimer: ReturnType<typeof setInterval> | null = null;
  let nextBar = 0, barIdx = 0;
  // 두근거림
  let nextBeat = 0, ducked = false;

  const now = () => ctx!.currentTime;
  const sfxLevel = () => sound * sound;
  const musLevel = () => musicVol * musicVol * 0.35;

  /** 끝나면 스스로 끊기는 소리 한 개 */
  function voice(t: number, dur: number, build: (out: GainNode, end: number) => AudioScheduledSourceNode[]): void {
    if (!ctx || voices >= MAX_VOICES) return;
    const out = ctx.createGain();
    out.connect(sfx);
    const end = t + dur;
    const srcs = build(out, end);
    voices++;
    let left = srcs.length;
    for (const s of srcs) {
      s.onended = () => {
        try { s.disconnect(); } catch { /* 이미 끊김 */ }
        if (--left === 0) { out.disconnect(); voices--; }
      };
      s.stop(end + 0.05);
    }
    if (srcs.length === 0) { out.disconnect(); voices--; }
  }

  function env(g: GainNode, t: number, peak: number, attack: number, dur: number) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }

  function tone(out: AudioNode, t: number, f: number, dur: number, peak: number, type: OscillatorType = 'sine', fEnd?: number, attack = 0.005): OscillatorNode {
    const o = ctx!.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (fEnd) o.frequency.exponentialRampToValueAtTime(fEnd, t + dur);
    const g = ctx!.createGain();
    env(g, t, peak, attack, dur);
    o.connect(g); g.connect(out);
    o.start(t);
    return o;
  }

  function noise(out: AudioNode, t: number, dur: number, peak: number, type: BiquadFilterType, f: number, q = 1, fEnd?: number, attack = 0.005): AudioBufferSourceNode {
    const s = ctx!.createBufferSource();
    s.buffer = noiseBuf; s.loop = true;
    const fl = ctx!.createBiquadFilter();
    fl.type = type; fl.Q.value = q;
    fl.frequency.setValueAtTime(f, t);
    if (fEnd) fl.frequency.exponentialRampToValueAtTime(fEnd, t + dur);
    const g = ctx!.createGain();
    env(g, t, peak, attack, dur);
    s.connect(fl); fl.connect(g); g.connect(out);
    s.start(t, Math.random() * 1.5);
    return s;
  }

  // ---------- 효과음 ----------
  const sounds = {
    coin() {
      const t = now(), p = rnd(0.98, 1.03);
      voice(t, 0.7, (o) => [
        tone(o, t, 1318 * p, 0.35, 0.22, 'square'),
        tone(o, t + 0.07, 1760 * p, 0.55, 0.2, 'square'),
        tone(o, t, 2637 * p, 0.2, 0.05, 'sine'),
      ]);
    },
    tap() {
      const t = now(), p = rnd(0.95, 1.05);
      voice(t, 0.08, (o) => [tone(o, t, 900 * p, 0.06, 0.18, 'triangle', 600 * p)]);
    },
    open() {
      const t = now();
      voice(t, 0.25, (o) => [tone(o, t, 500, 0.15, 0.16, 'triangle', 800), tone(o, t + 0.07, 760, 0.16, 0.12, 'sine', 1000)]);
    },
    close() {
      const t = now();
      voice(t, 0.25, (o) => [tone(o, t, 800, 0.15, 0.16, 'triangle', 500), tone(o, t + 0.07, 560, 0.16, 0.12, 'sine', 380)]);
    },
    touch(strength: number) {
      const t = now(), s = clamp(strength, 0, 1), p = rnd(0.9, 1.1);
      voice(t, 0.3, (o) => [
        noise(o, t, 0.25, 0.25 + 0.4 * s, 'lowpass', 700 * p, 0.7, 250, 0.015),
        tone(o, t, 150 * p, 0.22, 0.12 + 0.18 * s, 'sine', 90, 0.01),
      ]);
    },
    close_() { // 오므림: 서보 + 딸깍
      const t = now();
      voice(t, 0.9, (o) => {
        const sv = tone(o, t, 180, 0.8, 0.07, 'sawtooth', 300, 0.08);
        const lp = ctx!.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
        sv.disconnect(); const g = ctx!.createGain(); env(g, t, 0.09, 0.1, 0.8);
        sv.connect(lp); lp.connect(g); g.connect(o);
        return [sv, tone(o, t + 0.78, 2200, 0.04, 0.2, 'square', 1500, 0.001), noise(o, t + 0.78, 0.04, 0.15, 'bandpass', 3000, 2, undefined, 0.001)];
      });
    },
    release() {
      const t = now();
      voice(t, 0.15, (o) => [tone(o, t, 1800, 0.04, 0.2, 'square', 1100, 0.001), noise(o, t, 0.05, 0.14, 'bandpass', 2600, 2, undefined, 0.001)]);
    },
    slip(speed: number) {
      const t = now(), s = clamp(speed / 2, 0.3, 1), p = rnd(0.85, 1.2);
      voice(t, 0.2, (o) => [noise(o, t, 0.16, 0.1 + 0.12 * s, 'bandpass', 2400 * p, 0.8, 1200 * p, 0.03)]);
    },
    topBump() {
      const t = now();
      voice(t, 0.5, (o) => [
        tone(o, t, 330, 0.35, 0.22, 'sine'),
        tone(o, t, 523, 0.25, 0.14, 'sine'),
        tone(o, t, 871, 0.18, 0.09, 'sine'),
        noise(o, t, 0.05, 0.25, 'highpass', 2500, 1, undefined, 0.001),
      ]);
    },
    dropped() {
      const t = now();
      voice(t, 0.5, (o) => [
        tone(o, t, 420, 0.4, 0.22, 'triangle', 110, 0.01),
        tone(o, t, 425, 0.4, 0.1, 'sine', 100, 0.01),
      ]);
    },
    thud(strength: number) {
      const t = now(), s = clamp(strength, 0, 1), p = rnd(0.9, 1.1);
      voice(t, 0.35, (o) => [
        tone(o, t, 130 * p, 0.25, 0.2 + 0.3 * s, 'sine', 45, 0.004),
        noise(o, t, 0.12, 0.12 + 0.2 * s, 'lowpass', 500, 0.7, 150, 0.003),
      ]);
    },
    heart() {
      const t = now();
      voice(t, 0.3, (o) => [tone(o, t, 62, 0.09, 0.16, 'sine', undefined, 0.01), tone(o, t + 0.13, 52, 0.11, 0.13, 'sine', undefined, 0.01),
        // 노트북 스피커는 60Hz를 거의 못 낸다. 같은 박자에 작은 배음을 얹는다
        tone(o, t, 124, 0.07, 0.05, 'triangle', 90, 0.008), tone(o, t + 0.13, 104, 0.08, 0.04, 'triangle', 80, 0.008)]);
    },
    /** 인형이 금색으로 변함 */
    gold() {
      const t = now();
      voice(t, 1.2, (o) => [84, 91, 96].flatMap((m, i) => [tone(o, t + i * 0.1, mtof(m), 0.8, 0.11, 'sine'), tone(o, t + i * 0.1, mtof(m) * 2.76, 0.3, 0.03, 'sine')]));
    },
    jackpot() {
      const t = now(), up = [72, 76, 79, 84, 88, 91, 96, 100], end = t + up.length * 0.08;
      voice(t, 2.4, (o) => [
        ...up.map((m, i) => tone(o, t + i * 0.08, mtof(m), 0.35, 0.15, 'triangle')),
        ...[84, 88, 91].map((m) => tone(o, end, mtof(m), 1.4, 0.1, 'triangle')), tone(o, end, mtof(60), 1.4, 0.12, 'sine'),
        ...Array.from({ length: 6 }, (_, i) => tone(o, end + 0.1 + i * 0.13, rnd(2000, 4000), 0.25, 0.035, 'sine')),
      ]);
    },
    won(level: 1 | 2) {
      const t = now(), notes = [72, 76, 79, 84, 88];
      voice(t, 1.8, (o) => {
        const arr: AudioScheduledSourceNode[] = [];
        notes.forEach((m, i) => {
          const tt = t + i * 0.09, last = i === notes.length - 1;
          arr.push(tone(o, tt, mtof(m), last ? 1.1 : 0.35, 0.16, 'triangle'));
          arr.push(tone(o, tt, mtof(m) * 2, last ? 0.9 : 0.25, 0.05, 'sine'));
        });
        arr.push(tone(o, t + 0.36, mtof(67), 1.0, 0.1, 'sine'));
        if (level === 2) [91, 96].forEach((m, i) => arr.push(tone(o, t + 0.48 + i * 0.12, mtof(m), 0.8, 0.13, 'triangle')));
        return arr;
      });
    },
    fail() {
      const t = now();
      voice(t, 0.9, (o) => [tone(o, t, mtof(67), 0.35, 0.14, 'sine'), tone(o, t + 0.22, mtof(62), 0.6, 0.14, 'sine')]);
    },
  };

  // ---------- 지속음 ----------
  function startContinuous() {
    const c = ctx!;
    // 모터: 낮은 톱니파 + 로우패스
    motorG = c.createGain(); motorG.gain.value = 0; motorG.connect(sfx);
    motorLp = c.createBiquadFilter(); motorLp.type = 'lowpass'; motorLp.frequency.value = 500;
    motorOsc = c.createOscillator(); motorOsc.type = 'sawtooth'; motorOsc.frequency.value = 55;
    motorOsc.connect(motorLp); motorLp.connect(motorG); motorOsc.start();
    // 윈치: 삼각파
    winchG = c.createGain(); winchG.gain.value = 0; winchG.connect(sfx);
    winchOsc = c.createOscillator(); winchOsc.type = 'triangle'; winchOsc.frequency.value = 120;
    const wl = c.createBiquadFilter(); wl.type = 'lowpass'; wl.frequency.value = 700;
    winchOsc.connect(wl); wl.connect(winchG); winchOsc.start();
    // 줄 삐걱: 대역 노이즈 + 느린 떨림
    creakG = c.createGain(); creakG.gain.value = 0; creakG.connect(sfx);
    creakBp = c.createBiquadFilter(); creakBp.type = 'bandpass'; creakBp.Q.value = 12; creakBp.frequency.value = 1400;
    const ns = c.createBufferSource(); ns.buffer = noiseBuf; ns.loop = true;
    ns.connect(creakBp); creakBp.connect(creakG); ns.start();
    const lfo = c.createOscillator(); lfo.frequency.value = 3.1;
    const lfoG = c.createGain(); lfoG.gain.value = 450;
    lfo.connect(lfoG); lfoG.connect(creakBp.frequency); lfo.start();
  }

  // ---------- 배경음 ----------
  const CHORDS: number[][] = [ // 루트 + 화음 (MIDI)
    [48, 60, 64, 67, 71], [45, 57, 60, 64, 67], [41, 57, 60, 64, 69], [43, 59, 62, 65, 69],
    [40, 59, 62, 67, 71], [45, 57, 60, 64, 67], [38, 57, 60, 65, 69], [43, 55, 59, 62, 65],
  ];
  const PENTA = [72, 74, 76, 79, 81, 84];
  const BAR = 3.6;

  function scheduleBar(t: number, idx: number) {
    const c = ctx!, ch = CHORDS[idx % CHORDS.length];
    ch.forEach((m, i) => {
      const o = c.createOscillator(); o.type = i === 0 ? 'sine' : 'triangle';
      o.frequency.value = mtof(m); o.detune.value = rnd(-6, 6);
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = i === 0 ? 300 : 900;
      const g = c.createGain(); const pk = i === 0 ? 0.22 : 0.07;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(pk, t + 1.1);
      g.gain.setValueAtTime(pk, t + BAR - 0.2);
      g.gain.linearRampToValueAtTime(0.0001, t + BAR + 1.2); // 다음 마디와 겹쳐 이음새 없음
      o.connect(lp); lp.connect(g); g.connect(music);
      o.start(t); o.stop(t + BAR + 1.3);
      o.onended = () => { o.disconnect(); lp.disconnect(); g.disconnect(); };
    });
    // 오르골 음: 박자 위치와 음을 매번 다르게
    let tt = t + rnd(0.3, 0.9);
    while (tt < t + BAR - 0.4) {
      if (Math.random() < 0.6) {
        const m = PENTA[Math.floor(Math.random() * PENTA.length)];
        const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = mtof(m);
        const g = c.createGain(); env(g, tt, 0.05, 0.005, 1.4);
        o.connect(g); g.connect(music); o.start(tt); o.stop(tt + 1.5);
        o.onended = () => { o.disconnect(); g.disconnect(); };
      }
      tt += BAR / 4 * rnd(0.8, 1.6);
    }
  }

  function pumpMusic(until: number) {
    while (nextBar < until) {
      scheduleBar(nextBar, barIdx++);
      nextBar += BAR;
    }
  }

  function startMusic() {
    if (offline) {
      nextBar = 0.05; barIdx = 0;
      pumpMusic(opts.offlineMusicSeconds ?? 0);
      return;
    }
    nextBar = now() + 0.2; barIdx = 0;
    pumpMusic(now() + 4);
    if (musicTimer) clearInterval(musicTimer);
    musicTimer = setInterval(() => { if (ctx && !paused) pumpMusic(now() + 4); }, 700);
  }

  // ---------- 수명 ----------
  function onVisibility() {
    if (!ctx || offline) return;
    const c = ctx as AudioContext;
    if (document.hidden) {
      paused = true;
      void c.suspend().catch(() => {});
    } else {
      paused = false;
      void c.resume().catch(() => {});
      if (nextBar < now()) nextBar = now() + 0.1;
    }
  }

  function unlock() {
    try {
      if (!ctx) {
        const Ctor: typeof AudioContext | undefined = typeof AudioContext !== 'undefined' ? AudioContext : (globalThis as any).webkitAudioContext;
        const c = opts.ctx ?? (Ctor ? new Ctor() : null);
        if (!c) return;
        ctx = c;
        offline = 'startRendering' in c;
        // 마스터: 버스 -> 컴프레서(리미터) -> 소프트 클립 -> 출력
        const comp = c.createDynamicsCompressor();
        comp.threshold.value = -12; comp.knee.value = 6; comp.ratio.value = 20;
        comp.attack.value = 0.003; comp.release.value = 0.12;
        const curve = new Float32Array(2049);
        for (let i = 0; i < curve.length; i++) {
          const x = (i / 2048) * 2 - 1;
          curve[i] = 0.98 * Math.tanh(x * 1.2) / Math.tanh(1.2);
        }
        const shaper = c.createWaveShaper(); shaper.curve = curve;
        const master = c.createGain(); master.gain.value = 0.9;
        sfx = c.createGain(); music = c.createGain();
        sfx.gain.value = sfxLevel(); music.gain.value = musLevel();
        sfx.connect(master); music.connect(master);
        master.connect(comp); comp.connect(shaper); shaper.connect(c.destination);
        noiseBuf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
        const d = noiseBuf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        startContinuous();
        startMusic();
        if (!visHooked && typeof document !== 'undefined' && !offline) {
          visHooked = true;
          document.addEventListener('visibilitychange', onVisibility);
        }
      }
      if (!offline && ctx.state === 'suspended' && !paused) void (ctx as AudioContext).resume().catch(() => {});
    } catch {
      /* 소리가 안 켜져도 게임은 계속된다 */
    }
  }

  function ready(): boolean {
    return !!ctx && !paused && (offline || ctx.state === 'running' || ctx.state === 'suspended');
  }

  return {
    unlock,
    handle(e) {
      if (!ready()) return;
      try {
        switch (e.type) {
          case 'phase':
            if (e.phase === 'aim' && e.prev === 'idle') sounds.coin();
            else if (e.phase === 'close') sounds.close_();
            else if (e.phase === 'release') sounds.release();
            break;
          case 'touch': sounds.touch(e.strength); break;
          case 'slip': sounds.slip(e.speed); break;
          case 'topBump': sounds.topBump(); break;
          case 'dropped': sounds.dropped(); break;
          case 'thud': sounds.thud(e.strength); break;
          case 'cheer': if (e.level === 3) sounds.jackpot(); else sounds.won(e.level); break;
          case 'progress': if (e.turned.length) sounds.gold(); break;
          case 'roundEnd': if (e.won.length === 0) sounds.fail(); break;
        }
      } catch { /* 소리 실패가 게임을 막지 않는다 */ }
    },
    frame(m) {
      if (!ctx || paused) return;
      const t = now();
      const mv = clamp(m.moving, 0, 1);
      motorG.gain.setTargetAtTime(mv * 0.1, t, 0.06);
      motorOsc.frequency.setTargetAtTime(48 + mv * 42, t, 0.08);
      motorLp.frequency.setTargetAtTime(350 + mv * 500, t, 0.08);
      const w = clamp(m.winch, -1, 1), aw = Math.abs(w);
      winchG.gain.setTargetAtTime(aw * 0.07, t, 0.06);
      // 내릴 때(-)는 낮고 느리게, 감을 때(+)는 높게
      winchOsc.frequency.setTargetAtTime(w >= 0 ? 170 + aw * 150 : 95 + aw * 40, t, 0.08);
      const sw = clamp(Math.abs(m.swing), 0, 1);
      creakG.gain.setTargetAtTime(sw * sw * 0.05, t, 0.1);
      const beat = sound > 0 ? (m.beat ?? null) : null;
      if ((beat !== null) !== ducked) {
        ducked = beat !== null; nextBeat = t;
        music.gain.setTargetAtTime(musLevel() * (ducked ? TENSION.musicDuck : 1), t, ducked ? TENSION.duckSeconds / 3 : 0.2);
      }
      if (beat !== null && t >= nextBeat) { sounds.heart(); nextBeat = t + beat; }
    },
    setVolume(s, m) {
      sound = clamp(s, 0, 1); musicVol = clamp(m, 0, 1);
      if (ctx) {
        const t = now();
        sfx.gain.setTargetAtTime(sfxLevel(), t, 0.03);
        music.gain.setTargetAtTime(musLevel() * (ducked ? TENSION.musicDuck : 1), t, 0.05);
      }
    },
    ui(kind) {
      if (!ready()) return;
      try { sounds[kind](); } catch { /* 무시 */ }
    },
  };
}
