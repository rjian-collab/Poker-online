import './cards.css';
import { h } from './dom.js';
import { rankOf, suitOf } from '../engine/cards.js';
export const SUIT = { C: '♣', D: '♦', H: '♥', S: '♠' };
const NAME = { C: '梅花', D: '方塊', H: '紅心', S: '黑桃' };
export const rankText = r => r === 'T' ? '10' : r;
export const isJoker = id => id[0] === 'X';
export function cardName(id) { return isJoker(id) ? '鬼牌' : NAME[suitOf(id)] + rankText(rankOf(id)); }
// 牌面座標一律是 100 × 140（5:7）；花色圖形以 (0,0) 為中心、約 20 單位見方。
const SHAPE = {
  H: 'M0 10C-3 5-10 1-10-4.5C-10-8-7.5-10-5-10C-2.5-10-.7-8.5 0-6C.7-8.5 2.5-10 5-10C7.5-10 10-8 10-4.5C10 1 3 5 0 10Z',
  D: 'M0-10.5C2-6.5 5-2.5 8 0C5 2.5 2 6.5 0 10.5C-2 6.5-5 2.5-8 0C-5-2.5-2-6.5 0-10.5Z',
  S: 'M0-10.5C2.5-5.5 9.5-2.5 9.5 3C9.5 8 2.7 8 .9 4.3C1 7 2 9 4 10H-4C-2 9-1 7-.9 4.3C-2.7 8-9.5 8-9.5 3C-9.5-2.5-2.5-5.5 0-10.5Z',
  C: 'M-.9 3C-2 8-9.8 7.3-9.8 2C-9.8-2-6-3.7-3.2-2.2C-7-6-4-10.3 0-10.3C4-10.3 7-6 3.2-2.2C6-3.7 9.8-2 9.8 2C9.8 7.3 2 8 .9 3C1 6.5 2 9 4 10H-4C-2 9-1 6.5-.9 3Z',
};
const STAR = 'M0-10L2.9-3.5L10-3.1L4.5 1.5L6.2 8.5L0 4.7L-6.2 8.5L-4.5 1.5L-10-3.1L-2.9-3.5Z';
const T = 24, B = 116, M = 70, col = (...ys) => ys.flatMap(y => [['l', y], ['r', y]]), mid = (...ys) => ys.map(y => ['m', y]);
const L4 = [T, T + 30.7, B - 30.7, B];
const PIPS = {
  2: mid(T, B), 3: mid(T, M, B), 4: col(T, B), 5: [...col(T, B), ...mid(M)], 6: col(T, M, B),
  7: [...col(T, M, B), ...mid(47)], 8: [...col(T, M, B), ...mid(47, 93)],
  9: [...col(...L4), ...mid(M)], T: [...col(...L4), ...mid(T + 15.35, B - 15.35)],
};
const pip = ([x, y], d) => `<g class="p-${x}"><g transform="translate(50 ${y})${y > M ? ' rotate(180)' : ''}"><path class="pp" d="${d}"/></g></g>`;
const corner = (text, d) => {
  const g = `<g class="corner"><rect class="plate" x="-10" y="-3" width="20" height="34"/><text y="14.5"${text === '10' ? ' textLength="15" lengthAdjust="spacingAndGlyphs"' : ''}>${text}</text><path d="${d}" transform="translate(0 24.5) scale(.62)"/></g>`;
  return g + `<g transform="rotate(180 50 70)">${g}</g>`;
};
const ACE_S = `<path d="${SHAPE.S}" transform="translate(50 70) scale(3)"/><g fill="none" stroke="#fff"><path d="${SHAPE.S}" transform="translate(50 69) scale(2.45)" stroke-width=".45"/><path d="M50 52C44 60 36 66 36 74M50 52C56 60 64 66 64 74M50 56V84M43 70C46 70 48 73 50 77C52 73 54 70 57 70" stroke-width="1"/><circle cx="50" cy="66" r="4"/></g><circle cx="50" cy="66" r="1.6" fill="#fff"/><g fill="#fff"><circle cx="36" cy="77" r="1.5"/><circle cx="64" cy="77" r="1.5"/><circle cx="43" cy="68" r="1.3"/><circle cx="57" cy="68" r="1.3"/></g>`;
const jester = ([a, b]) => `<g class="jester" stroke="#1a1a1a" stroke-width="1.2" stroke-linejoin="round" stroke-linecap="round">
<path d="M31 118C32 99 39 91 50 91C61 91 68 99 69 118Z" fill="${a}"/><path d="M50 91C61 91 68 99 69 118H50Z" fill="${b}"/>
<path d="M33 88L41 92L44 100L50 93L56 100L59 92L67 88L61 82H39Z" fill="#f2c230"/>
<ellipse cx="50" cy="70" rx="13" ry="16" fill="#fbe3cd"/>
<path d="M50 58C44 38 30 34 24 50C22 56 24 60 26 62C29 54 33 57 37 65C41 60 46 58 50 58Z" fill="${a}"/><path d="M50 58C56 38 70 34 76 50C78 56 76 60 74 62C71 54 67 57 63 65C59 60 54 58 50 58Z" fill="${b}"/><path d="M41 60C42 42 45 34 50 27C55 34 58 42 59 60C53 57 47 57 41 60Z" fill="#f2c230"/>
<g fill="#f2c230"><circle cx="26" cy="64" r="3.5"/><circle cx="74" cy="64" r="3.5"/><circle cx="50" cy="25" r="3.5"/><circle cx="50" cy="103" r="2"/><circle cx="50" cy="111" r="2"/></g>
<path d="M42 67Q45 64 47 67M53 67Q55 64 58 67M41 75Q50 86 59 75Q50 79 41 75Z" fill="#fff"/><circle cx="50" cy="72" r="2.6" fill="#d8202f"/></g>`;
const svg = inner => {
  const t = document.createElement('template');
  t.innerHTML = `<svg class="face" viewBox="0 0 100 140" aria-hidden="true" focusable="false">${inner}</svg>`;
  return t.content.firstElementChild;
};
// 十二張人像先抓好並保留參照，翻牌時不會閃白。
const courtSrc = id => `${import.meta.env.BASE_URL}cards/${rankOf(id)}${suitOf(id)}.webp`;
export const courtImages = [...'JQK'].flatMap(r => [...'CDHS'].map(s => { const i = new Image(); i.src = courtSrc(r + s); return i; }));
export function face(id) {
  if (isJoker(id)) return [svg(jester(id[1] === '2' ? ['#3b3b3b', '#a9a9a9'] : ['#d8202f', '#1b4b91']) + corner('鬼', STAR))];
  const r = rankOf(id), s = suitOf(id), d = SHAPE[s], idx = corner(rankText(r), d);
  if ('JQK'.includes(r)) {
    const big = `<path d="${d}" transform="translate(26.5 25) scale(1.05)"/>`;
    return [h('img', { class: 'court', src: courtSrc(id), alt: '', draggable: 'false', decoding: 'sync' }),
      svg(`<g class="court-suit">${big}<g transform="rotate(180 50 70)">${big}</g></g>${idx}`)];
  }
  if (r === 'A') return [svg((s === 'S' ? ACE_S : `<path d="${d}" transform="translate(50 70) scale(2)"/>`) + idx)];
  return [svg(PIPS[r].map(p => pip(p, d)).join('') + idx)];
}
export const tone = id => isJoker(id) ? 'joker' : 'DH'.includes(suitOf(id)) ? 'red' : 'black';
export const card = (id, cls = '') => h('span', { class: `card ${tone(id)} ${cls}`, role: 'img', 'aria-label': cardName(id) }, ...face(id));
export const back = () => h('span', { class: 'card back', 'aria-hidden': 'true' });
const LOW = '3456789TJQKA2', ACE = 'A23456789TJQK';
export function sortHand(hand, game, by, rules) {
  const ranks = game === 'bluff' ? ACE : LOW, suits = /hk|港/.test(rules?.suitOrder || '') ? 'DCHS' : 'CDHS';
  const r = id => isJoker(id) ? 99 : ranks.indexOf(rankOf(id)), s = id => isJoker(id) ? 9 : suits.indexOf(suitOf(id));
  return [...hand].sort((a, b) => by === 'suit' ? s(a) - s(b) || r(a) - r(b) : r(a) - r(b) || s(a) - s(b));
}
