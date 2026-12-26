// 出的牌有鬼牌時，出牌前讓玩家決定鬼牌當哪張。預設帶入自動判斷的結果。
import './joker.css';
import { h } from './dom.js';
import { cardName } from './cards.js';
import { jokerOutcomes, reading, readingAs } from '../engine/bigtwo.js';

const RANKS = [...'3456789TJQKA'], SUITS = [['C', '♣'], ['D', '♦'], ['H', '♥'], ['S', '♠']];
const face = c => `${SUITS.find(s => s[0] === c[1])[1]}${c[0] === 'T' ? '10' : c[0]}`;

export function createJoker({ host, anchor, play }) {
  let panel = null, v, cards, auto, as, at, sig;
  const jokers = () => cards.filter(c => c[0] === 'X');
  const tryAs = card => readingAs(v, cards, { ...as, [at]: card });
  const ok = card => !tryAs(card).why;
  function close() {
    if (!panel) return;
    panel.remove(); panel = null;
    document.removeEventListener('pointerdown', outside, true); removeEventListener('keydown', esc); removeEventListener('resize', place);
  }
  const outside = e => { if (!panel.contains(e.target) && !e.target.closest?.('[data-testid="play"]')) close(); };
  const esc = e => { if (e.key === 'Escape') close(); };
  const place = () => { if (panel) panel.style.bottom = `${Math.round(innerHeight - anchor().getBoundingClientRect().top + 4)}px`; };
  const pick = card => { as = { ...as, [at]: card }; paint(); };
  function paint() {
    const now = as[at], res = readingAs(v, cards, as), isAuto = jokers().every(j => as[j] === auto[j]);
    const suits = [...SUITS].reverse().map(s => s[0]);
    panel.replaceChildren(...[
      h('div', { class: 'jk-head' }, h('span', {}, '鬼牌當什麼？'), h('button', { type: 'button', class: `jk-auto${isAuto ? ' on' : ''}`, tid: 'joker-auto', 'aria-pressed': String(isAuto), onclick: () => { as = { ...auto }; paint(); } }, '自動')),
      jokers().length > 1 && h('div', { class: 'jk-tabs' }, jokers().map((j, i) => h('button', { type: 'button', class: j === at ? 'on' : '', tid: `joker-tab-${i}`, onclick: () => { at = j; paint(); } }, `鬼牌 ${i + 1}：${face(as[j])}`))),
      h('div', { class: 'jk-ranks' }, RANKS.map(r => {
        const fit = [now[1], ...suits].find(s => ok(r + s));
        return h('button', { type: 'button', class: `${r === now[0] ? 'on' : ''}${fit ? '' : ' no'}`, tid: `joker-rank-${r}`, onclick: () => pick(r + (fit ?? [now[1], ...suits].find(s => tryAs(r + s).name) ?? now[1])) }, r === 'T' ? '10' : r);
      })),
      h('div', { class: 'jk-suits' }, SUITS.map(([s, mark]) => h('button', { type: 'button', class: `s${s}${s === now[1] ? ' on' : ''}${ok(now[0] + s) ? '' : ' no'}`, tid: `joker-suit-${s}`, 'aria-label': cardName(now[0] + s), onclick: () => pick(now[0] + s) }, mark))),
      h('p', { class: `jk-say${res.why ? ' bad' : ''}`, role: 'status' }, res.why ? `${res.name ? `${res.name}：` : ''}${res.why}` : `${res.name}，可以出`),
      h('div', { class: 'jk-foot' }, h('button', { type: 'button', tid: 'joker-cancel', onclick: close }, '取消'), h('button', { type: 'button', class: 'primary', tid: 'joker-play', disabled: !!res.why, onclick: () => { const c = cards, a = as; close(); play(c, a); } }, '出牌')),
    ].filter(Boolean));
  }
  return {
    open(view, sel) {
      close(); v = view; cards = sel; auto = reading(v, cards)?.as; if (!auto) return;
      if (jokerOutcomes(v, cards) < 2) return play(cards); // 只有一種結果：直接出
      as = { ...auto }; at = jokers()[0]; sig = JSON.stringify([v.table, v.turn, [...cards].sort()]);
      panel = h('div', { class: 'jk-panel', role: 'dialog', 'aria-label': '鬼牌當什麼', tid: 'joker-panel' });
      host.append(panel); paint(); place();
      document.addEventListener('pointerdown', outside, true); addEventListener('keydown', esc); addEventListener('resize', place);
    },
    /** 換人、桌面或選牌變了就收起來 */
    sync(view, sel) { if (panel && JSON.stringify([view.table, view.turn, [...sel].sort()]) !== sig) close(); },
    close,
  };
}
