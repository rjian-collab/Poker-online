/* 玩家名片。
   playerCard(profile, { size, animate, extra, no, photo }) → Element
     full   直式大名片，可拖曳傾斜、點一下翻面；元素上有 enter()、flip(to)、stop()
     banner 橫式名片，高度用 CSS 變數 --bh、寬度填滿容器；extra 是右側文字、no 是名次
   winnerCard(profile) → 結算面板上方的勝利名片，放進畫面後自己演一次。
   名片框有兩款（profile.frame）：ab＝邊緣光＋雙細線、文字置中；ac＝邊緣光＋內凹角＋淡金細線、文字靠左。
   材質是雲母底加毛玻璃：框邊與光暈的顏色取自名片上的圖（--img）。
   主圖是一張方形照片：玩家上傳的圖，沒有就用座位上的小人（都由 avatars.js 的 avatar() 決定）。photo:false 一律用小人，排行榜用。
   光暈與模糊都是靜止的；動畫只有淡入與位移，演完就取消。 */
import './card3.css';
import { h } from './dom.js';
import { avatar, avatarOf, faceOf } from './avatars.js';
import { reduced, lite, onHide } from './motion.js';
import { achievementBadge } from './badges.js';
import { TITLES } from '../achievements.js';
const url = import.meta.glob('./img/face/*.webp', { eager: true, query: '?url', import: 'default' });
export const art = n => url[`./img/face/${n}`];
export const still = () => reduced() || lite();
/** 名字大約佔幾個全形字寬，用來算字級，不必量版面。 */
export const units = s => Math.max(2, [...String(s)].reduce((n, c) => n + (c.charCodeAt(0) > 0x2e7f ? 1.03 : /[mwMW@%]/.test(c) ? 1.06 : /[A-Z0-9]/.test(c) ? .7 : /[ilj.,' 1]/.test(c) ? .36 : .6), .15));
/** 太長的英文名字折成兩行（優先在空格斷開），字才不會小到看不清楚。 */
export function nameEl(p, cls = '', max = 11) { // max：超過幾個字寬就折行
  const s = p.name || '玩家', c = [...s]; let parts = [s];
  if (units(s) > max) { const mid = c.length / 2, gaps = c.flatMap((x, i) => (x === ' ' ? [i] : [])).sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid)), k = Math.abs(gaps[0] - mid) < mid * .6 ? gaps[0] : Math.ceil(mid); parts = [c.slice(0, k).join('').trim(), c.slice(k).join('').trim()]; }
  return h('b', { class: `c3-name ${cls}${parts[1] ? ' two' : ''}`, style: `--n:${Math.max(...parts.map(units)).toFixed(2)}`, 'aria-label': s }, parts.map(t => h('span', {}, t)));
}
export const levelName = p => ({ easy: '簡單', normal: '普通', hard: '困難' }[p.bot] || '普通');
export const titleOf = p => (p.bot ? `${levelName(p)}電腦` : TITLES.find(t => t.id === p.title)?.name ?? TITLES[0].name);
/** 玩家的方形照片。big：用大張的小人圖；自己的名片帶 id，用 'me' 取自己的圖。 */
export function picture(p, { big = true, photo = true } = {}) {
  const pid = photo && !p.bot ? p.pid ?? (p.id ? 'me' : null) : null, a = avatar(p.avatar, pid), s = a.style;
  if (big) { s.backgroundImage = `url(${art(`${avatarOf(p.avatar).id}.webp`)})`; s.backgroundSize = 'cover'; s.backgroundPosition = '50% 50%'; }
  return h('span', { class: 'c3-pic' }, a);
}
export const print = (p, o) => h('div', { class: 'c3-print' }, picture(p, o));
/** 補齊缺的欄位。 */
export const dress = profile => ({ frame: 'ab', level: 1, xp: 0, xpNext: 60, ...profile });
export const styleOf = p => (!p.bot && p.frame === 'ac' ? 'ac' : 'ab');
export const subLine = p => h('span', { class: 'c3-sub' }, h('i', { class: 'lv' }, p.bot ? '電腦' : `${p.level ?? 1} 級`), h('i', { class: 'ti' }, p.bot ? levelName(p) : titleOf(p)));
export const icon = d => { const s = h('span', { class: 'c3-ico', 'aria-hidden': 'true' }); s.innerHTML = `<svg viewBox="0 0 24 24"><path d="${d}"/></svg>`; return s; };

// ---- 名片框 ----
/** 凹角外形（px）：四角是圓心在卡片角上、半徑 r 的內凹弧；i 是往內縮的距離。 */
export function notch(w, h, r, i = 0) {
  const R = r + i, a = +Math.sqrt(R * R - i * i).toFixed(2), x = n => +n.toFixed(2);
  return `M${a} ${i}H${x(w - a)}A${R} ${R} 0 0 0 ${x(w - i)} ${a}V${x(h - a)}A${R} ${R} 0 0 0 ${x(w - a)} ${x(h - i)}H${a}A${R} ${R} 0 0 0 ${i} ${x(h - a)}V${a}A${R} ${R} 0 0 0 ${a} ${i}Z`;
}
/** 凹角的尺寸跟著實際卡片大小算。大名片以寬 320 為基準（樣板），小卡依短邊。 */
function cut(face) {
  const w = face.offsetWidth, ht = face.offsetHeight; if (!w || !ht) return;
  const big = face.dataset.size === 'full', r = big ? w / 320 * 20 : Math.max(8, Math.min(w, ht) * .13), line = big ? w / 320 * 8 : Math.max(4, r * .4), o = big ? 4 : 3;
  const set = (k, v) => face.style.setProperty(k, v);
  set('--clip', `path('${notch(w, ht, r)}')`); set('--halo', `path('${notch(w + o * 2, ht + o * 2, r)}')`); set('--ring', `path(evenodd,'${notch(w, ht, r)} ${notch(w, ht, r, 2)}')`);
  const pic = face.querySelector('.c3-pic'); if (pic?.offsetWidth) set('--pclip', `path('${notch(pic.offsetWidth, pic.offsetHeight, r / 2)}')`);
  const svg = face.querySelector(':scope>.cf-gold'); if (svg) { svg.setAttribute('viewBox', `0 0 ${w} ${ht}`); svg.firstChild.setAttribute('d', notch(w, ht, r, +line.toFixed(2))); }
}
const watch = typeof ResizeObserver === 'function' ? new ResizeObserver(list => list.forEach(e => cut(e.target))) : null;
const part = (cls, ...kids) => h('i', { class: cls, 'aria-hidden': 'true' }, kids);
/** 把框的各層套到一張卡面上：光暈、毛玻璃（雲母＋顆粒）、框邊的光，最上面是線。 */
export function frame(face, p, size) {
  const ac = styleOf(p) === 'ac'; face.dataset.size = size; face.classList.add('cf', ac ? 'st-ac' : 'st-ab');
  face.prepend(...(ac ? [part('cf-glow g2', part('cf-cut', part('cf-img'))), part('cf-glow g1', part('cf-cut', part('cf-img')))] : [part('cf-halo cf-img')]),
    part('cf-glass', part('cf-mica cf-img'), part('cf-grain')), part('cf-rim', part('cf-img'), part('cf-shine')));
  if (ac) { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('class', 'cf-gold'); s.setAttribute('aria-hidden', 'true'); s.append(document.createElementNS('http://www.w3.org/2000/svg', 'path')); face.append(s); watch?.observe(face); }
  else face.append(part('cf-l1'), part('cf-l2'));
  return face;
}
/** 框的顏色來自名片上的圖；上傳的圖晚一點才到時跟著換。 */
export function tint(el, p, photo = true) {
  const set = () => { const pid = photo && !p.bot ? p.pid ?? (p.id ? 'me' : null) : null, a = avatarOf(p.avatar); el.style.setProperty('--img', `url("${faceOf(pid) ?? art(`${a.id}.webp`)}")`); el.style.setProperty('--bg', a.bg); };
  set(); el.addEventListener('face', set); return el;
}

/** 把一組動畫收在一起：可以一次停掉，頁面進背景時也會停，結束後全部放掉。 */
export function reel() {
  const runs = new Set(), ids = new Set();
  const r = {
    run(el, frames, o) { if (!el) return; const a = el.animate(frames, { duration: 400, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards', ...o }); runs.add(a); a.onfinish = () => { runs.delete(a); if (a.effect?.getTiming().fill !== 'both') a.cancel(); }; return a; },
    at(ms, fn) { const id = setTimeout(() => { ids.delete(id); fn(); }, ms); ids.add(id); },
    stop() { off(); ids.forEach(clearTimeout); ids.clear(); runs.forEach(a => a.cancel()); runs.clear(); },
  };
  const off = onHide(() => r.stop());
  return r;
}
const row = (k, v) => h('div', {}, h('dt', {}, k), h('dd', {}, String(v)));
const rate = g => (g?.games ? `${g.winRate ?? Math.round(g.wins / g.games * 100)}%` : '－');

function front(p, o) {
  const s = p.stats || {};
  return frame(h('div', { class: 'c3-face c3-front' },
    h('div', { class: 'c3-in' },
      print(p, o),
      h('div', { class: 'c3-slots c3-front-slots' }, (p.badges ?? []).slice(0, 3).map(id => achievementBadge(id))),
      nameEl(p),
      subLine(p),
      h('dl', { class: 'c3-nums' }, row('勝場', s.wins ?? 0), row('勝率', rate(s)), row('最高連勝', s.bestStreak ?? 0)))), p, 'full');
}
function backFace(p) {
  const s = p.stats || {}, b = (p.badges ?? []).slice(0, 3), pct = Math.min(1, (p.xp || 0) / (p.xpNext || 1));
  const group = (name, list) => h('section', {}, h('h4', {}, name), h('dl', {}, list.map(([k, v]) => row(k, v ?? 0))));
  return frame(h('div', { class: 'c3-face c3-back' },
    h('div', { class: 'c3-in' },
      h('header', {}, h('div', {}, h('b', {}, p.bot ? '電腦' : `${p.level ?? 1} 級`), h('small', {}, p.bot ? levelName(p) : p.xp >= p.xpNext ? '已滿級' : `經驗 ${p.xp} / ${p.xpNext}`)), h('span', { class: 'c3-track', role: 'img', 'aria-label': `等級 ${p.level}，經驗 ${p.xp} / ${p.xpNext}` }, h('i', { style: `transform:scaleX(${pct.toFixed(3)})` }))),
      b.length > 0 && h('div', { class: 'c3-slots' }, b.map(id => achievementBadge(id))),
      h('dl', { class: 'c3-total' }, [['總局數', s.games ?? 0], ['勝場', s.wins ?? 0], ['勝率', rate(s)], ['連勝中', s.streak ?? 0]].map(([k, v]) => row(k, v))),
      group(`大老二　${s.bigtwo?.wins ?? 0} 勝 / ${s.bigtwo?.games ?? 0} 局`, [['胡', s.bigtwo?.fullhouse], ['鐵支', s.bigtwo?.quads], ['同花順', s.bigtwo?.straightflush]]),
      group(`吹牛　${s.bluff?.wins ?? 0} 勝 / ${s.bluff?.games ?? 0} 局`, [['抓到', s.bluff?.caught], ['騙過', s.bluff?.fooled], ['被抓', s.bluff?.busted]]),
      s.solo?.games > 0 && h('p', {}, `單人練習 ${s.solo.wins} 勝 / ${s.solo.games} 局`))), p, 'full');
}
function full(p, { animate = true, flipable = true, photo } = {}) {
  let R = null, side = 0, busy = false;
  const rl = () => (R ??= reel());
  const tilt = h('div', { class: 'c3-tilt' }, front(p, { photo }));
  const el = h('div', { class: `c3 c3-full st-${styleOf(p)}`, role: flipable ? 'button' : 'img', tabindex: flipable ? '0' : null, 'aria-label': `${p.name || '玩家'}的名片，${titleOf(p)}，等級 ${p.level ?? 1}${flipable ? '。按一下翻面看戰績' : ''}` }, tilt);
  tint(el, p, photo);
  el.stop = () => { R?.stop(); R = null; };
  /** 登場：淡入、往上一點點。之後完全靜止。 */
  el.enter = () => {
    el.stop(); if (still()) return; const r = rl();
    r.run(tilt, [{ transform: 'translateY(4%)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 300 });
  };
  /** 翻面。同一時間只有一面在畫面上，不多佔記憶體。 */
  el.flip = (to = 1 - side) => {
    if (busy || to === side) return; const swap = () => { side = to; tilt.replaceChildren(side ? backFace(p) : front(p, { photo })); el.classList.toggle('flipped', !!side); el.dispatchEvent(new CustomEvent('flip', { detail: side })); };
    el.stop(); if (still()) return swap();
    busy = true; const d = to ? 1 : -1, a = tilt.animate([{ transform: 'none' }, { transform: `rotateY(${d * 90}deg)` }], { duration: 150, easing: 'ease-in', fill: 'forwards' });
    a.finished.catch(() => {}).then(() => { swap(); a.cancel(); tilt.animate([{ transform: `rotateY(${-d * 90}deg)` }, { transform: 'none' }], { duration: 220, easing: 'ease-out' }).finished.catch(() => {}).then(() => { busy = false; }); });
  };
  // 傾斜：手指或滑鼠的位置決定角度，放開就回正並拿掉 3D 層
  let down = null, frame = 0, off = 0;
  const lean = e => {
    if (still() || busy) return; const b = el.getBoundingClientRect(), x = Math.max(-1, Math.min(1, (e.clientX - b.left) / b.width * 2 - 1)), y = Math.max(-1, Math.min(1, (e.clientY - b.top) / b.height * 2 - 1));
    cancelAnimationFrame(frame); clearTimeout(off);
    frame = requestAnimationFrame(() => { R?.stop(); R = null; el.classList.add('live'); tilt.style.transform = `rotateX(${(-y * 7).toFixed(1)}deg) rotateY(${(x * 9).toFixed(1)}deg)`; });
  };
  const level = () => { down = null; cancelAnimationFrame(frame); tilt.style.transform = ''; clearTimeout(off); off = setTimeout(() => el.classList.remove('live'), 260); };
  el.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
  el.addEventListener('pointermove', e => { if (e.pointerType === 'mouse' || down) lean(e); });
  for (const t of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(t, level);
  if (flipable) {
    let start; el.addEventListener('pointerdown', e => { start = [e.clientX, e.clientY]; });
    el.addEventListener('click', e => { if (!start || Math.hypot(e.clientX - start[0], e.clientY - start[1]) < 10) el.flip(); });
    el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.flip(); } });
  }
  if (animate) requestAnimationFrame(() => el.isConnected && el.enter());
  return el;
}
const fit = el => requestAnimationFrame(() => { if (el.isConnected && el.clientWidth) el.style.setProperty('--bw', `${el.clientWidth}px`); }); // 名字的字級要知道實際寬度
function banner(p, { width, extra, no, tag, photo } = {}) {
  const el = frame(h(tag || 'div', { class: 'c3 c3-banner', style: width ? `--bw:${Math.round(width)}px` : '' },
    h('div', { class: 'c3-in' },
      no !== undefined && h('b', { class: 'c3-no' }, String(no)),
      picture(p, { big: false, photo }),
      h('div', { class: 'c3-who' }, nameEl(p), subLine(p)),
      extra && h('small', { class: 'c3-end' }, extra))), p, 'small');
  tint(el, p, photo);
  if (!width) fit(el);
  return el;
}
export function playerCard(profile, opt = {}) {
  const p = dress(profile);
  return opt.size === 'banner' ? banner(p, opt) : full(p, opt);
}

/** 結算的勝利名片。畫面完成後不留任何動畫或合成層。 */
export function winnerCard(profile, { delay = 0 } = {}) {
  const p = dress(profile);
  const el = tint(frame(h('div', { class: 'c3 c3-win', tid: 'winner-card', 'aria-hidden': 'true' },
    h('div', { class: 'c3-in' }, print(p), h('div', { class: 'c3-who' }, h('strong', { class: 'win-word' }, '勝利'), nameEl(p), subLine(p)))), p, 'small'), p);
  fit(el); if (still()) return el;
  const r = reel();
  r.run(el, [{ transform: 'translateY(14px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 300, delay });
  return el;
}
