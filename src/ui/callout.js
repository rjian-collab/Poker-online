// 出牌字幕：「大華使用了 7 胡！」。依稀有度 1–6 級換顏色與演出，只動 transform／opacity，不擋操作。
import { h } from './dom.js';
import { reduced, lite, mid } from './motion.js';
const TIER = { single: 1, pair: 1, triple: 2, ministraight: 2, twopair: 2, straight: 3, flush: 3, fullhouse: 4, quads: 5, straightflush: 6, dragon: 6 };
export const comboTier = type => TIER[type] || 1;
const TINT = { 4: ['#ff8fe0', '#fff', '#c65bff'], 5: ['#ffcf4a', '#ff7a1f', '#ff3b1f', '#fff3c0'], 6: ['#7df9ff', '#ff8af4', '#fff27a', '#8dff9e', '#fff'] };
export function callout(layer, desk, { tier, who, verb, text, face, box, els = [], ids = [], delay = 0, medal = false }) {
  const tint = medal ? ['#fff3c0', '#ffd76a', '#e5a93c', '#fff'] : TINT[tier], calm = reduced() || lite(), less = mid(), ms = callout.time[tier], runs = [], q = c => el.querySelector(c);
  const el = h('div', { class: `call t${tier}${medal ? ' medal' : ''}`, tid: medal ? 'medal' : 'callout' }, h('div', { class: 'call-at' }, h('i', { class: 'ring' }), h('div', { class: 'band' }, h('i', {})), h('p', {}, h('span', { class: 'who' }, face, `${who}${verb}${medal ? '' : ' '}`), h('strong', {}, `${text}！`))));
  // 光暈和壓暗墊在牌的下面，牌面才不會被染色
  const under = h('div', { class: `call under t${tier}${medal ? ' medal' : ''}` }, h('i', { class: 'veil' }), h('div', { class: 'call-at' }, h('i', { class: 'halo' })));
  q('.call-at').style.transform = `translate(${box.x}px,${box.y}px)`; under.lastChild.style.transform = `translate(${box.cards.x}px,${box.cards.y}px)`;
  layer.append(under, el);
  let timer = setTimeout(stop, delay + ms);
  let later; function stop() { clearTimeout(timer); clearTimeout(later); runs.forEach(a => a.cancel()); el.remove(); under.remove(); }
  if (calm) return stop;
  const run = (n, frames, o = {}) => { if (!n) return; const a = n.animate(frames, { duration: ms, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'both', ...o, delay: delay + (o.delay || 0) }); runs.push(a); return a; };
  q('.ring').style.marginTop = `${box.cards.y - box.y}px`;
  const p = q('p'), fade = { opacity: 0 }, faces = els.map(e => e.querySelector('.card'));
  if (tier < 4) run(p, [{ opacity: 0, transform: `translateX(-${20 + tier * 12}px)` }, { opacity: 1, transform: 'none', offset: .2 }, { opacity: 1, transform: 'none', offset: .8 }, { opacity: 0, transform: `translateX(${tier * 8}px)` }]);
  else run(p, [{ opacity: 0, transform: 'scale(2.4)' }, { opacity: 1, transform: 'scale(.92)', offset: 210 / ms }, { opacity: 1, transform: 'scale(1.04)', offset: 330 / ms }, { opacity: 1, transform: `scale(${tier === 6 ? 1.14 : 1.05})`, offset: .84 }, { ...fade, transform: 'scale(1.25)' }]);
  if (tier > 1) run(q('.band'), [{ opacity: 0, transform: 'scaleX(0)' }, { opacity: 1, transform: 'scaleX(1)', offset: .16 }, { opacity: 1, transform: 'scaleX(1)', offset: .8 }, { ...fade, transform: 'scaleX(1) scaleY(.2)' }]);
  if (tier === 2 || tier === 3) run(q('.band i'), [{ transform: 'translateX(-60vw) skewX(-20deg)' }, { transform: 'translateX(60vw) skewX(-20deg)' }], { duration: ms * .6, delay: ms * .15, easing: 'ease-in-out' });
  if (tier === 6) run(q('.band i'), [{ transform: 'translateX(-50%)' }, { transform: 'translateX(0)' }], { easing: 'linear' });
  if (tier >= 3) run(under.querySelector('.halo'), [{ opacity: 0, transform: 'scale(.6)' }, { opacity: 1, transform: 'scale(2)', offset: .25 }, { ...fade, transform: 'scale(2.7)' }]);
  if (tier >= 5) run(under.firstChild, [{ opacity: 0 }, { opacity: .5, offset: .15 }, { opacity: .5, offset: .75 }, fade]);
  const hit = tier === 4 ? 300 : 210;
  if (tier === 3) faces.forEach((f, i) => run(f, [{ transform: 'none' }, { transform: 'translateY(-22%) scale(1.06)' }, { transform: 'none' }], { duration: 300, delay: 60 + i * 95, fill: 'none', easing: 'ease-in-out' }));
  if (tier === 4) { // 三條和配從兩側撞在一起
    const cut = Math.max(1, ids.findIndex(c => c[0] !== ids[0]?.[0] && c[0] !== 'X' && ids[0]?.[0] !== 'X')) || 3;
    faces.forEach((f, i) => run(f, [{ transform: 'none' }, { transform: `translateX(${i < cut ? -95 : 95}%) rotate(${i < cut ? -9 : 9}deg)`, offset: .55, easing: 'cubic-bezier(.7,0,1,.6)' }, { transform: `translateX(${i < cut ? 6 : -6}%)`, offset: .82 }, { transform: 'none' }], { duration: 380, fill: 'none' }));
  }
  if (tier === 5) faces.forEach((f, i) => run(f, [{ transform: 'none' }, { transform: 'translateY(-34%) scale(1.3)', offset: .5, easing: 'ease-in' }, { transform: 'scale(.96)', offset: .85 }, { transform: 'none' }], { duration: 330, delay: i * 70, fill: 'none' }));
  if (tier === 6) { // 一條龍有 13 張：散得小一點、接得快一點，才不會飛出畫面
    const n = faces.length, mid = (n - 1) / 2, long = n > 5, k = long ? .08 : 1, gap = long ? 14 : 40;
    faces.forEach((f, i) => run(f, [{ transform: 'none' }, { transform: `translate(${(i - mid) * 14 * k}%,-12%) scale(${long ? 1.05 : 1.2})`, offset: .25 }, { transform: `translate(${(i - mid) * 17 * k}%,-15%) scale(${long ? 1.08 : 1.27})`, offset: .75 }, { transform: 'none' }], { delay: i * gap, duration: ms - 200, fill: 'none', easing: 'ease-in-out' }));
  }
  if (tier >= 4) {
    run(q('.ring'), [{ opacity: 0, transform: 'scale(.3)' }, { opacity: .9, transform: 'scale(.4)', offset: .05 }, { opacity: 0, transform: 'scale(2)' }], { duration: 520, delay: hit });
    const k = tier === 4 ? 6 : tier === 5 ? 8 : 4;
    const at = q('.call-at'), dy = box.cards.y - box.y;
    // 震動與粒子到撞擊那一刻才建立：開頭不擠，提早讓位時也不會留下沒播的動畫
    later = setTimeout(() => {
      if (!less) run(desk, [0, k, -k * .8, k * .5, -k * .3, 0].map((v, i) => ({ transform: `translate(${v}px,${i % 2 ? -v * .5 : v * .5}px)` })), { duration: 340, delay: 30 - delay, fill: 'none', easing: 'linear' });
      for (let i = 0, n = (less ? [0, 0, 0, 0, 6, 10, 14] : [0, 0, 0, 0, 12, 18, 24])[tier]; i < n; i++) {
      const a = i / n * Math.PI * 2 + Math.random() * .4, far = (tier === 4 ? 110 : 150) + Math.random() * 90, s = h('b', { class: 'bit', style: `background:${tint[i % tint.length]}` }), x = Math.cos(a) * far, y = dy * .5 + Math.sin(a) * far * .8;
      at.append(s);
      run(s, [{ opacity: 0, transform: `translate(0,${dy * .5}px) scale(.2)` }, { opacity: 1, transform: `translate(${x * .6}px,${y * .6}px) scale(1.2) rotate(120deg)`, offset: .3 }, { opacity: 0, transform: `translate(${x}px,${y + (tier === 5 ? -30 : 46)}px) scale(.3) rotate(320deg)` }], { duration: ms * (.5 + Math.random() * .35), delay: 30 - delay + (tier === 6 ? i * 16 : Math.random() * 90) });
    } }, delay + hit - 30);
  }
  return stop;
}
callout.time = { 1: 700, 2: 900, 3: 1100, 4: 1300, 5: 1600, 6: 2000 };
