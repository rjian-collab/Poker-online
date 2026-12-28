import { h, toast, dialog } from './dom.js';
import { card, back, cardName, rankText, SUIT } from './cards.js';
import { rankOf, suitOf } from '../engine/cards.js';
import { getScene, slot } from './scene.js';
import { invite } from './lobby.js';
import { openPractice } from './practice.js';
import { avatar } from './avatars.js';
import { tinyFace } from './photo.js';
import { callout, comboTier } from './callout.js';
import { forge, forgeTime } from './forge.js';
import { flush, flushTime, LOOK } from './flush.js';
import { dragon } from './dragon.js';
import { CLEAN, pickDragon, dragonTime } from './dragon-look.js';
import { showCurrent } from './rules.js';
import { createTaunt } from './taunt.js';
import { cardOf, playIntro, profiles, winnerCard } from '../career.js';
import { createJoker } from './joker.js';
import { jokerText, legalReason, reading, suggest } from '../engine/bigtwo.js';
import { createHand, arrange, KINDS, kindText } from './hand.js';
import { go, halt, flip, riffle, reduced, lite, onHide, Scene, BOTH } from './motion.js';

let S = null; // 目前這張牌桌：持久節點與動畫狀態
const HOLD = 1300; // 質疑翻牌後停留多久再收牌
const rnd = (id, k = 1) => { let n = 7 * k; for (const c of String(id)) n = (n * 31 + c.charCodeAt(0)) % 9973; return n / 9973 * 2 - 1; };
const store = {
  key: app => `rj-hand:${app.lobby.code}:${app.lobby.roundNo ?? 0}`,
  read(app) { try { return JSON.parse(sessionStorage.getItem(this.key(app))); } catch { return null; } },
  write(app, v) {
    try {
      const k = this.key(app); sessionStorage.setItem(k, JSON.stringify(v));
      for (const x of Object.keys(sessionStorage)) if (x.startsWith('rj-hand:') && x !== k) sessionStorage.removeItem(x);
    } catch { /* 無痕模式可能不給存 */ }
  },
};
const fresh = v => v.phase === 'playing' && (v.game === 'bluff' ? !v.lastPlay && !v.window && !v.reveal && !v.pile && v.discard === Object.values(v.gone ?? {}).reduce((a, b) => a + b, 0) : !v.table && !v.passed.some(Boolean) && v.notices?.length > 0);
const save = () => S.hand && store.write(S.app, { order: S.hand.order, kind: S.kind, open: S.hand.open });

const ICON = { taunt: 'M4 5h16v11H10l-5 4v-4H4zM8 10h.1M12 10h.1M16 10h.1', sort: 'M4 6h7M4 12h5M4 18h3M17 5v13M13.5 14.500L17 18l3.5-3.5', shut: 'M5 9l7 7 7-7', open: 'M5 15l7-7 7 7', log: 'M8 6h12M8 12h12M8 18h12M4 6h.1M4 12h.1M4 18h.1', rule: 'M12 6C9 4 6 4 3 5v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1ZM12 6v14' };
const tool = (icon, text, props) => { const b = h('button', { class: 'tool', ...props }, text ? h('span', {}, text) : null); b.insertAdjacentHTML('afterbegin', `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON[icon]}"/></svg>`); return b; };

