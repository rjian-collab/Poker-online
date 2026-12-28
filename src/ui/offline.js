// 離線玩的畫面：首頁入口、掃描、輸入短碼、互掃，以及房主等候室的 QR code 與短碼。
import './offline.css';
import { h, toast, dialog, closeDialog } from './dom.js';
import { identity, known, forget, setFriend, isFriend, KEEP } from '../lan/known.js';
import { introduce, knock } from '../lan/peer.js';
import { readCode, showCode, unpack } from '../lan/code.js';
import { online, onSaved, saved } from '../pwa.js';
import { note } from '../health.js';
import { askLocal, needsNearby, traffic } from '../lan/device.js';

const wait = ms => new Promise(r => setTimeout(r, ms));
const DENIED = '瀏覽器沒有相機的使用權限。請點網址列旁邊的圖示，把相機改成「允許」，再試一次。';
/** 開鏡頭。沒有鏡頭回 null；不准用就丟出給人看的錯誤。 */
async function openCamera() {
  try { return await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } }); }
  catch (e) { note('相機', e?.name ?? '不支援'); if (['NotFoundError', 'OverconstrainedError'].includes(e?.name)) return null; throw new Error(e?.name === 'NotAllowedError' ? DENIED : '打不開相機。請先關掉其他正在用相機的程式，再試一次。'); }
}
/** 房主要先准許用相機（沒有就用麥克風），瀏覽器才會說出這台裝置在 Wi-Fi 裡的位址。不錄影也不錄音，位址拿到就關。 */
export async function allowAddress() {
  const s = await openCamera() ?? await navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => { throw new Error('這台裝置沒有可用的相機或麥克風，瀏覽器不會說出它的位址，所以不能當房主。可以改成用短碼加入別人的房間。'); });
  setTimeout(() => s.getTracks().forEach(t => t.stop()), 8000);
}

// ---- 掃描 ----
async function scan(title, tip, use, ...more) {
  let stream; try { stream = await openCamera(); } catch (e) { return dialog(title, h('p', { role: 'alert' }, e.message), ...more); }
  if (!stream) return dialog(title, h('p', { role: 'alert' }, '這台裝置沒有相機。'), ...more);
  const video = h('video', { class: 'of-cam', playsinline: true, muted: true, tid: 'scan-video' }), say = h('p', { role: 'status' }, tip); video.muted = true; video.srcObject = stream;
  dialog(title, video, say, ...more);
  const canvas = document.createElement('canvas'), pen = canvas.getContext('2d', { willReadFrequently: true }), alive = () => video.isConnected && document.getElementById('dialog').open; let last = '';
  try {
    video.play().catch(() => {}); const jsQR = (await import('jsqr')).default;
    while (alive()) {
      if (video.videoWidth && !document.hidden) {
        const k = Math.min(1, 800 / Math.max(video.videoWidth, video.videoHeight)); canvas.width = Math.round(video.videoWidth * k); canvas.height = Math.round(video.videoHeight * k); pen.drawImage(video, 0, 0, canvas.width, canvas.height);
        const text = jsQR(pen.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { inversionAttempts: 'dontInvert' })?.data;
        if (text && text !== last) { last = text; const bad = await use(text); if (!bad) return; if (alive()) say.textContent = bad; }
      }
      await wait(120);
    }
  } finally { stream.getTracks().forEach(t => t.stop()); }
}
export async function paintQr(canvas, body, width = 520) { const Q = (await import('qrcode')).default; await Q.toCanvas(canvas, `${location.origin}/#L=${body}`, { width, margin: 2, errorCorrectionLevel: 'L' }); }

