// 빌보드 화면: 시작 판의 로그인과 별명, 넓은 화면의 판, 좁은 화면의 칩, 대화상자.
// 남이 지은 별명이 들어오므로 글자는 h()의 문자열 자식(텍스트 노드)으로만 넣는다.
import { BOARD } from '../config/balance.ts';
import { nameProblem, suggestName } from '../core/board.ts';
import type { Board, BoardRow, BoardView, Fail } from '../core/board.ts';
import { h, icon } from './dom.ts';

const TROPHY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4h10v6a5 5 0 0 1-10 0z" fill="var(--butter)" stroke="var(--ink)" stroke-width="1.8" stroke-linejoin="round"/><path d="M7 6H3.5c0 3 1.2 5 3.8 5.2M17 6h3.5c0 3-1.2 5-3.8 5.2M12 15v3M8 20.5h8M9.5 18h5" fill="none" stroke="var(--ink)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const CLOSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>';
const LOGIN_BAD = '로그인하지 못했어요. 잠시 뒤 다시 눌러 주세요.';
const LOGIN_FAIL: Record<Fail, string> = {
  closed: '로그인 창이 닫혔어요. 다시 누르거나 로그인 없이 시작해도 돼요.', blocked: '로그인 창이 막혔어요. 팝업을 허용하고 다시 눌러 주세요.',
  offline: '인터넷이 끊겨서 로그인할 수 없어요. 로그인 없이 먼저 해도 기록은 남아요.', denied: LOGIN_BAD, quota: LOGIN_BAD, failed: LOGIN_BAD,
};
const NAME_BAD = { length: '별명은 2~10자로 적어 주세요', chars: '한글, 영문, 숫자만 쓸 수 있어요', blocked: '이 별명은 쓸 수 없어요. 다른 별명을 적어 주세요' };
const NAME_FAIL = '별명을 저장하지 못했어요. 인터넷을 확인하고 다시 눌러 주세요.';
/** 구글이 로그인을 막는 앱 안 브라우저 */
const IN_APP = /KAKAOTALK|NAVER\(inapp|Instagram|FBAN|FBAV|FB_IAB|\bLine\//i.test(navigator.userAgent), KAKAO = /KAKAOTALK/i.test(navigator.userAgent);

interface Deps {
  root: HTMLElement; board: Board; start: HTMLElement; startBtn: HTMLButtonElement; chips: HTMLElement;
  sound(k: 'tap' | 'open' | 'close'): void; press(b: HTMLElement, fn: () => void): void;
  canMenu(): boolean; idle(): boolean; started(): boolean; begin(): void; open(d: HTMLDialogElement, from: HTMLElement): void;
}

export function mountBoard({ root, board, start, startBtn, chips, sound, press, canMenu, idle, started, begin, open }: Deps) {
  const calm = () => root.dataset.reduced === 'true';

  // ── 로그인 단추와 별명 칸 (시작 판과 대화상자에 하나씩) ──
  function loginBox(text: string, cls: string, done: () => void) {
    const warn = h('p', { class: 'bd-warn', 'aria-live': 'polite' });
    if (IN_APP) {
      const b = h('button', { class: `btn ${cls}`, type: 'button' }, KAKAO ? '밖에서 열기' : '주소 복사');
      b.addEventListener('click', () => {
        sound('tap');
        if (KAKAO) location.href = 'kakaotalk://web/openExternal?url=' + encodeURIComponent(location.href);
        else navigator.clipboard?.writeText(location.href).then(() => { b.textContent = '주소를 복사했어요'; }, () => { warn.textContent = location.href; });
      });
      return { btn: b, warn, info: h('p', {}, '이 앱 안에서는 구글 로그인이 안 돼요. 크롬이나 사파리에서 열어 주세요. 여기서 뽑은 기록은 옮겨지지 않아요.'), sync() { /* 바뀔 것이 없다 */ } };
    }
    let busy = false;
    const btn = h('button', { class: `btn ${cls}`, type: 'button' }, text);
    const sync = () => {
      const wait = board.view().account === 'wait';
      btn.textContent = busy ? '로그인하는 중' : wait ? '로그인 준비 중' : text;
      btn.setAttribute('aria-disabled', String(busy || wait));
    };
    btn.addEventListener('click', () => {
      if (btn.getAttribute('aria-disabled') === 'true') return;
      busy = true; warn.textContent = ''; sound('tap');
      const p = board.login(); // 클릭 안에서 바로 불러야 팝업이 막히지 않는다
      sync();
      void p.then((bad) => { busy = false; sync(); if (bad) warn.textContent = LOGIN_FAIL[bad]; else done(); });
    });
    return { btn, warn, info: h('p', {}, '로그인하면 빌보드에 올라요. 별명과 뽑은 개수만 공개돼요.'), sync };
  }
  interface FormSpec { id: string; ok: string; no: string; save(name: string): Promise<Fail | null>; fail(f: Fail): string; done(): void; cancel(): void }
  function nameForm(s: FormSpec) {
    const input = h('input', { id: s.id, type: 'text', maxlength: '20', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'done', 'aria-describedby': `${s.id}-d` });
    const warn = h('p', { class: 'bd-warn', role: 'alert' }), merge = h('p');
    const ok = h('button', { class: 'btn btn-tomato', type: 'submit' }, s.ok), no = h('button', { class: 'btn btn-cream', type: 'button' }, s.no);
    const el = h('form', { class: 'nameform', novalidate: '' }, h('label', { for: s.id }, '별명을 정해 주세요'), input,
      h('p', { id: `${s.id}-d` }, '한글, 영문, 숫자 2~10자. 빌보드에서 모두에게 보여요.'), merge, warn, h('div', { class: 'bd-btns' }, ok, no));
    let busy = false;
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.isComposing) e.preventDefault(); }); // 한글 조합을 끝내는 엔터
    input.addEventListener('input', () => { warn.textContent = ''; });
    no.addEventListener('click', () => { if (!busy) { sound('tap'); s.cancel(); } });
    el.addEventListener('submit', (e) => {
      e.preventDefault();
      if (busy) return;
      const bad = nameProblem(input.value);
      if (bad) { warn.textContent = NAME_BAD[bad]; input.focus(); return; }
      busy = true; ok.setAttribute('aria-disabled', 'true'); warn.textContent = '';
      void s.save(input.value).then((f) => { busy = false; ok.removeAttribute('aria-disabled'); if (f) warn.textContent = s.fail(f); else s.done(); });
    });
    return {
      el,
      fill(name: string) {
        const n = board.view().loose;
        merge.textContent = `이 브라우저에서 뽑은 ${n}개도 내 기록에 더해요.`; merge.hidden = n < 1;
        warn.textContent = ''; input.value = name; input.focus(); input.select();
      },
    };
  }

  // ── 시작 판 ──
  const panel = start.querySelector<HTMLElement>('.start-panel')!, acct = h('div', { class: 'start-acct' }), second = h('div', { class: 'start-acct second' });
  startBtn.before(acct); startBtn.after(second);
  /** 게스트로 했던 사람과 앱 안 브라우저에서는 시작이 먼저다 */
  const startFirst = board.view().returning || IN_APP;
  const sLogin = loginBox(startFirst ? '구글로 로그인하고 빌보드에 오르기' : '구글로 로그인', startFirst ? 'btn-cream btn-second' : 'btn-tomato btn-lg',
    () => { if (board.view().account === 'in') begin(); else renderStart(); });
  const sName = nameForm({ id: 'ui-nick', ok: '이 별명으로 시작', no: '나중에 하기', save: (n) => board.join(n), fail: () => NAME_FAIL, done: begin, cancel: () => { board.playAsGuest(); begin(); } });
  const hello = h('p', { class: 'hello' });
  let step = '';
  function renderStart() {
    if (started()) return;
    const v = board.view(), now = v.account === 'in' ? 'in' : v.account === 'name' ? 'name' : 'guest';
    sLogin.sync();
    if (now === 'in') hello.textContent = `${v.name} 님, 지금까지 ${v.total}개`;
    if (now === step) return;
    // 적던 별명과 포커스를 지키려고 단계가 바뀔 때만 갈아 끼운다
    step = panel.dataset.step = now;
    second.replaceChildren(); acct.replaceChildren();
    const big = now === 'in' || startFirst;
    startBtn.textContent = big ? '시작하기' : '로그인 없이 시작';
    startBtn.className = big ? 'btn btn-tomato btn-lg' : 'btn btn-cream btn-second';
    if (now === 'in') acct.append(hello);
    else if (now === 'name') { acct.append(sName.el); sName.fill(suggestName()); return; }
    else if (big) second.append(sLogin.btn, sLogin.info, sLogin.warn);
    else acct.append(sLogin.info, sLogin.btn, sLogin.warn);
    (big ? startBtn : sLogin.btn).focus({ preventScroll: true });
  }

  // ── 판과 칩 ──
  const mkList = () => ({ rows: h('ol', { class: 'bd-rows' }), say: h('p', { class: 'bd-say' }) });
  const pl = mkList(), dl = mkList();
  const headBtn = h('button', { class: 'board-h', type: 'button', 'aria-label': '빌보드 열기 (R)' }, icon(TROPHY), '빌보드');
  const side = h('section', { class: 'board', 'aria-label': '빌보드' }, headBtn, pl.rows, pl.say);
  const chipText = h('span'), chip = h('button', { class: 'board-chip', type: 'button' }, icon(TROPHY), chipText);
  chips.append(chip);

  // ── 대화상자 ──
  const x = h('button', { class: 'btn btn-cream btn-x', type: 'button', 'aria-label': '닫기' }, icon(CLOSE));
  const box = h('div', { class: 'bd-acct' }), note = h('p', { class: 'note', 'aria-live': 'polite' });
  const dialog = h('dialog', { class: 'dlg bd', 'aria-labelledby': 'ui-bd-t' },
    h('div', { class: 'dlg-head' }, h('h2', { id: 'ui-bd-t' }, '빌보드'), x), h('div', { class: 'bd-list' }, dl.rows), dl.say, box, note);
  root.append(side, dialog);
  x.addEventListener('click', () => dialog.close());

  let mode: 'view' | 'rename' | 'remove' = 'view', drawn = '';
  const go = (m: typeof mode, text = '') => { mode = m; drawn = ''; note.textContent = text; renderAcct(); };
  const dLogin = loginBox('구글로 로그인', 'btn-tomato', () => go('view'));
  const dJoin = nameForm({ id: 'ui-nick2', ok: '저장', no: '나중에 하기', save: (n) => board.join(n), fail: () => NAME_FAIL, done: () => go('view'), cancel: () => dialog.close() });
  const dRename = nameForm({
    id: 'ui-nick3', ok: '저장', no: '취소', save: (n) => (n.trim() === board.view().name ? Promise.resolve(null) : board.rename(n)),
    fail: (f) => (f === 'denied' ? '별명은 10분에 한 번 바꿀 수 있어요' : NAME_FAIL), done: () => go('view', '별명을 바꿨어요'), cancel: () => go('view'),
  });
  const button = (text: string, cls: string, fn: () => void) => {
    const b = h('button', { class: `btn ${cls}`, type: 'button' }, text);
    b.addEventListener('click', () => { if (b.getAttribute('aria-disabled') !== 'true') { sound('tap'); fn(); } });
    return b;
  };
  function renderAcct() {
    const v = board.view(), key = [v.account, v.account === 'in' ? mode : '', v.name, v.account === 'in' && mode !== 'rename' ? `${v.total}/${v.pending}` : ''].join('|');
    dLogin.sync();
    if (key === drawn) return;
    drawn = key;
    if (v.account === 'name') { box.replaceChildren(dJoin.el); dJoin.fill(suggestName()); return; }
    if (v.account !== 'in') { box.replaceChildren(dLogin.info, dLogin.btn, dLogin.warn); return; }
    if (mode === 'rename') { box.replaceChildren(dRename.el); dRename.fill(v.name); return; }
    if (mode === 'remove') {
      const yes = button('지우기', 'btn-tomato', () => {
        yes.setAttribute('aria-disabled', 'true');
        void board.remove().then((ok) => go(ok ? 'view' : 'remove', ok ? '빌보드에서 지웠어요. 코인과 도감은 그대로예요.' : '지우지 못했어요. 인터넷을 확인하고 다시 눌러 주세요.'));
      });
      const no = button('취소', 'btn-cream', () => go('view'));
      box.replaceChildren(h('p', {}, `별명과 ${v.total}개 기록이 빌보드에서 사라지고 되돌릴 수 없어요.`), h('div', { class: 'bd-btns' }, yes, no));
      no.focus();
      return;
    }
    box.replaceChildren(
      h('p', {}, h('b', {}, v.name), ` ${v.tag}`, v.pending ? ` · 아직 안 올라간 ${v.pending}개` : ''),
      h('div', { class: 'bd-btns' },
        button('별명 바꾸기', 'btn-mint', () => go('rename')),
        button('로그아웃', 'btn-cream', () => void board.logout().then((ok) => { if (ok) go('view', '로그아웃했어요. 코인과 도감은 이 기기에 그대로 있어요.'); })),
        button('빌보드에서 지우기', 'btn-cream', () => go('remove'))));
  }

  // ── 목록 그리기 ──
  let lastRank: number | null = null, rise = 0, riseTimer = 0;
  const rankText = (r: number) => (r === Infinity ? `${BOARD.rankCap}위 밖` : `${r}위`);
  function say(v: BoardView): string {
    if (v.state === 'loading') return '순위를 불러오는 중';
    if (v.state === 'offline') return '순위를 불러오지 못했어요. 뽑은 개수는 모아 두었다가 올릴게요.';
    if (v.state === 'quota') return '오늘 순위는 잠시 쉬어요. 오후 5시쯤 다시 열려요.';
    if (v.state === 'empty') return '아직 아무도 없어요. 첫 줄을 차지해 보세요.';
    if (v.account !== 'in') return '로그인하면 내 순위가 나와요';
    if (v.total === 0) return '하나 뽑으면 순위가 생겨요';
    return v.rank === Infinity ? rankText(Infinity) : '';
  }
  function drawList(l: ReturnType<typeof mkList>, v: BoardView, max: number, flash: boolean) {
    const rows = v.rows.slice(0, max);
    const old = new Map([...l.rows.children].map((c) => { const e = c as HTMLElement; return [e.dataset.uid, { y: e.offsetTop, n: Number(e.dataset.n) }]; }));
    const line = (r: Omit<BoardRow, 'rank'> & { rank: number | null }, gap = false) => {
      const ct = h('span', { class: 'ct' }, `${r.total}개`), known = r.rank !== null && r.rank !== Infinity;
      const li = h('li', { 'data-uid': r.uid, 'data-n': String(r.total) },
        h('span', { class: 'rk' }, known ? String(r.rank) : '–'),
        h('span', { class: 'nm' }, h('b', {}, r.name), r.tag ? h('small', {}, r.tag) : null, r.mine ? h('span', { class: 'me' }, '나') : null,
          r.mine && rise > 0 ? h('span', { class: 'up' }, `▲${rise}`) : null), ct);
      li.toggleAttribute('data-mine', r.mine); li.toggleAttribute('data-gap', gap);
      li.toggleAttribute('data-top', known && r.rank! <= 3); li.toggleAttribute('data-flash', r.mine && flash);
      return { li, ct };
    };
    const made = rows.map((r) => line(r));
    if (v.account === 'in' && v.total > 0 && v.state !== 'loading' && !rows.some((r) => r.mine)) made.push(line({ uid: 'me', name: v.name, tag: '', total: v.total, mine: true, rank: v.rank }, rows.length > 0));
    l.rows.replaceChildren(...made.map((m) => m.li));
    l.rows.toggleAttribute('data-stale', v.state === 'offline' || v.state === 'quota');
    l.say.textContent = say(v);
    if (calm()) return;
    for (const { li, ct } of made) {
      const o = old.get(li.dataset.uid);
      if (!o) continue;
      const dy = o.y - li.offsetTop;
      if (dy) li.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: BOARD.slide * 1000, easing: 'cubic-bezier(.23,1,.32,1)' });
      if (o.n < Number(li.dataset.n)) ct.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.25)' }, { transform: 'scale(1)' }], { duration: 260 });
    }
  }

  const wide = matchMedia('(min-width: 1000px) and (min-height: 521px)');
  let seen = '';
  /** 판이 도는 동안에는 그리지 않는다. idle이 되면 ui.ts가 다시 부른다 */
  function render() {
    renderStart();
    board.want(dialog.open || (started() && wide.matches));
    if (!started() || !idle()) return;
    const v = board.view();
    let flash = false;
    if (v.account !== 'in') lastRank = null;
    else if (v.rank !== null) {
      if (lastRank !== null && lastRank !== Infinity && v.rank < lastRank) {
        rise = lastRank - v.rank; flash = !calm();
        clearTimeout(riseTimer); riseTimer = setTimeout(() => { rise = 0; render(); }, BOARD.riseShown * 1000) as unknown as number;
      }
      lastRank = v.rank;
    }
    if (dialog.open) renderAcct();
    const key = JSON.stringify([v, String(v.rank), rise, dialog.open]);
    if (key === seen) return;
    seen = key;
    const mine = v.account === 'in' && v.rank !== null ? rankText(v.rank) : '';
    chipText.textContent = mine || '순위';
    chip.setAttribute('aria-label', '빌보드 열기 (R)' + (mine && `, 지금 ${mine}`));
    if (flash) { chip.removeAttribute('data-flash'); void chip.offsetWidth; chip.setAttribute('data-flash', ''); }
    drawList(pl, v, BOARD.panelRows, flash);
    if (dialog.open) drawList(dl, v, BOARD.top, flash);
  }
  function show(from: HTMLElement = wide.matches ? headBtn : chip) {
    if (!canMenu()) return;
    mode = 'view'; drawn = seen = ''; note.textContent = '';
    open(dialog, from);
    render();
  }
  press(headBtn, () => show(headBtn));
  side.addEventListener('click', (e) => { if (!headBtn.contains(e.target as Node)) show(headBtn); });
  press(chip, () => show(chip));
  dialog.addEventListener('close', render);
  wide.addEventListener('change', render);
  board.on(render);
  queueMicrotask(render); // 부른 쪽(ui.ts)이 아직 준비 중이다
  return { dialog, render, open: () => show(), /** 게스트로 시작했다는 표시 */ playAsGuest() { if (board.view().account !== 'in') board.playAsGuest(); } };
}
