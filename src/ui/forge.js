// 鐵支專屬動畫「百鍊成鋼」：四張併成一塊、燒紅、敲三下、淬火變鋼色。只動 transform／opacity。
// 畫在 360×640 的舞台上再整個縮放到螢幕大小；比舞台寬的螢幕（電腦、平板）另外鋪滿整個畫面的鍛造場 room()。點一下跳過。減少動態與省電模式不會走到這裡（改用一般字幕）。
import './forge.css';
import { h } from './dom.js';
import { card } from './cards.js';
import { mid } from './motion.js';
const SPEED = 1.125, END = 2700, CY = 320, X = [72, 126, 180, 234, 296];
export const forgeTime = END / SPEED; // 2.4 秒
// 狀聲詞：[字, 樣式, 左, 上, 字級, 開始, 長度]。兩下敲擊、一下重擊、淬火、成形
const WORDS = [['カン！', '', 22, 196, 54, 560, 320], ['カン！', '', 186, 212, 58, 880, 320], ['ガキン！', '', 62, 352, 68, 1220, 340], ['ジュウウ', 'cool', 28, 168, 46, 1540, 560], ['キィン', 'cool', 196, 236, 46, 1740, 460]];
const BLOWS = [560, 880, 1220], QUENCH = 1540;
const T = (x, y, s = 1, r = 0) => `translate(${x}px,${y}px) rotate(${r}deg) scale(${s})`;
const rnd = (a, b) => a + (b - a) * Math.random();
document.fonts?.load("900 50px 'Forge Mincho'", '鐵支').catch(() => {}); // 開桌時就先載好，第一次鐵支不會閃一下別的字

/** 舞台左右還空著一截才算寬螢幕；手機扣掉網址列後也只差一點，不算。 */
export const isWide = (w, h) => w > 480 * Math.min(w / 360, h / 640, 1.5);
/** 寬螢幕的背景：整個畫面的爐火、敲擊的光、飛到螢幕邊的火花、往兩側滾開的蒸氣。跟著舞台同一組拍子，墊在牌和字後面。 */
function room(el, an, root, k, less) {
  const W = innerWidth, H = innerHeight, cx = W / 2, cy = H / 2 - 108 * k, env = el(root, 'fg-room');
  const sheet = (cls, frames) => an(el(env, `fg-sheet ${cls}`), frames.map(([at, opacity, transform]) => ({ offset: at / END, opacity, ...(transform && { transform }) })), 0, END, 'linear');
  sheet('fg-dark', [[0, 0], [220, 1], [END - 300, 1], [END, 0]]);
  // 爐火從底邊升起，每敲一下就旺一點，淬火時熄掉，換成鋼的冷光
  sheet('fg-coal', [[0, 0, 'scaleY(.3)'], [420, .5, 'scaleY(.7)'], ...BLOWS.flatMap((t, j) => [[t, .55 + j * .06, `scaleY(${.74 + j * .06})`], [t + 70, .8 + j * .1, `scaleY(${.86 + j * .07})`]]), [QUENCH, .85, 'scaleY(.95)'], [QUENCH + 330, 0, 'scaleY(.6)'], [END, 0, 'scaleY(.6)']]);
  sheet('fg-cold', [[0, 0], [QUENCH, 0], [QUENCH + 300, 1], [END - 260, .85], [END, 0]]);
  const at0 = `left:${-W * .3}px;top:${cy - H * .85}px;width:${W * 1.6}px;height:${H * 1.7}px`; // 以敲擊點為中心的光，比畫面大才看不到邊
  const glow = (cls, frames) => { const n = el(env, `fg-sheet ${cls}`, at0); an(n, frames.map(([at, opacity, x]) => ({ offset: at / END, opacity, transform: `scaleX(${x})` })), 0, END, 'linear'); };
  glow('fg-warm', [[0, 0, .3], [150, 0, .3], [560, .7, .7], [1220, 1, 1], [QUENCH, .8, 1], [QUENCH + 260, 0, .8], [END, 0, .8]]);
  glow('fg-lit', [[0, 0, .8], ...BLOWS.flatMap((t, j) => [[t, 0, .8], [t + 50, .45 + j * .2, .9], [t + 300, 0, 1.1]]), [END, 0, 1]]);
  BLOWS.forEach((at, j) => {
    const d = W * (.8 + j * .2);
    if (!less || j === 2) an(el(env, 'fg-wave', `width:${d}px;height:${d}px;margin:${-d / 2}px`), [{ opacity: 0, transform: T(cx, cy, .15) }, { opacity: .35 + j * .15, transform: T(cx, cy, .35), offset: .2 }, { opacity: 0, transform: T(cx, cy, 1.1) }], at + 30, 520, 'ease-out');
    for (let i = 0, n = less ? 10 + j * 3 : 18 + j * 6; i < n; i++) { // 往兩側飛、受重力往下掉的長火花
      const side = i % 2 ? 1 : -1, up = rnd(-.7, .35), far = rnd(.45, 1.02) * cx, x = cx + side * 110 * k, y = cy + rnd(-30, 30) * k, dx = side * far, dy = up * far * .55, fall = rnd(60, 170) * k;
      const p = t => [x + dx * t, y + dy * t + fall * t * t], ang = t => Math.atan2(dy + 2 * fall * t, dx) * 57.3;
      an(el(env, 'fg-spark', `width:${rnd(26, 74) * k}px;height:${rnd(2, 4) * k}px`), [0, .3, .65, 1].map((t, m) => ({ opacity: [0, 1, .85, 0][m], transform: T(...p(t), [.4, 1, .75, .2][m], ang(t)), offset: [0, .2, .55, 1][m] })), at + rnd(0, 50), rnd(460, 760), 'ease-out');
    }
  });
  for (let i = 0, n = less ? 16 : 30; i < n; i++) { // 火星從底邊往上飄，多半在兩側
    const s = rnd(3, 6.5) * k, x = cx + (i % 2 ? 1 : -1) * rnd(.25, 1) * cx, y = H + 10, rise = rnd(.35, .9) * H, sway = rnd(-60, 60) * k;
    an(el(env, 'fg-ember', `width:${s}px;height:${s}px`), [{ opacity: 0, transform: T(x, y) }, { opacity: 1, transform: T(x + sway, y - rise * .3), offset: .3 }, { opacity: .8, transform: T(x + sway * .3, y - rise * .7, .8), offset: .7 }, { opacity: 0, transform: T(x + sway * 1.2, y - rise, .3) }], rnd(60, 950), rnd(850, 1250), 'linear');
  }
  for (let i = 0, n = Math.round((less ? 8 : 16) * Math.min(1.2, Math.max(.5, cx / k / 640))); i < n; i++) { // 淬火的蒸氣從鐵塊下方往兩側滾到底，越遠越淡越高
    const w = rnd(260, 420) * k, hh = w * rnd(.5, .7), side = i % 2 ? 1 : -1, go = (Math.floor(i / 2) + rnd(.3, 1.3)) / (n / 2) * cx, x = cx + side * 40 * k, y = cy + rnd(20, 130) * k, o = less ? rnd(.38, .55) : rnd(.28, .48);
    an(el(env, 'fg-steam', `width:${w}px;height:${hh}px;margin:${-hh / 2}px ${-w / 2}px`), [{ opacity: 0, transform: T(x, y, .25) }, { opacity: o, transform: T(x + side * go * .5, y, .75, side * 6), offset: .22 }, { opacity: o * .9, transform: T(x + side * go * .9, y - rnd(0, 30) * k, 1.15, side * 10), offset: .6 }, { opacity: 0, transform: T(x + side * go * 1.08, y - rnd(40, 120) * k, 1.6, side * 14) }], QUENCH + rnd(0, 120), rnd(900, 1040), 'ease-out');
  }
}

