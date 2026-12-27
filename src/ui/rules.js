import { h, dialog } from './dom.js';
import { FINISH } from '../engine/finish.js';
const HOW = {
  bigtwo: '輪流出比上一手更大的牌，最先出完手牌的人贏。3 最小、2 最大。可以出一張、配或五張組合；沒有牌能壓，就按「不出」。其他人都不出時，由最後出牌的人重新出牌，什麼牌型都可以。鐵支和同花順很大，但壓不了 2；一條龍什麼都能壓，只有更大的一條龍能壓它。',
  bluff: '把牌蓋著打出去，再喊出點數。喊的可以是真的，也可以是假的。別人懷疑就按「抓！」翻牌：說謊的人收牌，抓錯的人收牌。手上湊齊四張同點數要丟掉。最先出完手牌的人贏。',
};
const COMBOS = [
  ['一張', '任何一張牌'], ['配', '兩張同點數'], ['順', '五張連號，花色不限'], ['胡', '三張同點數，再加一個配'], ['鐵支', '四張同點數，再加一張'], ['同花順', '五張連號又同花色'], ['一條龍', '13 張，3 到 2 每個點數各一張'], ['清龍', '13 張都同花色的一條龍，比一般的一條龍大'],
  ['兩對', '兩個配再加一張，看玩法'], ['小順', '三張連號又同花色，看玩法'],
];
const AI = () => h('p', {}, h('small', {}, '同花順背景由 AI 生成。'));
const list = a => h('ul', { class: 'fixed' }, a.map(t => h('li', {}, t)));
const pairs = a => h('dl', { class: 'summary' }, a.map(([t, d]) => h('div', {}, h('dt', {}, t), h('dd', {}, d))));
const combos = e => e.id === 'bigtwo' && [h('h3', {}, '牌型'), pairs(COMBOS)];
export const finishText = id => FINISH.find(f => f.id === id)?.label ?? FINISH[0].label;
export function showCurrent(e, rules, lobby) {
  const f = FINISH.find(x => x.id === (rules?.finish ?? 'first'));
  const m = e.modes.find(x => x.id === lobby?.modeId);
  dialog(`本局：${m?.label ?? e.name}`, m && h('p', {}, `${m.help}。`), h('p', { tid: 'rule-finish' }, `有人出完後：${f.label}，${f.help}。`), h('p', {}, HOW[e.id]), combos(e), h('h3', {}, '固定規則'), list(e.fixedRules),
    rules?.jokers === 'wild' && [h('h3', {}, '鬼牌'), list(e.jokerRules)], e.id === 'bigtwo' && AI());
}
export function showGuide(engines) {
  dialog('規則說明', h('p', {}, '先投票選遊戲，再選玩法，3 人以上再選有人出完後要不要繼續。每輪 10 秒，沒選算廢票；票數一樣就隨機抽一個。'), h('h3', {}, '有人出完後呢？'), pairs(FINISH.map(f => [f.label, f.help])), engines.map(e => h('section', { class: 'guide' },
    h('h3', {}, `${e.name}（${e.minPlayers} 到 ${e.maxPlayers} 人）`), h('p', {}, HOW[e.id]), combos(e),
    h('h3', {}, '可以投票的玩法'), pairs(e.modes.map(m => [m.label, m.help])),
    h('details', {}, h('summary', {}, '固定規則'), list(e.fixedRules)),
    h('details', {}, h('summary', {}, '有鬼牌時'), list(e.jokerRules)))), AI());
}
