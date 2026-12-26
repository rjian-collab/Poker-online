// 嗆聲的面板與頭像旁的氣泡。文字一律用 textContent（h() 只放文字節點）。
import './taunt.css';
import { h } from './dom.js';
import { TAUNTS, TAUNT_MAX, cleanTaunt } from '../taunt.js';

const SHOW_MS = 3500, KEY = 'rj-taunt-mute';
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
    const mine = pid === me(), thumb = m.code === 'down';
    const el = h('div', { class: `tn-bub ${mine ? 'left' : 'up'}${thumb ? ' thumb' : ''}${m.text !== undefined ? ' own' : ''}`, tid: 'taunt-bubble', 'data-pid': String(pid), role: 'status', 'aria-label': `${s.querySelector('b')?.textContent ?? ''}：${thumb ? '倒讚' : m.text ?? TAUNTS[m.code]}` },
      h('span', {}, thumb ? h('em', {}, TAUNTS.down) : m.code ? rich(TAUNTS[m.code]) : m.text));
    host.append(el);
    const a = (s.querySelector('.avatar') ?? s).getBoundingClientRect(), r = s.getBoundingClientRect(), w = el.offsetWidth, fit = x => Math.max(8, Math.min(innerWidth - w - 8, x));
    const left = fit(mine ? a.right + 16 : a.left - 4);
    el.style.left = `${Math.round(left)}px`; el.style.top = `${Math.round(mine ? a.top + 4 : r.bottom + 10)}px`;
    el.style.setProperty('--ax', `${Math.round(Math.max(16, Math.min(w - 16, a.left + a.width / 2 - left)))}px`);
    bubbles.set(pid, { el, id: setTimeout(() => drop(pid), SHOW_MS) });
  }

  return {
    show, clear, close,
    toggle() { panel ? close() : open(); },
    get open() { return !!panel; },
    update(v) { used = !!v; paint(); place(); },
    destroy() { close(); clear(); },
  };
}
