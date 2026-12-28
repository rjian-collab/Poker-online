// 玩家檔案 API 的全部邏輯。底線開頭，Vercel 不會把它當成函式。測試與開發時換成記憶體或檔案儲存。
// 整個資料庫是一個 db.json：讀到記憶體、改完後用 ETag 條件式寫回；別的執行個體先寫了就重讀、重算、再寫。
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { cleanUser, passwordProblem, userProblem } from '../src/account.js';
import { checkPhoto, verOf } from '../src/photos.js';
import { applyReport, FACTS, newProfile, normalize, tidyName, AVATAR_IDS, TITLES } from '../src/achievements.js';

export const LIMITS = {
  players: 1000, newPerDay: 150, games: 500, writesMonth: 1700, writesHard: 1950, writesDay: 300, body: 200000, reports: 20,
  ticketMs: 12 * 3600e3, lateMs: 7 * 864e5, tombMs: 9 * 864e5, cacheMs: 5 * 60e3, top: 50, seen: 20, rate: 1,
  devices: 5, tries: 5, triesAll: 40, lockMs: 15 * 60e3, locksDay: 15, fresher: 60, kdf: 6, // 登入：見 guard()
  sync: 100, // 每天最多為了跨裝置同步多讀幾次，用完就看 5 分鐘內的快取
};
const DAY = 864e5, DB = 'db.json', MODES = /^[a-z]{1,16}$/, ID = /^[0-9a-f]{32}$/, CODE = /^[A-HJKMNP-Z2-9]{16}$/, GAME = /^[a-z0-9-]{16,40}$/;
const day = t => Math.floor((t + 8 * 3600e3) / DAY), month = t => new Date(t + 8 * 3600e3).toISOString().slice(0, 7); // 以台灣時間分日、分月
const int = (x, lo, hi) => Number.isInteger(x) && x >= lo && x <= hi;
const plain = x => !!x && typeof x === 'object' && !Array.isArray(x);
class Fail extends Error { constructor(code, text, status = 400, extra) { super(text); Object.assign(this, { code, status, extra }); } }