// ---- 玩家：加入 ----
const opened = (c, ms) => new Promise(ok => { if (c.open) return ok(true); c.on('open', () => ok(true)); c.on('close', () => ok(false)); if (ms) setTimeout(() => ok(c.open), ms); });
const TIPS = '請確認兩台裝置連在同一個熱點或 Wi-Fi，房主的網頁也還開著。手機若問「這個 Wi-Fi 沒有網際網路」，請選保持連線。';
const busy = () => dialog('離線加入', h('p', { role: 'status', tid: 'lan-busy' }, '正在連到房主……'));
/** Android 17 以上才需要的說明；其他裝置是空的。 */
const nearby = async () => await needsNearby() ? h('div', { class: 'of-need', tid: 'nearby' }, h('b', {}, '這支手機要先開一個權限'), h('p', {}, '手機的「設定」→「應用程式」→「Chrome」→「權限」→「附近的裝置」→ 選「允許」。然後把 Chrome 完全關掉再打開。沒開的話會連不到別人，而且不會有任何提示。')) : '';
/** 連不上時給人截圖回報用的一行字。 */
const numbers = async pc => { const t = await traffic(pc); return h('p', { class: 'of-tip', tid: 'numbers' }, `檢查用：我 ${t.mine || '沒有位址'}，對方 ${t.theirs || '沒有位址'}，送出 ${t.sent}、回應 ${t.back}、收到 ${t.got}`); };
const still = el => el.isConnected && document.getElementById('dialog').open;
/** 掃到房主的 QR code 之後：房主記得我就直接連，不記得就換我亮 QR code。 */
export async function joinHost(app, host) {
  let me; try { me = await identity(); } catch { return dialog('離線加入', h('p', { role: 'alert' }, '這個瀏覽器不支援離線玩，請改用新版 Chrome。')); }
  if (host.fp === me.fp) return toast('這是你自己的 QR code');
  busy(); await askLocal(host.ip); const seat = me.seatIn(host);
  if (seat.length) { const c = knock(me, { fp: host.fp, at: seat }); if (await opened(c, 7000)) return done(app, c); await traffic(c.peerConnection); c.close(); }
  if (!await allowed()) { dialog('離線加入', h('p', { role: 'status' }, '請允許使用相機。不會錄影，只是讓房主找得到這台裝置。')); await allowAddress().catch(() => {}); } // 用手機內建相機掃進來的，網頁還沒有相機權限；不准也能試，只是比較容易連不上
  let x; try { x = await introduce(me, host); } catch (e) { note('離線連線', e?.message); return dialog('離線加入', h('p', { role: 'alert' }, '連線準備失敗，請重新整理後再掃一次。')); }
  const canvas = h('canvas', { class: 'of-qr', role: 'img', 'aria-label': '給房主掃的 QR code', tid: 'answer-qr', 'data-body': x.qr });
  dialog('還差一步', h('p', {}, '請房主按「掃描新玩家」，掃這張 QR code。'), canvas, h('p', { class: 'of-tip' }, '掃過一次就會記住，下次不用再掃回來。'), await nearby());
  paintQr(canvas, x.qr); setTimeout(async () => { if (still(canvas) && !x.conn.open) canvas.after(await numbers(x.conn.peerConnection)); }, 30000); const gone = setInterval(() => { if (!still(canvas) && !x.conn.open) { clearInterval(gone); x.conn.close(); } }, 500);
  const ok = await opened(x.conn); clearInterval(gone); if (ok) done(app, x.conn);
}
const allowed = () => navigator.permissions?.query({ name: 'camera' }).then(x => x.state === 'granted', () => false) ?? false;
/** 用手機內建相機掃進來，但還沒有名字：先問名字再接著加入，不必重掃。 */
export function askName(app, link) {
  const name = h('input', { tid: 'lan-name', maxlength: '10', placeholder: '例如：阿明', 'aria-label': '你的名字' });
  dialog('加入離線房', h('form', { class: 'of-code', onsubmit: e => { e.preventDefault(); if (app.takeName(name.value)) joinHost(app, link); } }, h('p', {}, '先輸入你的名字'), h('div', { class: 'row' }, name, h('button', { tid: 'lan-name-go' }, '加入')))); name.focus();
}
function done(app, conn) { closeDialog(); app.joinLan(conn); }
export async function joinByCode(app, text) {
  let me; try { me = await identity(); } catch { return toast('這個瀏覽器不支援離線玩'); }
  const list = readCode(text, known().map(x => x.fp), me.fp);
  if (!list?.length) return dialog('離線短碼不對', h('p', { role: 'alert' }, '請先檢查有沒有打錯字，還有是不是房主畫面上「你的名字」那一組。短碼每個人不同，房主重新開房也會變。'), h('p', {}, '短碼只能給同桌過的人用。第一次一起玩請改用掃描。'), h('button', { class: 'primary', onclick: () => scanJoin(app) }, '改用掃描'));
  busy(); const conns = list.map(x => knock(me, x)), win = await new Promise(ok => { let left = conns.length; for (const c of conns) opened(c, 10000).then(y => { if (y) ok(c); else if (!--left) ok(null); }); });
  for (const c of conns) if (c !== win) c.close(); if (win) return done(app, win);
  dialog('連不到房主', h('p', { role: 'alert' }, TIPS), h('p', {}, '都沒問題還是連不上，請改用掃描。'), h('button', { class: 'primary', onclick: () => scanJoin(app) }, '改用掃描'));
}
export const scanJoin = app => scan('掃描加入', '對準房主的 QR code', text => {
  const x = unpack(text); if (!x) return '這不是離線房的 QR code'; if (!x.host) return '這是其他玩家的 QR code，請掃房主的'; joinHost(app, x);
}, codeForm(app));
function codeForm(app, name = () => app.name) {
  const code = h('input', { tid: 'lan-code', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: '14', placeholder: '例如 1B0Z-4240', 'aria-label': '離線短碼' });
  return h('form', { class: 'of-code', onsubmit: e => { e.preventDefault(); if (app.takeName(name())) joinByCode(app, code.value); } }, h('p', {}, '沒有相機？輸入房主給你的短碼'), h('div', { class: 'row' }, code, h('button', { tid: 'lan-code-go' }, '加入')));
}

