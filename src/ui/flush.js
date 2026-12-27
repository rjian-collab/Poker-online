// 同花順專屬動畫。影片（public/flush/花色.mp4）只錄背景、植株、花與落花；
// 實際打出的五張牌用影片同一顆鏡頭的軌跡（花色.json：每格每張牌的四角）貼在地上，叫牌字也是網頁畫的。
// 電腦和平板改播 花色-wide.mp4：同一顆鏡頭，四周多畫出來鋪滿畫面，牌和字的大小不變（見 flush-fit.js）；手機只會下載原本的小檔。
// 影片打出同花順時才下載；下載太慢、播不動、解不開，一律回報失敗，改用一般出牌字幕。點一下跳過。
// 減少動態與省電模式不會走到這裡。
import './flush.css';
import { h } from './dom.js';
import { card } from './cards.js';
import { mid } from './motion.js';
import { fit, useWide, VW, VH } from './flush-fit.js';
export const LOOK = { // 花色：[叫牌字顏色, 花瓣顏色]
  S: ['#ffd9de', ['#fbd6e0', '#ffeef2', '#f0aac0']], // 黑桃：櫻花
  H: ['#ffd2e0', ['#e282a4', '#f6c4d4', '#c45680']], // 紅心：牡丹
  D: ['#dfe8ff', ['#a0b0ec', '#c4bef4', '#96c8ec']], // 方塊：繡球
  C: ['#f4f2ea', ['#fcfcf4', '#e8ece2', '#ffffff']], // 梅花：梅
};
const WAIT = 2500, START = 1500, STALL = 1500, TEXT_AT = 5.75, HOLD = 900, OUTRO = 900, WIDE_WAIT = 3000, LIMIT = 4000, W = 200, H = 280;
export const flushTime = 6600 + HOLD + OUTRO; // 影片開始播之後的長度
const clamp = v => Math.max(0, Math.min(1, v)), ease = t => { t = clamp(t); return t * t * (3 - 2 * t); }, rnd = (a, b) => a + (b - a) * Math.random();

const loaded = new Map(); // 檔名（花色 或 花色-wide）→ Promise<{ url, track, wide }>；下載完留著，下次直接用
function load(suit, wide) {
  const name = wide ? `${suit}-wide` : suit;
  if (!loaded.has(name)) {
    const get = async (file, as) => { const r = await fetch(`/flush/${file}`); if (!r.ok) throw new Error(r.status); return r[as](); };
    const p = Promise.all([get(`${name}.mp4`, 'blob'), get(`${suit}.json`, 'json')]).then(([blob, track]) => ({ url: URL.createObjectURL(new Blob([blob], { type: 'video/mp4' })), track, wide }));
    p.catch(() => loaded.delete(name)); // 失敗的下次重抓
    loaded.set(name, p);
  }
  return loaded.get(name);
}
/** 把 W×H 的牌貼到四角 q（左上、右上、右下、左下）的 CSS matrix3d。 */
export function matrix([x0, y0, x1, y1, x2, y2, x3, y3]) {
  const dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3, det = dx1 * dy2 - dx2 * dy1 || 1e-6;
  const g = (sx * dy2 - dx2 * sy) / det, k = (dx1 * sy - sx * dy1) / det;
  const n = v => +v.toFixed(7);
  return `matrix3d(${[(x1 - x0 + g * x1) / W, (y1 - y0 + g * y1) / W, 0, g / W, (x3 - x0 + k * x3) / H, (y3 - y0 + k * y3) / H, 0, k / H, 0, 0, 1, 0, x0, y0, 0, 1].map(n)})`;
}

/**
 * ids：桌上由左到右的五張牌（鬼牌就是鬼牌，和桌面一樣）。table()：桌面上那五張牌的元素。
 * onEnd(ok)：只呼叫一次；ok=false 表示沒播成，呼叫端要改用一般字幕。回傳提早收掉用的函式。
 */