// ---- 儲存層：read(etag, name) → null（檔案不存在）| { same:true } | { text, etag }；write(name, text, { etag | create }) → 新 etag，衝突時丟 Conflict；del([name]) 不存在也算成功 ----
export class Conflict extends Error {}
const strong = e => (e || '').replace(/^W\//, ''); // CDN 壓縮過的回應會帶弱 ETag，條件式寫入要用原本的
export function blobStore() {
  const sdk = () => import('@vercel/blob'); // 憑證由 SDK 自己找：OIDC＋BLOB_STORE_ID，或 BLOB_READ_WRITE_TOKEN
  return {
    async read(etag, name = DB) { // 照片檔寫好就不會再改，可以走快取，省讀取次數；存檔一定要讀最新的
      const { get } = await sdk(), r = await get(name, { access: 'private', useCache: name !== DB, ...(etag && { ifNoneMatch: etag }), abortSignal: AbortSignal.timeout(6000) });
      if (r === null) return null; if (r.statusCode === 304) return { same: true };
      if (!r.blob.etag) throw new Error('儲存空間沒有回 ETag'); // 沒有它就不能安全寫回
      return { text: await new Response(r.stream).text(), etag: strong(r.blob.etag) };
    },
    async write(name, text, { etag, create } = {}) {
      const { put, BlobPreconditionFailedError } = await sdk();
      try {
        const r = await put(name, text, { access: 'private', addRandomSuffix: false, contentType: 'application/json', cacheControlMaxAge: name.startsWith('photo/') ? 86400 : 60, allowOverwrite: !create, ...(etag && { ifMatch: etag }), abortSignal: AbortSignal.timeout(9000) });
        return strong(r.etag);
      } catch (e) { if (e instanceof BlobPreconditionFailedError || (create && /already exists/i.test(e.message))) throw new Conflict(); throw e; }
    },
    async del(names) { const { del } = await sdk(); await del(names, { abortSignal: AbortSignal.timeout(6000) }); },
  };
}
/** 測試與本機開發用。io 可換成檔案：{ load(name), save(name, text), del(name) }。Vercel 上不准用。 */
export function memoryStore(io) {
  if (process.env.VERCEL) throw new Error('正式環境不可使用測試儲存');
  const files = new Map(), load = n => (io ? io.load(n) : files.get(n)) ?? null, save = (n, t) => (io ? io.save(n, t) : files.set(n, t));
  const tagOf = t => `"${createHash('md5').update(t).digest('hex')}"`;
  return {
    files, reads: 0, writes: 0,
    async del(names) { for (const n of names) io ? io.del(n) : files.delete(n); },
    async read(etag, name = DB) { this.reads++; const t = load(name); return t === null ? null : tagOf(t) === etag ? { same: true } : { text: t, etag: tagOf(t) }; },
    async write(name, text, { etag, create } = {}) { this.writes++; const t = load(name); if ((create && t !== null) || (etag && (t === null || tagOf(t) !== etag))) throw new Conflict(); save(name, text); return tagOf(text); },
  };
}

// ---- 資料庫 ----
// { v, secret, players:{id:玩家}, games:[最近的 gameId], pairs:{'日|同桌的人':局數}, gone:{已刪除 id 的雜湊:時間}, use:{month,n,day,d,fresh}, trash?:[等著刪的照片檔名] }
const emptyDb = () => ({ v: 1, secret: randomBytes(32).toString('hex'), players: {}, games: [], pairs: {}, gone: {}, use: {} });
function parse(text) { // 壞掉就丟錯，絕不當成空的
  let d; try { d = JSON.parse(text); } catch { d = null; }
  if (!plain(d) || d.v !== 1 || !/^[0-9a-f]{64}$/.test(d.secret) || !['players', 'pairs', 'gone', 'use'].every(k => plain(d[k])) || !Array.isArray(d.games)) throw new Fail('broken', '存檔讀取異常，已停止寫入以保護資料', 503);
  return d;
}
// 存檔只留不能推算的欄位
const pack = (p, x) => ({ h: x.h, at: x.at, seen: x.seen, name: p.name, no: p.no, avatar: p.avatar, xpTotal: p.xpTotal, stats: p.stats, achievements: p.achievements, title: p.title, frame: p.frame, badges: p.badges, ...(p.bare && { bare: true }), hide: p.hide, rev: p.rev });
const open = p => { const { id, ...x } = normalize(p); return x; }; // 給人看的版本，沒有內部 id 與雜湊

export function createApi({ store, now = Date.now, limits: L = {} }) {
  L = { ...LIMITS, ...L };
  let db = null, etag = null, at = -Infinity, loading = null, queue = [], busy = false, wasted = 0;
  const hits = new Map();

  async function load(maxAge = L.cacheMs) {
    if (db && now() - at < maxAge) return db;
    return loading ??= (async () => {
      try {
        const r = await store.read(etag ?? undefined);
        if (r?.same) { at = now(); return db; }
        if (r === null) {
          if (db) throw new Fail('broken', '存檔不見了，已停止寫入', 503); // 剛才還在：不可拿空的蓋上去
          const fresh = emptyDb(); touch(fresh, 1);
          try { etag = await store.write(DB, JSON.stringify(fresh), { create: true }); db = fresh; }
          catch (e) { if (!(e instanceof Conflict)) throw e; const x = await store.read(); if (!x?.text) throw new Fail('busy', '請稍後再試', 503); db = parse(x.text); etag = x.etag; } // 別人先建好了
        } else { db = parse(r.text); etag = r.etag; }
        at = now(); return db;
      } finally { loading = null; }
    })();
  }
  function usage(d) { const t = now(), u = d.use; return { month: month(t), n: u.month === month(t) ? u.n : 0, day: day(t), d: u.day === day(t) ? u.d : 0, fresh: u.day === day(t) ? u.fresh ?? 0 : 0, locks: u.day === day(t) ? u.locks ?? 0 : 0 }; }
  // 不等快取到期就重讀。登入用的每小時有上限，同步用的（sync）每天有上限，分開算才不會互相用光；用完就只能看快取，回 false
  const spare = { fresher: { t: 0, n: 0 }, sync: { t: 0, n: 0 } };
  async function fresher(maxAge = 1e4, kind = 'fresher') {
    await load(); if (now() - at < maxAge) return true;
    const x = spare[kind]; if (now() - x.t > (kind === 'sync' ? DAY : 3600e3)) Object.assign(x, { t: now(), n: 0 }); if (x.n >= L[kind]) return false;
    x.n++; await load(maxAge); return true;
  }
  function touch(d, k) { const u = usage(d); u.n += k; u.d += k; d.use = u; }

  const LATER = () => new Fail('later', '這段時間的存檔次數用完了，先記在這台裝置，之後會自動補送', 200, { later: true });
  /* 刪照片檔。原則：存檔可能還指著的檔案絕不刪，寧可多佔空間。
     d.trash：已經沒人用、等著刪的檔名，和「不再使用」寫在同一次存檔裡，所以那次有沒有收到回應都不會漏刪。
     limbo：新檔已經寫好、但不確定存檔有沒有指到它；下一次存檔成功後，舊的寫入不可能再生效，才看它有沒有人用。 */
  const cleaned = new Set(), limbo = new Set(), uses = (d, f) => Object.values(d.players).some(p => p.pic?.f === f);
  async function drop(names) { names = names.filter(f => !cleaned.has(f)); if (!names.length) return; try { await store.del(names); if (cleaned.size > 5000) cleaned.clear(); names.forEach(f => cleaned.add(f)); } catch (e) { console.error('刪圖失敗', e.message); } } // 刪不掉就下次再刪，不能讓存檔失敗

  // 同時進來的修改併成一次寫入。job.fn(d) 直接改 d 並回傳結果；要拒絕就在改動之前丟 Fail；回 { skip:true, ... } 表示不用寫
  const mutate = (fn, hard = false) => new Promise((ok, no) => { queue.push({ fn, hard, ok, no }); pump(); });
  async function pump() {
    if (busy) return; busy = true;
    while (queue.length) { const jobs = queue.splice(0); try { await commit(jobs); } catch (e) { jobs.forEach(j => j.no(e)); } }
    busy = false;
  }
  async function commit(jobs) {
    for (let k = 0; ; k++) {
      const base = await load(k ? 0 : undefined), d = structuredClone(base), u = usage(d), out = []; let dirty = false;
      for (const j of jobs) {
        try {
          if (u.n >= (j.hard ? L.writesHard : L.writesMonth) || (!j.hard && u.d >= L.writesDay)) throw LATER();
          const r = j.fn(d); out.push([j.ok, r]); dirty ||= !r?.skip;
        } catch (e) { out.push([j.no, e]); }
      }
      if (dirty) {
        const backup = base.use.day !== day(now()); // 今天第一次寫入：順便把寫入前的內容留一份
        touch(d, 1 + wasted + (backup ? 1 : 0));
        const old = Object.entries(base.players).filter(([id, p]) => p.pic && d.players[id]?.pic?.f !== p.pic.f).map(([, p]) => p.pic.f), stuck = [...limbo]; // 換掉、移除、刪除帳號、被淘汰的頭像照片
        const trash = [...(d.trash ?? []).filter(f => !cleaned.has(f)), ...old].slice(-500); if (trash.length) d.trash = trash; else delete d.trash;
        try {
          const spent = wasted; etag = await store.write(DB, JSON.stringify(d), { etag }); wasted -= spent; db = d; at = now();
          if (backup) await store.write(`backup-${day(now()) % 7}.json`, JSON.stringify(base)).catch(e => console.error('備份失敗', e.message));
        } catch (e) {
          if (!(e instanceof Conflict)) { at = -Infinity; throw e; } // 不確定有沒有寫進去：下次一定重讀
          wasted++; at = -Infinity;
          if (k >= 7) throw new Fail('busy', '存檔正忙，請稍後再試', 503, { later: true });
          await new Promise(r => setTimeout(r, Math.random() * 60 * 2 ** Math.min(k, 4))); continue;
        }
        stuck.forEach(f => limbo.delete(f)); await drop([...trash, ...stuck.filter(f => !uses(d, f))]);
      }
      for (const [f, v] of out) f(v); return;
    }
  }

  // ---- 身分與票券 ----
  const KEY = /^[0-9a-f]{64}$/, mac = (d, kind, text) => createHmac('sha256', d.secret).update(`${kind}:${text}`).digest('hex');
  const codeHash = (d, code) => mac(d, 'code', code).slice(0, 32), tomb = (d, id) => mac(d, 'gone', id).slice(0, 24);
  const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
  const key = d => createHash('sha256').update(`ticket:${d.secret}`).digest();
  // 票券整個加密（AES-256-GCM）：拿到票券的房主看不到內部 id，也改不了內容
  function seal(d, body) {
    const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key(d), iv), x = Buffer.concat([c.update(JSON.stringify(body)), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), x]).toString('base64url');
  }
  function unseal(d, ticket, when) {
    if (typeof ticket !== 'string' || !/^[\w-]{40,600}$/.test(ticket)) return null;
    try {
      const b = Buffer.from(ticket, 'base64url'), c = createDecipheriv('aes-256-gcm', key(d), b.subarray(0, 12)); c.setAuthTag(b.subarray(12, 28));
      const t = JSON.parse(Buffer.concat([c.update(b.subarray(28)), c.final()]));
      return when >= t.t - 6e5 && when <= t.t + L.ticketMs ? t : null; // 看的是牌局結束的時間，離線後補送才認得；補送期限另有 lateMs
    } catch { return null; }
  }
  // 驗證本人；還沒有存檔的新玩家回 null。憑證是救援碼，或登入時發給這台裝置的金鑰（改密碼後其他金鑰失效，回 logout）
  function who(d, { id, code, key: k }) {
    const text = k === undefined ? code : k;
    if (typeof id !== 'string' || !ID.test(id) || typeof text !== 'string' || !(k === undefined ? CODE : KEY).test(text)) throw new Fail('auth', '玩家資料不正確', 401);
    if (Object.hasOwn(d.gone, tomb(d, id))) throw new Fail('gone', '這份玩家資料已經刪除', 410);
    const p = Object.hasOwn(d.players, id) ? d.players[id] : null;
    if (k !== undefined) { const x = keyHash(d, k); if (!p?.dev?.some(v => same(v.h, x))) throw new Fail('logout', '這台裝置已經登出，請重新登入', 401); return p; }
    if (p && !same(p.h, codeHash(d, code))) throw new Fail('auth', '玩家資料不正確', 401);
    return p;
  }

  // 快取可能是舊的：剛在別的執行個體登入的裝置，要重讀過才可以說它已登出
  async function auth(b) {
    try { return who(await load(), b); } catch (e) { if (e.code !== 'logout') throw e; if (!await fresher(0)) throw new Fail('busy', '存檔正忙，請稍後再試', 503, { later: true }); return who(db, b); }
  }

  // ---- 帳號密碼（選用） ----
  const keyHash = (d, k) => mac(d, 'device', k).slice(0, 32), findUser = (d, u) => Object.entries(d.players).find(([, p]) => p.u === u) ?? [];
  const NO = () => new Fail('login', '帳號或密碼不對', 401), LOCKED = () => new Fail('lock', '試太多次了，等 15 分鐘再試，或用救援碼', 429);
  let hashing = 0;
  async function kdf(pw, salt) {
    if (hashing >= L.kdf) throw new Fail('busy', '現在太多人登入，等幾秒再試', 503, { later: true }); hashing++;
    try { return await new Promise((ok, no) => scrypt(pw.normalize('NFC'), Buffer.from(salt, 'hex'), 32, { N: 32768, r: 8, p: 1, maxmem: 64 << 20 }, (e, x) => (e ? no(e) : ok(x.toString('hex'))))); } finally { hashing--; }
  }
  async function newPw(pw) { const s = randomBytes(16).toString('hex'); return { s, k: await kdf(pw, s) }; }
  const verify = async (d, p, u, pw) => same(await kdf(pw, p?.pw.s ?? mac(d, 'salt', u).slice(0, 32)), p?.pw.k ?? '0'.repeat(64)); // 沒有這個帳號也照算一次，時間才會差不多
  /* 防猜。次數記在記憶體，到門檻才寫一次鎖定，其他執行個體重讀後就看得到：
     同一帳號＋同一網路連錯 5 次，只鎖那個網路 15 分鐘；同一帳號不分網路錯 40 次，整個帳號停止密碼登入 15 分鐘，之後至少開放 15 分鐘才會再鎖。
     鎖的只有密碼登入：已登入的裝置與救援碼不受影響，所以別人鬧不倒這個帳號。不存在的帳號也一樣鎖，看不出差別。每天最多寫 15 次鎖定，超過的只留在記憶體。 */
  const fails = new Map(), locks = new Map();
  async function guard(u, ip, test) {
    await fresher(); const net = ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip, one = mac(db, 'lock', `${u}|${net}`).slice(0, 20), all = mac(db, 'lock', u).slice(0, 20), until = k => Math.max(db.locks?.[k] ?? 0, locks.get(k) ?? 0), t = now();
    if (until(one) > t || until(all) > t) throw LOCKED();
    const bump = k => { if (fails.size > 5000) fails.clear(); const x = fails.get(k), y = !x || t - x.t > L.lockMs ? { t, n: 0 } : x; y.n++; fails.set(k, y); return y; }, a = bump(one), b = bump(all); // 先算一次再比對，同時送很多個也不會多猜
    if (a.n > L.tries) throw LOCKED();
    let ok; try { ok = await test(); } catch (e) { a.n--; b.n--; throw e; }
    if (ok) { fails.delete(one); b.n--; return; }
    const full = [a.n >= L.tries && one, b.n >= L.triesAll && until(all) + L.lockMs < t && all].filter(Boolean);
    for (const k of full) { locks.set(k, t + L.lockMs); fails.delete(k); } if (locks.size > 5000) locks.clear();
    if (full.length) await mutate(d => { const w = usage(d); if (w.locks >= L.locksDay) return { skip: true }; w.locks++; d.use = w; d.locks = Object.fromEntries(Object.entries(d.locks ?? {}).filter(([, x]) => x + L.lockMs > t)); for (const k of full) d.locks[k] = t + L.lockMs; return {}; }).catch(() => {});
    throw NO();
  }
  const newKey = () => randomBytes(32).toString('hex'), extraOf = p => ({ ...(p.u && { u: p.u, pw: p.pw, dev: p.dev }), ...(p.pic && { pic: p.pic }), nameAt: p.nameAt }); // pic：{ v:內容的版本, f:檔名 }，檔名不給任何人看
  // 發一把金鑰給這台裝置。keep 為 false 時，其他裝置全部登出
  function enroll(d, id, k, { keep = true, ...set } = {}) {
    const p = d.players[id] = { ...d.players[id], ...set }; p.dev = [...(keep ? p.dev ?? [] : []), { h: keyHash(d, k), t: now() }].slice(-L.devices);
    return { ...mine(d, id, p), id, key: k };
  }

  // ---- 報告：全部重新檢查，只挑認得的欄位 ----
  function checkReport(r, shift) {
    const bad = t => { throw new Fail('report', t); }, t = now();
    if (!plain(r) || r.v !== 1 || typeof r.gameId !== 'string' || !GAME.test(r.gameId)) bad('報告格式不正確');
    if (!['bigtwo', 'bluff'].includes(r.game) || !['first', 'last'].includes(r.finish) || typeof r.mode !== 'string' || !MODES.test(r.mode)) bad('遊戲不正確');
    if (!Number.isFinite(r.at)) bad('時間不正確');
    const at = Math.min(t, Math.floor(r.at + shift)); if (at < t - L.lateMs) bad('這局太久以前了'); // 只看「多久以前結束」，裝置時鐘不準也沒關係
    const P = r.players, n = P?.length;
    if (!Array.isArray(P) || n < 2 || n > (r.game === 'bigtwo' ? 4 : 8) || !P.every(plain)) bad('人數不正確');
    if (!P.every(p => int(p.pid, 1, 1e6) && [null, 'easy', 'normal', 'hard'].includes(p.bot) && int(p.delta, -700, 5000) && int(p.left, 0, 108)) || new Set(P.map(p => p.pid)).size !== n) bad('玩家不正確');
    const wins = P.filter(p => p.win === true); // 只有一位第一名，而且他的分數最高；所有人的分數加起來是 0
    if (wins.length !== 1 || P.reduce((s, p) => s + p.delta, 0) !== 0 || P.some(p => p.delta > wins[0].delta)) bad('分數不正確');
    if (r.finish === 'last' && [...P].sort((a, b) => b.delta - a.delta).some((p, i) => p.delta !== n - 1 - 2 * i)) bad('名次不正確');
    if (r.finish === 'first' && P.some(p => p.win !== true && p.delta > 0)) bad('分數不正確');
    return {
      v: 1, gameId: r.gameId, game: r.game, mode: r.mode, finish: r.finish, at,
      players: P.map(p => ({ pid: p.pid, bot: p.bot, quit: p.quit === true, win: p.win === true, delta: p.delta, left: p.left, f: Object.fromEntries(Object.entries(FACTS).map(([k, max]) => [k, Math.min(max, Math.max(0, Math.floor(Number(plain(p.f) && Object.hasOwn(p.f, k) ? p.f[k] : 0)) || 0))])) })),
    };
  }
  const WEIGHT = n => (n < 6 ? 1 : n < 12 ? 0.5 : n < 20 ? 0.25 : 0); // 同一批人今天第幾場
  function admit(d, t, pid) { // 票券對應的玩家；第一次出現就建立
    if (Object.hasOwn(d.gone, tomb(d, t.i))) return null;
    let p = Object.hasOwn(d.players, t.i) ? d.players[t.i] : null;
    if (p && !same(p.h, t.h)) return null;
    if (!p) {
      const u = usage(d); if (u.fresh >= L.newPerDay) return null; u.fresh++; d.use = u;
      p = d.players[t.i] = pack({ ...newProfile({ id: t.i, name: t.n, avatar: t.a }), hide: !!t.x }, { h: t.h, at: now(), seen: [] });
    }
    return { pid, id: t.i, t };
  }
  function evict(d) { // 最久沒玩、場數又最少的先走：每多一局多留一天，最多多留 50 天
    const all = Object.entries(d.players), over = all.length - L.players; if (over <= 0) return;
    const keep = p => p.at + (Math.min(50, p.stats.games) + (p.u ? 60 : 0)) * DAY; // 有綁帳號的再多留 60 天
    for (const [id] of all.sort((a, b) => keep(a[1]) - keep(b[1])).slice(0, over)) delete d.players[id];
  }
  function applyOne(d, r, tickets) {
    if (d.games.includes(r.gameId)) return { gameId: r.gameId, ok: true, dup: true, players: seen(d, r, tickets) };
    const found = [], ids = new Set();
    for (const p of r.players) {
      if (p.bot) continue;
      const t = Object.hasOwn(tickets, p.pid) ? unseal(d, tickets[p.pid], r.at) : null, x = t && !ids.has(t.i) ? admit(d, t, p.pid) : null; // 同一個人開兩個分頁只算一位
      if (x) { ids.add(x.id); found.push(x); } else p.guest = true;
    }
    if (!found.length) return { gameId: r.gameId, ok: false, code: 'ticket', error: '沒有有效的票券' };
    const solo = found.length < 2;
    if (solo && d.players[found[0].id].seen.includes(r.gameId)) return { gameId: r.gameId, ok: true, dup: true, players: seen(d, r, tickets) };
    r.ranked = !solo; r.weight = 1;
    if (!solo) {
      const k = `${day(r.at)}|${mac(d, 'pair', [...ids].sort().join()).slice(0, 16)}`, n = d.pairs[k] ?? 0; r.weight = WEIGHT(n); d.pairs[k] = n + 1;
      d.games = [...d.games, r.gameId].slice(-L.games); // 單人練習記在自己名下，不占這裡
    }
    const players = found.map(({ pid, id, t }) => {
      const old = d.players[id], fresh = !t.k && t.t >= (old.nameAt ?? 0) /* 新版改名走 save；票券的名字可能是別台裝置的舊名字 */, res = applyReport({ ...old, id, ...(fresh && { name: t.n }) }, r, pid);
      d.players[id] = { ...pack(res.profile, { h: old.h, at: Math.max(old.at, r.at), seen: [...old.seen, r.gameId].slice(-L.seen) }), ...extraOf(old), nameAt: fresh ? t.t : old.nameAt };
      return { pid, ...res, profile: open(res.profile) };
    });
    return { gameId: r.gameId, ok: true, ranked: r.ranked, weight: r.weight, players };
  }
  const seen = (d, r, tickets) => r.players.flatMap(p => { const t = !p.bot && Object.hasOwn(tickets, p.pid) && unseal(d, tickets[p.pid], r.at), x = t && Object.hasOwn(d.players, t.i) && d.players[t.i]; return x ? [{ pid: p.pid, profile: open(x) }] : []; });
  function prune(d) {
    const t = now(), from = day(t - L.lateMs) - 1;
    for (const k of Object.keys(d.pairs)) if (parseInt(k) < from) delete d.pairs[k];
    for (const [k, x] of Object.entries(d.gone)) if (t - x > L.tombMs) delete d.gone[k];
  }

  // ---- 各個動作 ----
  const board = d => Object.entries(d.players).filter(([, p]) => !p.hide && p.name && p.stats.games).sort(([, a], [, b]) => b.stats.wins - a.stats.wins || b.stats.wins / b.stats.games - a.stats.wins / a.stats.games || a.at - b.at);
  const mine = (d, id, p) => { const list = board(d), k = list.findIndex(x => x[0] === id); return { ok: true, profile: p && open(p), seen: p?.seen ?? [], rank: k < 0 ? null : k + 1, total: list.length, account: p?.u ?? null, pic: p?.pic?.v ?? null }; };
  const ops = {
    async ticket(b) {
      const name = tidyName(b.name); if (!name) throw new Fail('name', '請先輸入名字');
      const p = await auth(b), t = now();
      return { ok: true, ticket: seal(db, { i: b.id, h: p?.h ?? codeHash(db, b.code), n: name, a: AVATAR_IDS.includes(b.avatar) ? b.avatar : undefined, x: b.hide === true ? 1 : undefined, k: b.keep === true ? 1 : undefined, t }), exp: t + L.ticketMs };
    },
    async get(b) { let p = await auth(b); if (b.fresh === true) { await fresher(15e3, 'sync'); p = who(db, b); } if (!p) { await fresher(); p = who(db, b); } return mine(db, b.id, p); }, // 可能是別的執行個體剛建立的
    async leaderboard() {
      const d = await load(), list = board(d);
      return { ok: true, at: now(), total: list.length, rows: list.slice(0, L.top).map(([, p], i) => { const { achievements, unlocked, hide, rev, ...x } = open(p), need = TITLES.find(t => t.id === x.title)?.need.ach; /* 稱號靠成就驗證，要一起給 */ return { rank: i + 1, ...x, achievements: Object.fromEntries([...x.shown, need].filter(k => achievements[k]).map(k => [k, achievements[k]])) }; }) };
    },
    async save(b) {
      const s = plain(b.card) ? b.card : {}; await auth(b);
      return mutate(d => {
        const p = who(d, b); if (!p) return { skip: true, ok: true, profile: null }; // 還沒打過任何一局：設定留在本機，等第一局建立
        const x = normalize({ ...p, id: b.id, ...Object.fromEntries(['avatar', 'title', 'frame', 'badges', 'bare', 'hide'].filter(k => Object.hasOwn(s, k)).map(k => [k, s[k]])), name: tidyName(s.name) || p.name }); // 沒解鎖的會被 normalize 換回預設
        const next = { ...pack(x, p), ...extraOf(p), nameAt: tidyName(s.name) ? now() : p.nameAt };
        if (JSON.stringify(next) === JSON.stringify({ ...p, nameAt: next.nameAt })) return { skip: true, ...mine(d, b.id, p) };
        next.rev++; d.players[b.id] = next; return mine(d, b.id, next);
      });
    },
    async report(b) {
      if (!Array.isArray(b.reports) || !b.reports.length || b.reports.length > L.reports) throw new Fail('report', '報告數量不正確');
      const shift = Number.isFinite(b.now) ? now() - b.now : 0, list = b.reports.map(x => { try { if (!plain(x)) throw new Fail('report', '報告格式不正確'); return { r: checkReport(x.report, shift), tickets: plain(x.tickets) ? x.tickets : {} }; } catch (e) { if (!(e instanceof Fail)) throw e; return { bad: { gameId: String(x?.report?.gameId ?? '').slice(0, 40), ok: false, code: e.code, error: e.message } }; } });
      if (list.every(x => x.bad)) return { ok: true, results: list.map(x => x.bad) };
      return mutate(d => {
        const results = list.map(x => x.bad ?? applyOne(d, structuredClone(x.r), x.tickets));
        if (results.every(x => !x.ok || x.dup)) return { skip: true, ok: true, results };
        evict(d); prune(d); return { ok: true, results };
      });
    },
    async recover(b) {
      const code = typeof b.code === 'string' ? b.code.toUpperCase().replace(/[^A-Z0-9]/g, '') : ''; if (!CODE.test(code)) throw new Fail('code', '救援碼是 16 碼英文和數字');
      const find = d => { const h = codeHash(d, code); return Object.entries(d.players).find(([, p]) => same(p.h, h)); };
      await fresher(); const x = find(db);
      if (!x) throw new Fail('code', '找不到這組救援碼。打完第一局並存檔後才能救援', 404);
      if (!x[1].u) return { ...mine(db, x[0], x[1]), id: x[0] };
      const k = newKey(); return mutate(d => { const y = find(d); if (!y) throw new Fail('code', '找不到這組救援碼', 404); return enroll(d, y[0], k); }); // 有帳號的發金鑰，改密碼時才登得出去
    },
    async register(b, ip) { // 把目前這份檔案綁上帳號；還沒打過牌的人也可以先註冊
      const u = cleanUser(b.user), why = userProblem(u) || passwordProblem(b.pw, u); if (why) throw new Fail('account', why);
      let p = await auth(b); if (!p) { await fresher(); p = who(db, b); }
      if (p?.u === u) return ops.login(b, ip); if (p?.u) throw new Fail('account', '這份戰績已經有帳號了'); // 上次其實成功、只是沒收到回應
      const taken = () => new Fail('taken', '這個帳號有人用了，換一個', 409); if (findUser(db, u)[1]) throw taken();
      const pw = await newPw(b.pw), k = newKey();
      return mutate(d => {
        const q = who(d, b); if (q?.u) throw new Fail('account', '這份戰績已經有帳號了'); if (findUser(d, u)[1]) throw taken();
        if (!q) { const w = usage(d); if (w.fresh >= L.newPerDay) throw new Fail('later', '今天註冊的人太多了，明天再試', 429); w.fresh++; d.use = w; d.players[b.id] = pack(newProfile({ id: b.id, name: tidyName(b.name), avatar: b.avatar }), { h: codeHash(d, b.code), at: now(), seen: [] }); evict(d); if (!d.players[b.id]) throw new Fail('later', '玩家太多了，先打一局再註冊', 429); }
        return enroll(d, b.id, k, { u, pw });
      });
    },
    async login(b, ip) {
      const u = cleanUser(b.user), pw = typeof b.pw === 'string' ? b.pw.slice(0, 200) : ''; if (userProblem(u) || !pw) throw NO();
      let id, was; await guard(u, ip, async () => { const [i, p] = findUser(db, u); id = i; was = p?.pw.k; return verify(db, p, u, pw); });
      const k = newKey(); return mutate(d => { const p = d.players[id]; if (p?.pw?.k !== was) throw NO(); return enroll(d, id, k); });
    },
    async password(b, ip) { // 要舊密碼，或救援碼（忘記密碼時）。改完只留這台裝置
      const k = newKey(), rescue = typeof b.rescue === 'string' ? b.rescue.toUpperCase().replace(/[^A-Z0-9]/g, '') : null; let id, u, was;
      if (rescue !== null) {
        await fresher(); const h = codeHash(db, rescue), x = CODE.test(rescue) && Object.entries(db.players).find(([, p]) => same(p.h, h)); if (!x) throw new Fail('code', '找不到這組救援碼', 404);
        if (!x[1].u) throw new Fail('code', '這份戰績還沒有帳號，請到「設定」用救援碼找回'); [id, u] = [x[0], x[1].u];
      } else {
        const p = await auth(b); if (!p?.u) throw new Fail('account', '這份戰績還沒有帳號'); if (typeof b.old !== 'string') throw NO();
        id = b.id; u = p.u; await guard(u, ip, () => { const q = db.players[id]; was = q?.pw?.k; return verify(db, q?.pw ? q : null, u, b.old.slice(0, 200)); }).catch(e => { throw e.code === 'login' ? new Fail('login', '舊密碼不對', 403) : e; });
      }
      const why = passwordProblem(b.pw, u); if (why) throw new Fail('account', why); const pw = await newPw(b.pw);
      return mutate(d => { const p = d.players[id]; if (!p?.u || (was && p.pw.k !== was)) throw NO(); return enroll(d, id, k, { keep: false, pw }); });
    },
    // 頭像照片：每張一個檔案，檔名是亂數；存檔裡只記版本和檔名。只有帳號本人拿得到，同房的人仍由房主傳
    async 'photo-set'(b) {
      const data = b.photo, v = data === null ? null : checkPhoto(data) ? verOf(data) : false; if (v === false) throw new Fail('photo', '這張圖沒辦法使用，換一張試試');
      const owner = d => { const p = who(d, b); if (!p?.u) throw new Fail('account', '登入帳號後，頭像照片才能存到雲端'); return p; };
      await auth(b); const sure = await fresher(), p = owner(db); if (sure && (p.pic?.v ?? null) === v) { await drop(db.trash ?? []); return mine(db, b.id, p); } // 上次其實成功、只是沒收到回應
      let f = null;
      if (v) {
        const u = usage(db); if (u.n + 2 > L.writesMonth || u.d + 2 > L.writesDay) throw LATER();
        f = `photo/${randomBytes(16).toString('hex')}.json`; wasted++; // 這次寫入跟著下一次存檔一起記帳
        try { await store.write(f, JSON.stringify({ v, data }), { create: true }); } catch (e) { await drop([f]); throw e; }
      }
      try {
        return await mutate(d => { const q = owner(d), { u, pw, dev, pic, nameAt, ...rest } = q; const next = d.players[b.id] = { ...rest, rev: q.rev + 1, ...extraOf({ ...q, pic: f && { v, f } }) }; return mine(d, b.id, next); }, !v); // 舊檔由 commit 刪；額度滿了也要能移除
      } catch (e) {
        if (!f) throw e;
        if (e instanceof Fail && e.code !== 'busy') { if (!uses(db, f)) await drop([f]); throw e; } // 確定沒寫進去
        limbo.add(f); let d; try { d = await load(0); } catch { throw e; } // 不確定有沒有寫進去：重讀確認。還沒看到也可能晚點才生效，圖先留著
        const q = d.players[b.id]; if (q?.pic?.f !== f) throw e;
        limbo.delete(f); await drop(d.trash ?? []); return mine(d, b.id, q);
      }
    },
    async 'photo-get'(b) {
      let p = await auth(b); if (p?.pic?.v !== b.v) { await fresher(); p = who(db, b); } if (!p?.pic) return { ok: true, pic: null, photo: null };
      let r = await store.read(undefined, p.pic.f); if (!r) { await fresher(0); p = who(db, b); r = p?.pic && await store.read(undefined, p.pic.f); } // 剛好被別台裝置換掉
      let x; try { x = JSON.parse(r.text); } catch { /* 下面統一處理 */ } if (!checkPhoto(x?.data)) throw new Fail('photo', '雲端的頭像照片讀不到', 404);
      return { ok: true, pic: p.pic.v, photo: x.data };
    },
    async delete(b) {
      try { await auth(b); } catch (e) { if (e.code === 'gone') { await drop(db.trash ?? []); return { ok: true }; } throw e; } // 上次其實刪好了：照片檔可能還沒刪
      return mutate(d => { try { who(d, b); } catch (e) { if (e.code === 'gone') return { skip: true, ok: true }; throw e; } delete d.players[b.id]; d.gone[tomb(d, b.id)] = now(); return { ok: true }; }, true); // 還沒用完的票券也不能讓他復活
    },
  };

  // ---- 進出 ----
  const RATE = { report: 40, recover: 20, login: 60, register: 40, password: 20, save: 40, 'photo-set': 20, 'photo-get': 60, delete: 10, all: 240 }; // 每個 IP 每 5 分鐘。學校會共用 IP，所以放寬
  const ipOf = req => (req.headers.get('x-real-ip') || req.headers.get('x-forwarded-for') || '').split(',')[0].trim().slice(0, 60);
  function limit(req, op) {
    const t = now(), ip = ipOf(req);
    if (hits.size > 5000) hits.clear();
    for (const k of ['all', op]) { if (!RATE[k]) continue; const id = `${ip}|${k}`, x = hits.get(id); if (!x || t - x.t > 3e5) hits.set(id, { t, n: 1 }); else if (++x.n > RATE[k] * L.rate) throw new Fail('rate', '太多次了，請等幾分鐘', 429, { later: true }); }
  }
  const send = (body, status = 200, headers = {}) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers } });
  return async function handle(req) {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'GET') {
        if (url.searchParams.get('op') !== 'leaderboard' || url.searchParams.size !== 1) throw new Fail('op', '不認得的動作', 404);
        limit(req, 'leaderboard'); return send(await ops.leaderboard(), 200, { 'Cache-Control': 'public, max-age=0, must-revalidate', 'Vercel-CDN-Cache-Control': 'public, max-age=60, stale-while-revalidate=60' });
      }
      if (req.method !== 'POST') throw new Fail('op', '不支援的方法', 405);
      const from = req.headers.get('origin'), hosts = [url.host, req.headers.get('host'), req.headers.get('x-forwarded-host')];
      if (from && !hosts.includes(from.replace(/^https?:\/\//, ''))) throw new Fail('origin', '來源不正確', 403);
      if (!/^application\/json\b/i.test(req.headers.get('content-type') ?? '')) throw new Fail('type', '格式不正確', 415);
      if (Number(req.headers.get('content-length')) > L.body) throw new Fail('size', '資料太大', 413);
      const text = await req.text(); if (text.length > L.body) throw new Fail('size', '資料太大', 413);
      let b; try { b = JSON.parse(text); } catch { throw new Fail('json', '格式不正確'); }
      if (!plain(b) || typeof b.op !== 'string' || !Object.hasOwn(ops, b.op)) throw new Fail('op', '不認得的動作');
      limit(req, b.op); const { skip, ...out } = await ops[b.op](b, ipOf(req)); return send(out);
    } catch (e) {
      if (e instanceof Fail) return send({ ok: false, code: e.code, error: e.message, ...e.extra }, e.status);
      console.error('profile', e?.name, e?.message); return send({ ok: false, code: 'server', error: '雲端存檔暫時連不上', later: true }, 503);
    }
  };
}
