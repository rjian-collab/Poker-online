// 嗆聲的面板與頭像旁的氣泡。文字一律用 textContent（h() 只放文字節點）。
import './taunt.css';
import { h } from './dom.js';
import { TAUNTS, TAUNT_MAX, cleanTaunt } from '../taunt.js';

const SHOW_MS = 3500, KEY = 'rj-taunt-mute', TAIL = 9, OUT_MS = 180;
// 手機（窄螢幕）：泡泡縮小、同時最多 2 個、停留短一點
const PHONE = '(max-width:699px),(max-height:500px)', PHONE_MAX = 2, PHONE_MS = 2500, PHONE_TAIL = 7;
const phone = () => matchMedia(PHONE).matches;
let muted = false;
try { muted = localStorage.getItem(KEY) === '1'; } catch { /* 無痕模式 */ }
function setMuted(on) { muted = on; try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* 同上：這次有效就好 */ } }

const EMOJI = /(👎|🤡)/u;
const rich = text => text.split(EMOJI).filter(Boolean).map(x => EMOJI.test(x) ? h('span', { class: 'tn-emoji' }, x) : x);

/** host：牌桌根節點；anchor()：工具列；seat(pid)：座位節點；send(訊息)；onToggle(開著嗎) */
export function createTaunt({ host, anchor, seat, me, send, onToggle }) {
  let panel = null, used = false;
  const bubbles = new Map(); // pid -> { el, id }
  const drop = pid => { const b = bubbles.get(pid); if (!b) return; clearTimeout(b.id); b.el.remove(); bubbles.delete(pid); };
  // 時間到：縮回頭像再移除（減少動態效果時直接拿掉）
  function retract(pid) {
    const b = bubbles.get(pid); if (!b) return;
    if (matchMedia('(prefers-reduced-motion:reduce)').matches) return drop(pid);
    b.el.classList.add('out'); b.id = setTimeout(() => drop(pid), OUT_MS);
  }
  const cross = (a, x, y, w, h) => Math.min(a.right, x + w) - Math.max(a.left, x) > 2 && Math.min(a.bottom, y + h) - Math.max(a.top, y) > 2;
  const boxOf = e => ({ left: e.offsetLeft, top: e.offsetTop, right: e.offsetLeft + e.offsetWidth, bottom: e.offsetTop + e.offsetHeight });
  /** 氣泡貼在頭像旁：依序試右／左／下／上、幾種寬度和沿著頭像滑動的位置，挑蓋到最少東西的。
      回 false 代表座位不見了；較舊的氣泡擋路時直接收掉舊的。 */
  function stick(pid, el) {
    const s = seat(pid), f = s && (s.querySelector('.avatar') ?? s); if (!f) return false;
    const a = f.getBoundingClientRect(), cx = a.left + a.width / 2, cy = a.top + a.height / 2, W = document.documentElement.clientWidth, H = innerHeight, small = phone(), tail = small ? PHONE_TAIL : TAIL;
    const key = [a.left, a.top, a.width, W, H].map(Math.round).join(); if (el._at === key) return true; el._at = key;
    const seats = [...host.querySelectorAll('.seat')], rects = sel => seats.map(x => x.querySelector(sel)?.getBoundingClientRect()).filter(r => r?.width);
    const faces = seats.filter(x => x !== s).map(x => x.querySelector('.avatar')?.getBoundingClientRect()).filter(Boolean), counts = rects('.stack'), top = host.querySelector('.top')?.getBoundingClientRect().bottom ?? 0;
    // 只讓位給比自己新的氣泡；舊的由新的決定去留
    const mine = bubbles.get(pid)?.n ?? Infinity, newer = [...bubbles].filter(([p, b]) => p !== pid && b.n > mine).map(([, b]) => boxOf(b.el));
    const inward = cx < W / 2 + 1 ? ['r', 'l'] : ['l', 'r'];
    let best = null, order = 0;
    // 手機上擠不下時最後才縮成一行（one）
    for (const [max, one] of small ? [[132], [104], [80], [104, true], [72, true], [56, true]] : [[230]]) for (const side of [...inward, 'b', 't']) {
      el.classList.toggle('one', !!one);
      const room = side === 'r' ? W - 4 - a.right - tail : side === 'l' ? a.left - tail - 4 : W - 16;
      if (room < (small ? (one ? 40 : 56) : 116)) continue;
      el.style.left = el.style.top = '0px'; el.style.maxWidth = `${Math.floor(Math.min(max, room))}px`;
      const w = el.offsetWidth, h = el.offsetHeight, fx = v => Math.max(4, Math.min(W - 4 - w, v)), fy = v => Math.max(4, Math.min(H - 4 - h, v));
      const beside = side === 'r' || side === 'l';
      for (const slide of small ? [.5, .8, .2] : [.5]) {
        const x = side === 'r' ? a.right + tail : side === 'l' ? a.left - tail - w : fx(cx - w * slide), y = side === 'b' ? a.bottom + tail : side === 't' ? a.top - tail - h : fy(cy - h * slide);
        if ((side === 't' && y < top) || (side === 'b' && y + h > H - 8) || (beside && (x < 0 || x + w > W))) continue;
        const hit = list => list.filter(r => cross(r, x, y, w, h)).length;
        const score = hit(faces) * 1000 + hit(newer) * 500 + (small ? hit(counts) * 60 : 0) + order++ * .1 + (slide !== .5 ? 3 : 0) + (small ? (132 - max) / 4 + (one ? 30 : 0) + (beside ? 0 : 8) : (beside ? 0 : 2));
        if (!best || score < best.score) best = { score, side, x, y, w, h, one, max: el.style.maxWidth };
      }
    }
    if (!best) return false;
    const { side, x, y, w, h, one, max } = best, along = (v, len) => Math.round(Math.max(11, Math.min(len - 11, v)));
    el.classList.toggle('one', !!one); el.style.maxWidth = max; el.style.left = `${Math.round(x)}px`; el.style.top = `${Math.round(y)}px`; el.dataset.side = side;
    el.style.setProperty('--ax', `${along(cx - x, w)}px`); el.style.setProperty('--ay', `${along(cy - y, h)}px`);
    for (const [p, b] of [...bubbles]) if (p !== pid && b.n < mine && cross(boxOf(b.el), x, y, w, h)) drop(p);
    return true;
  }
  // 座位會滑動、重排（人數變了、轉向、視窗改大小）：有氣泡時每一格畫面跟著頭像
  let frame = 0, serial = 0;
  function follow() {
    frame = 0;
    for (const [pid, b] of bubbles) if (!stick(pid, b.el)) drop(pid);
    if (bubbles.size) frame = requestAnimationFrame(follow);
  }
  const clear = () => { for (const pid of [...bubbles.keys()]) drop(pid); };

  function place() {
    if (!panel) return;
    const vv = window.visualViewport, above = innerHeight - anchor().getBoundingClientRect().top, keyboard = vv ? innerHeight - vv.height - vv.offsetTop : 0;
    panel.style.bottom = `${Math.round(Math.max(above, keyboard) + 4)}px`;
  }
  function paint() {
    if (!panel) return;
    for (const b of panel.querySelectorAll('.q, .tn-go')) b.disabled = used;
    panel.querySelector('input').disabled = used;
    panel.querySelector('input').placeholder = used ? '下回合再嗆' : '自己打一句…';
    panel.querySelector('.tn-mute').setAttribute('aria-checked', String(muted));
  }
  const outside = e => { if (panel && !panel.contains(e.target) && !e.target.closest?.('[data-testid="taunt"]')) close(); };
  const esc = e => { if (e.key === 'Escape') close(); };
  function close() {
    if (!panel) return;
    panel.remove(); panel = null;
    document.removeEventListener('pointerdown', outside, true); removeEventListener('keydown', esc);
    window.visualViewport?.removeEventListener('resize', place); window.visualViewport?.removeEventListener('scroll', place); removeEventListener('resize', place);
    onToggle(false);
  }
  function fire(msg) { if (used || !cleanTaunt(msg)) return; send({ t: 'taunt', ...msg }); close(); }
  function open() {
    if (panel) return;
    const count = h('small', {}, `0/${TAUNT_MAX}`), input = h('input', { type: 'text', tid: 'taunt-text', 'aria-label': '自己打一句', autocomplete: 'off', enterkeyhint: 'send' });
    // 注音組字中不能動內容，等組完字再截到 20 字
    const fit = e => { if (e.isComposing) return; const a = [...input.value]; if (a.length > TAUNT_MAX) input.value = a.slice(0, TAUNT_MAX).join(''); count.textContent = `${[...input.value].length}/${TAUNT_MAX}`; };
    input.addEventListener('input', fit); input.addEventListener('compositionend', () => fit({}));
    const form = h('form', { class: 'tn-send', onsubmit: e => { e.preventDefault(); fit({}); fire({ text: input.value }); } },
      h('label', { class: 'tn-in' }, input, count), h('button', { class: 'primary tn-go', type: 'submit', tid: 'taunt-send' }, '送出'));
    input.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.isComposing || e.keyCode === 229)) e.preventDefault(); });
    panel = h('div', { class: 'tn-panel', role: 'group', 'aria-label': '嗆聲', tid: 'taunt-panel' },
      h('div', { class: 'tn-head' }, h('span', {}, '嗆聲（輪到你前一則）'),
        h('button', { class: 'tn-mute', type: 'button', role: 'switch', tid: 'taunt-mute', onclick: () => { setMuted(!muted); if (muted) for (const pid of [...bubbles.keys()]) if (pid !== me()) drop(pid); paint(); } }, '靜音', h('i', { class: 'tn-sw' }))),
      h('div', { class: 'tn-grid' }, Object.entries(TAUNTS).map(([code, text], i) => h('button', { type: 'button', class: `q${i < 3 ? ' big' : ''}${code === 'down' ? ' face' : ''}`, tid: `taunt-${code}`, 'aria-label': code === 'down' ? '倒讚' : undefined, onclick: () => fire({ code }) }, rich(text)))),
      form);
    host.append(panel); paint(); place();
    document.addEventListener('pointerdown', outside, true); addEventListener('keydown', esc);
    window.visualViewport?.addEventListener('resize', place); window.visualViewport?.addEventListener('scroll', place); addEventListener('resize', place);
    onToggle(true);
  }

  function show(msg) {
    const m = cleanTaunt(msg), pid = msg.pid; if (!m || (muted && pid !== me()) || document.hidden) return;
    const s = seat(pid); if (!s) return;
    drop(pid);
    const thumb = m.code === 'down';
    const el = h('div', { class: `tn-bub${thumb ? ' thumb' : ''}${m.text !== undefined ? ' own' : ''}`, tid: 'taunt-bubble', 'data-pid': String(pid), role: 'status', 'aria-label': `${s.querySelector('b')?.textContent ?? ''}：${thumb ? '倒讚' : m.text ?? TAUNTS[m.code]}` },
      h('span', {}, thumb ? h('em', {}, TAUNTS.down) : m.code ? rich(TAUNTS[m.code]) : m.text));
    host.append(el);
    if (phone()) for (const [p] of [...bubbles].sort((a, b) => a[1].n - b[1].n).slice(0, Math.max(0, bubbles.size - PHONE_MAX + 1))) drop(p);
    if (!stick(pid, el)) return el.remove();
    bubbles.set(pid, { el, n: ++serial, id: setTimeout(() => retract(pid), phone() ? PHONE_MS : SHOW_MS) });
    if (!frame) frame = requestAnimationFrame(follow);
  }

  return {
    show, clear, close,
    toggle() { panel ? close() : open(); },
    get open() { return !!panel; },
    update(v) { used = !!v; paint(); place(); },
    destroy() { close(); clear(); },
  };
}