// ---- 首頁 ----
async function host(app, raw) { if (!app.takeName(raw)) return; try { dialog('離線開房', h('p', { role: 'status' }, '請允許使用相機。不會錄影，只是用來掃描，以及讓網頁知道這台裝置在 Wi-Fi 裡的位址。')); await app.createLan(); const d = app.lan?.desk, off = d?.watch(() => { if (d.ip) { off(); askLocal(d.ip); } }), need = await nearby(); if (need) dialog('開房前先確認', need, h('button', { class: 'primary', onclick: closeDialog }, '已經開好了')); else closeDialog(); } catch (e) { dialog('不能離線開房', h('p', { role: 'alert' }, e.message)); } }
const savedText = () => ({ ok: '✓ 這台裝置沒有網路也能打開遊戲', saving: '正在把遊戲存進這台裝置……', no: '這個瀏覽器不能把遊戲存起來，沒有網路時會打不開。' })[saved()];
function people() {
  const list = known(), box = h('ul', { class: 'of-people' });
  const row = x => h('li', {}, h('b', {}, x.name), star(x.id), h('button', { class: 'plain', 'aria-label': `忘記${x.name}`, onclick: e => { forget(x.id); e.currentTarget.closest('li').remove(); } }, '忘記'));
  box.append(...list.map(row)); dialog('記得的人', h('p', {}, list.length ? `同桌過就會記住，${KEEP} 天沒再同桌會自動清除。加為好友就一直保留。` : '還沒有記住任何人。有網路時一起進過同一個房間，就會自動記住。'), box);
}
/** 好友星號，只影響這台裝置。 */
export function star(id) {
  const b = h('button', { class: 'of-star', tid: `star-${id}`, onclick: () => { setFriend(id, !isFriend(id)); paint(); } }), paint = () => { const on = isFriend(id); b.textContent = on ? '★ 好友' : '☆ 加好友'; b.setAttribute('aria-pressed', String(on)); }; paint(); return b;
}
const actions = (app, name) => [h('button', { tid: 'lan-host', class: 'primary', onclick: () => host(app, name()) }, '離線開房'), h('button', { tid: 'lan-scan', onclick: () => { if (app.takeName(name())) scanJoin(app); } }, '掃描加入')];
function openOffline(app, name) {
  const line = h('p', { class: 'of-saved', tid: 'saved' }), paint = () => { line.textContent = savedText(); }; paint(); const off = onSaved(() => line.isConnected ? paint() : off());
  dialog('沒有網路時一起玩', h('ol', { class: 'of-steps' }, h('li', {}, '一個人先開手機熱點，其他人連上它，然後每個人都重新整理網頁。有 Wi-Fi 分享器也可以，不必能上網。'), h('li', {}, '一個人按「離線開房」，其他人按「掃描加入」。')), h('div', { class: 'row' }, actions(app, name)), codeForm(app, name), line,
    h('div', { tid: 'need' }), h('button', { class: 'plain', tid: 'lan-people', onclick: people }, `記得的人（${known().length} 位）`));
  nearby().then(x => x && document.querySelector('[data-testid=need]')?.append(x));
}
/** 首頁的入口。偵測到沒有網路時，自動換成離線開房與掃描加入。 */
export function offlineEntry(app, name, normal) {
  const box = h('div', { class: 'of-home' }, h('button', { tid: 'offline', onclick: () => openOffline(app, name) }, '沒有網路時一起玩'));
  const look = async () => {
    const off = !await online(); if (!box.isConnected || off === !!box.dataset.off) return;
    if (!off) { delete box.dataset.off; for (const n of normal) n.hidden = false; box.replaceChildren(h('button', { tid: 'offline', onclick: () => openOffline(app, name) }, '沒有網路時一起玩')); return; }
    box.dataset.off = 1; for (const n of normal) n.hidden = true;
    box.replaceChildren(h('p', { class: 'of-off', tid: 'no-net' }, '目前沒有網路，可以和身邊的人離線玩'), ...actions(app, name), h('button', { class: 'plain', onclick: () => openOffline(app, name) }, '怎麼玩、輸入短碼'));
  };
  setTimeout(look); const t = setInterval(() => box.isConnected ? document.hidden || look() : clearInterval(t), 8000); return box;
}

