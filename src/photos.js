// 自己上傳的頭像：驗證與傳送規則。不碰 DOM 與網路，房主端、玩家端與測試共用。
/* 同房的裝置之間直接傳圖（登入帳號的人另外存在雲端，見 profile.js），不進 Room 的狀態、不進存檔、不進廣播。版本 v 是內容的雜湊，每次都由收到的一方自己算。
   房主 → 玩家  photos {me, list:{pid:v}, fresh}   入座後（fresh）與有人換圖時送；只有版本，沒有圖
   玩家 → 房主  photo-get {pid}             手上沒有這個版本才來拿
   房主 → 玩家  photo {pid, v, i, n, d}     分段送
   玩家 → 房主  photo-part {v, i, n, d}     分段送，每段都在 net.js 的單則上限以內
   玩家 → 房主  photo-off                   移除
   房主 → 玩家  photo-no {v, text, wait}    太頻繁或格式不對；wait 毫秒後可以再送，0 表示不要再送
   清單裡自己的版本不對（例如房主重新整理過），玩家就再傳一次，所以房主不必存檔。 */
export const SIDE = 256, GOAL = 18432, MAX_BYTES = 24576, GAP_MS = 90, PART = 6000, CHANGES = 6, REFILL_MS = 20000, GETS = 40;
const MAX_CHARS = 32 + Math.ceil(MAX_BYTES / 3) * 4, SHAPE = /^data:image\/(webp|jpeg);base64,((?:[A-Za-z0-9+/]{4})+(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?)$/;

/** 內容的短雜湊，只用來分辨是不是同一張 */
export function verOf(s) { let a = 0x811c9dc5, b = 5381; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b, 33) ^ c; } return (a >>> 0).toString(36) + (b >>> 0).toString(36); }

/** 讀檔頭的寬高。不是單張、帶有額外資料（EXIF、XMP）或看不懂就回 null */
function sizeOf(b, kind) {
  const word = (i, s) => [...s].every((c, k) => b[i + k] === c.charCodeAt(0)), le = (i, n) => { let x = 0; for (let k = n - 1; k >= 0; k--) x = x * 256 + b[i + k]; return x; };
  if (kind === 'webp') {
    if (!word(0, 'RIFF') || !word(8, 'WEBP') || le(4, 4) + 8 > b.length + 1) return null;
    let size = null, still = 0;
    for (let i = 12; i + 8 <= b.length;) { // 每一塊都要是認得的靜態影像資料
      const n = le(i + 4, 4), at = i + 8; if (at + n > b.length) return null;
      if (word(i, 'VP8X')) { if (n < 10 || b[at] & 0x0e) return null; size = [le(at + 4, 3) + 1, le(at + 7, 3) + 1]; }
      else if (word(i, 'VP8 ')) { if (n < 10 || b[at + 3] !== 0x9d || b[at + 4] !== 1 || b[at + 5] !== 0x2a) return null; still++; const s = [le(at + 6, 2) & 0x3fff, le(at + 8, 2) & 0x3fff]; if (size && s.join() !== size.join()) return null; size = s; }
      else if (word(i, 'VP8L')) { if (n < 5 || b[at] !== 0x2f) return null; still++; const x = le(at + 1, 4), s = [(x & 0x3fff) + 1, (Math.floor(x / 16384) & 0x3fff) + 1]; if (size && s.join() !== size.join()) return null; size = s; }
      else if (!word(i, 'ALPH') && !word(i, 'ICCP')) return null;
      i = at + n + (n & 1);
    }
    return still === 1 ? size : null;
  }
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  let size = null;
  for (let i = 2; i + 4 <= b.length;) {
    if (b[i] !== 0xff) return null; const m = b[i + 1], n = b[i + 2] * 256 + b[i + 3];
    if (m === 0xda) return size; // 影像資料開始
    if (m === 0xe1 || m === 0xfe || n < 2 || i + 2 + n > b.length) return null; // EXIF、XMP、註解
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) { if (size) return null; size = [b[i + 7] * 256 + b[i + 8], b[i + 5] * 256 + b[i + 6]]; }
    i += 2 + n;
  }
  return null;
}
/** 拿掉 JPEG 裡的附加資料。Safari 輸出的 JPEG 會自己加一段 EXIF（沒有位置），一起清掉才會通過檢查 */
export function plainJpeg(b) {
  const keep = [b.slice(0, 2)]; let i = 2;
  while (i + 4 <= b.length && b[i] === 0xff && b[i + 1] !== 0xda) { const m = b[i + 1], end = i + 2 + b[i + 2] * 256 + b[i + 3]; if (!(m >= 0xe1 && m <= 0xef && m !== 0xee) && m !== 0xfe) keep.push(b.slice(i, end)); i = end; }
  keep.push(b.slice(i)); const out = new Uint8Array(keep.reduce((n, x) => n + x.length, 0)); let at = 0; for (const x of keep) { out.set(x, at); at += x.length; } return out;
}
/** 不可信的資料：只收 256×256 的 WebP 或 JPEG，而且大小在上限內 */
export function checkPhoto(s) {
  if (typeof s !== 'string' || s.length > MAX_CHARS) return false;
  const m = SHAPE.exec(s); if (!m) return false;
  let raw; try { raw = atob(m[2]); } catch { return false; }
  if (raw.length > MAX_BYTES) return false;
  const size = sizeOf(Uint8Array.from(raw, c => c.charCodeAt(0)), m[1]); return !!size && size[0] === SIDE && size[1] === SIDE;
}
/** 收一段；照順序收齊時回傳整份，否則 null。順序或長度不對就整份作廢。box 是 { got? } 的暫存 */
const most = Math.ceil(MAX_CHARS / PART);
export function gather(box, { v, i, n, d }) {
  const ok = typeof v === 'string' && v.length <= 16 && Number.isInteger(n) && n > 0 && n <= most && Number.isInteger(i) && i >= 0 && i < n && typeof d === 'string' && d.length <= PART;
  if (ok && !i) box.got = { v, n, list: [] }; const g = box.got; if (!ok || !g || g.v !== v || g.n !== n || g.list.length !== i) { box.got = null; return null; }
  g.list.push(d); if (g.list.length < n) return null; box.got = null; return g.list.join('');
}
/** 慢慢送：每段隔一下，備援線路上才不會擋住出牌。later 是計時器 */
export function dripper(send, later) {
  let q = [], busy = false; const step = () => { const m = q.shift(); if (!m) { busy = false; return; } send(m); later(step, GAP_MS); };
  return { add(list) { q.push(...list); if (!busy) { busy = true; step(); } }, clear() { q = []; }, has: v => q.some(m => m.v === v) };
}
export function split(data) { const n = Math.ceil(data.length / PART), v = verOf(data); return Array.from({ length: n }, (_, i) => ({ t: 'photo-part', v, i, n, d: data.slice(i * PART, (i + 1) * PART) })); }

