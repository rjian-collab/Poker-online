// 動畫工具：只動 transform 和 opacity。姿勢 pose = { x, y, r 角度, s 縮放 }，座標是牌的中心。
const DOC = typeof document === 'undefined' ? null : document, still = DOC && matchMedia('(prefers-reduced-motion:reduce)');
/** 直接到位：使用者要求減少動態，或頁面在背景（回前景時不補播）。 */
export const reduced = () => !!DOC && (still.matches || DOC.hidden);
/** 省電模式：<html class="lite">，隨時可以切換。 */
export const lite = () => !!DOC && DOC.documentElement.classList.contains('lite');
/** 中階：手機記憶體或核心少時自動加上 <html class="mid">，粒子和陰影減量。 */
export const mid = () => !!DOC && DOC.documentElement.classList.contains('mid');
if (DOC && (navigator.deviceMemory <= 4 || navigator.hardwareConcurrency <= 4)) DOC.documentElement.classList.add('mid');
const away = new Set();
/** 頁面轉到背景時呼叫 fn，讓演出立刻收尾；回傳取消函式。 */
export const onHide = fn => { away.add(fn); return () => away.delete(fn); };
DOC?.addEventListener('visibilitychange', () => {
  if (!DOC.hidden) return;
  for (const f of [...away]) f();
  for (const a of DOC.getAnimations()) try { a.finish(); } catch { a.cancel(); }
});
export const tf = p => `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px) rotate(${(p.r || 0).toFixed(2)}deg) scale(${(p.s ?? 1).toFixed(3)})`;
export const OUT = 'cubic-bezier(.2,.75,.25,1)', BOTH = 'cubic-bezier(.45,.05,.3,1)';
const live = new WeakMap();
/** 畫面上此刻的 transform；沒有在動就用目標值，避免強制重算樣式。 */
export const now = el => live.has(el) ? getComputedStyle(el).transform : el.style.transform;
export const halt = el => { const a = live.get(el); if (a) { live.delete(el); a.cancel(); } };
/** 從目前位置移到 to，途中可再改目標。from 指定起點；via 中途點；hide 表示延遲期間先藏起來。 */
export function go(el, to, { dur = 240, delay = 0, ease = OUT, from, start, via, hide } = {}) {
  if (lite()) { dur = Math.min(dur, 160); delay = Math.min(delay, 60); via = null; }
  const a = from ? tf(from) : start ?? now(el);
  halt(el);
  el.style.transform = el._to = tf(to); // 瀏覽器會改寫 style 字串，比對目標要用自己記的
  if (!dur || !a || reduced()) return null;
  const k = [{ transform: a }, via && { transform: tf(via), offset: .42 }, { transform: tf(to) }].filter(Boolean);
  if (hide) { k[0].opacity = 0; k.splice(1, 0, { transform: a, opacity: 1, offset: .01 }); k.at(-1).opacity = 1; }
  const an = el.animate(k, { duration: dur, delay, easing: ease, fill: 'backwards' });
  live.set(el, an);
  an.onfinish = () => { if (live.get(el) === an) live.delete(el); };
  return an;
}
/** 翻面：el 內層 .fl 橫向壓扁再打開，中途把牌背換掉。up=false 時相反。 */
export function flip(el, makeBack, { delay = 0, dur = 220, up = true } = {}) {
  const fl = el.querySelector('.fl');
  let bk = fl.querySelector('.back');
  if (reduced() || lite()) { if (up) bk?.remove(); else if (!bk) fl.append(makeBack()); return; }
  if (!bk) fl.append(bk = makeBack());
  const opt = { duration: dur, delay, fill: 'both' };
  const a = fl.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(.04)', offset: .5 }, { transform: 'scaleX(1)' }], { duration: dur, delay });
  const b = bk.animate(up ? [{ opacity: 1 }, { opacity: 1, offset: .5 }, { opacity: 0, offset: .501 }, { opacity: 0 }] : [{ opacity: 0 }, { opacity: 0, offset: .5 }, { opacity: 1, offset: .501 }, { opacity: 1 }], opt);
  b.onfinish = () => { if (up) bk.remove(); b.cancel(); }; // 用完就放掉，不留著 fill
  return a;
}
/** 一段可以隨時跳到結尾的演出：計時器加上收尾函式。 */
export class Scene {
  constructor(end) { this.end = end; this.ids = []; this.done = false; }
  at(ms, fn) { this.ids.push(setTimeout(() => { if (!this.done) fn(); }, ms)); }
  every(ms, fn) { const id = setInterval(fn, ms); this.ids.push(id); }
  finish() { if (this.done) return; this.done = true; for (const i of this.ids) { clearTimeout(i); clearInterval(i); } this.end?.(); }
}
/** 交錯洗牌（riffle）：兩疊分開，內角相對，一張張落進中間再收攏。nodes 由下到上。 */
export function riffle(nodes, c, w, ms = 1200) {
  const n = nodes.length;
  nodes.forEach((el, i) => {
    const left = i % 2 === 0, side = left ? -1 : 1, k = Math.floor(i / 2), t = .34 + .4 * i / n;
    const rest = { x: c.x, y: c.y - i * .7, r: 0 }, cut = { x: c.x + side * w * .78, y: c.y + 6 - k * 1.6, r: side * -9 };
    el.style.zIndex = i;
    el.style.transform = tf(rest);
    el.animate([
      { transform: tf({ ...c, y: c.y - (left ? k : n / 2 + k) * .7 }), easing: BOTH }, { transform: tf(cut), offset: .2 },
      { transform: tf(cut), offset: t, easing: 'ease-in' }, { transform: tf({ x: c.x + side * w * .3, y: c.y - i * 1.1, r: side * -3 }), offset: t + .1 },
      { transform: tf({ x: c.x + side * w * .3, y: c.y - i * 1.1, r: side * -3 }), offset: .86, easing: BOTH }, { transform: tf(rest) },
    ], { duration: ms, fill: 'backwards' });
  });
}
