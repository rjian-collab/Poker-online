import './cards.css';
import { h } from './dom.js';
import { rankOf, suitOf } from '../engine/cards.js';
import faces from './img/faces.webp';
export const SUIT = { C: '♣', D: '♦', H: '♥', S: '♠' };
const NAME = { C: '梅花', D: '方塊', H: '紅心', S: '黑桃' };
export const rankText = r => r === 'T' ? '10' : r;
export const isJoker = id => id[0] === 'X';
export function cardName(id) { return isJoker(id) ? '鬼牌' : NAME[suitOf(id)] + rankText(rankOf(id)); }
// 牌面是一張 11 × 5 格的點陣圖（透明底，底色由 CSS 給），由 tools/sprites.mjs 產生，順序要一致。
const CELL = Object.fromEntries([...[...'CDHS'].flatMap(s => [...'A23456789TJQK'].map(r => r + s)), 'X1', 'X2'].map((id, i) => [id, i]));
// 先抓好並保留參照，翻牌時不會閃白
export const sheet = new Image(); sheet.src = faces; sheet.decode?.().catch(() => {});
export const tone = id => isJoker(id) ? 'joker' : 'DH'.includes(suitOf(id)) ? 'red' : 'black';
export function card(id, cls = '') {
  const i = CELL[id.slice(0, 2)]; // 兩副牌時第二副是 '7S#2'
  return h('span', { class: `card ${tone(id)} ${cls}`, role: 'img', 'aria-label': cardName(id), style: `background-position:${i % 11 * 10}% ${Math.floor(i / 11) * 25}%` });
}
export const back = () => h('span', { class: 'card back', 'aria-hidden': 'true' });
