// DOM 도우미. ui.ts와 board.ts가 함께 쓴다.
export type Child = Node | string | null | undefined | false;
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  for (const k of kids) if (k) el.append(k);
  return el;
}
export function icon(svg: string): HTMLSpanElement {
  const s = h('span', { class: 'ico' });
  s.innerHTML = svg; // 코드 안의 고정 문자열만 넣는다
  return s;
}
