/* 開局登場：playIntro(app, profiles) → Promise，約 2 秒，點一下或按任意鍵跳過。
   每人一張小名片（用各自選的名片框），淡入、停一下，再移回各自的座位。profiles 的順序就是 app.lobby.seats 的順序；第 i 位也可以自帶 pid。 */
import './intro.css';
import { h } from './dom.js';
import { getScene } from './scene.js';
import { onHide, reduced, lite } from './motion.js';
import { dress, frame, nameEl, print, reel, subLine, tint } from './card3.js';
/** 每一張的位置。直向：四人以內一人一橫條，更多就兩欄直式；橫向與桌機：直式並排（六人以上分兩排）。 */
export function layout(n, W, H) {
  const land = W > H, g = 10;
  const cols = land ? (n > 5 && H > 560 ? Math.ceil(n / 2) : n) : n > 4 ? 2 : 1, rows = Math.ceil(n / cols), row = !land && cols === 1;
  const w = row ? Math.min(W - 28, 460) : Math.min((W - g * (cols + 1)) / cols, land ? 250 : 200);
  const h = row ? Math.min(132, (H - 90) / rows - g) : Math.min((H - 70) / rows - g, w * 1.420), cw = row ? w : Math.min(w, h / 1.300);
  return Array.from({ length: n }, (_, i) => {
    const r = Math.floor(i / cols), in_ = Math.min(cols, n - r * cols), total = in_ * cw + (in_ - 1) * g, top = (H - (rows * h + (rows - 1) * g)) / 2;
    return { x: (W - total) / 2 + (i % cols) * (cw + g), y: top + r * (h + g), w: cw, h, row, i };
  });
}
function tile(p, t) {
  const el = tint(frame(h('div', { class: `c3 in-tile${t.row ? ' row' : ''}`, style: `left:${t.x.toFixed(1)}px;top:${t.y.toFixed(1)}px;width:${t.w.toFixed(1)}px;height:${t.h.toFixed(1)}px;--w:${t.w.toFixed(0)}px;--h:${t.h.toFixed(0)}px` },
    h('div', { class: 'c3-in' }, print(p), h('div', { class: 'c3-who' }, nameEl(p, '', t.row ? 11 : 7), subLine(p)))), p, 'small'), p);
  el._t = t; el._c = [t.x + t.w / 2, t.y + t.h / 2]; return el;
}
export async function playIntro(app, profiles, { hold = 0 } = {}) {
  if (!profiles?.length || document.hidden) return;
  profiles = profiles.map(dress); const W = innerWidth, H = innerHeight, calm = reduced() || lite(), r = reel(), spots = layout(profiles.length, W, H), tiles = profiles.map((p, i) => tile(p, spots[i]));
  const root = h('div', { class: 'intro', tid: 'intro', role: 'button', 'aria-label': `登場：${profiles.map(p => p.name).join('、')}。點一下跳過` }, h('i', { class: 'in-back' }), tiles, h('span', { class: 'in-skip' }, '點一下跳過'));
  // 圖先解碼好再開演，才不會空著飛進來；網路慢時最多等 0.6 秒
  await Promise.race([Promise.all([...root.querySelectorAll('img')].map(i => i.decode().catch(() => {}))), new Promise(ok => setTimeout(ok, 600))]);
  if (document.hidden || (app?.lobby && app.lobby.phase !== 'playing')) return; // 等圖的時候牌局已經變了
  let end; const done = new Promise(ok => { end = ok; });
  let over = false, timer;
  const close = () => { if (over) return; over = true; clearTimeout(timer); off(); show(); removeEventListener('keydown', skip, true); r.stop(); root.remove(); end(); };
  // 登場蓋滿畫面時，底下的牌桌先不畫，省下一整份圖層；收尾前再放回來
  const under = document.getElementById('app'), show = () => { under.style.visibility = ''; };
  const off = onHide(close); let leaving = false;
  const skip = e => { if (e?.type === 'keydown' && ['Tab', 'Shift'].includes(e.key)) return; e?.preventDefault?.(); e?.stopPropagation?.(); if (leaving) return close(); if (calm) return close(); leave(true); };
  const seat = i => { const pid = profiles[i].pid ?? app?.lobby?.seats?.[i]; try { const el = getScene(app).seatEl(pid), b = el?.getBoundingClientRect(); return b?.width ? [b.left + b.width / 2, b.top + b.height * .42, b.width] : null; } catch { return null; } };
  function leave(fast) {
    if (leaving) return; leaving = true; show(); clearTimeout(timer); const ms = fast ? 220 : 400, to = tiles.map((_, i) => (app?.lobby ? seat(i) : null));
    r.run(root.querySelector('.in-back'), [{ opacity: 1 }, { opacity: 0 }], { duration: ms, fill: 'both' });
    tiles.forEach((el, i) => { const s = to[i] ?? [el._c[0], H / 2, 60], k = Math.max(.06, s[2] / Math.max(el._t.w, el._t.h)); r.run(el, [{ transform: 'none', opacity: 1 }, { opacity: 1, offset: .6 }, { transform: `translate(${(s[0] - el._c[0]).toFixed(0)}px,${(s[1] - el._c[1]).toFixed(0)}px) scale(${k.toFixed(3)})`, opacity: 0 }], { duration: ms, delay: fast ? 0 : i * 18, easing: 'cubic-bezier(.6,0,.8,.4)', fill: 'both' }); });
    timer = setTimeout(close, ms + (fast ? 0 : tiles.length * 18) + 10);
  }
  root.addEventListener('pointerdown', skip); addEventListener('keydown', skip, true);
  document.body.append(root);
  if (calm) { timer = setTimeout(close, 1500 + hold); return done; }
  const gap = Math.min(70, 420 / tiles.length);
  tiles.forEach((el, i) => { r.run(el, [{ transform: 'translateY(18px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 300, delay: i * gap }); });
  under.style.visibility = 'hidden';
  timer = setTimeout(() => leave(false), 1800 + hold);
  return done;
}
