import './table.css';
import { h, mount, onLeave } from './dom.js';
import { back } from './cards.js';
import { avatar } from './avatars.js';
import { levelText } from './practice.js';
import { roomBar, statusBar } from './lobby.js';
import { openSeat } from '../career.js';
import { SPREAD, wideFit } from './seat-fit.js';
/* 全程同一張牌桌。等候室、投票、牌局、結算都用這個場景，節點不會重建。
   getScene(app) → {
     root    整個畫面（data-phase = lobby|voting|playing|over）
     hud     上方房號列與連線狀態，由 update() 自己填，不必另外放 roomBar
     center  桌面中央，直接 append 自己的節點；離開該階段時自己 remove
     dock    下方木框操作區；沒有內容時自動收起
     arena   桌面範圍（座位與 center 都在裡面）
     layer   最上層、不擋點擊的特效層，座標等於視窗座標（籌碼、字幕、飛牌都放這）
     seatEl(pid)            該玩家的座位節點（自己也有），找不到回 null
     mark(pid, text, cls)   在座位上掛一個小牌子，例如 mark(3, '廢票', 'bad')；text 給空值就拿掉
     update(app)            依 members／seats／view 更新座位與房號列；只改有變的地方
     onTable(fn)            牌局結束、換到別的階段或場景收掉時，牌桌要做的清理（table.js 用）
   }
   mount()（首頁等其他畫面）會自動呼叫 destroyScene()。 */
