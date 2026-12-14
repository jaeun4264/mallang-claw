// 화면(HTML/CSS). 게임은 GameApi로만 만진다. 매 프레임 DOM을 고치지 않고, live()는 초당 10번만 읽는다.
import './ui.css';
import { COLLECTIBLES, COTTON, DOLLS, ECONOMY, LIGHTS, MACHINES, MACHINE_KINDS } from '../config/balance.ts';
import type { MachineKind, OrderSpec } from '../config/balance.ts';
import { activeLight, orderSpec, stamps } from '../core/progress.ts';
import { h, icon } from './dom.ts';
import { mountBoard } from './board.ts';
import type { GameApi, GameEvent, MissStage, Phase, SaveData, ViewMode } from '../core/types.ts';

const SVG = {
  coin: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.5" fill="var(--butter)" stroke="var(--ink)" stroke-width="1.6"/><circle cx="12" cy="12" r="6.6" fill="none" stroke="var(--ink)" stroke-opacity=".45" stroke-width="1.4"/><rect x="10.8" y="8" width="2.4" height="8" rx="1.2" fill="var(--ink)" fill-opacity=".55"/></svg>',
  book: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 4.5h11a3 3 0 0 1 3 3v12h-11a3 3 0 0 1-3-3z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M8 9h7M8 12.5h5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  gear: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  eye: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="12" r="3" fill="currentColor"/></svg>',
  swap: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="2.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M4 15h16M12 3v4M9 11c-1-2.4.8-4 3-4s4 1.6 3 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  cotton: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 18.5a4.5 4.5 0 0 1-.6-8.9 5.6 5.6 0 0 1 10.9-.6A4.8 4.8 0 0 1 17 18.5z" fill="#fff" stroke="var(--ink)" stroke-width="1.8" stroke-linejoin="round"/><path d="M9 13.2a2.6 2.6 0 0 1 3-2.2" fill="none" stroke="var(--steel)" stroke-width="1.6" stroke-linecap="round"/></svg>',
  star: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.6l2.8 6 6.5.8-4.8 4.5 1.3 6.5L12 17.2l-5.8 3.2 1.3-6.5L2.7 9.4l6.5-.8z" fill="var(--butter)" stroke="var(--ink)" stroke-width="1.8" stroke-linejoin="round"/></svg>',
  swapOrder: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 8.5A7.6 7.6 0 0 0 5.2 10M5 15.5A7.6 7.6 0 0 0 18.8 14M19 4v4.6h-4.6M5 20v-4.6h4.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>',
};

const VIEW_NAME: Record<ViewMode, string> = { front: '정면', left: '왼쪽', right: '오른쪽', top: '위' };
const VIEW_NEXT: Record<ViewMode, ViewMode> = { front: 'left', left: 'right', right: 'top', top: 'front' };
const RARITY_NAME = { common: '흔함', rare: '희귀', legend: '전설' } as const;
const GRIP_PHASES: ReadonlySet<Phase> = new Set<Phase>(['close', 'lift', 'top', 'return', 'settle']);
const JOY_KEYS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0],
  ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1],
};

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** 받침에 맞춰 '이'나 '가'를 붙인다 */
const subject = (s: string) => s + ((s.charCodeAt(s.length - 1) - 0xac00) % 28 ? '이' : '가');
const nameOf = (id: string) => COLLECTIBLES.find((d) => d.id === id)?.name ?? id;
const MISS_TITLE: Record<MissStage, string> = { empty: '아쉬워요', touch: '아쉬워요', lift: '들리긴 했어요', top: '꼭대기까지 갔어요', return: '거의 다 왔는데!', chute: '거의 다 왔는데!' };

/** 부위 id 또는 이름을 화면용 이름으로 */
function partLabel(part: string | null, dollId: string | null): string | null {
  if (!part) return null;
  const pools = [COLLECTIBLES.find((d) => d.id === dollId), ...DOLLS];
  for (const d of pools) {
    const p = d?.parts.find((x) => x.id === part || x.label === part);
    if (p) return p.label;
  }
  return part;
}

function missText(stage: MissStage | null, part: string | null): string {
  const p = part;
  switch (stage) {
    case 'lift': return p ? `${p}만 잡혀서 들어 올리다 빠졌어요` : '살짝만 걸려서 들어 올리다 빠졌어요';
    case 'top': return p ? `꼭대기에서 힘이 풀리자 ${p}에서 빠졌어요` : '꼭대기에서 집게 힘이 풀리며 빠졌어요';
    case 'return': return p ? `${p}만 잡혀서 흔들리다 옮기는 중에 빠졌어요` : '옮기는 중에 흔들리다 빠졌어요';
    case 'chute': return '배출구 턱에 걸렸다가 튕겨 나갔어요';
    case 'touch': return part ? `${part}에 닿았지만 발이 걸리지 않았어요. 몸통 가운데를 감싸 보세요` : '닿았지만 발이 걸리지 않았어요. 몸통 가운데를 감싸 보세요';
    default: return '집게가 허공만 잡았어요. 인형 바로 위에서 내려 보세요';
  }
}

function boxMissText(stage: MissStage | null): string {
  switch (stage) {
    case 'lift': return '들어 올리다 상자가 기울며 빠졌어요';
    case 'top': return '꼭대기에서 힘이 풀리자 상자가 미끄러졌어요';
    case 'return': return '옮기는 중에 상자가 흔들리다 빠졌어요';
    case 'chute': return '배출구 턱에 걸렸다가 튕겨 나갔어요';
    case 'touch': return '상자에 닿았지만 발이 걸리지 않았어요. 한가운데를 똑바로 감싸 보세요';
    default: return '집게가 허공만 잡았어요. 상자 바로 위에서 내려 보세요';
  }
}

