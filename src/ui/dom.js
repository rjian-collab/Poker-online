export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'tid') el.dataset.testid = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(Infinity).filter(x => x !== null && x !== undefined && x !== false));
  return el;
}
const $ = id => document.getElementById(id);
// 牌桌是持久節點；換到別的畫面時先讓它收掉計時器與事件。
let leave = null;
export const onLeave = fn => { leave = fn; };
export function mount(...nodes) {
  const bye = leave; leave = null; bye?.();
  const app = $('app'), a = document.activeElement, key = app.contains(a) && (a.dataset.card || a.dataset.testid);
  app.replaceChildren(...nodes.filter(Boolean));
  if (key) [...app.querySelectorAll('[data-testid]')].find(x => (x.dataset.card || x.dataset.testid) === key)?.focus({ preventScroll: true });
}
let timer;
export function toast(text) {
  const t = $('toast'), log = document.querySelector('.tools'); t.textContent = text; t.className = 'on';
  t.style.top = log ? `${Math.max(64, Math.min(log.getBoundingClientRect().top - 48, innerHeight - 70))}px` : ''; // 牌局中放在手牌上方
  clearTimeout(timer); timer = setTimeout(clearToast, 2000);
}
export function clearToast() { clearTimeout(timer); $('toast').className = ''; }
export function dialog(title, ...body) {
  const d = $('dialog');
  d.setAttribute('aria-label', title);
  d.replaceChildren(h('header', {}, h('h2', {}, title), h('button', { class: 'plain', onclick: () => d.close() }, '關閉')), h('div', { class: 'dialog-body' }, ...body));
  d.onclick = e => { if (e.target === d) d.close(); };
  if (!d.open) d.showModal();
}
export const closeDialog = () => $('dialog').open && $('dialog').close();
