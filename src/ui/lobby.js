// 等候室：玩家就坐在桌邊，桌面中央放邀請。節點建一次，之後只更新內容。
import './vote.css';
import { h, toast, dialog } from './dom.js';
import { finishText, showGuide } from './rules.js';
import { getScene } from './scene.js';
import { liteMode, report, setLite } from '../health.js';
let owner = null; // 分享過房號就不能再換號
const linkOf = code => { const u = new URL(location.href); u.searchParams.set('room', code); u.hash = ''; return u.href; };
export function shareLink(code) { if (owner) owner.shared = true; return linkOf(code); }
async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast('已複製連結'); } catch { dialog('邀請連結', h('p', {}, '請長按選取後複製：'), h('p', { class: 'link' }, text)); }
}
async function copyReport() {
  const text = report();
  try { await navigator.clipboard.writeText(text); toast('已複製診斷資料'); } catch { dialog('診斷資料', h('p', {}, '請長按選取後複製：'), h('pre', { style: 'white-space:pre-wrap;word-break:break-all;font-size:12px;user-select:text' }, text)); }
}
const small = 'min-height:0;padding:6px 8px;margin:-4px 0;font-size:12px;line-height:1.4;text-decoration:underline';
export const diagButton = () => h('button', { tid: 'copy-diag', class: 'plain', style: small, onclick: copyReport }, '複製診斷資料');
async function drawQr(c, code, width) {
  try { const Q = (await import('qrcode')).default; await Q.toCanvas(c, linkOf(code), { width, margin: 2 }); return true; } catch { return false; }
}
const qrCanvas = () => h('canvas', { role: 'img', 'aria-label': '邀請連結 QR code' });
async function qr(code) {
  const c = qrCanvas();
  dialog(`房號 ${code}`, h('div', { class: 'qr' }, c, h('p', {}, '用手機相機掃描就能進房。')));
  if (!await drawQr(c, code, 240)) toast('QR code 產生失敗，請改用複製連結');
}
export const invite = app => copy(shareLink(app.lobby.code));
export function roomBar(app) {
  const { code, phase } = app.lobby, plain = (t, f) => h('button', { class: 'plain', onclick: f }, t);
  return h('header', { class: 'bar' }, h('strong', { class: 'code', tid: 'room-code' }, code),
    phase === 'lobby' && plain('規則說明', () => showGuide(app.engines)),
    ['playing', 'over'].includes(phase) && [plain('複製連結', () => copy(shareLink(code))), plain('QR code', () => qr(code))], plain('離開', () => app.leave()));
}
// 小字說明目前走哪條線
function netText(n) {
  const safe = '，資料已加密，經公開伺服器轉送';
  if (!n.host) return n.via === 'relay' ? `連線：備援線路${safe}` : '連線：直連';
  const used = [n.direct && `${n.direct} 人直連`, n.relay && `${n.relay} 人走備援線路`].filter(Boolean).join('、');
  return used ? `連線：${used}${n.relay ? safe : ''}` : `可用線路：${[n.canDirect && '直連', n.canRelay && '備援線路'].filter(Boolean).join('、')}`;
}
export const statusBar = app => app.status.state !== 'ok' ? h('p', { class: 'status', role: 'alert' }, app.status.text, app.parked && h('button', { tid: 'resume-here', onclick: () => app.resumeHere() }, '在這裡繼續'), diagButton())
  : app.status.net && h('p', { class: 'net', tid: 'net' }, netText(app.status.net), diagButton());