// ---- 房主：等候室 ----
const scanNew = app => scan('掃描新玩家', '對準新玩家手機上的 QR code', async text => {
  const x = unpack(text); if (!x) return '這不是離線加入的 QR code'; if (x.host) return '這是房主的 QR code，請掃新玩家的';
  const r = await app.lan.desk.accept(x); if (r.bad) return r.bad; welcome(app, r);
});
/** 房主掃完新玩家之後：一路顯示到連上為止，連不上就說可能的原因。 */
async function welcome(app, { conn, near }) {
  const say = h('p', { role: 'status', tid: 'lan-wait' }, '掃到了，正在連線……'); dialog('掃描新玩家', say);
  if (await opened(conn, 20000)) { note('離線連線', '互掃成功'); if (still(say)) closeDialog(); return toast('新玩家連上了'); }
  const facts = await numbers(conn.peerConnection); conn.close(); note('離線連線', '互掃後連不上'); if (!app.lan?.host) return;
  dialog('連不到新玩家', h('p', { role: 'alert', tid: 'lan-fail' }, near === false ? '兩台裝置不在同一個 Wi-Fi 或熱點。請連到同一個，再重掃一次。' : 'QR code 讀到了，但兩台裝置之間的連線不通。'),
    await nearby(), h('ul', { class: 'of-why' }, h('li', {}, '每支 Android 手機都要允許 Chrome 使用「附近的裝置」：設定、應用程式、Chrome、權限。改完要把 Chrome 完全關掉再打開。'), h('li', {}, '先開熱點、連好 Wi-Fi，再重新整理網頁。順序反了，網頁會找不到熱點。'), h('li', {}, '關掉行動數據和 VPN。還是不行就換一支手機當房主。'), h('li', {}, '學校、公司或店家的 Wi-Fi 常會禁止裝置互連，請改用手機熱點。')),
    h('p', {}, '調整後，請新玩家重新掃你的 QR code，你再掃對方的。'), facts, h('button', { class: 'primary', onclick: closeDialog }, '知道了'));
}
function codes(app) {
  const box = h('ul', { class: 'of-people', tid: 'lan-codes' }), d = app.lan.desk;
  const paint = () => { const here = new Set(app.lobby?.members.filter(m => m.connected).map(m => m.pid)), on = new Set((app.cards ?? []).filter(c => here.has(c.pid)).map(c => c.fp)), list = known().map(x => [x, d.codeFor(x.fp)]).filter(([x, c]) => c && !on.has(x.fp));
    box.replaceChildren(...(list.length ? list.map(([x, c]) => h('li', {}, h('b', {}, x.name), h('strong', { class: 'of-short', 'data-fp': x.fp }, showCode(c)))) : [h('li', {}, d.canPin ? '沒有可以用短碼加入的人。短碼只給同桌過的人用。' : '這個瀏覽器不支援短碼，請用掃描。')])); };
  paint(); const off = d.watch(() => box.isConnected ? paint() : off()); dialog('用短碼加入', h('p', {}, '每個人的短碼不同，請對方在「掃描加入」下面輸入自己的那一組。'), box);
}
export function bigQr(app) { const c = h('canvas', { class: 'of-qr', role: 'img', 'aria-label': '離線房 QR code' }), d = app.lan.desk, paint = () => d.qr && paintQr(c, d.qr); paint(); const off = d.watch(() => c.isConnected ? paint() : off()); dialog('掃描加入離線房', c, h('div', { class: 'row' }, h('button', { onclick: () => codes(app) }, '用短碼加入'), h('button', { onclick: () => scanNew(app) }, '掃描新玩家'))); }
/** 等候室中央。回 { node, stop }。 */
export function lanPanel(app, buttons) {
  if (!app.lan.host) return { node: h('div', { class: 'lb' }, h('div', { class: 'lb-text' }, h('p', {}, '離線房'), h('p', {}, '還有人要加入時，請掃房主手機上的 QR code。'), h('div', { class: 'row lb-two' }, buttons))), stop() {} };
  const d = app.lan.desk, c = h('canvas', { role: 'img', 'aria-label': '離線房 QR code', tid: 'lan-qr' }), other = h('button', { class: 'plain of-other', tid: 'next-ip', onclick: () => d.nextIp() });
  const again = h('button', { class: 'primary', onclick: () => app.retryLan() }, '重試');
  const paint = () => { const q = d.qr; c.hidden = !q; again.hidden = !!q; if (q && c.dataset.body !== q) { c.dataset.body = q; paintQr(c, q); } other.hidden = d.ips.length < 2; other.textContent = `大家都連不上？換另一個位址（目前 ${d.ip}）`; };
  paint(); const stop = d.watch(paint);
  return { stop, node: h('div', { class: 'lb' }, h('button', { class: 'lb-qr of-tap', 'aria-label': '放大 QR code', onclick: () => bigQr(app) }, c), h('div', { class: 'lb-text' }, h('p', {}, '離線房：掃 QR code 加入'), again, h('button', { tid: 'lan-new', onclick: () => scanNew(app) }, '掃描新玩家'), h('button', { tid: 'lan-show-codes', onclick: () => codes(app) }, '用短碼加入'), h('div', { class: 'row lb-two' }, buttons), other)) };
}