export function mountUI(root: HTMLElement, api: GameApi): void {
  root.classList.add('ui');
  root.replaceChildren();
  const sound = (k: 'tap' | 'coin' | 'open' | 'close') => root.dispatchEvent(new CustomEvent('ui-sound', { detail: k, bubbles: true }));
  let started = false;
  let phase: Phase = api.live().phase;
  let save: SaveData = api.save();
  let view: ViewMode = api.view();
  let keyboardUsed = false;
  /** 모델을 받는 중인 기계 */
  let going: MachineKind | null = null;
  let roundStartCollection: Record<string, number> = { ...save.collection };
  let lastLift: { doll: string; part: string; gold?: boolean } | null = null;
  let lastDrop: { doll: string; stage: MissStage; gap?: number; gold?: boolean } | null = null;

  const reducedMq = matchMedia('(prefers-reduced-motion: reduce)');
  const applyReduced = () => { root.dataset.reduced = String(api.settings().reducedMotion || reducedMq.matches); };
  reducedMq.addEventListener('change', applyReduced);

  // ── 시작 화면 ──
  const startBtn = h('button', { class: 'btn btn-tomato btn-lg', type: 'button' }, '시작하기');
  const machineBtns = MACHINE_KINDS.map((k) => {
    const b = h('button', { class: 'btn btn-cream pick', type: 'button' }, MACHINES[k].name);
    b.addEventListener('click', () => goMachine(k));
    return { k, b };
  });
  const start = h('section', { class: 'start', 'aria-labelledby': 'ui-title' },
    h('div', { class: 'start-panel' },
      h('h1', { id: 'ui-title' }, '말랑 뽑기방'),
      h('p', { class: 'start-sub' }, '집게의 흔들림을 읽고, 어디를 잡을지 고르세요.'),
      h('div', { class: 'picks', role: 'group', 'aria-label': '기계 고르기' }, ...machineBtns.map((m) => m.b)),
      startBtn,
      h('p', { class: 'start-keys' }, '방향키·WASD로 이동, 스페이스로 코인 넣기와 내리기'),
      h('p', { class: 'start-touch' }, '왼쪽 조이스틱으로 이동, 오른쪽 큰 버튼으로 내리기')));

  // ── 위쪽 ──
  const coinNum = h('span', { class: 'coin-num' }, String(save.coins));
  const coinChip = h('div', { class: 'chip coin-chip', role: 'status', 'aria-label': '코인' }, icon(SVG.coin), coinNum);
  const dexBtn = h('button', { class: 'btn btn-cream btn-icon', type: 'button', 'aria-label': '도감 (B)' }, icon(SVG.book), h('span', { class: 'lbl' }, '도감'));
  const machineLbl = h('span', { class: 'lbl' });
  const machineBtn = h('button', { class: 'btn btn-cream btn-icon machine-btn', type: 'button' }, icon(SVG.swap), machineLbl);
  const viewLbl = h('span', { class: 'lbl' }, VIEW_NAME[view]);
  const viewBtn = h('button', { class: 'btn btn-cream btn-icon', type: 'button', 'aria-label': '시점 바꾸기 (C)' }, icon(SVG.eye), viewLbl);
  const laserLbl = h('span', { class: 'lbl' }, '레이저');
  const laserBtn = h('button', { class: 'btn btn-cream btn-icon laser-btn', type: 'button', 'aria-label': '조준 레이저 (L)' }, h('i', { class: 'laser-dot', 'aria-hidden': 'true' }), laserLbl);
  const setBtn = h('button', { class: 'btn btn-cream btn-icon', type: 'button', 'aria-label': '설정' }, icon(SVG.gear), h('span', { class: 'lbl' }, '설정'));
  const topLeft = h('div', { class: 'top tl' }, coinChip, dexBtn, machineBtn);
  const topRight = h('div', { class: 'top tr' }, laserBtn, viewBtn, setBtn);

  // 가운데 위: 남은 시간 / 결과
  const timeNum = h('b', {}, '0');
  const timePill = h('div', { class: 'chip time-pill' }, h('span', { class: 'time-label' }, '남은 시간'), timeNum, '초');
  const resultArt = h('img', { class: 'res-art', alt: '' });
  const resultTitle = h('div', { class: 'res-title' });
  const resultLine = h('div', { class: 'res-line' });
  const resultTag = h('span', { class: 'tag' });
  const resultStar = icon(SVG.star); resultStar.classList.add('res-star');
  const resultStreak = h('span', { class: 'tag streak' });
  const resultNews = h('div', { class: 'res-news' });
  const result = h('div', { class: 'result', role: 'status', 'aria-live': 'polite' }, h('div', { class: 'res-pic' }, resultArt), h('div', { class: 'res-text' }, h('div', { class: 'res-head' }, resultStar, resultTitle, resultTag, resultStreak), resultLine, resultNews));
  const goldChip = h('div', { class: 'chip gold-chip' }, icon(SVG.star), '금색이에요!');
  const status = h('div', { class: 'status' }, timePill, goldChip, result);

  // 집게 힘 게이지
  const gripFill = h('i');
  const gauge = h('div', { class: 'gauge', role: 'img', 'aria-label': '집게 힘' }, h('span', { class: 'gauge-cap' }, '집게 힘'), h('div', { class: 'gauge-track' }, gripFill));

  // 코인 없음
  const refillTxt = h('b', {}, '--:--');
  const bonusBtn = h('button', { class: 'btn btn-mint', type: 'button' }, `무료 코인 ${ECONOMY.dailyBonus}개 받기`);
  const bonusNote = h('p', { class: 'note', 'aria-live': 'polite' });
  const noCoin = h('section', { class: 'nocoin', 'aria-label': '코인 없음' },
    h('div', { class: 'nc-title' }, '코인이 떨어졌어요'),
    h('p', {}, '다음 코인까지 ', refillTxt),
    bonusBtn, bonusNote);

  // ── 조작부 ──
  const knob = h('i', { class: 'joy-knob' });
  const joy = h('div', { class: 'joy', 'aria-label': '이동 조이스틱', role: 'application' }, h('i', { class: 'joy-ring' }), knob);
  const domeLbl = h('span', { class: 'dome-lbl' }, '코인 넣기');
  const dome = h('button', { class: 'dome', type: 'button', 'data-drop': '1' }, h('i', { class: 'dome-shine' }), domeLbl);
  const keyHint = h('p', { class: 'keyhint' }, `방향키 이동 · 스페이스 코인 넣기, 내리기 · O 주문 · ${api.board ? 'R 순위 · ' : ''}M 기계 · Q·E 좌우 보기 · C 시점 · L 레이저`);
  const controls = h('div', { class: 'controls' }, joy, h('div', { class: 'dome-wrap' }, dome));

  // ── 손님 주문과 솜 ──
  const bar = () => { const fill = h('i'); return { fill, el: h('div', { class: 'cbar', 'aria-hidden': 'true' }, fill) }; };
  /** 넓은 화면의 판과 대화상자가 같은 목록을 쓴다 */
  function orderList() {
    const rows = h('ul', { class: 'orders' }), b = bar(), num = h('span', { class: 'cotton-n' }), note = h('p', { class: 'note', 'aria-live': 'polite' });
    return { rows, fill: b.fill, num, note, cotton: [icon(SVG.cotton), b.el, num] };
  }
  const pnl = orderList(), odl = orderList();
  const cottonBtn = h('button', { class: 'cotton', type: 'button' }, ...pnl.cotton);
  const quest = h('section', { class: 'quest', 'aria-label': '손님 주문' }, h('div', { class: 'quest-h' }, '손님 주문'), pnl.rows, pnl.note, cottonBtn);
  const chipBar = bar();
  const questChip = h('button', { class: 'quest-chip', type: 'button' }, h('span', { class: 'qc-top' }, icon(SVG.cotton), chipBar.el), h('span', { class: 'qc-lbl' }, '주문'));
  const chips = h('div', { class: 'chips' }, questChip);
  const ordClose = h('button', { class: 'btn btn-cream btn-x', type: 'button', 'aria-label': '닫기' }, icon(SVG.close));
  const ordDlg = h('dialog', { class: 'dlg ord', 'aria-labelledby': 'ui-ord-t' },
    h('div', { class: 'dlg-head' }, h('h2', { id: 'ui-ord-t' }, '손님 주문'), ordClose),
    odl.rows, odl.note, h('div', { class: 'cotton' }, ...odl.cotton),
    h('p', { class: 'cotton-help' }, `실패해도 솜이 모여요. 멀리 옮길수록 많이 줘요. ${COTTON.need}개가 되면 인형 하나가 금색이 돼요. 잡기 쉬운 정도는 똑같아요.`));

  // ── 대화상자 ──
  const dexGrid = h('div', { class: 'dex-grid', role: 'list' });
  const dexDetail = h('div', { class: 'dex-detail', 'aria-live': 'polite' });
  const dexEmpty = h('p', { class: 'note dex-empty' }, '아직 뽑은 인형이 없어요. 첫 인형을 노려 보세요.');
  const lights = h('div', { class: 'lights', role: 'group', 'aria-label': '기계 조명 고르기' }), lightNote = h('p', { class: 'note', 'aria-live': 'polite' });
  const dexTitle = h('h2', { id: 'ui-dex-t' }, '도감');
  const dexCount = h('span', { class: 'dlg-sub' });
  const dexClose = h('button', { class: 'btn btn-cream btn-x', type: 'button', 'aria-label': '닫기' }, icon(SVG.close));
  const dexDlg = h('dialog', { class: 'dlg dex', 'aria-labelledby': 'ui-dex-t' },
    h('div', { class: 'dlg-head' }, dexTitle, dexCount, dexClose),
    dexEmpty, dexGrid, dexDetail, h('h3', { class: 'lights-t' }, '기계 조명'), lights, lightNote);

  const mkRange = (id: string, label: string) => {
    const inp = h('input', { type: 'range', min: '0', max: '1', step: '0.05', id });
    return { inp, row: h('div', { class: 'row' }, h('label', { for: id }, label), inp) };
  };
  const mkSwitch = (id: string, label: string) => {
    const inp = h('input', { type: 'checkbox', id, class: 'switch' });
    return { inp, row: h('div', { class: 'row' }, h('label', { for: id }, label), inp) };
  };
  const sSound = mkRange('ui-s-sound', '효과음');
  const sMusic = mkRange('ui-s-music', '배경음');
  const sHaptic = mkSwitch('ui-s-haptic', '진동');
  const sReduce = mkSwitch('ui-s-reduce', '움직임 줄이기');
  const reshuffleBtn = h('button', { class: 'btn btn-mint', type: 'button' }, '인형 다시 섞기');
  const reshuffleNote = h('p', { class: 'note', 'aria-live': 'polite' });
  const setClose = h('button', { class: 'btn btn-cream btn-x', type: 'button', 'aria-label': '닫기' }, icon(SVG.close));
  const setDlg = h('dialog', { class: 'dlg settings', 'aria-labelledby': 'ui-set-t' },
    h('div', { class: 'dlg-head' }, h('h2', { id: 'ui-set-t' }, '설정'), setClose),
    sSound.row, sMusic.row, sHaptic.row, sReduce.row,
    h('div', { class: 'row row-btn' }, reshuffleBtn), reshuffleNote);

  root.append(start, topLeft, topRight, status, gauge, noCoin, keyHint, controls, quest, chips, dexDlg, setDlg, ordDlg);
  const board = api.board && mountBoard({
    root, board: api.board, start, startBtn, chips, sound, press, begin, open: openDlg,
    canMenu: () => canMenu(), idle: () => phase === 'idle', started: () => started,
  });

  // ── 상태 반영 ──
  const canMenu = () => started && phase === 'idle';
  const dialogOpen = () => dexDlg.open || setDlg.open || ordDlg.open || !!board?.dialog.open;
  function sync() {
    root.dataset.started = String(started);
    root.dataset.phase = phase;
    root.dataset.grip = String(GRIP_PHASES.has(phase));
    root.dataset.aim = String(phase === 'aim');
    const noCoins = save.coins < 1;
    root.dataset.nocoin = String(started && phase === 'idle' && noCoins);
    for (const b of [dexBtn, setBtn, machineBtn]) b.toggleAttribute('data-off', !canMenu()), b.setAttribute('aria-disabled', String(!canMenu()));
    let label = '집는 중', on = false;
    if (phase === 'idle') { label = noCoins ? '코인 없음' : '코인 넣기'; on = !noCoins; }
    else if (phase === 'aim') { label = '내리기'; on = true; }
    else if (phase === 'lower') { label = '바로 집기'; on = true; }
    domeLbl.textContent = label;
    dome.setAttribute('aria-disabled', String(!on && !(phase === 'idle')));
    dome.dataset.on = String(on);
    dome.setAttribute('aria-label', label);
    viewLbl.textContent = VIEW_NAME[view];
    const here = api.machine();
    machineLbl.textContent = going && going !== here ? '불러오는 중' : MACHINES[here].name;
    machineBtn.toggleAttribute('data-busy', going !== null && going !== here);
    machineBtn.setAttribute('aria-label', `기계 바꾸기 (M), 지금은 ${MACHINES[here].name}`);
    for (const { k, b } of machineBtns) { b.setAttribute('aria-pressed', String(k === (going ?? here))); b.toggleAttribute('data-busy', k === going && k !== here); }
    const laser = api.settings().laser;
    laserBtn.setAttribute('aria-pressed', String(laser)); laserLbl.textContent = laser ? '레이저 켬' : '레이저 끔';
  }
  function setCoins(n: number) {
    if (coinNum.textContent === String(n)) return;
    coinNum.textContent = String(n);
    if (root.dataset.reduced !== 'true') {
      coinChip.classList.remove('bump'); void coinChip.offsetWidth; coinChip.classList.add('bump');
    }
  }
  const reward = (o: OrderSpec) => (o.coins ? `코인 ${o.coins}` : `솜 ${o.cotton}`);
  /** 방금 마친 줄을 보여 주는 동안에는 새 주문으로 바꾸지 않는다 */
  let holdOrders = false;
  function setCotton(n: number) {
    for (const f of [pnl.fill, odl.fill, chipBar.fill]) f.style.transform = `scaleX(${n / COTTON.need})`;
    for (const x of [pnl.num, odl.num]) x.textContent = `${n}/${COTTON.need}`;
    cottonBtn.setAttribute('aria-label', `솜 ${n}개, ${COTTON.need}개가 되면 금색 인형. 설명 보기`);
    questChip.setAttribute('aria-label', `손님 주문과 솜 보기 (O). 솜 ${n}개`);
  }
  function renderOrders() {
    const p = save.progress;
    if (!p || holdOrders) return;
    setCotton(p.cotton);
    const can = save.plays > p.skippedAt;
    for (const l of [pnl, odl]) {
      // 다시 그려도 키보드 포커스가 제자리에 남게 한다
      const at = [...l.rows.querySelectorAll('button')].indexOf(document.activeElement as HTMLButtonElement);
      l.rows.replaceChildren(...p.orders.map((o, i) => {
        const s = orderSpec(o.id);
        const b = h('button', { class: 'ord-swap', type: 'button', 'aria-label': `다른 주문 받기: ${s.text}`, 'aria-disabled': String(!can) }, icon(SVG.swapOrder));
        press(b, () => {
          if (holdOrders) return; // 아직 마친 주문이 보이는 중
          if (api.skipOrder(i)) { sound('tap'); l.note.textContent = ''; } else { sound('tap'); l.note.textContent = '한 판 하고 나면 또 바꿀 수 있어요'; }
        });
        return h('li', {}, h('span', { class: 'ord-text' }, s.text), h('span', { class: 'ord-sub' }, s.count > 1 ? h('b', {}, `${o.n}/${s.count}`) : null, h('span', { class: 'ord-pay', 'aria-label': `보상 ${reward(s)}` }, icon(s.coins ? SVG.coin : SVG.cotton), String(s.coins ?? s.cotton))), b);
      }));
      if (at >= 0) l.rows.querySelectorAll('button')[at]?.focus({ preventScroll: true });
    }
  }
  // 판이 끝난 순간의 저장은 progress 이벤트가 보여 준다
  api.onSave((s) => { save = s; setCoins(s.coins); if (phase === 'idle' || phase === 'aim') renderOrders(); sync(); });

  // 도감·설정이 막혀 있을 때 눌러도 아무 일도 없게 하되, 이유는 알려 준다
  function showMenuBlocked() { sound('tap'); }

  // ── 클릭 ──
  function press(btn: HTMLElement, fn: () => void) {
    btn.addEventListener('click', (e) => {
      fn();
      if ((e as MouseEvent).detail > 0 && !dialogOpen()) btn.blur(); // 마우스·터치 뒤 포커스가 남으면 스페이스가 또 눌린다
    });
  }
  function begin() {
    started = true; sound('tap'); sync();
    (document.activeElement as HTMLElement | null)?.blur();
    board?.render();
  }
  startBtn.addEventListener('click', () => { board?.playAsGuest(); begin(); });
  press(viewBtn, cycleView);
  press(machineBtn, () => (canMenu() ? nextMachine() : showMenuBlocked()));
  press(laserBtn, toggleLaser);
  press(dexBtn, () => (canMenu() ? openDex() : showMenuBlocked()));
  press(setBtn, () => (canMenu() ? openSettings() : showMenuBlocked()));
  press(bonusBtn, () => {
    const got = api.claimBonus();
    bonusNote.textContent = got > 0 ? `코인 ${got}개를 받았어요` : '오늘 무료 코인은 이미 받았어요';
    if (got > 0) sound('coin');
    sync();
  });
  press(reshuffleBtn, () => {
    const ok = phase === 'idle' && api.reshuffle();
    reshuffleNote.textContent = ok ? '인형을 새로 섞었어요' : '지금은 섞을 수 없어요';
    if (ok) sound('tap');
  });
  press(cottonBtn, () => openOrders(cottonBtn));
  press(questChip, () => openOrders(questChip));
  async function goMachine(k: MachineKind) {
    sound('tap');
    going = k; sync();
    const ok = await api.setMachine(k).catch(() => false);
    if (going !== k) return; // 그사이 다른 기계를 골랐다
    going = null;
    if (ok) root.dataset.result = 'hide';
    sync();
  }
  function nextMachine() { void goMachine(MACHINE_KINDS[(MACHINE_KINDS.indexOf(going ?? api.machine()) + 1) % MACHINE_KINDS.length]); }
  function toggleLaser() { api.setSettings({ laser: !api.settings().laser }); sound('tap'); sync(); }
  /** 한 번 누르면 그쪽 옆면, 다시 누르면 정면 */
  function lookSide(v: ViewMode) { view = api.view() === v ? 'front' : v; api.setView(view); sound('tap'); sync(); }
  function cycleView() {
    view = VIEW_NEXT[api.view()];
    api.setView(view); sound('tap'); sync();
  }

  // ── 하강 버튼 (포인터로 누르는 즉시 반응, 키보드는 아래 전역 처리) ──
  function action() {
    if (!started || dialogOpen()) return;
    const p = api.live().phase;
    if (p === 'idle') {
      if (api.startRound()) { sound('coin'); if (api.settings().haptics) navigator.vibrate?.(10); }
      else {
        sync();
        noCoin.classList.remove('nudge'); void noCoin.offsetWidth; noCoin.classList.add('nudge');
        sound('tap');
      }
    } else if (p === 'aim' || p === 'lower') {
      api.drop();
      if (api.settings().haptics) navigator.vibrate?.(14);
    }
  }
  dome.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    dome.classList.add('down');
    action();
  });
  const domeUp = () => dome.classList.remove('down');
  dome.addEventListener('pointerup', domeUp);
  dome.addEventListener('pointercancel', domeUp);
  dome.addEventListener('pointerleave', domeUp);
  dome.addEventListener('contextmenu', (e) => e.preventDefault());

  // ── 조이스틱과 키보드를 하나의 입력으로 ──
  let sentX = 0, sentZ = 0;
  let joyX = 0, joyZ = 0;
  const keys = new Set<string>();
  function pushInput() {
    let kx = 0, kz = 0;
    for (const k of keys) { kx += JOY_KEYS[k][0]; kz += JOY_KEYS[k][1]; }
    const x = Math.round(clamp(kx + joyX, -1, 1) * 100) / 100;
    const z = Math.round(clamp(kz + joyZ, -1, 1) * 100) / 100;
    if (x === sentX && z === sentZ) return;
    sentX = x; sentZ = z;
    api.setInput(x, z);
  }
  let joyId: number | null = null;
  function joyMove(e: PointerEvent) {
    const r = joy.getBoundingClientRect();
    const radius = r.width / 2;
    let dx = (e.clientX - (r.left + radius)) / (radius * 0.62);
    let dy = (e.clientY - (r.top + radius)) / (radius * 0.62);
    const len = Math.hypot(dx, dy);
    if (len > 1) { dx /= len; dy /= len; }
    knob.style.transform = `translate(${dx * radius * 0.62}px, ${dy * radius * 0.62}px)`;
    const dead = len < 0.14;
    joyX = dead ? 0 : dx; joyZ = dead ? 0 : dy; // 화면 기준: 위로 끌면 z가 음수(안쪽)
    pushInput();
  }
  function joyEnd() {
    joyId = null; joyX = 0; joyZ = 0;
    knob.style.transform = '';
    joy.classList.remove('held');
    pushInput();
  }
  joy.addEventListener('pointerdown', (e) => {
    if (joyId !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    joyId = e.pointerId;
    joy.setPointerCapture(e.pointerId);
    joy.classList.add('held');
    joyMove(e);
  });
  joy.addEventListener('pointermove', (e) => { if (e.pointerId === joyId) joyMove(e); });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    joy.addEventListener(t, (e) => { if ((e as PointerEvent).pointerId === joyId) joyEnd(); });
  }
  joy.addEventListener('contextmenu', (e) => e.preventDefault());
  function stopAllInput() {
    keys.clear();
    if (joyId !== null) joyEnd(); else { joyX = 0; joyZ = 0; }
    dome.classList.remove('down');
    pushInput();
  }
  addEventListener('blur', stopAllInput);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopAllInput(); });

  // ── 키보드 ──
  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    keyboardUsed = true;
    const t = e.target as HTMLElement | null;
    const onBody = !t || t === (window as unknown) || t === document.body || t === document.documentElement || t === root || t.dataset?.drop === '1';
    if (dialogOpen() || !started) return; // 대화상자는 기본 동작(Esc 닫기, 탭 이동)에 맡긴다
    if (JOY_KEYS[e.code]) {
      if (!onBody && t?.tagName === 'INPUT') return;
      e.preventDefault();
      if (!keys.has(e.code)) { keys.add(e.code); pushInput(); }
      return;
    }
    if (e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter') {
      if (!onBody) return; // 포커스가 다른 버튼에 있으면 그 버튼이 직접 눌리게 둔다
      e.preventDefault();
      if (!e.repeat) action();
      return;
    }
    if (e.repeat || !onBody) return;
    if (e.code === 'KeyC') cycleView();
    else if (e.code === 'KeyQ') lookSide('left');
    else if (e.code === 'KeyE') lookSide('right');
    else if (e.code === 'KeyL') toggleLaser();
    else if (e.code === 'KeyM' && canMenu()) nextMachine();
    else if (e.code === 'KeyB' && canMenu()) { openedByKey = true; openDex(); }
    else if (e.code === 'KeyO' && canMenu()) { openedByKey = true; openOrders(questChip); }
    else if (e.code === 'KeyR' && board && canMenu()) { openedByKey = true; board.open(); }
  });
  addEventListener('keyup', (e) => {
    if (keys.delete(e.code)) pushInput();
    // 스페이스는 keyup에서 포커스된 버튼을 누르므로, 게임이 쓴 스페이스는 막는다
    if ((e.code === 'Space') && started && !dialogOpen()) {
      const t = e.target as HTMLElement | null;
      if (!t || t === document.body || t.dataset?.drop === '1') e.preventDefault();
    }
  });
  addEventListener('pointerdown', () => { keyboardUsed = false; }, true);

  // ── 대화상자 공통 ──
  let opener: HTMLElement | null = null, openedByKey = false;
  function openDlg(d: HTMLDialogElement, from: HTMLElement) {
    stopAllInput();
    opener = from;
    d.showModal();
    sound('open');
  }
  for (const d of [dexDlg, setDlg, ordDlg, ...(board ? [board.dialog] : [])]) {
    d.addEventListener('close', () => {
      sound('close');
      // B 키로 열었다면 포커스를 본문에 돌려 스페이스가 다시 게임 조작이 되게 한다. 버튼으로 열었다면 그 버튼으로
      if (keyboardUsed && opener && !openedByKey) opener.focus({ preventScroll: true });
      else (document.activeElement as HTMLElement | null)?.blur();
      openedByKey = false;
      opener = null;
    });
    d.addEventListener('click', (e) => { if (e.target === d) d.close(); }); // 바깥을 누르면 닫힘
  }
  dexClose.addEventListener('click', () => dexDlg.close());
  setClose.addEventListener('click', () => setDlg.close());
  ordClose.addEventListener('click', () => ordDlg.close());
  function openOrders(from: HTMLElement) { if (!canMenu()) return; odl.note.textContent = pnl.note.textContent = ''; renderOrders(); openDlg(ordDlg, from); }

  function dollThumb(id: string, boxed = false): string { try { return api.thumbnail(id, boxed); } catch { return ''; } }
  function openDex() {
    renderDex(MACHINES[api.machine()].specs[0].id, false); renderLights(); lightNote.textContent = '';
    openDlg(dexDlg, dexBtn);
    // 첫 칸이 아니라 선택한 칸으로 포커스
    (dexGrid.querySelector('button[aria-pressed="true"]') as HTMLElement | null)?.focus();
  }
  function renderLights() {
    const have = stamps(save), now = activeLight(api.settings().light, save).id;
    lights.replaceChildren(...LIGHTS.map((l) => {
      const open = have >= l.need, dot = h('i', { class: 'light-dot' });
      const n = l.bulbs.length;
      if (open) dot.style.background = `conic-gradient(${l.bulbs.map((c, i) => `${c} ${(i / n) * 100}% ${((i + 1) / n) * 100}%`).join(', ')})`;
      const b = h('button', { class: 'light', type: 'button', 'aria-pressed': String(l.id === now), 'aria-disabled': String(!open), 'aria-label': open ? l.name : `${l.name}, 잠김. 도장 ${l.need}개 필요` }, dot, open ? null : h('span', {}, String(l.need)));
      b.addEventListener('click', () => {
        sound('tap');
        if (!open) { lightNote.textContent = `도장 ${l.need}개를 모으면 켤 수 있어요`; return; }
        api.setSettings({ light: l.id }); renderLights();
        lightNote.textContent = `'${l.name}' 조명을 켰어요`;
        (lights.querySelector('[aria-pressed="true"]') as HTMLElement | null)?.focus();
      });
      return b;
    }));
  }
  function renderDex(sel: string, focus: boolean) {
    // 대형 인형은 따로 모은다. 상자 속 인형은 보통 도감에 들어간다
    const col = save.collection, gold = save.progress?.gold ?? {}, list = MACHINES[api.machine()].specs;
    dexTitle.textContent = api.machine() === 'big' ? '대형 도감' : '도감';
    const have = list.filter((d) => (col[d.id] ?? 0) > 0).length;
    dexCount.textContent = `${have} / ${list.length} · 금색 ${list.filter((d) => gold[d.id]).length} · 도장 ${stamps(save)}/${COLLECTIBLES.length * 2}`;
    dexEmpty.hidden = have > 0;
    dexGrid.replaceChildren(...list.map((d) => {
      const n = col[d.id] ?? 0;
      const img = h('img', { alt: '', draggable: 'false', src: dollThumb(d.id) });
      const b = h('button', { class: 'cell' + (n > 0 ? '' : ' unseen') + (gold[d.id] ? ' gold' : ''), type: 'button', role: 'listitem', 'aria-pressed': String(d.id === sel), 'data-rarity': d.rarity },
        img, gold[d.id] ? icon(SVG.star) : null, n > 0 ? h('span', { class: 'cell-n' }, `×${n}`) : null,
        h('span', { class: 'sr' }, n > 0 ? d.name + (gold[d.id] ? ', 금색도 뽑음' : '') : '아직 못 뽑은 인형'));
      b.addEventListener('click', () => renderDex(d.id, true));
      return b;
    }));
    const d = list.find((x) => x.id === sel)!;
    const seen = (col[d.id] ?? 0) > 0;
    dexDetail.replaceChildren(
      h('div', { class: 'dd-head' }, h('b', {}, seen ? d.name : '???'), h('span', { class: 'tag', 'data-rarity': d.rarity }, RARITY_NAME[d.rarity])),
      h('p', {}, seen ? d.blurb : '아직 뽑지 못한 인형이에요.'),
      h('p', { class: 'tip' }, h('b', {}, '집기 요령 '), d.tip));
    if (focus) (dexGrid.querySelector('button[aria-pressed="true"]') as HTMLElement | null)?.focus();
  }

  function openSettings() {
    const s = api.settings();
    sSound.inp.value = String(s.sound); sMusic.inp.value = String(s.music);
    sHaptic.inp.checked = s.haptics; sReduce.inp.checked = s.reducedMotion;
    reshuffleNote.textContent = '';
    openDlg(setDlg, setBtn);
  }
  sSound.inp.addEventListener('input', () => api.setSettings({ sound: Number(sSound.inp.value) }));
  sMusic.inp.addEventListener('input', () => api.setSettings({ music: Number(sMusic.inp.value) }));
  sHaptic.inp.addEventListener('change', () => api.setSettings({ haptics: sHaptic.inp.checked }));
  sReduce.inp.addEventListener('change', () => { api.setSettings({ reducedMotion: sReduce.inp.checked }); applyReduced(); });

  // ── 이벤트 ──
  function showResult(ev: Extract<GameEvent, { type: 'roundEnd' }>) {
    result.dataset.kind = ev.won.length ? 'win' : 'miss';
    resultTag.textContent = ''; resultTag.hidden = true; delete resultTag.dataset.rarity;
    resultStar.hidden = resultStreak.hidden = true; resultNews.replaceChildren(); delete result.dataset.gold; delete result.dataset.rarity; resultArt.classList.remove('reveal');
    if (ev.won.length) {
      // 여러 개면 가장 자랑할 만한 것을 그림으로 보인다
      const id = wonGold[0] ?? ev.won.find((w) => !roundStartCollection[w]) ?? ev.won[0];
      const d = COLLECTIBLES.find((x) => x.id === id), boxed = api.machine() === 'box';
      const isNew = (roundStartCollection[id] ?? 0) === 0;
      resultArt.src = dollThumb(id, boxed); resultArt.hidden = false;
      if (isNew) { void resultArt.offsetWidth; resultArt.classList.add('reveal'); }
      if (d) result.dataset.rarity = d.rarity;
      if (wonGold.length) { result.dataset.gold = 'true'; resultStar.hidden = false; }
      if (save.streak >= 2) { resultStreak.hidden = false; resultStreak.textContent = `${save.streak}연속`; }
      resultTitle.textContent = (wonGold.length ? '금색 ' : '') + (d ? d.name + (boxed ? ' 상자' : '') : id);
      if (d) { resultTag.hidden = false; resultTag.dataset.rarity = d.rarity; resultTag.textContent = isNew ? '새 인형' : RARITY_NAME[d.rarity]; }
      const part = partLabel(ev.part ?? lastLift?.part ?? null, id);
      // 같은 판에서 이미 나온 종류는 두 번째부터 환급된다
      const seen: Record<string, number> = { ...roundStartCollection };
      let refund = 0;
      for (const w of ev.won) { const s = COLLECTIBLES.find((x) => x.id === w); if (s && (seen[w] ?? 0) > 0) refund += ECONOMY.duplicateRefund[s.rarity]; seen[w] = (seen[w] ?? 0) + 1; }
      const bits: string[] = [];
      if (boxed) bits.push('상자를 열어 인형을 도감에 넣었어요');
      else if (part && ev.won.length === 1) bits.push(`잡은 곳: ${part}`);
      if (refund) bits.push(`이미 있어서 코인 ${refund}개를 돌려받았어요`);
      if (ev.won.length > 1) bits.push(`한 번에 ${ev.won.length}개: ${ev.won.map((w) => COLLECTIBLES.find((x) => x.id === w)?.name ?? w).join(', ')}`);
      resultLine.textContent = bits.join(' · ') || (isNew ? '도감에 새로 담겼어요' : '');
    } else {
      resultArt.hidden = true; resultArt.removeAttribute('src');
      const stage = ev.miss ?? lastDrop?.stage ?? 'empty';
      resultTitle.textContent = MISS_TITLE[stage]; resultStar.hidden = !lastLift?.gold;
      const part = partLabel(ev.part ?? lastLift?.part ?? null, lastLift?.doll ?? lastDrop?.doll ?? null);
      const boxed = api.machine() === 'box', text = boxed ? boxMissText(ev.miss) : missText(stage, part);
      resultLine.textContent = stage !== 'return' || lastDrop?.gap === undefined ? text
        : `배출구까지 ${Math.max(1, Math.ceil(lastDrop.gap * 100))}cm! ${part && !boxed ? `${part}만 잡혀서 흔들리다 빠졌어요` : '옮기는 중에 빠졌어요'}`;
    }
    root.dataset.result = 'show';
  }
  /** 카드 아래 소식 최대 두 줄: 새 조명, 금색, 주문, 솜 순서 */
  function showProgress(ev: Extract<GameEvent, { type: 'progress' }>) {
    const r = ev.report, lines: HTMLElement[] = [], line = (svg: string, text: string, kind = '') => { const el = h('div', { class: 'news', 'data-kind': kind }, icon(svg), h('span', {}, text)); lines.push(el); return el; };
    if (ev.newLight) line(SVG.star, `새 조명 '${ev.newLight.name}'${subject(ev.newLight.name).at(-1)} 열렸어요. 도감에서 켤 수 있어요`, 'light');
    const turned = ev.turned.map((id) => nameOf(id) + (r.machine === 'box' ? ' 상자' : ''));
    if (turned.length) line(SVG.star, `솜이 가득! ${subject(turned.join(', '))} 금색으로 변했어요`, 'gold');
    else if (r.overflow) line(SVG.coin, `솜이 가득! 금색이 꽉 차서 코인 ${r.overflow}개를 받았어요`, 'gold');
    if (r.done.length) {
      const coins = r.done.reduce((a, d) => a + (d.spec.coins ?? 0), 0), cotton = r.done.reduce((a, d) => a + (d.spec.cotton ?? 0), 0);
      const pay = [coins && `코인 ${coins}`, cotton && `솜 ${cotton}`].filter(Boolean).join(', ');
      line(coins ? SVG.coin : SVG.cotton, ev.coinsFull ? '주문 완료! 코인이 가득해요' : r.done.length > 1 ? `주문 ${r.done.length}장 완료 · ${pay}` : `주문 완료: ${r.done[0].spec.text} · ${pay}`, 'order');
      setTimeout(() => sound('coin'), 350);
    }
    if (!r.turns && !r.overflow) {
      const left = COTTON.need - r.cotton, b = bar(), el = line(SVG.cotton, `솜 +${r.gain}`, 'cotton');
      b.fill.style.transform = `scaleX(${r.cottonBefore / COTTON.need})`;
      el.append(b.el, h('span', {}, left <= COTTON.nearly ? `금색 인형까지 솜 ${left}` : `${r.cotton}/${COTTON.need}`));
      requestAnimationFrame(() => requestAnimationFrame(() => { b.fill.style.transform = `scaleX(${r.cotton / COTTON.need})`; }));
    }
    resultNews.replaceChildren(...lines.slice(0, 2));
    // 주문 판: 마친 줄을 민트색으로 채웠다가 새 주문으로 바꾼다
    if (!r.done.length) { renderOrders(); return; }
    holdOrders = true; setCotton(r.cotton);
    for (const { slot, spec } of r.done) {
      const li = pnl.rows.children[slot], n = li?.querySelector('b');
      li?.classList.add('done'); if (n) n.textContent = `${spec.count}/${spec.count}`;
    }
    setTimeout(() => { holdOrders = false; renderOrders(); }, root.dataset.reduced === 'true' ? 0 : 900);
  }
  let wonGold: string[] = [];
  const holdGold = (on: boolean) => { root.dataset.goldheld = String(on); };
  api.on((ev) => {
    switch (ev.type) {
      case 'phase':
        phase = ev.phase;
        if (ev.phase === 'aim') {
          roundStartCollection = { ...save.collection };
          lastLift = null; lastDrop = null; wonGold = []; pnl.note.textContent = '';
          root.dataset.result = 'hide';
        }
        if (ev.phase === 'release' || ev.phase === 'idle') holdGold(false);
        sync();
        if (ev.phase === 'idle') board?.render();
        break;
      case 'lifted': lastLift = ev; holdGold(!!ev.gold); break;
      case 'dropped': lastDrop = ev; holdGold(false); break;
      case 'progress': showProgress(ev); break;
      case 'roundEnd': showResult(ev); break;
      case 'won': holdGold(false); if (ev.gold) wonGold.push(ev.doll); if (api.settings().haptics) navigator.vibrate?.([20, 40, 20]); break;
    }
  });

  // ── 초당 10번 읽기 ──
  let lastTime = -1, lastGrip = -1;
  function poll() {
    const l = api.live();
    if (l.phase !== phase) { phase = l.phase; sync(); }
    if (phase === 'aim') {
      const t = Math.max(0, Math.ceil(l.timeLeft));
      if (t !== lastTime) {
        lastTime = t; timeNum.textContent = String(t);
        timePill.dataset.low = String(t <= 5);
      }
    }
    if (GRIP_PHASES.has(phase)) {
      const g = Math.round(clamp(l.grip, 0, 1) * 50) / 50;
      if (g !== lastGrip) { lastGrip = g; gripFill.style.transform = `scaleY(${g})`; gauge.dataset.low = String(g < 0.25); gauge.setAttribute('aria-valuenow', String(Math.round(g * 100))); }
    }
    if (root.dataset.nocoin === 'true') {
      const left = Math.max(0, Math.ceil((save.refillAt - Date.now()) / 1000));
      const txt = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
      if (refillTxt.textContent !== txt) refillTxt.textContent = txt;
      const canBonus = save.bonusDay !== today();
      bonusBtn.dataset.done = String(!canBonus);
    }
    if (save.coins !== Number(coinNum.textContent)) { save = api.save(); setCoins(save.coins); sync(); }
  }
  setInterval(poll, 100);

  applyReduced();
  root.dataset.result = 'hide';
  renderOrders();
  sync();
  if (!board) startBtn.focus({ preventScroll: true });
}
