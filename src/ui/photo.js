// 自己上傳的頭像：選圖、裁切、存在這台裝置、和同房的人交換。沒上傳就用原本的小人。登入帳號時跟著帳號上雲端，見 ../profile.js。
// 收到的圖一律先過 checkPhoto，而且只指派給 img.src。傳送規則見 ../photos.js。
import './photo.css';
import { closeDialog, dialog, h, toast } from './dom.js';
import { avatar, facesFrom, repaint } from './avatars.js';
import { after, cancel } from '../health.js';
import * as P from '../profile.js';
import { GOAL, dripper, gather, MAX_BYTES, SIDE, checkPhoto, plainJpeg, split, verOf } from '../photos.js';
const KEY = 'rj-photo', HIDE = 'rj-photo-hide';
const read = k => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); return true; } catch { return false; } };
let mine = read(KEY), app = null, room = new Map(), hidden = [], me = null, retry = null; if (!checkPhoto(mine)) mine = null; // room：pid -> { v, data }；me：自己的 pid
try { const x = JSON.parse(read(HIDE)); if (Array.isArray(x)) hidden = x.filter(v => typeof v === 'string').slice(-60); } catch { /* 壞掉就當沒有 */ }
// 'me' 是自己名片上的圖：不在房間裡、沒有 pid 時也能顯示
const listeners = new Set(), changed = pid => { repaint(pid); if (pid === me) repaint('me'); for (const f of [...listeners]) f(pid ?? null); };
/** 這位玩家現在該顯示的圖；沒有、被隱藏時回 null */
const faceOf = pid => { if (pid === 'me' || pid === me) return mine; // 'me'：自己的名片，沒進房也看得到
  const x = room.get(pid); return x?.data && !hidden.includes(x.v) ? x.data : null; };
facesFrom(faceOf);
export const myPhoto = () => mine;
/** member 是有 pid 的物件，或直接給 pid。回傳圖片網址；沒有圖、還沒收到、被隱藏時回 null */
export const photoOf = m => { const pid = typeof m === 'object' ? m?.pid : m; return pid == null ? null : faceOf(pid); };
/** 圖有變時呼叫 fn(pid)；pid 是 null 表示自己的圖變了，但不在房間裡。回傳取消函式 */
export function onPhoto(fn) { listeners.add(fn); return () => listeners.delete(fn); }
/** 字幕用：有照片的人才在名字前面放小圖 */
export const tinyFace = m => (m && faceOf(m.pid) ? avatar(m.avatar, m.pid) : null);

// ---- 和房主同步 ----
/** 進新的房間：別人的圖全部忘掉。desk 是房主端的 PhotoDesk，玩家端省略 */
export function enterRoom(a, pid = null, desk = null) { app = a; cancel(retry); drip.clear(); room = new Map(); me = pid; app.desk = desk; if (desk && mine) desk.set(pid, mine); }
export function leaveRoom() { cancel(retry); drip.clear(); room = new Map(); me = null; if (app) app.desk = null; }
const raw = m => app?.session?.photo?.(m);
const drip = dripper(raw, after);
function upload() { cancel(retry); if (app?.desk) return deskSet(); drip.clear(); drip.add(mine ? split(mine) : [{ t: 'photo-off' }]); }
function deskSet() { const r = app.desk.set(me, mine); if (!r.ok && r.wait) { toast(r.text); retry = after(deskSet, r.wait); } }
/** 房主送來的頭像訊息。處理了回 true */
export function photoMessage(m) {
  if (m.t === 'photos') {
    const list = m.list && typeof m.list === 'object' ? m.list : {}, old = room; me = m.me; room = new Map();
    for (const [k, v] of Object.entries(list).slice(0, 16)) { const pid = Number(k); if (!Number.isSafeInteger(pid) || typeof v !== 'string' || pid === me) continue; const x = old.get(pid); room.set(pid, x?.v === v ? x : { v, data: null }); if (x?.v !== v || (m.fresh && !x.data)) raw({ t: 'photo-get', pid }); }
    for (const pid of new Set([...old.keys(), ...room.keys(), me])) if (old.get(pid) !== room.get(pid) || pid === me) changed(pid);
    if ((m.fresh || !mine || !drip.has(verOf(mine))) && (Object.hasOwn(list, me) ? list[me] : '') !== (mine ? verOf(mine) : '')) upload(); return true;
  }
  if (m.t === 'photo') { const x = room.get(m.pid); if (!x || x.data || x.v !== m.v) return true; const data = gather(x, m); if (data && checkPhoto(data) && verOf(data) === m.v) { x.data = data; changed(m.pid); } return true; }
  if (m.t === 'photo-no') { if (mine && m.v === verOf(mine)) { toast(String(m.text).slice(0, 60)); cancel(retry); if (m.wait > 0) retry = after(upload, Math.min(120000, Number(m.wait)) + 300); } return true; }
  return false;
}
/** 房主自己這台：桌上的圖直接從 desk 拿 */
export function fromDesk(desk) { const list = desk.list(), old = room; room = new Map(Object.keys(list).map(Number).filter(p => p !== me).map(p => [p, desk.all.get(p)])); for (const p of new Set([...old.keys(), ...room.keys()])) if (old.get(p) !== room.get(p)) changed(p); }

