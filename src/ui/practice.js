// 單人練習：選遊戲、玩法、難度、對手人數就開局。牌局用同一個 Room 與牌桌，不連任何伺服器。
import './bots.css';
import { h, dialog, closeDialog } from './dom.js';
import { LEVELS } from '../ai/index.js';
import { FINISH } from '../engine/finish.js';
export const LEVEL_HELP = { easy: '會出牌，但常犯新手的錯', normal: '會拆牌、留大牌、看你剩幾張', hard: '會記牌、推測你手上有什麼' };
export const levelText = id => LEVELS.find(l => l.id === id)?.label ?? '';
const KEY = 'rj-practice-set';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; } };
/** 首頁按鈕與牌局中的「換玩法」都呼叫這裡 */
export function openPractice(app) {
  const old = load(), set = { game: 'bigtwo', mode: 'classic', level: 'normal', bots: 3, finish: 'first', ...old }, box = h('form', { class: 'pr', tid: 'practice-form' });
  const engine = () => app.engines.find(e => e.id === set.game) ?? app.engines[0];
  const group = (key, title, list, cls = '') => h('fieldset', { 'data-key': key }, h('legend', {}, title), h('div', { class: `opts ${cls}` }, list.map(o => h('label', { class: String(set[key]) === String(o.id) ? 'on' : '' },
    h('input', { type: 'radio', name: key, tid: `pr-${key}-${o.id}`, value: o.id, checked: String(set[key]) === String(o.id), onchange: () => { set[key] = key === 'bots' ? Number(o.id) : o.id; draw(key, o.id); } }), h('span', {}, o.label), o.help && h('small', {}, o.help)))));
  function draw(key, id) {
    const e = engine(); if (!e.modes.some(m => m.id === set.mode)) set.mode = e.modes[0].id; set.bots = Math.min(e.maxPlayers - 1, Math.max(1, Number(set.bots) || 1));
    box.replaceChildren(...[
      group('game', '玩哪個', app.engines.map(x => ({ id: x.id, label: x.name }))),
      group('mode', '玩法', e.modes),
      group('level', '電腦難度', LEVELS.map(l => ({ ...l, help: LEVEL_HELP[l.id] })), 'three'),
      group('bots', '幾個對手', Array.from({ length: e.maxPlayers - 1 }, (_, i) => ({ id: i + 1, label: String(i + 1) })), 'nums'),
      set.bots > 1 && group('finish', '有人出完後', FINISH),
      h('button', { class: 'primary go', tid: 'practice-start' }, '開始練習'),
    ].filter(Boolean));
    if (key) box.querySelector(`[data-testid="pr-${key}-${id}"]`)?.focus({ preventScroll: true }); // 重畫後焦點留在原本的選項，鍵盤可以接著選
  }
  box.addEventListener('submit', ev => { ev.preventDefault(); try { localStorage.setItem(KEY, JSON.stringify(set)); } catch { /* 無痕模式 */ } closeDialog(); app.practice({ ...set, finish: set.bots > 1 ? set.finish : 'first' }); });
  draw(); const rest = !app.session && app.savedPractice?.();
  dialog('單人練習', rest && h('button', { tid: 'practice-resume', onclick: () => { closeDialog(); app.practice(null); } }, '接著打上次沒打完的那局'), box);
}