/** 房主端保管同房的圖。has(pid)：這個人還在不在房裡；changed()：清單有變，要通知大家 */
export class PhotoDesk {
  constructor({ has, changed, now = Date.now }) { Object.assign(this, { has, changed, now }); this.all = new Map(); this.parts = new Map(); this.spent = new Map(); }
  /** 只剩還在房裡的人 */
  list() { for (const m of [this.all, this.parts, this.spent]) for (const p of m.keys()) if (!this.has(p)) m.delete(p); return Object.fromEntries([...this.all].map(([p, x]) => [p, x.v])); }
  // 用掉一次額度；沒有額度時回傳還要等幾毫秒
  spend(pid, key, max, refill) {
    const t = this.now(), s = this.spent.get(pid) ?? {}, [left, at] = s[key] ?? [max, t], have = Math.min(max, left + (t - at) / refill);
    if (have < 1) return Math.ceil((1 - have) * refill); s[key] = [have - 1, t]; this.spent.set(pid, s); return 0;
  }
  set(pid, data) {
    if (data === null) { this.parts.delete(pid); if (this.all.delete(pid)) this.changed(); return { ok: true }; }
    if (!checkPhoto(data)) return { ok: false, text: '這張圖沒辦法使用，換一張試試', wait: 0 };
    const v = verOf(data); if (this.all.get(pid)?.v === v) return { ok: true };
    const wait = this.spend(pid, 'set', CHANGES, REFILL_MS); if (wait) return { ok: false, text: `換得太頻繁了，${Math.ceil(wait / 1000)} 秒後自動再送`, wait };
    this.all.set(pid, { v, data }); this.changed(); return { ok: true };
  }
  /** 玩家送來的訊息。不是頭像的訊息回 false。reply 收到的是一串訊息 */
  handle(pid, m, reply) {
    if (m.t === 'photo-off') { this.set(pid, null); return true; }
    if (m.t === 'photo-get') { const x = Number.isSafeInteger(m.pid) && this.has(m.pid) && this.all.get(m.pid); if (x && !this.spend(pid, 'get', GETS, 1000)) reply(split(x.data).map(p => ({ ...p, t: 'photo', pid: m.pid }))); return true; }
    if (m.t !== 'photo-part') return false;
    if (!this.parts.has(pid)) this.parts.set(pid, {}); const all = gather(this.parts.get(pid), m); if (all === null) return true;
    const r = this.set(pid, all); if (!r.ok) reply([{ t: 'photo-no', v: m.v, text: r.text, wait: r.wait }]); return true;
  }
}