/** 使用者親手換圖或移除：登入時也會存到帳號。 */
export function setPhoto(data) { const kept = wearPhoto(data); P.photoPicked(); return kept; }
/** 換帳號、雲端同步來的圖：不再送回雲端，但同房的人要看到。 */
export function wearPhoto(data) {
  mine = data && checkPhoto(data) ? data : null; const kept = write(KEY, mine); changed(me);
  if (app?.session) upload(); return kept;
}
addEventListener('storage', e => { if (e.key !== KEY) return; const x = read(KEY); if (x === mine) return; mine = checkPhoto(x) ? x : null; changed(me); if (app?.session) upload(); }); // 另一個分頁換了圖
function hide(v, on) { hidden = hidden.filter(x => x !== v); if (on) hidden.push(v); hidden = hidden.slice(-60); write(HIDE, JSON.stringify(hidden)); for (const p of room.keys()) changed(p); }

// ---- 選圖與裁切 ----
const MB = 1048576, SEEN = '只有同房的人看得到，排行榜上還是小人。';
const NOTES = { guest: '圖只存在這台裝置，登入帳號後才能帶到其他裝置。', none: '選好的圖會存到你的帳號，在其他裝置登入也會換上。', local: '這張圖只存在這台裝置。存到雲端後，在其他裝置登入也會換上。', wait: '正在存到你的帳號。沒有網路的話，連上後會自動補存。', saved: '已經存到你的帳號，在其他裝置登入也會換上。' };
const noteText = (k = P.photoState()) => NOTES[k] + SEEN;
class Oops extends Error {}
async function open(file) {
  const heic = /hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name);
  if (/svg/i.test(file.type) || file.type && !file.type.startsWith('image/')) throw new Oops('這不是照片。請選 JPG、PNG 或 WebP。');
  if (!file.size) throw new Oops('這個檔案是空的，換一張試試。'); if (file.size > 40 * MB) throw new Oops('這張圖太大了，請選 40MB 以下的。');
  const url = URL.createObjectURL(file), img = new Image();
  try {
    img.src = url; try { await img.decode(); } catch { throw new Oops(heic ? '這個瀏覽器打不開 HEIC 照片。先在相簿把它截圖，或另存成 JPG 再選。' : '這張圖打不開，檔案可能壞了。換一張試試。'); }
    const w = img.naturalWidth, H = img.naturalHeight; if (w < 32 || H < 32) throw new Oops('這張圖太小了，換一張大一點的。');
    const k = Math.min(1, 1024 / Math.min(w, H), 3000 / Math.max(w, H)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(H * k)); // 先縮小，之後拖曳才順
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height); return c;
  } finally { URL.revokeObjectURL(url); }
}
const blobOf = (c, type, q) => new Promise(ok => c.toBlob(ok, type, q));
const dataUrl = b => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(b); });
/** 重新編碼成 256×256。從像素重畫，原檔的拍攝地點等資訊都不會留下 */
async function encode(src, box) {
  let from = src, [x, y, s] = box; // 一次縮太多會有鋸齒，先每次減半
  while (s > SIDE * 2) { const c = document.createElement('canvas'); c.width = c.height = Math.round(s / 2); const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(from, x, y, s, s, 0, 0, c.width, c.width); from = c; x = y = 0; s = c.width; }
  const c = document.createElement('canvas'); c.width = c.height = SIDE; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.fillStyle = '#fff'; g.fillRect(0, 0, SIDE, SIDE); g.drawImage(from, x, y, s, s, 0, 0, SIDE, SIDE);
  let best = null;
  for (const type of ['image/webp', 'image/jpeg']) {
    for (const q of [.88, .8, .7, .58, .45, .32, .2]) { let b = await blobOf(c, type, q); if (!b || b.type !== type) break; if (type === 'image/jpeg') b = new Blob([plainJpeg(new Uint8Array(await b.arrayBuffer()))], { type }); if (!best || b.size < best.size) best = b; if (b.size <= GOAL) break; }
    if (best) break; // Safari 不支援輸出 WebP，會改給 PNG：換 JPEG
  }
  const out = best && best.size <= MAX_BYTES ? await dataUrl(best) : null; if (!checkPhoto(out)) throw new Oops('這張圖處理不了，換一張試試。'); return out;
}
function crop(src, done) {
  const V = 560, view = h('canvas', { width: V, height: V }), zoom = h('input', { type: 'range', min: '1', max: '4', step: '0.01', value: '1', tid: 'photo-zoom', 'aria-label': '放大' }), err = h('p', { class: 'ph-err', role: 'alert' });
  const box = h('div', { class: 'ph-crop', tid: 'photo-crop', tabindex: '0', role: 'group', 'aria-label': '拖曳調整位置，也可以用方向鍵' }, view, h('i', { 'aria-hidden': 'true' })), g = view.getContext('2d'), least = Math.min(src.width, src.height), at = new Map();
  let z = 1, cx = src.width / 2, cy = src.height / 2, frame = 0; const span = () => least / z;
  const paint = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => { const s = span(); g.fillStyle = '#fff'; g.fillRect(0, 0, V, V); g.drawImage(src, cx - s / 2, cy - s / 2, s, s, 0, 0, V, V); }); };
  const move = (dx, dy) => { const s = span(); cx = Math.min(src.width - s / 2, Math.max(s / 2, cx + dx)); cy = Math.min(src.height - s / 2, Math.max(s / 2, cy + dy)); paint(); };
  const scale = k => { z = Math.min(4, Math.max(1, k)); zoom.value = String(z); move(0, 0); }, gap = () => { const [a, b] = [...at.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
  box.addEventListener('pointerdown', e => { at.set(e.pointerId, { x: e.clientX, y: e.clientY }); try { box.setPointerCapture(e.pointerId); } catch { /* 手指已經離開 */ } });
  box.addEventListener('pointermove', e => {
    const p = at.get(e.pointerId); if (!p) return; const before = at.size === 2 && gap(), k = span() / box.clientWidth / at.size, dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY; move(-dx * k, -dy * k); if (before) scale(z * gap() / before);
  });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) box.addEventListener(t, e => at.delete(e.pointerId));
  box.addEventListener('wheel', e => { e.preventDefault(); scale(z * Math.exp(-e.deltaY / 500)); }, { passive: false }); zoom.addEventListener('input', () => scale(Number(zoom.value)));
  box.addEventListener('keydown', e => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (d) { e.preventDefault(); move(d[0] * span() / 24, d[1] * span() / 24); } });
  const ok = h('button', { class: 'primary', tid: 'photo-save', onclick: async () => {
    ok.disabled = true; err.textContent = '';
    try { const s = span(), kept = setPhoto(await encode(src, [cx - s / 2, cy - s / 2, s])); closeDialog(); done?.(); if (!kept) toast('這個瀏覽器不給存圖，關掉網頁後要再選一次'); } catch (e) { ok.disabled = false; err.textContent = e instanceof Oops ? e.message : '這張圖處理不了，換一張試試。'; }
  } }, '用這張');
  dialog('調整頭像', h('div', { class: 'ph' }, box, h('label', { class: 'ph-zoom' }, '放大', zoom), h('p', {}, '圓圈裡是座位上的頭像，整個方形是名片上的圖。'), h('p', { class: 'note' }, noteText(P.account() ? 'none' : 'guest')), err, h('div', { class: 'row' }, h('button', { onclick: () => closeDialog() }, '取消'), ok))); paint();
}
/** 打開圖並進裁切。回傳錯誤訊息，沒事就是空字串。ok：打開之後還要不要繼續 */
async function take(f, done, ok) { try { const c = await open(f); if (!ok || ok()) crop(c, done); return ''; } catch (e) { return e instanceof Oops ? e.message : '這張圖打不開，換一張試試。'; } }
const HINT = () => matchMedia('(pointer:fine)').matches && h('p', { class: 'ph-hint', tid: 'photo-hint' }, '也可以把圖片拖到這裡。');
/** 把圖片檔拖進來換頭像。host 是開著的 dialog，關掉就停；targets() 回傳可以放的元素（別人的名片給空的，只擋瀏覽器跳去開圖）。
    看 dragover 的位置決定亮哪一塊，不靠 enter／leave，經過子元素才不會閃。 */