export function flush(layer, { suit, ids, who, face, text, table, delay = 0, onStart, onEnd }) {
  let root = null, video = null, done = false, raf = 0, frame = 0, watch = 0, hidden = [], resize = null;
  const timers = [], later = (fn, ms) => timers.push(setTimeout(fn, ms));
  function stop(ok = true) {
    if (done) return; done = true;
    timers.forEach(clearTimeout); clearInterval(watch); cancelAnimationFrame(raf); if (frame) video?.cancelVideoFrameCallback?.(frame);
    removeEventListener('keydown', skip); removeEventListener('resize', resize);
    hidden.forEach(e => { e.style.visibility = ''; });
    if (video) { video.pause(); video.removeAttribute('src'); video.load(); } // 釋放解碼器
    root?.remove();
    onEnd?.(ok);
  }
  const skip = () => stop(true), fail = () => stop(false);
  later(async () => {
    const wide = useWide(innerWidth, innerHeight, screen.width, screen.height), t0 = performance.now();
    const late = setTimeout(fail, wide ? WIDE_WAIT : WAIT); timers.push(late);
    let data; try { data = await (wide ? load(suit, true).catch(() => load(suit)) : load(suit)); } catch { return fail(); } // 寬版抓不到就用直式的
    clearTimeout(late); if (!done) try { play(data, data.wide ? LIMIT - (performance.now() - t0) : START); } catch (e) { console.warn(e); fail(); }
  }, delay);

  function play({ url, track, wide }, start) {
    let { k, left, top, gap } = fit(innerWidth, innerHeight, wide);
    const dim = h('div', { class: 'fl-dim' }), stage = h('div', { class: 'fl-stage', style: `left:${left}px;top:${top}px;transform:scale(${k})` });
    video = h('video', { class: 'fl-video' }); video.muted = video.defaultMuted = true; video.playsInline = true; video.preload = 'auto';
    video.setAttribute('muted', ''); video.setAttribute('playsinline', ''); video.setAttribute('webkit-playsinline', ''); video.setAttribute('aria-hidden', 'true');
    const cards = ids.map(id => h('div', { class: 'fl-card' }, card(id)));
    const name = h('div', { class: 'fl-name' }, h('small', {}, face, `${who}使用了`), h('strong', { style: `color:${LOOK[suit][0]}` }, `${text}！`));
    // 寬版的影片放在舞台外面、鋪滿視窗；超寬螢幕兩側不夠的部分，用影片邊緣的倒影糊開來補
    const side = wide && h('canvas', { class: 'fl-side' }), scene = wide && h('div', { class: 'fl-scene' }, side, video), pen = side && side.getContext('2d');
    if (wide) stage.append(...cards, name); else stage.append(video, ...cards, name);
    root = h('div', { class: 'flush', tid: 'callout', onclick: skip }, dim, scene, stage);
    const lay = () => {
      ({ k, left, top, gap } = fit(innerWidth, innerHeight, true));
      stage.style.cssText = `left:${left}px;top:${top}px;transform:scale(${k})`;
      video.style.cssText = `left:${(innerWidth - VW * k) / 2}px;top:${(innerHeight - VH * k) / 2}px;width:${VW * k}px;height:${VH * k}px`;
      video.classList.toggle('soft', gap > 1); side.hidden = gap <= 1;
      if (gap > 1) { side.width = Math.ceil(innerWidth / 16) + 8; side.height = Math.ceil(innerHeight / 16) + 8; } // 四周多 4 格，糊開後邊緣才不會變暗
    };
    const mirror = () => { // 1/16 大小就夠：左右各翻一份接在影片旁邊
      if (gap <= 1 || !video.videoWidth) return;
      const vw = VW * k / 16, vh = side.height, x = (innerWidth / 16 - vw) / 2 + 4;
      for (const [flip, at] of [[-1, x], [-1, x + 2 * vw], [1, x]]) { pen.setTransform(flip, 0, 0, 1, at, 0); pen.drawImage(video, 0, 0, vw, vh); }
    };
    if (wide) { lay(); addEventListener('resize', resize = () => { lay(); mirror(); }); }
    let quads = [];
    const paint = t => {
      quads = track[Math.min(track.length - 1, Math.max(0, Math.round(t * 24)))];
      cards.forEach((c, i) => { const q = quads[i]; c.style.visibility = q ? 'visible' : 'hidden'; if (q) c.style.transform = matrix(q); });
      name.classList.toggle('in', t >= TEXT_AT);
      if (wide) mirror();
    };
    const tick = () => { // 有 requestVideoFrameCallback 就跟著實際畫出來的那一格走，牌才不會和地面脫節
      if (video.requestVideoFrameCallback) frame = video.requestVideoFrameCallback((_, m) => { paint(m.mediaTime); tick(); });
      else raf = requestAnimationFrame(() => { paint(video.currentTime); tick(); });
    };
    video.addEventListener('error', fail);
    video.addEventListener('playing', () => {
      clearTimeout(late); root.classList.add('on'); onStart?.();
      later(() => { hidden = table(); hidden.forEach(e => { e.style.visibility = 'hidden'; }); }, 220); // 蓋住後才藏桌上的牌
      let last = -1, at = performance.now();
      watch = setInterval(() => { const t = video.currentTime; if (t !== last) { last = t; at = performance.now(); } else if (!video.ended && performance.now() - at > STALL) stop(true); }, 250); // 播到一半卡住：直接回到牌桌
    }, { once: true });
    video.addEventListener('ended', () => { clearInterval(watch); paint(video.duration); later(() => outro(), HOLD); }, { once: true });
    const late = setTimeout(fail, start); timers.push(late);
    layer.append(root); addEventListener('keydown', skip);
    paint(0); tick();
    video.src = url; video.play()?.catch(fail); // iPhone 低耗電模式會拒絕自動播放

    /** 收回牌桌：影片縮成一個圓收進五張牌，牌從地上飛回出牌區，花瓣落定淡出。 */
    function outro() {
      cancelAnimationFrame(raf); if (frame) video.cancelVideoFrameCallback?.(frame); removeEventListener('resize', resize);
      name.classList.remove('in');
      const from = quads.map(q => q || null), to = hidden.length === ids.length && hidden.every(e => e.isConnected) ? hidden.map(e => { // 桌上那張牌目前的中心、角度、大小 → 舞台座標的四角
        const b = e.getBoundingClientRect(), m = new DOMMatrix(getComputedStyle(e).transform), s = Math.hypot(m.a, m.b), a = Math.atan2(m.b, m.a), w = e.offsetWidth * s / k, t = w * 1.4;
        const cx = (b.left + b.width / 2 - left) / k, cy = (b.top + b.height / 2 - top) / k;
        return [[-w, -t], [w, -t], [w, t], [-w, t]].flatMap(([x, y]) => [cx + (x * Math.cos(a) - y * Math.sin(a)) / 2, cy + (x * Math.sin(a) + y * Math.cos(a)) / 2]);
      }) : null;
      const mean = (to || from).filter(Boolean), avg = o => mean.length ? mean.reduce((n, q) => n + (q[o] + q[o + 2] + q[o + 4] + q[o + 6]) / 4, 0) / mean.length : o ? 400 : 180, cx = avg(0), cy = avg(1);
      for (let i = 0, n = mid() ? 14 : 30; i < n; i++) {
        const p = h('i', { class: 'fl-petal', style: `background:${LOOK[suit][1][i % 3]}` }), x = rnd(10, 350), y = rnd(60, 330), x2 = cx + rnd(-120, 120), y2 = cy + rnd(-30, 80), r = rnd(-300, 300);
        stage.append(p);
        p.animate([{ opacity: 0, transform: `translate(${x}px,${y}px) rotate(0deg)` }, { opacity: 1, transform: `translate(${(x + x2) / 2 + rnd(20, 140)}px,${(y + y2) / 2 - rnd(0, 120)}px) rotate(${r / 2}deg)`, offset: .45 }, { opacity: 0, transform: `translate(${x2}px,${y2}px) rotate(${r}deg) scale(.6)` }], { duration: rnd(700, OUTRO + 200), delay: rnd(0, 150), easing: 'ease-in-out', fill: 'both' });
      }
      // 寬版：影片已經蓋滿整個畫面，直接拿掉底色；柔邊的圓收起來時，外面露出的就是牌桌
      const px = left + cx * k, py = top + cy * k, far = Math.hypot(Math.max(px, innerWidth - px), Math.max(py, innerHeight - py)) / .8;
      if (wide) dim.remove(); else dim.animate([{ opacity: 1 }, { opacity: 0 }], { duration: OUTRO * .8, fill: 'forwards' });
      const start = performance.now();
      const step = () => {
        const u = (performance.now() - start) / OUTRO, e = ease(u);
        if (wide) scene.style.webkitMaskImage = scene.style.maskImage = `radial-gradient(circle ${(far * (1 - e) ** 1.25 + 1).toFixed(1)}px at ${px.toFixed(1)}px ${py.toFixed(1)}px,#000 80%,#0000)`;
        else video.style.clipPath = `circle(${(760 * (1 - e) ** 1.25).toFixed(1)}px at ${cx.toFixed(1)}px ${cy.toFixed(1)}px)`;
        (scene || video).style.opacity = 1 - ease((u - .6) / .35);
        cards.forEach((c, i) => {
          if (!to) { c.style.opacity = 1 - e; return; }
          const a = from[i] || to[i], lift = Math.sin(clamp(u) * Math.PI) * 40;
          c.style.visibility = 'visible'; c.style.transform = matrix(a.map((v, j) => v + (to[i][j] - v) * ease(u * 1.15) - (j % 2 ? lift : 0)));
        });
        if (u < 1) raf = requestAnimationFrame(step); else stop(true);
      };
      step();
      later(() => stop(true), OUTRO + 600); // 畫面更新被暫停時的保險
    }
  }
  return stop;
}