/** ids：四張同點在前、第五張在最後。回傳提早收掉用的函式。 */
export function forge(layer, { who, face, text, ids, delay = 0 }) {
  let root = null, timer = setTimeout(start, delay);
  function stop() { clearTimeout(timer); removeEventListener('keydown', stop); root?.remove(); root = null; }
  function start() {
    const less = mid(), k = Math.min(innerWidth / 360, innerHeight / 640, 1.5), runs = [];
    const el = (p, cls, css, ...kids) => { const n = h('div', { class: cls, style: css }, ...kids); p.append(n); return n; };
    const an = (n, frames, at, dur, easing = 'cubic-bezier(.2,.75,.25,1)', o) => runs.push(n.animate(frames, { delay: at, duration: dur, easing, fill: 'both', ...o }));
    const shake = (n, at, v, dur) => an(n, [0, v, -v * .8, v * .55, -v * .3, 0].map((d, i) => ({ transform: `translate(${d}px,${(i % 2 ? -d : d) * .6}px)` })), at, dur, 'linear', { fill: 'none', composite: 'add' });
    root = h('div', { class: 'forge', tid: 'callout', onclick: stop });
    an(el(root, 'fg-dim'), [{ opacity: 0 }, { opacity: 1, offset: .08 }, { opacity: 1, offset: .88 }, { opacity: 0 }], 0, END, 'linear');
    if (isWide(innerWidth, innerHeight)) room(el, an, root, k, less);
    const stage = el(root, 'fg-stage', `left:${innerWidth / 2 - 180}px;top:${innerHeight / 2 - 320}px;transform:scale(${k})`);
    const anvil = el(stage, 'fg-full', 'top:-108px;bottom:108px'); // 鐵塊往上讓出中央給叫牌字
    an(el(anvil, 'fg-heat'), [{ opacity: 0, transform: 'scale(.5)' }, { opacity: .9, transform: 'scale(.95)', offset: .3 }, { opacity: 1, transform: 'scale(1.2)', offset: .55 }, { opacity: 0, transform: 'scale(.8)' }], 150, 1500);
    const hand = el(anvil, 'fg-full');
    an(hand, [{ opacity: 0 }, { opacity: 1, offset: .08 }, { opacity: 1, offset: .9 }, { opacity: 0 }], 0, END, 'linear');
    ids.forEach((id, i) => {
      const at = el(hand, 'fg-at', `transform:${T(X[i], CY)}`), m = el(at, 'fg-mv'), c = card(id), four = i < 4;
      m.append(c);
      an(m, [{ transform: 'none' }, { transform: four ? `translateX(${180 - 40 * (1.5 - i) - X[i]}px)` : 'translateX(26px) rotate(14deg)' }], 80, 300);
      if (!four) return;
      an(el(c, 'fg-over fg-hot'), [{ opacity: 0 }, { opacity: 1, offset: .2 }, { opacity: 1, offset: .78 }, { opacity: 0 }], 280, 1450, 'linear');
      an(el(c, 'fg-over fg-steel'), [{ opacity: 0 }, { opacity: .85 }], 1560, 180);
    });
    [[560, 9], [880, 12], [1220, 18]].forEach(([at, v], j) => {
      an(el(anvil, 'fg-full fg-flash'), [{ opacity: 0 }, { opacity: .6 + j * .12, offset: .15 }, { opacity: 0 }], at, 200, 'linear');
      shake(anvil, at, v, 250);
      const d = 240 + j * 40;
      an(el(anvil, 'fg-ring', `width:${d}px;height:${d}px;margin:${-d / 2}px`), [{ opacity: 0, transform: T(180, CY, .1) }, { opacity: 1, transform: T(180, CY, .3), offset: .12 }, { opacity: 0, transform: T(180, CY, 2) }], at, 360, 'ease-out');
      for (let i = 0, n = less ? 10 + j * 4 : 20 + j * 8; i < n; i++) {
        const a = rnd(-Math.PI, Math.PI), far = rnd(90, 220), x = 180 + Math.cos(a) * 60, y = CY + Math.sin(a) * 30;
        an(el(anvil, 'fg-spark', `width:${rnd(10, 30)}px`), [{ opacity: 0, transform: T(x, y, .4, a * 57.3) }, { opacity: 1, transform: T(x + Math.cos(a) * far * .6, y + Math.sin(a) * far * .6, 1, a * 57.3), offset: .3 }, { opacity: 0, transform: T(x + Math.cos(a) * far, y + Math.sin(a) * far + 70, .3, Math.atan2(Math.sin(a) * far * .4 + 70, Math.cos(a) * far * .4) * 57.3) }], at + rnd(0, 30), rnd(300, 480), 'ease-out');
      }
    });
    WORDS.forEach(([text, cls, x, y, size, at, dur]) => an(el(anvil, `fg-word ${cls}`, `left:${x}px;top:${y}px;font-size:${size}px`, text), [{ opacity: 0, transform: 'scale(2) rotate(-12deg)' }, { opacity: 1, transform: 'scale(1) rotate(-6deg)', offset: .25 }, { opacity: 1, transform: 'scale(1.03) rotate(-6deg)', offset: .75 }, { opacity: 0, transform: 'scale(1.1) rotate(-6deg)' }], at, dur));
    for (let i = 0, n = less ? 9 : 16; i < n; i++) {
      const s = rnd(46, 100), x = rnd(70, 290);
      an(el(anvil, 'fg-steam', `width:${s}px;height:${s}px;margin:${-s / 2}px`), [{ opacity: 0, transform: T(x, CY + 40, .3) }, { opacity: .8, transform: T(x + rnd(-20, 20), CY - 30, 1), offset: .3 }, { opacity: 0, transform: T(x + rnd(-50, 50), CY - rnd(130, 210), 1.7) }], 1540 + rnd(0, 140), 560);
    }
    const name = el(stage, 'fg-name', '', h('small', {}, face, `${who}使用了`), h('strong', {}, `${text}！`));
    [...name.children].forEach((n, i) => an(n, [{ opacity: 0, transform: `translateX(${i ? 260 : -260}px)` }, { opacity: 1, transform: `translateX(${i ? -8 : 8}px)`, offset: .75 }, { opacity: 1, transform: 'none' }], 1340 + i * 80, 280));
    an(name, [{ opacity: 1 }, { opacity: 0 }], END - 180, 180, 'linear');
    for (const a of runs) a.playbackRate = SPEED;
    layer.append(root);
    addEventListener('keydown', stop);
    timer = setTimeout(stop, forgeTime);
  }
  return stop;
}