let S = null;
export function slot(el, key, build) { // 內容沒變就不重建，按到一半的按鈕才不會被換掉
  if (el._key === key) return; el._key = key;
  const a = document.activeElement, id = el.contains(a) && a.dataset.testid;
  el.replaceChildren(...[build()].flat(Infinity).filter(Boolean));
  if (id) [...el.querySelectorAll('[data-testid]')].find(x => x.dataset.testid === id)?.focus({ preventScroll: true });
}
/** 輪到自己時下方按鈕變多，桌面會變矮。同一個視窗大小取最矮的那次來選排法，座位才不會每一輪換位子。 */
function steady(H, key) {
  const s = S; if (s.fitKey !== key) { s.fitKey = key; s.low = Infinity; }
  clearTimeout(s.lowTimer); s.lowTimer = setTimeout(() => { if (S === s && s.fitKey === key) s.low = Math.min(s.low, s.arena.clientHeight); }, 300); // 等版面停下來才記
  return Math.min(s.low, H);
}
function place() {
  const W = S.arena.clientWidth, H = S.arena.clientHeight, wide = W >= 700, k = S.order.length - 1, playing = ['playing', 'over'].includes(S.root.dataset.phase), pos = [];
  if (!W || k < 0) return;
  const many = k > 5, fit = wide ? wideFit(k, W, steady(H, `${W},${innerHeight},${k},${playing}`), playing) : null, kind = fit?.kind, sw = fit?.sw ?? (many ? 66 : 78), sh = fit?.sh ?? (many ? 62 : 74), gap = wide ? 16 : 9, m = wide ? Math.max(38, W / 2 - 590) : 5, y0 = wide ? 8 : 3;
  let px, pt, mine = [wide ? m + 20 + (k > 5 ? sw + 26 : 0) : 6, H - sh - (wide ? 4 : 2)]; // 自己：左下角
  if (!wide && !playing) {
    const per = Math.min(5, Math.floor((W - 10) / sw)), rows = Math.ceil(k / per) || 0;
    for (let i = 0; i < k; i++) { const r = Math.floor(i / per), n = Math.min(per, k - r * per), d = i % per - (n - 1) / 2; pos.push([W / 2 + d * Math.min((W - 10 - sw) / Math.max(1, n - 1), sw * 1.25) - sw / 2, y0 + r * (sh + gap) + (rows === 1 ? d * d * 4 : 0)]); }
    px = 12; pt = y0 + rows * (sh + gap) + (rows === 1 && k > 2 ? 8 : 0);
  } else if (kind === 'flank') { // 外側低、內側高，順著桌緣的弧線
    const left = Math.ceil((k + 1) / 2), right = k + 1 - left, x0 = m + 14, step = Math.min(sw + 12, (W / 2 - x0 - 60) / left);
    const y = (i, n) => Math.max(0, H - sh - 4 - Math.min(56, Math.max(0, H - sh - 12)) * (n > 1 ? i / (n - 1) : 0));
    for (let i = 1; i < left; i++) pos.push([x0 + i * step, y(i, left)]);
    for (let i = right - 1; i >= 0; i--) pos.push([W - x0 - sw - i * step, y(i, right)]);
    mine = [x0, y(0, left)]; px = x0 + left * step + 4; pt = 4;
  } else {
    const [l, t, r] = SPREAD[k] || [Math.floor(k / 3), k - 2 * Math.floor(k / 3), Math.floor(k / 3)], top = t ? y0 + sh + (many ? 6 : wide ? 0 : 4) : y0 + (wide ? 44 : 12);
    const side = l === 1 && t ? Math.min(H * .32, top + H * .12) : top, one = wide ? Math.max(y0, Math.min(side, H - 2 * sh - 10)) : side, span = Math.min(W - 2 * m, wide ? 720 : W - 8), step = l > 1 ? Math.min(sh + gap + 8, (H - top - sh) / (l - 1)) : 0;
    for (let i = l - 1; i >= 0; i--) pos.push([m + (wide ? 14 : 0), l === 1 ? one : top + i * step]);
    for (let i = 0; i < t; i++) pos.push([W / 2 + (i - (t - 1) / 2) * (t > 1 ? Math.min((span - sw) / (t - 1), sw * 1.75) : 0) - sw / 2, y0]);
    for (let i = 0; i < r; i++) pos.push([W - m - sw - (wide ? 14 : 0), l === 1 ? one : top + i * step]);
    px = l ? m + sw + (wide ? 34 : 4) : wide ? 60 : 12; pt = t ? y0 + sh + 6 : y0 + 8;
  }
  pos.unshift(mine); S.root.classList.toggle('snug', wide && sh < 92); S.root.classList.toggle('flank', kind === 'flank'); // 座位縮小時，名牌與牌背也用小的
  for (const [n, v] of [['--sw', sw], ['--sh', sh], ['--pt', pt], ['--px', px]]) S.root.style.setProperty(n, `${Math.round(v)}px`);
  S.order.forEach((pid, i) => {
    const st = S.seats.get(pid).li.style, first = !st.transform; if (first) st.transition = 'none'; // 剛入座的直接就位，之後換位子才滑動
    st.transform = `translate(${Math.round(pos[i][0])}px,${Math.round(pos[i][1])}px)`; if (first) { S.seats.get(pid).li.getBoundingClientRect(); st.transition = ''; }
  });
}
function makeSeat(pid) {
  const s = { pid, marks: {} };
  s.li = h('li', { class: 'seat', 'data-pid': String(pid) }, s.pose = h('div', { class: 'pose', role: 'button', tabindex: '0', 'aria-label': '看名片', onclick: () => openSeat(pid), onkeydown: e => { if (e.key === 'Enter') openSeat(pid); } }),
    s.stack = h('div', { class: 'stack' }, s.backs = h('span', { class: 'backs' }, back(), back(), back()), h('span', { class: 'left' }, s.num = h('span', {}), h('small', {}, '張'))),
    s.name = h('b', {}), s.chips = h('div', { class: 'chips' }));
  return s;
}
function update(app) {
  const l = app.lobby; if (!l || !S) return;
  const table = ['playing', 'over'].includes(l.phase) && !!app.view && l.seats?.includes(l.me), v = table ? app.view : null, r = S.root;
  if (!table) offTable();
  if (r.dataset.phase !== l.phase) { r.dataset.phase = l.phase; S.dirty = true; }
  slot(S.hud, JSON.stringify([l.code, l.hostId, l.me, l.phase, app.status]), () => [roomBar(app), statusBar(app)]);
  const ring = table ? l.seats : l.members.filter(m => !m.gone).map(m => m.pid), at = Math.max(0, ring.indexOf(l.me)), order = ring.map((_, i) => ring[(at + i) % ring.length]);
  if (order.join() !== S.order.join()) {
    for (const [pid, s] of S.seats) if (!order.includes(pid)) { s.li.remove(); S.seats.delete(pid); }
    for (const pid of order) if (!S.seats.has(pid)) S.seats.set(pid, makeSeat(pid));
    S.list.append(...order.map(p => S.seats.get(p).li)); S.order = order; S.dirty = true;
  }
  for (const [pid, s] of S.seats) {
    const m = l.members.find(x => x.pid === pid), i = l.seats?.indexOf(pid), off = !m?.connected, quit = !!m?.quit, turn = v?.phase === 'playing' && v.turn === i && !v.window, me = pid === l.me;
    const place = v?.order ? v.order.indexOf(i) + 1 : 0, last = place && v.phase === 'over' && place === v.counts.length; // 出完的名次
    s.li.className = `seat${place && !last ? ' out' : ''}${me ? ' me' : ''}${turn ? ' turn' : ''}${off ? ' off' : ''}${v ? ' in-game' : ''}${m?.quit ? ' quit' : ''}`;
    turn ? s.li.setAttribute('aria-current', 'true') : s.li.removeAttribute('aria-current');
    slot(s.pose, `${m?.avatar}`, () => avatar(m?.avatar, pid));
    slot(s.tag ??= s.li.insertBefore(h('span', {}), s.name), m?.bot ?? '', () => m?.bot && h('small', { class: `bot-tag ${m.bot}`, tid: 'bot' }, `電腦 ${levelText(m.bot)}`));
    const name = m?.name || `玩家 ${i + 1}`; if (s.name.textContent !== name) s.name.textContent = name;
    if (!v) s.num.textContent = '';
    slot(s.chips, JSON.stringify([place, quit, v?.phase, v && v.dealer === i, off, v?.passed?.[i], !v && pid === l.hostId, !v && m?.ready, s.marks]), () => [
      place > 0 && h('small', { class: `chip rank r${last ? 'x' : place}`, tid: 'rank' }, `第 ${place} 名`), !v && pid === l.hostId && h('small', { class: 'chip host' }, '房主'), v?.phase === 'playing' && v.dealer === i && h('small', { class: 'dealer', tid: 'dealer', 'aria-label': me ? '你是這局的發牌者' : '發牌者' }, '發牌'),
      quit && !place && h('small', { class: 'chip proxy', tid: 'proxy' }, '代打'), off ? h('small', { class: 'chip bad' }, '斷線') : v?.passed?.[i] && !place && v.phase === 'playing' ? h('small', { class: 'chip' }, '不出') : null,
      s.marks.text && h('small', { class: `chip ${s.marks.cls || ''}` }, s.marks.text)]);
  }
  if (S.dirty) { S.dirty = false; place(); }
}
function offTable() { const f = S.tableEnd; S.tableEnd = null; f?.(); }
export function getScene(app) {
  if (S && S.root.isConnected) return S.api;
  if (S) destroyScene();
  const hud = h('div', { class: 'top' }), list = h('ol', { class: 'seats' }), center = h('section', { class: 'center' }), arena = h('main', { class: 'arena' }, list, center), dock = h('div', { class: 'controls' }), layer = h('div', { class: 'layer', 'aria-hidden': 'true' });
  const root = h('div', { class: 'tableview' }, h('div', { class: 'desk' }), hud, arena, dock, layer);
  root.addEventListener('scroll', () => { root.scrollTop = root.scrollLeft = 0; }); // 舊瀏覽器沒有 overflow:clip 時，防止整張桌子被捲走
  mount(root);
  const ro = new ResizeObserver(() => S && place());
  S = { root, hud, list, center, arena, dock, layer, ro, seats: new Map(), order: [], dirty: true };
  S.api = { root, hud, center, dock, arena, layer, update, place, seat: pid => S?.seats.get(pid) ?? null, seatEl: pid => S?.seats.get(pid)?.li ?? null,
    mark(pid, text, cls) { const s = S?.seats.get(pid); if (s) { s.marks = text ? { text, cls } : {}; update(app); } }, onTable: fn => { S.tableEnd = fn; } };
  ro.observe(arena); onLeave(destroyScene); update(app);
  return S.api;
}
export function destroyScene() {
  if (!S) return; const s = S;
  offTable(); S = null; clearTimeout(s.lowTimer); s.ro.disconnect(); s.root.remove();
}
