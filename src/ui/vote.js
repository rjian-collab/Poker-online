// 投票：像開局選地圖。選項卡攤在桌面中央，每張用真牌面示範玩法（輪流播，最多同時兩張，播完停在定格）；籌碼從座位飛到卡上。節點只在換題時重建。
import './vote.css';
import { h, toast } from './dom.js';
import { card, back } from './cards.js';
import { avatar } from './avatars.js';
import { getScene } from './scene.js';
import { reduced, lite, onHide } from './motion.js';
import { put } from './lobby.js';
import { ROUND_MS } from '../room.js';

// ---- 會動的圖解。每張牌 = [牌, 第幾格, 從哪裡來, 第幾拍出現, 額外]；預設狀態就是看得懂的定格（減少動態時用） ----
const row = (list, from, t0 = 0, gap = 1) => list.split(' ').map((c, i, a) => ({ c, x: i - (a.length - 1) / 2, from, t: t0 + i * gap }));
const DEMO = {
  game: {
    bigtwo: { cards: [...row('QH KS AS', 'right'), { c: '2S', x: .3, from: 'slam', t: 5, lift: 1 }] },
    bluff: { cards: row('_ _ _', 'up'), say: '3 張 7！', t: 4 },
  },
  bigtwo: {
    classic: { cards: row('2S 3D 4C 5H 6S', 'right') },
    twopair: { cards: [{ c: '7C', x: -2, from: 'left', t: 0 }, { c: '7H', x: -1, from: 'left', t: 0 }, { c: '9D', x: 0, from: 'right', t: 1.5 }, { c: '9S', x: 1, from: 'right', t: 1.5 }, { c: 'KC', x: 2, from: 'slam', t: 4 }] },
    mini: { cards: row('5S 6S 7S', 'up', 0, 1.3), glow: 1 },
    fancy: { swap: [row('9D 9S JC JH 4D', 'left', 0, .4), row('4S 5S 6S', 'right', 0, .4)] },
    nostraight: { cards: row('4C 5D 6S 7H 8C', 'right', 0, .6), ban: 1 },
    joker: { cards: [...row('5S 6S', 'left').map((c, i) => ({ ...c, x: i - 1.0 })), { c: 'X1', to: '7S', x: 1, from: 'right', t: 1.5 }] },
  },
  bluff: {
    classic: { cards: row('_ _', 'up'), say: '2 張 8！', t: 3 },
    sequence: { cards: row('AS 2H 3C 4D', 'slam', 0, 1.4) },
    joker: { cards: [{ c: '8H', x: -1, from: 'left', t: 0 }, { c: 'X1', to: '8S', x: 0, from: 'up', t: 1.2 }, { c: '8D', x: 1, from: 'right', t: 0 }] },
  },
};
DEMO.finish = {
  first: { cards: [{ c: '_', x: -1, from: 'left', t: 0 }, { c: '_', x: 1, from: 'right', t: 0 }, { c: '2S', x: 0, from: 'slam', t: 3 }], say: '第 1 名，結束！', t: 6 },
  last: { cards: [...row('2S KH 9C _', 'up', 0, 2.4)].map((x, i) => i < 3 ? { ...x, tag: i + 1 } : x) },
};
function demo(kind, id) {
  const d = DEMO[kind]?.[id]; if (!d) return null;
  const make = p => {
    const one = c => c === '_' ? back() : card(c), el = h('i', { class: `dm from-${p.from}`, style: `--x:${p.x};--t:${p.t}` });
    el.append(p.to ? h('span', { class: 'dm-flip' }, one(p.c), one(p.to)) : one(p.c)); if (p.tag) el.append(h('b', { class: 'dm-rank' }, String(p.tag))); return el;
  };
  const n = Math.max(...(d.swap ?? [d.cards]).map(g => g.length));
  return h('span', { class: `vt-demo${d.glow ? ' glow' : ''}`, 'aria-hidden': 'true', style: `--n:${n}` },
    d.swap ? d.swap.map((g, i) => h('span', { class: `dm-set s${i}` }, g.map(make))) : d.cards.map(make),
    d.ban && h('span', { class: 'dm-ban' }), d.say && h('span', { class: 'dm-say', style: `--t:${d.t}` }, d.say));
}