export function dropZone(host, targets, say, done) {
  let hot = null, own = false, busy = false; const stop = new AbortController(), on = (t, f) => addEventListener(t, f, { capture: true, signal: stop.signal });
  const light = (el, text) => { if (hot !== el) { hot?.classList.remove('ph-drop'); hot = el; el?.classList.add('ph-drop'); } if (el) el.dataset.drop = text; };
  // 檔案，或從別的網頁拖來、只有網址的圖。文字、拖自己頁面上的東西都不管
  const kind = e => { const t = [...e.dataTransfer?.types ?? []]; return own ? '' : t.includes('Files') ? 'file' : t.includes('text/uri-list') && !e.target.closest?.('input') ? 'url' : ''; };
  const under = e => { const d = document.getElementById('dialog'); return d !== host && d.open ? null : targets().find(x => x?.isConnected && x.contains(e.target)) ?? null; }; // 裁切視窗蓋在上面時不收
  on('dragstart', () => { own = true; }); on('dragend', () => { own = false; });
  const over = e => { const k = kind(e); if (!k) return; e.preventDefault(); const el = under(e); e.dataTransfer.dropEffect = el ? 'copy' : 'none'; light(el, k === 'file' ? '放開就換成這張' : '請先把圖片存到電腦'); };
  on('dragenter', over); on('dragover', over); on('dragleave', e => { if (!e.relatedTarget) light(null); }); // 拖出視窗或取消
  on('drop', async e => {
    const k = kind(e), el = under(e); light(null); if (!k) return; e.preventDefault(); if (!el || busy) return; // 沒放準也不能讓瀏覽器跳去開那張圖
    const all = [...e.dataTransfer.files], f = all.find(x => x.type.startsWith('image/')) ?? all[0]; if (!f) return say('這是網頁上的圖。請先存到電腦，再把檔案拖進來。');
    busy = true; say(await take(f, done, () => host.open)); busy = false;
  });
  host.addEventListener('close', () => { light(null); stop.abort(); }, { once: true });
}
/** 選圖與拍照的按鈕。手機才有「拍照」；done：換好以後 */
function pickers(done, err) {
  const one = (tid, text, extra) => {
    const input = h('input', { type: 'file', accept: 'image/*', tid: `${tid}-file`, ...extra }), b = h('button', { tid, onclick: () => input.click() }, text);
    input.addEventListener('change', async () => { const f = input.files[0]; input.value = ''; if (!f) return; b.disabled = true; err.textContent = await take(f, done); b.disabled = false; }); return [input, b];
  };
  return [one('photo-pick', mine ? '換圖' : '上傳圖片', {}), matchMedia('(pointer:coarse)').matches && one('photo-shoot', '拍照', { capture: 'user' })];
}
const dropper = done => mine && h('button', { tid: 'photo-remove', onclick: () => { setPhoto(null); done?.(); } }, '移除');
/** 登入了、圖還只在這台裝置：要按了才上傳 */
const saver = (err, done) => P.photoState() === 'local' && h('button', { tid: 'photo-cloud', onclick: async e => { const b = e.currentTarget; b.disabled = true; b.textContent = '存檔中…'; err.textContent = ''; const r = await P.savePhoto(); b.disabled = false; b.textContent = '存到雲端'; if (r.ok) done?.(); else err.textContent = r.error; } }, '存到雲端');
/** 「換造型」頭像區上面的那一排 */
export function photoRow(id) {
  const root = h('div', { class: 'ph-row', tid: 'photo-row' }), draw = () => { const err = h('p', { class: 'ph-err', role: 'alert' }), face = avatar(id); if (mine) repaint.on(face, mine); root.replaceChildren(face, h('div', {}, h('div', { class: 'row' }, pickers(null, err), dropper(), saver(err)), err, h('p', { tid: 'photo-note' }, noteText(shown = P.photoState())), HINT())); };
  let shown; const again = pid => { if (!root.isConnected) listeners.delete(again); else if (pid === me) draw(); }, off = P.onChange(() => { if (!root.isConnected) off(); else if (P.photoState() !== shown) draw(); }); draw(); listeners.add(again); return root;
}
/** 點座位上的頭像。自己：換頭像的選單；別人有圖：放大看、可以隱藏。都不是就回 false，照舊開名片 */
export function openFace(a, m, card) {
  const own = m.pid === a.lobby.me, x = room.get(m.pid); if (!own && !x?.data) return false;
  const face = h('span', { class: 'ph-face' }, avatar(m.avatar, m.pid)), look = h('button', { tid: 'face-card', onclick: () => { closeDialog(); card(); } }, '看名片');
  if (own) { const err = h('p', { class: 'ph-err', role: 'alert' }), again = () => { closeDialog(); toast('頭像換好了'); }; dialog('我的頭像', h('div', { class: 'ph' }, face, h('div', { class: 'row' }, pickers(again, err), dropper(again), saver(err, () => { closeDialog(); toast('存到雲端了'); }), look), err, HINT(), h('p', { class: 'note' }, noteText()))); const d = document.getElementById('dialog'); dropZone(d, () => [d.querySelector('.ph:has(.ph-face)')], t => { err.textContent = t; }, again); return true; }
  const off = hidden.includes(x.v); dialog(m.name, h('div', { class: 'ph' }, face, h('div', { class: 'row' }, h('button', { tid: 'photo-hide', onclick: () => { hide(x.v, !off); closeDialog(); } }, off ? '顯示這張圖' : '隱藏這張圖'), look), h('p', { class: 'note' }, off ? '你把這張圖隱藏了，只有你看到的是小人。' : '隱藏後改顯示小人，只影響你自己的畫面。'))); return true;
}