export const put = (el, text) => { if (el.textContent !== text) el.textContent = text; };
export function memberList(app) {
  const l = app.lobby, host = l.me === l.hostId;
  return h('ul', { class: 'members' }, l.members.filter(m => !m.gone).map(m => h('li', { class: m.connected ? '' : 'off' },
    h('b', {}, m.name), h('span', {}, [m.pid === l.me && '你', m.pid === l.hostId && '房主', !m.connected && '斷線中'].filter(Boolean).join('、')),
    host && m.pid !== l.me && h('button', { class: 'plain', 'aria-label': `移出 ${m.name}`, onclick: e => { const b = e.currentTarget; if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = '確定移出'; return; } app.send({ t: 'kick', pid: m.pid }); b.closest('li').remove(); } }, '移出'))));
}
let ui = null;
export function clearLobby() { ui?.nodes.forEach(n => n.remove()); ui = null; }
function build(app, sc, kind) {
  clearLobby();
  const l = app.lobby, host = l.me === l.hostId;
  ui = { kind, code: l.code, me: l.me, sc, hint: h('p', { class: 'lb-hint', role: 'status' }) };
  if (kind === 'wait') {
    ui.nodes = [h('div', { class: 'lb lb-wait' }, ui.head = h('h1', {}), ui.hint, ui.now = h('p', { class: 'lb-now', tid: 'now-playing' }))]; sc.center.append(ui.nodes[0]); return;
  }
  const c = qrCanvas(); drawQr(c, l.code, 320).then(ok => { if (!ok) c.remove(); });
  ui.people = h('button', { class: 'lb-manage', tid: 'members', onclick: () => dialog('玩家', memberList(app)) });
  const center = h('div', { class: 'lb' }, h('div', { class: 'lb-qr' }, c), h('div', { class: 'lb-text' }, h('p', {}, '房號'), h('strong', { class: 'code lb-code' }, l.code),
    h('button', { onclick: () => copy(shareLink(l.code)) }, '複製連結'), ui.people));
  ui.start = host && h('button', { tid: 'start-game', class: 'primary lb-start', onclick: () => app.send({ t: 'start' }) }, '開始遊戲');
  const lite = h('button', { tid: 'lite', class: 'plain', style: small, onclick: () => { setLite(!liteMode()); lite.sync(); app.render(); } });
  (ui.lite = lite).sync = () => { put(lite, `省電模式：${liteMode() ? '開' : '關'}`); lite.setAttribute('aria-pressed', String(liteMode())); };
  const dock = h('div', { class: 'lb-dock' }, ui.hint, ui.now = h('p', { class: 'lb-now', tid: 'now-playing', hidden: true }), ui.start, lite, h('p', { class: 'note' }, host ? '你的裝置負責發牌，技術上你能看到所有牌。玩的時候請讓這個網頁開著。' : '房主的裝置負責發牌，技術上房主能看到所有牌。'));
  ui.nodes = [center, dock]; sc.center.append(center); sc.dock.append(dock);
}
const played = (app, l) => l.gameId ? `${app.engines.find(e => e.id === l.gameId)?.name}「${l.modeLabel}」，${finishText(l.finish)}` : '';
export function renderLobby(app) {
  const l = app.lobby, sc = getScene(app), kind = l.phase === 'lobby' ? 'lobby' : 'wait', host = l.me === l.hostId;
  owner = app; sc.update(app);
  if (!ui || ui.sc !== sc || ui.kind !== kind || ui.code !== l.code || ui.me !== l.me || !ui.nodes[0].isConnected) build(app, sc, kind);
  if (kind === 'wait') {
    const over = l.phase === 'over';
    put(ui.now, `這局：${played(app, l)}`);
    put(ui.head, over ? '這局打完了' : '這局打完就換你');
    put(ui.hint, over ? '房主按「再來一局」或「重新投票」後，你就會加入。' : '牌局正在進行。重新投票時你也能投，不用重新進房。');
    return;
  }
  put(ui.people, `玩家名單（${l.members.filter(m => !m.gone).length} 人）`);
  put(ui.hint, l.notice || (l.startError ? `${l.startError}${host ? '。把連結傳給朋友吧。' : ''}` : host ? '人到齊就開始，接著大家一起投票。' : '等房主按「開始遊戲」，接著大家一起投票。'));
  ui.now.hidden = !l.gameId; put(ui.now, l.gameId ? `上一局：${played(app, l)}` : '');
  ui.lite.sync(); if (ui.start) ui.start.disabled = !!l.startError;
}