let ui = null;
export function clearVote(app) {
  if (!ui) return; const u = ui; ui = null;
  u.off(); clearInterval(u.beat); u.clock.remove(); u.timers.forEach(clearTimeout); u.root.remove(); u.flying.forEach(f => f.remove());
  for (const p of u.marked) u.sc.mark(p, '');
}
function build(app, sc) {
  clearVote(app);
  ui = { sc, app, ballot: null, timers: [], flying: new Set(), marked: [], tiles: new Map(), tokens: new Map(), num: h('strong', { tid: 'vote-timer', class: 'vt-num', role: 'timer' }), title: h('h1', {}), clock: h('div', { class: 'vt-clock', tid: 'vote-clock', 'aria-hidden': 'true' }, h('b', {}), h('i', {}, h('u', {}))), say: h('p', { class: 'vt-say', role: 'status' }), grid: h('div', { class: 'vt-grid', role: 'group' }) };
  ui.root = h('div', { class: 'vt' }, h('div', { class: 'vt-head' }, ui.num, h('div', {}, ui.title, ui.say)), ui.grid);
  sc.center.append(ui.root); sc.root.append(ui.clock); ui.beat = setInterval(tick, 100); ui.off = onHide(() => light(null, 'play'));
}
function deal(app, v) {
  ui.timers.forEach(clearTimeout); ui.flying.forEach(f => f.remove()); ui.flying.clear();
  for (const p of ui.marked) ui.sc.mark(p, '');
  Object.assign(ui, { ballot: v.ballot, timers: [], marked: [], shown: false }); ui.tiles.clear(); ui.tokens.clear();
  ui.grid.replaceChildren(...v.options.map(o => {
    const chips = h('span', { class: 'vt-chips' }), help = h('small', {});
    const el = h('button', { tid: `vote-card-${o.id}`, class: 'vt-card', onclick: () => pick(app, o.id) }, h('span', { class: 'vt-stage' }, demo(v.kind === 'mode' ? v.gameId : v.kind, o.id)), h('span', { class: 'vt-name' }, h('b', {}, o.label), help), chips);
    ui.tiles.set(o.id, { el, chips, help }); return el;
  }));
  ui.root.className = 'vt'; ui.root.dataset.kind = v.kind === 'mode' ? 'mode' : 'game'; /* 只有兩張大卡時共用版面 */ ui.root.dataset.n = v.options.length;
  put(ui.title, v.kind === 'game' ? '玩哪個？' : v.kind === 'finish' ? '有人出完後呢？' : `${app.engines.find(e => e.id === v.gameId).name}怎麼玩？`); ui.grid.setAttribute('aria-label', ui.title.textContent);
  if (!v.result) show(v.options.filter(o => !o.off).map(o => o.id));
}
// 示範：兩張一組輪流播；只有兩個選項就一起播兩次
function show(ids) {
  if (reduced() || lite()) return;
  const u = ui, groups = []; for (let i = 0; i < ids.length; i += 2) groups.push(ids.slice(i, i + 2));
  if (groups.length === 1) groups.push(groups[0]);
  groups.forEach((g, i) => u.timers.push(setTimeout(() => {
    if (ui !== u || u.shown || document.hidden) return; light(null, 'play'); u.root.offsetWidth; // 讓同一張可以重播
    for (const id of g) u.tiles.get(id)?.el.classList.add('play');
  }, 60 + i * (ids.length > 2 ? 1450 : 1900))));
}
function pick(app, id) {
  const v = app.lobby?.vote; if (!ui || !v || v.ballot !== ui.ballot || v.result) return;
  const off = v.options.find(o => o.id === id)?.off;
  off ? toast(off) : app.castVote(id);
}
const mid = r => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
function fly(from, token, make) {
  if (!from || reduced() || lite()) return;
  const b = token.getBoundingClientRect(), c = mid(b), a = mid(from), el = make(), u = ui; if (!b.width) return;
  el.classList.add('fly'); el.style.left = `${b.left}px`; el.style.top = `${b.top}px`; u.sc.layer.append(el); u.flying.add(el); token.style.visibility = 'hidden';
  const x = a.x - c.x, y = a.y - c.y, s = Math.min(2, from.width / b.width);
  el.animate([{ transform: `translate(${x}px,${y}px) scale(${s})` }, { transform: `translate(${x * .4}px,${y * .4 - 40}px) scale(1.7) rotate(200deg)`, offset: .55 }, { transform: 'scale(1.25) rotate(360deg)', offset: .88 }, { transform: 'rotate(360deg)' }], { duration: 430, easing: 'cubic-bezier(.35,.5,.3,1)' })
    .onfinish = () => { el.remove(); u.flying.delete(el); token.style.visibility = ''; };
}
function place(app, m, to) { // 籌碼跟著票走：從座位出發，改票時從原本那張卡出發
  const old = ui.tokens.get(m.pid); if (old?.to === to) return;
  const from = old ? old.el.getBoundingClientRect() : (ui.sc.seatEl(m.pid)?.querySelector('.avatar') ?? ui.sc.seatEl(m.pid))?.getBoundingClientRect();
  old?.el.remove(); ui.tokens.delete(m.pid); if (!to) return;
  const make = () => h('i', { class: `vt-token${m.pid === app.lobby.me ? ' me' : ''}` }, avatar(m.avatar, m.pid)), el = make();
  ui.tiles.get(to).chips.append(el); ui.tokens.set(m.pid, { el, to }); fly(from, el, make);
}
export function renderVote(app) {
  const l = app.lobby, v = l.vote, sc = getScene(app), mine = app.myVote();
  sc.update(app);
  if (!ui || ui.sc !== sc || !ui.root.isConnected) build(app, sc);
  if (ui.ballot !== v.ballot) deal(app, v);
  ui.endsAt = performance.now() + (v.result ? v.result.startsIn : v.remaining);
  const members = l.members.filter(m => !m.gone), at = new Map();
  for (const [id, pids] of Object.entries(v.votes)) for (const p of pids) at.set(p, id);
  mine ? at.set(l.me, mine) : at.delete(l.me);
  for (const [pid, t] of ui.tokens) if (!members.some(m => m.pid === pid)) { t.el.remove(); ui.tokens.delete(pid); }
  for (const m of members) place(app, m, at.get(m.pid));
  for (const o of v.options) {
    const t = ui.tiles.get(o.id), who = members.filter(m => at.get(m.pid) === o.id), on = o.id === mine;
    put(t.help, o.off || o.help); t.chips.style.setProperty('--n', who.length);
    t.el.classList.toggle('mine', on); t.el.classList.toggle('off', !!o.off);
    t.el.setAttribute('aria-pressed', String(on)); t.el.setAttribute('aria-disabled', String(!!o.off || !!v.result));
    t.el.setAttribute('aria-label', `${o.label}，${o.off || o.help}，${who.length} 票${who.length ? `：${who.map(m => m.name).join('、')}` : ''}`);
  }
  if (v.result) reveal(app, v);
  else put(ui.say, app.outbox.pending ? '正在送出你的票' : mine ? `你選了「${v.options.find(o => o.id === mine).label}」` : v.note ? `${v.note}。點一張卡` : '點一張卡，沒選算廢票');
  tick();
}
function tick() {
  if (!ui) return; const left = ui.endsAt - performance.now();
  ui.clock.hidden = ui.shown;
  if (ui.shown) { if (left < -3000) put(ui.say, '等其他人連回來，馬上發牌'); return; }
  const s = Math.max(0, Math.ceil(left / 1000)); put(ui.num, String(s)); ui.num.classList.toggle('hot', s <= 3);
  put(ui.clock.firstChild, s ? `投票剩 ${s} 秒` : '時間到'); ui.clock.classList.toggle('hot', s <= 3); ui.clock.lastChild.firstChild.style.transform = `scaleX(${Math.min(1, Math.max(0, left / ROUND_MS))})`;
  if (left < -2500) put(ui.say, '等房主的畫面回來');
}
function light(id, cls) { for (const [k, t] of ui.tiles) t.el.classList.toggle(cls, k === id); }
function reveal(app, v) {
  if (ui.shown) return; ui.shown = true;
  const u = ui, { id, tied, startsIn } = v.result, blank = v.result.void, label = v.options.find(o => o.id === id).label, none = !Object.values(v.votes).some(x => x.length);
  const later = (f, ms) => u.timers.push(setTimeout(() => { if (ui === u && u.ballot === v.ballot) f(); }, Math.max(0, ms)));
  for (const p of blank) { u.marked.push(p); u.sc.mark(p, '廢票', 'bad'); }
  u.num.classList.remove('hot'); u.root.classList.add('closed');
  light(null, 'play');
  const verb = v.kind === 'finish' ? '用' : '玩';
  const settle = () => {
    const el = u.tiles.get(id).el, a = mid(el.getBoundingClientRect()), b = mid(u.grid.getBoundingClientRect());
    light(null, 'hop'); light(id, 'win'); u.root.classList.add('done'); put(u.num, '✓');
    put(u.say, `${none ? `全部廢票，就${verb}` : tied.length ? '抽到' : `就${verb}`}「${label}」${v.final ? '，準備發牌' : v.kind === 'game' ? '，接著選玩法' : '，再選一題'}`);
    el.style.transform = reduced() ? '' : `translate(${b.x - a.x}px,${b.y - a.y}px) scale(${v.options.length > 3 ? 1.35 : 1.08})`;
  };
  const spin = tied.length > 1 && !reduced() ? Math.min(1200, startsIn - 900) : 0;
  if (spin < 350) settle();
  else {
    put(u.say, '票數一樣，隨機抽一張'); put(u.num, '?');
    const steps = tied.length * Math.max(2, Math.round(9 / tied.length)) + tied.indexOf(id) + 1;
    for (let i = 0; i < steps; i++) later(() => light(tied[i % tied.length], 'hop'), spin * ((i + 1) / steps) ** 1.9);
    later(settle, spin + 120);
  }
  // 最後一輪選好後，得票卡翻過去變成一疊牌，接著牌桌開始洗牌
  if (v.final && !reduced() && !lite()) later(() => { const el = u.tiles.get(id).el; el.append(h('span', { class: 'vt-deck' }, back(), back(), back())); el.classList.add('turn'); }, startsIn - 480);
}
