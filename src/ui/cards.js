import { h } from './dom.js';
import { rankOf, suitOf } from '../engine/cards.js';
export const SUIT = { C: '♣', D: '♦', H: '♥', S: '♠' };
const NAME = { C: '梅花', D: '方塊', H: '紅心', S: '黑桃' };
export const rankText = r => r === 'T' ? '10' : r;
export const isJoker = id => id[0] === 'X';
export function cardName(id) { return isJoker(id) ? '鬼牌' : NAME[suitOf(id)] + rankText(rankOf(id)); }
export function face(id) {
  if (isJoker(id)) return [h('b', { class: 'idx' }, '鬼'), h('span', { class: 'pip' }, '★')];
  const s = SUIT[suitOf(id)];
  return [h('b', { class: 'idx' }, rankText(rankOf(id)), h('i', {}, s)), h('span', { class: 'pip' }, s)];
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
