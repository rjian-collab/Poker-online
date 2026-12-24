import { rankOf, suitOf } from '../engine/cards.js';
import { go, now, halt, tf, flip, reduced, lite, BOTH } from './motion.js';
// ---- 純函式（test/hand.test.js 直接測） ----
const RATIO = 1.4, LOW = '3456789TJQKA2', ACE = 'A23456789TJQK', RING = 'A23456789TJQKA', joker = id => id[0] === 'X';
export function moveItem(a, from, to) { const o = [...a]; o.splice(to, 0, ...o.splice(from, 1)); return o; }
/** 保留玩家自排的順序：已不在手上的拿掉，新來的接在最後。 */
export function mergeOrder(order, hand) { const kept = order.filter(c => hand.includes(c)); return [...kept, ...hand.filter(c => !kept.includes(c))]; }
/** 扇形座標：x 以容器中線為 0，y 由容器上緣算起，都是牌的中心。放不下就分排，每張至少露出角標。 */
export function fan(n, W, { cw = 58, open = true, arc = 10, edge = 10, least = 23 } = {}) {
  const ch = cw * RATIO, room = Math.max(10, W - cw - edge), lift = 16, gap = cw * .62;
  const stepFor = per => per > 1 ? Math.min(cw * (open ? .64 : .28), room / (per - 1)) : 0;
  let rows = 1;
  if (open) while (rows < 4 && n > rows && room / Math.max(1, Math.ceil(n / rows) - 1) < [0, least, 30, 20][rows]) rows++;
  const per = Math.max(1, Math.ceil(n / rows)), slots = [];
  let drop = 0;
  for (let i = 0; i < n; i++) {
    const row = Math.floor(i / per), len = Math.min(per, n - row * per), step = stepFor(per), mid = (len - 1) / 2;
    const most = Math.min(rows > 1 ? arc * .6 : arc, mid * (open ? 2.2 : 1.6)), a = mid ? (i % per - mid) / mid * most : 0, half = step * mid;
    const R = most ? half / Math.sin(most * Math.PI / 180) : 0, t = a * Math.PI / 180, dy = R * (1 - Math.cos(t));
    drop = Math.max(drop, dy);
    slots.push({ x: R * Math.sin(t), y: lift + ch / 2 + row * gap + dy, r: a, row });
  }
  return { slots, rows, per, step: stepFor(per), cw, height: (open ? lift + ch + (rows - 1) * gap : lift + ch * .66) + drop };
}
/** 拖曳中的牌中心在 (x,y) 時，放開會落在第幾個位置。先找最近的一排，再找最近的格子。 */
export function insertIndex(slots, x, y) {
  let row = 0, best = Infinity;
  for (const s of slots) { const d = Math.abs(s.y - y); if (d < best) { best = d; row = s.row; } }
  let at = 0; best = Infinity;
  slots.forEach((s, i) => { const d = Math.abs(s.x - x); if (s.row === row && d < best) { best = d; at = i; } });
  return at;
}
/** 依點數、花色或牌型排好。 */
export function arrange(hand, game, by = 'rank', rules = {}) {
  const order = game === 'bluff' ? ACE : LOW, r = id => joker(id) ? 99 : order.indexOf(rankOf(id)), s = id => joker(id) ? 9 : 'CDHS'.indexOf(suitOf(id));
  const byRank = (a, b) => r(a) - r(b) || s(a) - s(b) || (a < b ? -1 : 1);
  if (by === 'suit') return [...hand].sort((a, b) => s(a) - s(b) || byRank(a, b));
  const all = [...hand].sort(byRank);
  if (by !== 'combo') return all;
  let left = all.filter(c => !joker(c)); const out = [];
  const take = g => { out.push(...g); left = left.filter(c => !g.includes(c)); };
  const runs = (len, pool, same) => {
    for (let i = RING.length - len; i >= 0; i--) for (const suit of same ? 'SHDC' : ' ') {
      const free = pool().filter(c => !same || suitOf(c) === suit), g = [...RING.slice(i, i + len)].map(k => free.find(c => rankOf(c) === k));
      if (g.every(Boolean)) take(g);
    }
  };
  const sets = k => { for (const x of [...order].reverse()) { const g = left.filter(c => rankOf(c) === x); if (g.length === k || (k === 4 && g.length > 4)) take(g); } };
  const alone = () => left.filter(c => left.filter(d => rankOf(d) === rankOf(c)).length === 1);
  if (game !== 'bluff') runs(5, () => left, true);
  sets(4); sets(3);
  if (game !== 'bluff') { if (rules.straightAllowed !== 'no') runs(5, alone, false); if (rules.miniStraight === 'yes') runs(3, alone, true); }
  sets(2);
  return [...out, ...left, ...all.filter(joker)];
}
/** 從 cur 理成 target 要抽哪幾張、各插到哪裡；順序本來就對的牌不動。 */
export function sortSteps(cur, target) {
  const at = target.map(c => cur.indexOf(c)), len = [], prev = []; let end = -1;
  at.forEach((v, i) => { len[i] = 1; prev[i] = -1; for (let j = 0; j < i; j++) if (at[j] < v && len[j] + 1 > len[i]) { len[i] = len[j] + 1; prev[i] = j; } if (end < 0 || len[i] > len[end]) end = i; });
  const stay = new Set(); for (; end >= 0; end = prev[end]) stay.add(target[end]);
  const steps = []; let o = [...cur];
  target.forEach((c, i) => { if (stay.has(c)) return; const rest = o.filter(x => x !== c), to = i ? rest.indexOf(target[i - 1]) + 1 : 0; o = [...rest.slice(0, to), c, ...rest.slice(to)]; steps.push({ id: c, order: o }); });
  return steps;
}
// ---- 手牌元件 ----
export const KINDS = ['rank', 'suit', 'combo'];
const KIND_TEXT = { rank: '點數', suit: '花色', combo: '牌型' };
export const kindText = k => KIND_TEXT[k];
/** ui：{ makeCard(id), makeBack(), cardName(id), onSelect(), onSave(order) }；selected 是外部共用的 Set。 */
export function createHand(box, live, ui) {
  const nodes = new Map(); let order = [], vis = [], geo = fan(0, 300), open = true, focusId = null, drag = null, sorting = [], dragged = false, selected = new Set(), W = 0;
  const width = () => W || (W = box.clientWidth || innerWidth); // 量一次就記住，拖曳中不重算版面
  const say = t => { live.textContent = t; };
  const pose = i => { const s = geo.slots[i], up = selected.has(vis[i]) ? 15 : 0, t = s.r * Math.PI / 180; return { x: width() / 2 + s.x + Math.sin(t) * up, y: s.y - Math.cos(t) * up, r: s.r }; };
  function measure() {
    if (!drag?.on) W = box.clientWidth;
    const wide = innerWidth >= 700, cw = wide ? (innerHeight < 700 ? 68 : 84) : innerWidth < 380 ? 56 : 60;
    geo = fan(vis.length, width(), { cw, open, arc: wide ? 12 : 10, edge: 4, least: 21 });
    box.style.setProperty('--w', `${cw}px`); box.style.height = `${Math.round(geo.height)}px`; box.classList.toggle('shut', !open);
  }
  function layout({ dur = 230, delay = 0, skip, ...rest } = {}) {
    measure();
    const jobs = vis.map((id, i) => { const el = nodes.get(id), to = pose(i); return { el, id, i, to, key: tf(to), start: now(el) }; });
    for (const { el, id, i, to, key, start } of jobs) {
      el.style.zIndex = drag?.id === id ? 200 : i;
      if (drag?.on && drag.id === id || skip === id || el._to === key) continue;
      go(el, to, { dur: el.style.transform ? dur : 0, delay, start, ...rest });
    }
  }
  function paint() {
    if (!order.includes(focusId)) focusId = order[0];
    for (const [id, el] of nodes) {
      const on = selected.has(id);
      el.setAttribute('aria-pressed', String(on)); el.tabIndex = id === focusId ? 0 : -1;
      el.querySelector('.card').classList.toggle('on', on);
    }
    box.setAttribute('aria-label', `你的手牌，${order.length} 張。左右鍵移動，空白鍵選取，按住 Shift 加左右鍵換位置`);
  }
  // DOM 順序跟著畫面順序，讓螢幕報讀和鍵盤一致；只搬動錯位的節點，並留住焦點
  function syncDom() {
    const f = document.activeElement; let at = box.firstChild;
    for (const id of order) { const el = nodes.get(id); if (el === at) at = at.nextSibling; else box.insertBefore(el, at); }
    if (f !== document.activeElement && box.contains(f)) f.focus({ preventScroll: true });
  }
  function commit(next, save = true) { order = next; vis = [...next]; syncDom(); if (save) ui.onSave(order); }
  function make(id) {
    const el = document.createElement('button'), fl = document.createElement('span');
    el.type = 'button'; el.className = 'pc'; el.dataset.testid = 'hand-card'; el.dataset.card = id; el.setAttribute('aria-label', ui.cardName(id));
    fl.className = 'fl'; fl.append(ui.makeCard(id)); el.append(fl); nodes.set(id, el); return el;
  }
  function stopSort() { if (!sorting.length) return; sorting.forEach(clearTimeout); sorting = []; vis = [...order]; layout(); }
  function toggle(id) {
    if (!open) return api.setOpen(true);
    selected.has(id) ? selected.delete(id) : selected.add(id);
    focusId = id; paint(); layout({ dur: 130 }); ui.onSelect();
  }
  function endDrag(ok) {
    if (!drag) return;
    const d = drag; drag = null; box.classList.remove('dragging');
    const el = nodes.get(d.id); el?.classList.remove('drag');
    if (!d.on) return;
    dragged = true; setTimeout(() => { dragged = false; }, 60);
    if (ok && el) { const to = vis.indexOf(d.id); commit([...vis]); say(`${ui.cardName(d.id)} 移到第 ${to + 1} 張`); } else vis = [...order];
    layout({ dur: 260 });
    if (el) { el.style.zIndex = 200; setTimeout(() => { if (!drag) vis.forEach((id, i) => { nodes.get(id).style.zIndex = i; }); }, 240); }
  }
  function down(e) {
    const el = e.target.closest('.pc'); if (!el || drag || e.button) return;
    dragged = false; if (!open) return;
    stopSort();
    drag = { id: el.dataset.card, pid: e.pointerId, x: e.clientX, y: e.clientY, on: false };
  }
  function move(e) {
    if (!drag || e.pointerId !== drag.pid) return;
    const el = nodes.get(drag.id), dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.on) {
      if (Math.hypot(dx, dy) < 8) return;
      const p = pose(vis.indexOf(drag.id)); drag.on = true; drag.ox = p.x; drag.oy = p.y;
      try { el.setPointerCapture(drag.pid); } catch { /* 指標已經離開 */ }
      halt(el); el.classList.add('drag'); el.style.zIndex = 200; box.classList.add('dragging'); focusId = drag.id; paint();
    }
    e.preventDefault();
    const x = drag.ox + dx, y = drag.oy + dy; drag.cx = x; drag.cy = y;
    el.style.transform = tf({ x, y, r: 0 }); el._to = '';
    const from = vis.indexOf(drag.id), to = insertIndex(geo.slots, x - width() / 2, y);
    if (to !== from) { vis = moveItem(vis, from, to); layout({ dur: 170 }); }
  }
  const up = e => { if (drag && e.pointerId === drag.pid) endDrag(true); }, cancel = e => { if (drag && e.pointerId === drag.pid) endDrag(false); };
  function key(e) {
    const id = e.target.closest?.('.pc')?.dataset.card, i = order.indexOf(id), step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (i < 0 || !step || drag) return;
    e.preventDefault(); stopSort();
    const to = Math.max(0, Math.min(order.length - 1, i + step)); if (to === i) return;
    if (e.shiftKey) { commit(moveItem(order, i, to)); layout(); say(`${ui.cardName(id)} 移到第 ${to + 1} 張，共 ${order.length} 張`); }
    else { focusId = order[to]; paint(); nodes.get(focusId).focus({ preventScroll: true }); }
  }
  const click = e => { const el = e.target.closest('.pc'); if (!el || (dragged && e.detail)) return; toggle(el.dataset.card); };
  const on = [[box, 'pointerdown', down], [box, 'click', click], [box, 'keydown', key], [window, 'pointermove', move], [window, 'pointerup', up], [window, 'pointercancel', cancel], [window, 'blur', () => endDrag(false)]];
  for (const [t, n, f] of on) t.addEventListener(n, f, { passive: false });
  // 觸控拖牌時擋掉瀏覽器自己的捲動、下拉更新與滑動返回
  const hold = e => { if (e.cancelable && (drag || e.target.closest?.('.hand'))) e.preventDefault(); };
  box.addEventListener('touchmove', hold, { passive: false });
  const api = {
    get order() { return [...order]; }, get open() { return open; }, get cw() { return geo.cw; }, get busy() { return !!drag?.on; }, nodes,
    /** 換成新的一手。回傳離開手牌的牌 { id: { fl, pose } }，讓牌桌接手飛出去。 */
    set(hand, sel, { first, from, delay = 0, fresh } = {}) {
      selected = sel; sorting.forEach(clearTimeout); sorting = [];
      const gone = {}, had = nodes.size, box0 = box.getBoundingClientRect();
      if (drag && !hand.includes(drag.id)) endDrag(false);
      for (const [id, el] of nodes) if (fresh || !hand.includes(id)) {
        const m = new DOMMatrix(now(el));
        gone[id] = { fl: el.querySelector('.fl'), pose: { x: box0.left + m.e, y: box0.top + m.f, r: Math.atan2(m.b, m.a) * 180 / Math.PI } };
        halt(el); el.remove(); nodes.delete(id);
      }
      const add = hand.filter(c => !nodes.has(c)); add.forEach(make);
      const next = mergeOrder(first ?? order, hand);
      if (drag?.on) { order = mergeOrder(order, hand); vis = mergeOrder(vis, hand); for (const c of add) box.append(nodes.get(c)); ui.onSave(order); measure(); const to = insertIndex(geo.slots, drag.cx - width() / 2, drag.cy); vis = moveItem(vis, vis.indexOf(drag.id), to); layout({ delay }); }
      else { commit(next); layout({ delay: add.length && had ? delay : 0 }); }
      if (from) { const b = box.getBoundingClientRect(); add.forEach((c, k) => { const el = nodes.get(c), i = vis.indexOf(c); go(el, pose(i), { from: { ...from, x: from.x - b.left, y: from.y - b.top }, dur: 380, delay: delay + k * 28, hide: true }); if (!reduced()) flip(el, ui.makeBack, { delay: delay + 200 + k * 28 }); }); }
      paint();
      return gone;
    },
    refresh(sel) { selected = sel; paint(); layout({ dur: 130 }); },
    resize() { layout({ dur: 0 }); },
    setOpen(v) { if (v === open) return; endDrag(false); stopSort(); open = v; layout({ dur: 320 }); ui.onSelect(); say(v ? '手牌已展開' : '手牌已收合'); },
    /** 逐張抽起、插入。資料立刻就緒，畫面依序追上。 */
    sort(target, text) {
      endDrag(false); stopSort();
      const steps = sortSteps(order, target); order = [...target]; ui.onSave(order); open || api.setOpen(true); say(`已依${text}理牌`);
      if (reduced() || lite() || !steps.length) { commit(order); return layout(); }
      const gap = Math.min(85, 1500 / steps.length);
      steps.forEach((s, k) => sorting.push(setTimeout(() => {
        const el = nodes.get(s.id), a = pose(vis.indexOf(s.id)); vis = s.order; layout({ dur: 220, skip: s.id });
        const b = pose(vis.indexOf(s.id)); el.style.zIndex = 150;
        const an = go(el, b, { dur: 360, ease: BOTH, via: { x: a.x + (b.x - a.x) * .4, y: Math.min(a.y, b.y) - geo.cw * .8, r: 0, s: 1.12 } });
        const end = () => { if (sorting.length || vis === s.order) el.style.zIndex = vis.indexOf(s.id); }; an ? an.addEventListener('finish', end) : end();
        if (k === steps.length - 1) sorting.push(setTimeout(() => { sorting = []; if (!drag) { vis = [...order]; syncDom(); layout(); } }, 370));
      }, k * gap)));
    },
    /** 發牌：每張從牌堆飛進自己的格子再翻面。when(k) 回第 k 張的延遲。 */
    deal(from, when) {
      const b = box.getBoundingClientRect(), p = { ...from, x: from.x - b.left, y: from.y - b.top };
      vis.forEach((c, i) => { const el = nodes.get(c), d = when(c, i); go(el, pose(i), { from: p, delay: d, dur: 300 }); flip(el, ui.makeBack, { delay: d + 250, dur: 200 }); });
    },
    settle() { for (const el of nodes.values()) { halt(el); el.style.opacity = ''; const fl = el.querySelector('.fl'), old = fl.getAnimations({ subtree: true }); old.forEach(a => a.cancel()); el.querySelector('.back')?.remove(); if (old.length) fl.replaceWith(fl.cloneNode(true)); } // 中途取消的動畫會讓 Chrome 一直留著合成層，換新節點才放得掉
      layout({ dur: 0 }); },
    /** 立刻停在最後的樣子（頁面進背景時用）。 */
    freeze() { endDrag(false); stopSort(); api.settle(); },
    destroy() { sorting.forEach(clearTimeout); box.removeEventListener('touchmove', hold); for (const [t, n, f] of on) t.removeEventListener(n, f); box.replaceChildren(); nodes.clear(); },
  };
  return api;
}