function build(app) {
  const sc = getScene(app), el = { arena: sc.arena, layer: sc.layer };
  el.info = h('div', { class: 'felt-info' }, el.head = h('div', { class: 'head' }), el.spot = h('div', { class: 'spot' }), el.sub = h('div', { class: 'sub' }), el.foot = h('div', { class: 'foot' }));
  el.tools = h('div', { class: 'tools' }); el.box = h('div', { class: 'hand', role: 'group' }); el.controls = h('div', { class: 'play-dock' }); el.live = h('p', { class: 'sr', role: 'status' }); el.over = h('div', { class: 'over-slot' });
  sc.center.append(el.info); sc.dock.before(el.tools, el.box); sc.dock.append(el.controls); sc.root.append(el.live, el.over);
  S = { app, sc, root: sc.root, el, view: null, round: undefined, kind: 'rank', cur: null, aside: null, pile: [], gone: new Map(), scene: null, bubbles: new Set(), n: 0 };
  S.hand = createHand(el.box, el.live, { makeCard: id => card(id), makeBack: back, cardName, onSelect: () => { paintTools(); paintControls(); save(); }, onSave: save });
  S.taunt = createTaunt({ host: sc.root, anchor: () => el.tools, seat: pid => sc.seat(pid)?.li, me: () => S?.app.lobby?.me, send: m => S?.app.send(m), onToggle: () => S?.view && paintTools() });
  S.joker = createJoker({ host: sc.root, anchor: () => el.tools, play: (cards, as) => act({ type: 'play', cards, as }) });
  S.skip = e => !e.target?.closest?.('.tn-panel') && S?.scene?.skippable && S.scene.finish();
  sc.root.addEventListener('pointerdown', S.skip, true); addEventListener('keydown', S.skip, true);
  S.ro = new ResizeObserver(() => { if (S?.view) { size(); S.hand.resize(); regroup(0); } }); S.ro.observe(sc.root); S.ro.observe(el.spot);
  S.off = onHide(calmDown); sc.onTable(unmountTable);
}
/** 頁面進背景：所有演出直接到位，暫存的牌與泡泡收掉。 */
function calmDown() {
  if (!S) return;
  S.taunt.clear(); S.scene?.finish(); stopQuads(); clearTimeout(S.medalTimer); S.call?.(); S.call = null; flushGone(); S.hand.freeze();
  S.bubbles.forEach(clearTimeout); S.bubbles.clear(); for (const e of S.el.layer.querySelectorAll('.bubble')) { halt(e); e.remove(); }
}
function flushGone() { const all = [...S.gone]; S.gone.clear(); for (const [id, fn] of all) { clearTimeout(id); fn(); } }
export const showTaunt = m => S?.taunt.show(m);
/** 離開牌局時收掉手牌、桌上的牌與所有計時器；場景與座位留著。重複呼叫沒有關係。 */
export function unmountTable() {
  if (!S) return;
  const s = S; s.scene?.finish(); s.call?.(); clearLayer(); S = null; s.taunt.destroy(); s.joker.close();
  clearTimeout(s.overTimer); clearTimeout(s.medalTimer); s.quadTimers?.forEach(clearTimeout); clearTimeout(s.sweptTimer); s.bubbles.forEach(clearTimeout); s.off(); for (const id of s.gone.keys()) clearTimeout(id); s.ro.disconnect();
  s.root.removeEventListener('pointerdown', s.skip, true); removeEventListener('keydown', s.skip, true); s.root.classList.remove('my-turn');
  s.hand.destroy(); for (const k of ['info', 'tools', 'box', 'controls', 'live', 'over']) s.el[k].remove();
}
function size() {
  const { arena, spot, layer } = S.el, H = spot.clientHeight;
  S.tw = arena.clientWidth >= 700 ? (H < 82 ? Math.max(40, Math.floor(H / 1.4)) : H < 130 ? 58 : H < 230 ? 74 : 92) : H < 100 ? 48 : H < 150 ? 56 : 64; layer.style.setProperty('--w', `${S.tw}px`);
  spot.style.setProperty('--rw', `${Math.max(36, Math.min(76, innerWidth * .19, (H - 40) / 1.4))}px`); // 待領的補牌連同底下的字不超出中央
}
const center = el => { const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2, w: b.width, h: b.height }; };
const pick = ({ x, y }) => ({ x, y });
const player = i => S.app.lobby.members.find(m => m.pid === S.app.lobby.seats[i]);
const seat = i => S.sc.seat(S.app.lobby.seats[i]);
const seatAt = i => i === S.view.me || !seat(i) ? { ...pick(center(S.el.box)), s: .8 } : { ...pick(center(seat(i).backs)), s: .42, r: 0 };
function counts(list) { list.forEach((c, i) => { const s = seat(i); if (s) { s.num.textContent = c; s.backs.dataset.n = Math.min(3, c); } }); }
// ---- 桌面中央的牌 ----
/** fl 可以是手牌帶過來的牌面；down 表示蓋著。 */
function piece(id, { fl, down } = {}) {
  const el = h('span', { class: 'pc' });
  if (fl) fl.querySelector('.card')?.classList.remove('on'); else { fl = h('span', { class: 'fl' }, id && card(id)); if (down) fl.append(back()); }
  el.append(fl); S.el.layer.append(el); return el;
}
function slots(n, where, key = '') {
  const c = center(S.el.spot), w = S.tw, H = w * 1.4, up = Math.min(H * .55, Math.max(0, c.h - H * .9)), step = Math.min(w * .62, n > 1 ? (c.w - w - 6) / (n - 1) : 0);
  const base = { x: c.x, y: c.y + up * .28 }, small = where === 'aside';
  return Array.from({ length: n }, (_, i) => {
    const d = i - (n - 1) / 2, t = rnd(key, 3) * 4;
    if (where === 'pile') return { x: base.x + rnd(key + i, 5) * w * .3, y: base.y - w * .1 + rnd(key + i, 9) * w * .16, r: rnd(key + i, 13) * 38 };
    if (where === 'last') return { x: base.x + d * Math.min(w * .42, step), y: base.y + w * .16 + Math.abs(d) * 2, r: d * 5 + rnd(key, 3) * 5 };
    if (small) return { x: base.x - w * .5 + d * step * .7, y: base.y - H * .5 - up * .2, r: -5 + d, s: .72 };
    return { x: base.x + d * step, y: base.y + d * t * .5 + rnd(key + i, 2) * 2, r: t + rnd(key + i) * 3 };
  });
}
function regroup(dur = 260, only) {
  for (const [g, w] of [[S.aside, 'aside'], [S.cur, 'cur'], [S.show, 'cur']]) if (g && (!only || only === g)) slots(g.els.length, w, g.key).forEach((p, i) => go(g.els[i], p, { dur }));
  for (const g of S.pile) { const p = slots(g.els.length, g === S.pile.at(-1) && g.last ? 'last' : 'pile', g.key); g.els.forEach((el, i) => go(el, p[i], { dur })); }
}
function later(ms, fn) { const id = setTimeout(() => { S?.gone.delete(id); fn(); }, reduced() ? 0 : ms); S.gone.set(id, fn); }
/** 收走一疊：先攏在一起，再滑到 to；to 省略時滑出桌邊。 */
function sweep(els, to, { delay = 0 } = {}) {
  if (!els.length) return;
  const c = center(S.el.spot), out = to || { x: innerWidth + 90, y: c.y - 60, r: 40, s: .8 };
  els.forEach((el, i) => { const a = go(el, out, { dur: 480, delay: delay + Math.min(i, 12) * 14, ease: BOTH, via: { x: c.x + rnd(i) * 4, y: c.y - i * .4, r: rnd(i, 3) * 6 } }); if (!a) el.remove(); });
  later(delay + 660, () => els.forEach(x => x.remove()));
}
const clearLayer = () => { if (S.film) S.call?.(); S.quadTimers?.forEach(clearTimeout); S.cur = S.aside = S.show = null; S.pile = []; for (const e of S.el.layer.querySelectorAll('.pc,.bubble,.banner')) { halt(e); e.remove(); } };
function bubble(i, text) {
  const c = i === S.view.me || !seat(i) ? { x: innerWidth / 2, y: S.el.tools.getBoundingClientRect().top - 6 } : center(seat(i).li), el = h('span', { class: 'bubble' }, text);
  S.el.layer.append(el);
  const x = Math.max(50, Math.min(innerWidth - 50, c.x)), y = i === S.view.me ? c.y : c.y - 8;
  go(el, { x, y }, { from: { x, y: y + 10, s: .5 }, dur: 220 });
  const id = setTimeout(() => { S?.bubbles.delete(id); el.remove(); }, 1300); S.bubbles.add(id);
}
/** 出牌：自己的從手牌位置、別人的從座位飛到中央。down 蓋著飛，否則途中翻面。 */
function throwCards(i, ids, gone, { down, where, key, still }) {
  const n = ids.length, to = slots(n, where, key), mine = i === S.view.me, k = S.hand.cw / S.tw;
  return ids.map((id, j) => {
    const g = gone?.[id], el = piece(id, { fl: g?.fl, down: !g && !still && !mine || down && !g }), from = g ? { ...g.pose, s: k } : { ...seatAt(i), r: rnd(j, 7) * 20 };
    go(el, to[j], still ? { dur: 0 } : { from, dur: 400, delay: j * 38 });
    if (down && g) flip(el, back, { up: false, delay: 40, dur: 180 }); else if (!down && !g && !still) flip(el, back, { delay: 110 + j * 38, dur: 200 });
    return el;
  });
}
function bigtwo(v, p, gone) {
  const key = t => t ? t.player + t.cards.join() : '', a = key(p?.table), b = key(v.table);
  if (v.table) clearSwept(); else if (S.sweptTimer) return;
  if (S.cur?.key === b || (!S.cur && !b)) return;
  if (!v.table) { sweep([...S.aside?.els ?? [], ...S.cur.els]); S.aside = S.cur = null; return; }
  if (S.aside) { const old = S.aside.els; old.forEach(e => go(e, { ...slots(1, 'aside', 'x')[0], s: .5 }, { dur: 260 })); later(260, () => old.forEach(e => e.remove())); }
  S.aside = S.cur; S.aside?.els.forEach(e => e.classList.add('dim')); regroup(300, S.aside);
  // 順照連號順序擺，A2345 不會排成 345A2
  const t = v.table, seq = c => { const r = 'A23456789TJQK'.indexOf(rankOf(t.as?.[c] ?? c)); return !r && t.combo?.key?.endsWith('–A') ? 13 : r; };
  const ids = /straight/.test(t.combo?.type) ? [...t.cards].sort((x, y) => seq(x) - seq(y)) : t.cards;
  S.cur = { key: b, els: throwCards(v.table.player, ids, gone, { where: 'cur', key: b, still: !p || a === b }) };
  const c = v.table.combo; if (!p || !c) return;
  const text = `${c.key ?? ''} ${c.label}`.trim();
  if (c.type === 'quads' && !reduced() && !lite()) return quadsFx(t, c.key, text);
  if (FILM[c.type]?.can(t) && !reduced() && !lite() && !navigator.connection?.saveData) return filmFx(t, c.type, text, ids);
  shout(v.table.player, comboTier(c.type), '使用了', text, S.cur.els, ids);
}
/** 鐵支有自己的動畫，取代一般字幕。鬼牌照它代替的牌算點數。 */
function quadsFx(t, rank, text) {
  clearSwept(); S.call?.();
  const i = t.player, odd = id => +(rankText(rankOf(t.as?.[id] ?? id)) !== rank), delay = 300; // 讓牌先飛到桌上
  S.callEnd = performance.now() + delay + forgeTime;
  S.call = forge(S.el.layer, { who: S.app.seatName(i), face: tinyFace(player(i)), text, ids: [...t.cards].sort((a, b) => odd(a) - odd(b)), delay });
}
/** 同花順的花色看實際打出的牌；鬼牌照它代替的那張算。 */
const flushSuit = t => suitOf(t.cards.map(id => t.as?.[id] ?? id).find(id => id[0] !== 'X') ?? 'X');
/** 用影片演的牌型：time 是播起來之後的長度，play 開始演並回傳收掉用的函式。 */
const FILM = {
  straightflush: { time: flushTime, can: t => LOOK[flushSuit(t)], play: (o, t, els) => flush(S.el.layer, { ...o, suit: flushSuit(t), table: () => els.map(e => e.querySelector('.card')?.closest('.pc')).filter(e => e?.isConnected) }) },
  dragon: { time: dragonTime, can: () => true, play: (o, t) => dragon(S.el.layer, { ...o, kind: t.combo.clean ? CLEAN : pickDragon(t.cards) }) },
};
/** 同花順、一條龍：播影片。S.film 是正在播的影片長度，沒在播是 0。影片沒播成就退回一般字幕。 */
function filmFx(t, type, text, ids) {
  clearSwept(); S.call?.();
  const i = t.player, s = S, delay = 300, els = S.cur.els, { time, play } = FILM[type];
  S.callEnd = performance.now() + delay + 4000 + time; // 先抓最長（含下載），播起來再改成實際時間
  S.film = time;
  S.call = play({
    ids, who: S.app.seatName(i), face: tinyFace(player(i)), text, delay,
    onStart: () => { if (S === s) S.callEnd = performance.now() + time; },
    onEnd: ok => {
      if (S !== s) return;
      S.film = 0; S.callEnd = performance.now();
      if (!ok && els.every(e => e.isConnected)) shout(i, comboTier(type), '使用了', text, els, ids, true);
      // 提早播完（跳過、沒播成）：收桌、名次、結算不用再等原本估的時間
      const wait = Math.max(0, S.callEnd - performance.now());
      S.sweptNow?.(Math.max(ok ? 500 : 1200, wait));
      if (S.medalRun) { clearTimeout(S.medalTimer); S.medalTimer = setTimeout(S.medalRun, wait); }
      S.overRun?.(wait);
    },
  }, t, els);
}
/** 出牌字幕：下一手出來時，前一個立刻讓位。 */
function shout(i, tier, verb, text, els, ids, keep) {
  if (!keep) clearSwept(); S.call?.(); const c = center(S.el.spot), low = S.view.game === 'bluff';
  const box = { x: innerWidth / 2, y: tier > 3 ? Math.max(S.el.arena.getBoundingClientRect().top + 44, c.y - S.tw * .7 - (innerWidth < 700 ? 54 : 80)) : Math.max(S.el.spot.getBoundingClientRect().top + 14, c.y - (low ? 0 : S.tw * 1.2)), cards: { x: c.x, y: c.y } };
  S.callEnd = performance.now() + 260 + callout.time[tier]; const show = delay => callout(S.el.layer, S.el.arena, { tier, who: S.app.seatName(i), face: tinyFace(player(i)), verb, text, box, els, ids, delay });
  if (reduced()) { S.call = show(0); return; }
  const id = setTimeout(() => { S.call = show(160); }, 100); S.call = () => clearTimeout(id); // 牌先飛，字幕晚一拍才建立，不擠在同一段工作裡
}
/** 名次字幕：等這一手的字幕演完再出。第 1 名是金色大字，其他名次用小版。 */
function medals(v, p) {
  const now = (v.order ?? []).slice(p.order?.length ?? 0).filter(i => v.order.indexOf(i) < v.counts.length - 1); // 末名不用慶祝
  if (!now.length) return;
  const wait = reduced() ? 0 : Math.max(v.reveal ? HOLD : 0, (S.callEnd || 0) - performance.now()), i = now[0], rank = v.order.indexOf(i) + 1, tier = rank === 1 ? 5 : 2;
  S.callEnd = performance.now() + wait + callout.time[tier]; clearTimeout(S.medalTimer);
  S.medalTimer = setTimeout(S.medalRun = () => {
    if (!S) return; S.medalRun = null; S.call?.(); const c = center(S.el.spot);
    S.call = callout(S.el.layer, S.el.arena, { tier, medal: true, who: S.app.seatName(i), face: tinyFace(player(i)), verb: i === S.view.me ? '是' : '', text: `第 ${rank} 名`, box: { x: innerWidth / 2, y: Math.max(S.el.arena.getBoundingClientRect().top + 50, c.y - 30), cards: { x: c.x, y: c.y } } });
  }, wait);
}
/** 湊齊四張：從手牌或座位飛出、翻開並排亮一下，再飛到桌邊的棄牌區。全部演完不超過 2 秒。 */
function quads(list, wait) {
  if (!list.length || !S) return; stopQuads();
  const step = Math.min(950, 1100 / Math.max(1, list.length - 1)), calm = reduced() || lite(); S.callEnd = performance.now() + wait + step * (list.length - 1) + 900;
  list.forEach((q, k) => S.quadTimers.push(setTimeout(() => {
    if (!S) return; S.call?.(); const c = center(S.el.spot), w = S.tw, y = c.y - (k % 2 ? 0 : w * .3);
    S.call = callout(S.el.layer, S.el.arena, { tier: 2, who: S.app.seatName(q.player), face: tinyFace(player(q.player)), verb: '湊齊四張', text: `${rankText(q.rank)}，丟掉`, box: { x: innerWidth / 2, y: Math.max(S.el.spot.getBoundingClientRect().top + 14, y - w * 1.15), cards: { x: c.x, y } } });
    if (calm) return;
    const els = q.cards.map((id, i) => { const el = piece(id, { down: true }); el.classList.add('quad'); go(el, { x: c.x + (i - 1.5) * w * .72, y, r: (i - 1.5) * 3 }, { from: seatAt(q.player), dur: 260, delay: i * 25 }); flip(el, back, { delay: 90 + i * 25, dur: 160 }); return el; });
    S.quadTimers.push(setTimeout(() => { const to = { x: innerWidth + 60, y: c.y, r: 30, s: .4 }; els.forEach((el, i) => go(el, to, { dur: 260, delay: i * 20 })); S.quadTimers.push(setTimeout(() => els.forEach(e => e.remove()), 380)); }, 560));
  }, wait + k * step)));
}
function stopQuads() { S.quadTimers?.forEach(clearTimeout); S.quadTimers = []; for (const e of S.el.layer.querySelectorAll('.quad')) { halt(e); e.remove(); } }
function clearSwept() { clearTimeout(S.sweptTimer); S.sweptTimer = null; S.sweptNow = null; }
/** 出完後沒人能壓：引擎已經清桌，畫面先演完這一手再收走。 */
function bigtwoAll(v, p, gone) {
  if (!v.swept || v.table || !p) return bigtwo(v, p, gone);
  bigtwo({ ...v, table: v.swept }, p, gone);
  const hold = S.film ? 4300 + S.film : v.swept.combo?.type === 'quads' && !lite() ? 2400 : 1200; // 鐵支、同花順、一條龍動畫演完才收桌
  const sweepIn = ms => { S.sweptTimer = setTimeout(() => { S.sweptTimer = null; S.sweptNow = null; if (S && !S.view.table) bigtwo(S.view, S.view); }, reduced() ? 0 : ms); };
  sweepIn(hold);
  S.sweptNow = S.film ? ms => { if (!S.sweptTimer) return; clearTimeout(S.sweptTimer); S.sweptNow = null; sweepIn(ms); } : null;
}
function bluff(v, p, gone) {
  const size = () => S.pile.reduce((n, g) => n + g.els.length, 0), news = v.reveal && JSON.stringify(v.reveal) !== JSON.stringify(p?.reveal) && p;
  const lp = v.lastPlay || (news && !p.lastPlay ? { player: v.reveal.player, count: v.reveal.cards.length } : null);
  if (p && lp && (v.pile > p.pile || (news && !p.lastPlay))) {
    const mine = Object.keys(gone || {}), key = `p${S.n++}`, ids = mine.length === lp.count ? mine : Array(lp.count).fill(null);
    S.pile.push({ key, last: true, els: throwCards(lp.player, ids, gone, { down: true, where: 'last', key }) }); regroup(260);
    if (v.lastPlay) shout(lp.player, lp.count > 3 ? 3 : lp.count > 2 ? 2 : 1, '喊了', `${lp.count} 張 ${rankText(v.lastPlay.claim)}`);
  }
  if (news) return reveal(v, p);
  if (!p || size() !== v.pile) {
    if (v.pile < size()) { sweep(S.pile.flatMap(g => g.els)); S.pile = []; }
    for (let k = size(); k < v.pile; k++) { const key = `p${S.n++}`, el = piece(null, { down: true }); go(el, slots(1, 'pile', key)[0], { dur: 0 }); S.pile.push({ key, els: [el] }); }
  }
}
function reveal(v, p) {
  const r = v.reveal, g = S.pile.pop(), rest = S.pile.flatMap(x => x.els), n = r.cards.length, light = v.pile > 0;
  g?.els.forEach(e => e.remove());
  const spread = slots(n, 'cur', 'rv'), up = r.cards.map((id, i) => { const el = piece(id, { down: true }); go(el, spread[i], { from: slots(n, 'last', g?.key ?? '')[i], dur: 260 }); flip(el, back, { delay: 160 + i * 70, dur: 260 }); return el; });
  S.show = { key: 'rv', els: up };
  const all = light ? up : [...rest, ...up]; if (!light) S.pile = [];
  if (S.pile.length) S.pile.at(-1).last = false;
  const sc = S.scene = new Scene(() => {
    if (!S) return; if (S.scene === sc) S.scene = null; S.show = null;
    if (r.loser === null || r.loser === undefined) return sweep(all);
    if (r.loser === v.me) { all.forEach(e => e.remove()); if (sc.cut) S.hand.settle(); } else sweep(all, seatAt(r.loser));
    counts(S.view.counts);
  });
  if (r.loser != null && r.loser !== v.me && seat(r.loser)) seat(r.loser).num.textContent = p.counts[r.loser];
  sc.at(HOLD, () => sc.finish());
}
// ---- 洗牌與發牌 ----
/** 投票後的第一局先播登場，再洗牌發牌。有人先動了、點一下或轉到背景就直接跳過。 */
function startRound(v) {
  const go = () => { if (!reduced()) { S.el.arena.getBoundingClientRect(); dealRound(S.view); } if (!S.dealing) { S.el.spot.classList.remove('veil'); const f = S.afterDeal; S.afterDeal = null; f?.(); } };
  if (S.app.before !== 'voting' && !(S.app.lobby.practice && S.app.before !== 'over')) return go();
  S.dealing = true; S.el.box.classList.add('wait'); S.el.spot.classList.add('veil'); counts(Array(v.counts.length).fill(0)); let on = false;
  const sc = S.scene = new Scene(() => {
    document.querySelector('.intro')?.dispatchEvent(new Event('pointerdown')); S.dealing = false; if (S.scene === sc) S.scene = null; S.el.box.classList.remove('wait'); if (on) return;
    S.hand.settle(); counts(S.view.counts); paintFoot(); const f = S.afterDeal; S.afterDeal = null; f?.();
  });
  playIntro(S.app, profiles(S.app.lobby)).catch(() => {}).then(() => { if (!S || sc.done) return; on = true; sc.finish(); go(); });
}
function dealRound(v) {
  const n = v.counts.length, w = S.tw, c = center(S.el.spot), at = { x: c.x, y: c.y }, again = (v.notices || []).filter(x => x.type === 'redeal');
  const dealer = v.dealer ?? (v.turn + n - 1) % n;
  if (lite()) { S.el.box.animate([{ transform: 'translateY(36px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 220, easing: 'ease-out' }); return; } // 省電：整手一起滑進來
  S.dealing = true; S.el.box.classList.add('wait'); S.el.spot.classList.add('veil'); counts(Array(n).fill(0));
  const flat = () => { const e = piece(null, { down: true }); e.classList.add('flat'); return e; }, temp = [], sc = S.scene = new Scene(() => {
    S.dealing = false; if (S.scene === sc) S.scene = null;
    temp.forEach(e => e.remove()); S.el.box.classList.remove('wait', 'flat'); S.el.spot.classList.remove('veil'); S.hand.settle(); counts(S.view.counts); paintFoot(); const f = S.afterDeal; S.afterDeal = null; f?.();
  }); sc.skippable = true;
  const shuffle = () => { const els = Array.from({ length: 18 }, flat); temp.push(...els); riffle(els, at, w); sc.at(1190, () => els.forEach(e => e.remove())); };
  let t = 60; sc.at(t, shuffle); t += 1210;
  for (const x of again.slice(0, 1)) {
    sc.at(t, () => { const b = h('span', { class: 'banner' }, x.text.includes('四張 2') ? '四張 2，重洗' : '補牌的牌被蓋住，重洗'); b.style.top = `${c.y - w * 1.15}px`; S.el.layer.append(b); temp.push(b); shuffle(); }); t += 1210;
  }
  sc.at(t, () => {
    const base = v.counts, total = base.reduce((a, b) => a + b, 0), gap = Math.min(52, 1850 / total), turn = [], got = Array(n).fill(0);
    for (let i = (dealer + 1) % n; turn.length < total; i = (i + 1) % n) if (got[i] < base[i]) { got[i]++; turn.push(i); }
    const mine = turn.flatMap((p, k) => p === v.me ? [k * gap] : []), end = total * gap + 260, fall = turn.map((p, k) => [p, k * gap + 260]);
    temp.forEach(e => e.classList.contains('banner') && e.remove()); S.el.box.classList.remove('wait'); S.el.box.classList.add('flat');
    S.hand.deal({ ...at, s: w / S.hand.cw }, (_, i) => mine[i] ?? 0);
    const spots = v.counts.map((_, i) => seatAt(i)), to = i => spots[i]; // 座位只量一次
    const send = (p, d, late = 0) => { const el = flat(); temp.push(el); const a = go(el, { ...to(p), r: rnd(d) * 30 }, { from: { ...at, r: 0 }, delay: late, dur: 300 }); a?.addEventListener('finish', () => el.remove()); };
    // 別人的牌快飛出去時才建立，每批 4 張，主執行緒不會一次卡住；牌堆用一張牌代表
    const pile = flat(); temp.push(pile); go(pile, { ...at, r: 0 }, { dur: 0 }); pile.style.zIndex = 60; sc.at(total * gap, () => pile.remove());
    for (let k = 0; k < turn.length; k += 4) sc.at(k * gap, () => { for (let j = k; j < Math.min(k + 4, turn.length); j++) if (turn[j] !== v.me) send(turn[j], j, (j - k) * gap); });
    const t0 = performance.now(); sc.every(70, () => { const now = performance.now() - t0, c = Array(n).fill(0); for (const [p, d] of fall) if (d <= now) c[p]++; counts(c); });
    sc.at(end + 260, () => sc.finish());
  });
}
// ---- 文字與按鈕 ----
const short = id => id[0] === 'X' ? '鬼牌' : SUIT[suitOf(id)] + rankText(rankOf(id));
const act = action => S.app.send({ t: 'act', action });
function words(v, name) {
  const { head, sub } = S.el, say = [], under = [], mine = v.turn === v.me && !v.quit, whose = v.turn === v.me ? '代打' : v.turn == null ? '' : name(v.turn);
  if (v.game === 'bigtwo') {
    const wait = v.refill?.[0];
    if (wait) say.push(h('p', { class: 'lead' }, !owed(v).length ? `等${name(wait.player)}領牌` : v.starter === v.me ? '領完補牌，你先出' : '請領補牌'));
    else if (v.table) { under.push(h('p', {}, `${name(v.table.player)}：${`${v.table.combo?.key ?? ''} ${v.table.combo?.label || ''}`.trim()}`)); if (v.table.as) under.push(h('p', { tid: 'joker-as' }, h('small', {}, jokerText(v.table.as)))); }
    else if (v.phase === 'playing') say.push(h('p', { class: 'lead' }, !mine ? `等${whose}先出` : v.mustInclude ? `你先出，要包含${cardName(v.mustInclude)}` : '你先出，什麼牌型都可以'));
  } else {
    const p = v.lastPlay, r = v.reveal;
    if (r) { say.push(h('p', { class: 'lead' }, h('span', { class: r.honest ? '' : 'lie' }, r.honest ? `${name(r.player)}說的是真的` : `${name(r.player)}在吹牛！`))); under.push(h('p', {}, h('small', {}, `喊 ${r.cards.length} 張 ${rankText(r.claim)}，翻開 ${r.cards.map(short).join(' ')}`)), r.loser != null && h('p', {}, `${name(r.loser)}收牌`)); }
    else if (p) say.push(h('p', {}, `${name(p.player)}說`), h('p', { class: 'claim' }, `${p.count} 張 ${rankText(p.claim)}`));
    else if (v.phase === 'playing') say.push(h('p', { class: 'lead' }, mine ? '你先出，選牌再喊點數' : `等${whose}先出`));
    if (v.window) under.push(h('div', { class: 'timer' }, h('i', {}), h('span', {})));
    if (v.pile) under.push(h('p', {}, h('small', {}, `桌上 ${v.pile} 張`)));
  }
  paintRefill(v);
  slot(head, say.filter(Boolean).map(e => e.outerHTML).join(), () => say); slot(sub, under.filter(Boolean).map(e => e.outerHTML).join(), () => under);
}
// ---- 補牌 ----
const owed = v => (v.quit ? [] : (v.refill ?? []).filter(x => x.player === v.me));
const forName = c => (c === '3C' ? '梅花 3' : '方塊 3');
/** 待領的補牌蓋在桌中央。有鬼牌的 4 人局兩張各自標明給誰。 */
function paintRefill(v) {
  const list = v.refill ?? [], two = v.rules?.jokers === 'wild', mine = owed(v).length > 0;
  slot(S.el.spot, list.length ? `${list.map(x => x.for).join()}${mine}` : '', () => list.length ? [h('div', { class: 'refill', tid: 'refill' }, list.map(x => h('figure', {}, back(),
    h('figcaption', {}, two ? `給${forName(x.for)}` : mine ? '補牌 1 張，給梅花 3 持有者' : '補牌 1 張，蓋著'))))] : []);
}
/** 剛領到的牌標「新」。 */
function markNew(v) {
  for (const [id, el] of S.hand.nodes) {
    const on = !!v.fresh?.includes(id), tag = el.querySelector('.new-tag');
    el.classList.toggle('new', on);
    if (on && !tag) el.append(h('span', { class: 'new-tag' }, '新')); else if (!on) tag?.remove();
  }
}
function paintFoot() {
  const { app } = S, v = S.view, name = i => app.seatName(i), text = x => x.text.replace(/\{p(\d+)\}/g, (_, i) => name(+i)), notes = v.game === 'bigtwo' && v.phase === 'playing' && !v.table && !v.refill?.length ? v.notices || [] : [], told = notes.map(x => text(x)), nudge = app.lobby.me === app.lobby.hostId && v.phase === 'playing' && !v.window && v.turn !== v.me;
  const log = app.log.filter(t => !told.includes(t)).slice(v.reveal || v.refill?.length ? 9e9 : -2);
  slot(S.el.foot, JSON.stringify([notes, log, v.gone, nudge && v.turn, app.lobby.members.map(m => m.name)]), () => [
    nudge && h('button', { tid: 'nudge', class: 'nudge', hidden: performance.now() < app.nudgeAt, onclick: () => app.send({ t: 'nudge' }) }, `幫 ${name(v.turn)} 代打這一手`),
    notes.length > 0 && h('ul', { class: 'notices', tid: 'notices' }, notes.map(x => h('li', {}, text(x)))),
    Object.keys(v.gone ?? {}).length > 0 && h('p', { class: 'gone', tid: 'gone' }, `已丟掉：${[...'A23456789TJQK'].filter(r => v.gone[r]).map(r => v.decks > 1 ? `${rankText(r)}（${v.gone[r]} 張）` : rankText(r)).join('、')}`),
    h('ul', { class: 'log', 'aria-live': 'polite' }, (notes.length ? log.slice(-1) : log).map(t => h('li', {}, t)))]);
  const n = S.el.foot.querySelector('.nudge'); if (n) n.hidden = performance.now() < app.nudgeAt;
}
function paintTools() {
  const { app, hand } = S, v = S.view, next = KINDS[(KINDS.indexOf(S.kind) + 1) % 3];
  const out = !!v.quit || !!v.order?.includes(v.me), used = !!app.lobby.tauntUsed;
  if (v.phase !== 'playing') S.taunt.close(); else S.taunt.update(used);
  slot(S.el.tools, `${v.phase}${next}${hand.open}${v.hand.length > 1}${out}${used}${S.taunt.open}`, () => [
    v.phase === 'playing' && !out && [tool('sort', `依${kindText(next)}排`, { tid: 'sort', 'aria-label': `理牌：依${kindText(next)}`, disabled: v.hand.length < 2, onclick: () => { S.scene?.finish(); S.kind = next; hand.sort(arrange(hand.order, S.view.game, next, S.view.rules), kindText(next)); paintTools(); } }),
      tool(hand.open ? 'shut' : 'open', hand.open ? '收合' : '展開', { tid: 'fan', 'aria-expanded': String(hand.open), 'aria-label': hand.open ? '收合手牌' : '展開手牌', onclick: () => hand.setOpen(!hand.open) })],
    // 平常只有圖示；傳過之後變灰但仍可打開：靜音開關在面板裡
    v.phase === 'playing' && tool('taunt', used ? '下回合再嗆' : '', { tid: 'taunt', 'aria-label': used ? undefined : '嗆聲', class: `tool${used ? ' tn-off' : ''}${S.taunt.open ? ' tn-on' : ''}`, 'aria-expanded': String(S.taunt.open), onclick: () => S.taunt.toggle() }),
    tool('log', '紀錄', { style: 'margin-left:auto', tid: 'log', onclick: () => dialog('出牌紀錄', app.log.length ? h('ol', { class: 'log-all' }, app.log.map(t => h('li', {}, t))) : h('p', {}, '還沒有人出牌。')) }),
    tool('rule', '規則', { tid: 'rules', 'aria-label': '本局規則', onclick: () => showCurrent(app.engines.find(x => x.id === S.view.game), app.lobby.rules ?? S.view.rules, app.lobby) })]);
}
function paintControls() {
  const { app } = S, v = S.view, sel = [...app.selected], mine = v.turn === v.me, claims = v.allowedClaims || [];
  S.joker.sync(v, sel);
  if (v.game === 'bluff' && !claims.includes(app.claim)) app.claim = claims.length === 1 ? claims[0] : null;
  slot(S.el.controls, JSON.stringify([v.phase, v.turn, v.window && [v.window.player, v.window.trusted], v.canPass, v.canChallenge, claims, app.claim, sel, v.table, v.mustInclude, v.hand.length, v.order, v.quit, v.refill]), () => {
    if (v.phase !== 'playing') return h('p', { class: 'why' }, '這局結束了');
    if (v.order?.includes(v.me)) return h('p', { class: 'watching', tid: 'watching', role: 'status' }, h('strong', {}, `你是第 ${v.order.indexOf(v.me) + 1} 名`), '，看他們打完');
    if (v.quit) return [h('p', { class: 'why', tid: 'quit-note', role: 'status' }, '你退出了這局，下一局會自動加入'), h('div', { class: 'row' }, h('button', { tid: 'resume-game', class: 'primary', onclick: () => app.send({ t: 'resume-game' }) }, '回到這局'))];
    if (v.refill?.length) {
      const name = i => app.seatName(i), mine = owed(v), next = v.refill[0].player;
      if (mine.length) return [h('p', { class: 'why', role: 'status' }, `你有${mine.map(x => forName(x.for)).join('和')}，請領補牌`),
        h('div', { class: 'row' }, h('button', { tid: 'take', class: 'primary', onclick: () => act({ type: 'claim' }) }, '領牌'))];
      const first = v.starter === v.me ? '你' : name(v.starter);
      return [h('p', { class: 'why', role: 'status' }, v.starter === next ? `${name(next)}有梅花 3，領完由${first}先出` : `${name(next)}還沒領，領完由${first}先出`),
        h('div', { class: 'row waiting' }, `等${name(next)}領牌…`)];
    }
    if (v.game === 'bigtwo') {
      const why = !mine ? '還沒輪到你' : !sel.length ? '輪到你了，請選牌' : legalReason(v, sel), as = why ? '' : jokerText(reading(v, sel)?.as);
      return [h('p', { class: 'why', role: 'status' }, why || (as ? `可以出，${as}` : `可以出：${reading(v, sel)?.label ?? ''}`)), h('div', { class: 'row' },
        h('button', { tid: 'hint', disabled: !mine, onclick: () => { const s = suggest(S.view); app.selected = new Set(s || []); S.hand.setOpen(true); S.hand.refresh(app.selected); paintControls(); if (!s) toast('沒有能出的牌，可以按「不出」'); } }, '提示'), h('button', { tid: 'pass', disabled: !mine || !v.canPass, onclick: () => act({ type: 'pass' }) }, '不出'),
        h('button', { tid: 'play', class: 'primary', disabled: !!why, onclick: () => sel.some(c => c[0] === 'X') ? S.joker.open(S.view, [...app.selected]) : act({ type: 'play', cards: [...app.selected] }) }, sel.length ? `出 ${sel.length} 張` : '出牌'))];
    }
    if (v.window) {
      const trusted = v.window.trusted?.includes(v.me);
      return [h('p', { class: 'why', role: 'status' }, v.canChallenge && !trusted ? '你相信嗎？' : v.window.player === v.me ? '看有沒有人要抓你' : trusted ? '你選擇相信，等其他人' : '等其他人決定'),
        v.canChallenge && !trusted && h('div', { class: 'row duel' }, h('button', { tid: 'trust', onclick: () => act({ type: 'trust' }) }, '相信'), h('button', { tid: 'challenge', class: 'danger', onclick: () => act({ type: 'challenge' }) }, '抓！'))];
    }
    const why = !mine ? '還沒輪到你' : !sel.length ? '輪到你了，選幾張蓋著出' : !app.claim ? '選一個要喊的點數' : `會喊「${sel.length} 張 ${rankText(app.claim)}」`;
    return [h('p', { class: 'why', role: 'status' }, why),
      mine && h('div', { class: `claims${claims.length < 5 ? ' few' : ''}`, role: 'group', 'aria-label': '要喊的點數' }, claims.map(c => h('button', { tid: `claim-${c}`, class: c === app.claim ? 'on' : '', 'aria-pressed': String(c === app.claim), onclick: () => { app.claim = c; paintControls(); } }, rankText(c)))),
      h('div', { class: 'row' }, h('button', { tid: 'play', class: 'primary', disabled: !mine || !sel.length || !app.claim, onclick: () => act({ type: 'play', cards: [...app.selected], claim: app.claim }) }, '蓋牌出'))];
  });
}
function paintOver(v, name) {
  const { app } = S;
  if (v.phase !== 'over' || app.lobby.phase === 'playing') { clearTimeout(S.overTimer); S.overTimer = null; S.el.over._key = ''; S.el.over.replaceChildren(); return; }
  if (S.overTimer) return;
  S.overRun = null;
  const r = v.result, host = app.lobby.me === app.lobby.hostId, ranked = v.rules?.finish === 'last', order = ranked ? r.order : r.scores.map((_, i) => i).sort((a, b) => r.delta[b] - r.delta[a]);
  slot(S.el.over, JSON.stringify([r, host, app.lobby.members.map(m => m.name)]), () => h('section', { class: 'over', tid: 'result', role: 'dialog', 'aria-label': '這局結果' }, winnerCard(cardOf(app.lobby.seats[r.winner]) ?? {}), h('h1', {}, r.winner === v.me ? '你贏了' : `${name(r.winner)}贏了`),
    h('table', { class: ranked ? 'ranked' : '' }, h('thead', {}, h('tr', {}, [ranked && '名次', '玩家', '這局', '累計'].filter(Boolean).map(t => h('th', {}, t)))), h('tbody', {}, order.map((i, k) => h('tr', {}, ranked && h('th', { class: 'rk' }, h('span', { class: `rank r${k + 1 === order.length ? 'x' : k + 1}` }, String(k + 1))), h('th', {}, player(i) && avatar(player(i).avatar, player(i).pid), name(i)), h('td', {}, `${r.delta[i] > 0 ? '+' : ''}${r.delta[i]}`), h('td', {}, String(r.scores[i])))))),
    host ? h('div', { class: 'row' }, app.lobby.practice ? h('button', { tid: 'practice-change', onclick: () => openPractice(app) }, '換玩法') : h('button', { tid: 'revote', onclick: () => app.send({ t: 'revote' }) }, '重新投票'), h('button', { tid: 'rematch', class: 'primary', onclick: () => app.send({ t: 'rematch' }) }, '再來一局')) : h('p', {}, '等房主決定下一步。你也可以先邀朋友進來。'),
    h('div', { class: 'row' }, h('button', { tid: 'go-home', onclick: () => app.leave() }, '回首頁'), app.lobby.practice ? null : host ? h('button', { tid: 'to-lobby', onclick: () => app.send({ t: 'lobby' }) }, '回等候室邀人') : h('button', { tid: 'invite', onclick: () => invite(app) }, '邀請朋友')),
    r.hands && h('details', { class: 'hands' }, h('summary', {}, '看大家剩的牌'), order.filter(i => r.hands[i]?.length).map(i => h('div', {}, h('p', {}, name(i)), h('div', { class: 'played' }, arrange(r.hands[i], v.game).map(c => card(c))))))));
}
// ---- 入口：每次收到新狀態都呼叫，只改有變的地方 ----
export function renderTable(app) {
  if (S && !S.root.isConnected) unmountTable();
  if (!S) build(app);
  const v = app.view, name = i => app.seatName(i), p = S.view; S.app = app; S.view = v;
  for (const c of app.selected) if (!v.hand.includes(c)) app.selected.delete(c);
  S.sc.update(app);
  const drops = app.eventSeq !== app.quadSeq ? app.events.filter(e => e.type === 'quad') : []; app.quadSeq = app.eventSeq;
  S.root.classList.toggle('my-turn', v.phase === 'playing' && v.turn === v.me && !v.window && !v.quit);
  const newRound = v.phase === 'playing' && (S.round === undefined || (app.lobby.roundNo !== S.round && v !== p) || (p && v !== p && fresh(v) && !fresh(p)));
  const moved = !p || JSON.stringify([p.counts, p.table, p.lastPlay, p.pile, p.reveal]) !== JSON.stringify([v.counts, v.table, v.lastPlay, v.pile, v.reveal]);
  if ((moved || newRound) && S.scene) { S.scene.cut = true; S.scene.finish(); }
  if (newRound || !p) {
    const old = store.read(app); S.round = app.lobby.roundNo; clearLayer(); S.kind = old?.kind || 'rank';
    S.sc.place(); counts(v.counts); words(v, name); paintFoot(); paintTools(); paintControls(); size();
    S.hand.set(v.hand, app.selected, { fresh: true, first: old?.order ?? arrange(v.hand, v.game) }); if (old && old.open === false) S.hand.setOpen(false);
    markNew(v);
    save(); paintTools();
    v.game === 'bluff' ? bluff(v, null) : bigtwo(v, null);
    if (!old && fresh(v)) startRound(v);
    if (drops.length || v.order?.length) { const show = () => { quads(drops, 200); medals(v, {}); }; if (S.dealing) S.afterDeal = show; else show(); }
  } else {
    if (!S.dealing) counts(v.counts);
    const from = { ...pick(center(S.el.spot)), s: S.tw / S.hand.cw };
    const taken = v.game === 'bluff' && !p.quit && v.hand.some(c => !p.hand.includes(c));
    const got = v.game === 'bigtwo' && !p.quit && p.refill?.length > 0 && v.hand.length > p.hand.length; // 剛領到補牌：從桌中央飛進手牌
    if (v !== p) {
      const gone = S.hand.set(v.hand, app.selected, p.quit && !v.quit ? { fresh: true, first: arrange(v.hand, v.game) } : got ? { from, first: arrange(v.hand, v.game, S.kind, v.rules) } : taken ? { from, delay: reduced() ? 0 : HOLD } : {});
      markNew(v);
      words(v, name); v.game === 'bluff' ? bluff(v, p, gone) : bigtwoAll(v, p, gone); quads(drops, reduced() ? 0 : HOLD + 520); medals(v, p);
      if (v.phase === 'playing') v.passed?.forEach((x, i) => { if (x && !p.passed?.[i]) bubble(i, '不出'); });
      if (v.game === 'bigtwo' && p.table && !v.table && !v.swept && v.phase === 'playing') bubble(p.turn, '不出');
      if (v.phase === 'over' && p.phase === 'playing') {
        const s = S, show = ms => { clearTimeout(s.overTimer); s.overTimer = setTimeout(() => { if (S === s) { S.overTimer = null; S.overRun = null; paintOver(S.view, name); } }, ms); };
        show(reduced() ? 0 : Math.max(v.reveal ? HOLD + 700 : 1000, (S.callEnd || 0) - performance.now() + 250));
        S.overRun = S.film ? wait => show(Math.max(1000, wait + 250)) : null;
      }
    } else { S.hand.refresh(app.selected); words(v, name); }
    paintFoot(); paintTools(); paintControls();
  }
  paintOver(v, name); app.paintTimer?.();
}
