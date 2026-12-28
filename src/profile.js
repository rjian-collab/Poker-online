// 玩家檔案（客戶端）：本機資料、票券、待送佇列、名片設定。不碰畫面；雲端連不上時一切照常，之後補送。
/* localStorage 的 rj-player：
   { id, code:救援碼（用帳號登入的裝置沒有，是空字串）, key:登入時發給這台裝置的金鑰, account:帳號名, base:雲端版本|null, rank, total, seen:[雲端算過的 gameId], card:{還沒存到雲端的名片設定}, over:[還沒進 base 的報告], out:[{ report, tickets, solo, id:打這局的身分 }], ticket:{ text, exp, key }, told, soloAt,
     pic:已經和雲端一致的頭像照片版本, picOut:還沒存到雲端的照片（版本，或 'off' 表示移除）, cloud:雲端現在的照片版本 }
   畫面上的檔案 = base ＋ over 逐局算上去，最後蓋上 card，所以離線時也看得到最新戰績。
   card 一定要最後蓋：剛打完還沒上傳的局拿到的徽章、稱號，base 裡還沒有，先蓋會被當成沒解鎖而丟掉。 */
import { after, cancel, fault, hide, note, safe } from './health.js';
import { checkPhoto, verOf } from './photos.js';
import { applyReport, newProfile, normalize, tidyName, FACTS } from './achievements.js';

const KEY = 'rj-player', KEPT = 'rj-accounts', MAX_KEPT = 4, CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', SOLO_MS = 10 * 60e3, KEEP_MS = 7 * 864e5, MAX_OUT = 60, BATCH = 20, WAKE_MS = 30e3;
const CARD = ['avatar', 'title', 'frame', 'badges', 'bare', 'hide'], listeners = new Set();
const list = x => (Array.isArray(x) ? x : []), obj = x => (x && typeof x === 'object' && !Array.isArray(x) ? x : null);
const newId = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
function newRecoveryCode() { let s = ''; while (s.length < 16) for (const b of crypto.getRandomValues(new Uint8Array(24))) if (b < 248 && s.length < 16) s += CHARS[b % 31]; return s; } // 248 = 31×8，不偏差
const create = () => ({ id: newId(), code: newRecoveryCode(), key: null, account: null, base: null, rank: null, total: 0, seen: [], card: {}, over: [], out: [], ticket: null, told: false, soloAt: 0, pic: null, picOut: null, cloud: null });

let S = null, shown = null, state = { error: '', busy: false }, retry = null, tries = 0;
function read() {
  let x = null; try { x = obj(JSON.parse(localStorage.getItem(KEY))); } catch { /* 無痕模式或資料壞了 */ }
  if (!x || !/^[0-9a-f]{32}$/.test(x.id) || !(/^[A-HJKMNP-Z2-9]{16}$/.test(x.code) || (x.code === '' && /^[0-9a-f]{64}$/.test(x.key)))) return null;
  return { ...create(), ...x, base: obj(x.base), card: obj(x.card) ?? {}, seen: list(x.seen), over: list(x.over).filter(r => obj(r) && Array.isArray(r.players)), out: list(x.out).filter(o => obj(o?.report) && obj(o.tickets)), ticket: obj(x.ticket) };
}
/** 每次修改都先重讀，另一個分頁剛寫的才不會被蓋掉。 */
function edit(fn, quiet) {
  S = read() ?? S ?? create(); fn(S);
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* 存不了就只留在記憶體 */ }
  shown = null; if (!quiet) emit();
}
const emit = () => { for (const f of [...listeners]) safe(f, '玩家檔案', getProfile()); };
const ready = () => { if (!S) { S = read(); if (!S) edit(() => {}, true); secret(); } return S; };
const secret = () => hide([S, ...kept()].flatMap(x => [x.id, x.code, x.key, x.account]));

// ---- 這台裝置記住的其他帳號（切換帳號用）----
/* localStorage 的 rj-accounts：[{ id, key, code, account, name, avatar, told, photo, pic, picOut }]，不含現在這個，也沒有密碼。
   登出、刪除、被別的裝置改密碼的帳號都不會留在這裡。 */
function kept() {
  let x = null; try { x = JSON.parse(localStorage.getItem(KEPT)); } catch { /* 無痕模式或資料壞了 */ }
  return list(x).filter(a => obj(a) && /^[0-9a-f]{32}$/.test(a.id) && /^[0-9a-f]{64}$/.test(a.key) && typeof a.account === 'string' && a.account && a.id !== S?.id).slice(0, MAX_KEPT);
}
const keepAll = all => { try { localStorage.setItem(KEPT, JSON.stringify(all)); return true; } catch { return false; } };
/** 換成 next 之前，把現在的帳號記下來，放在 next 原本的位置。沒登入就不用記。回傳錯誤訊息或空字串。 */
function keepMine(next) {
  const all = kept(), i = all.findIndex(a => a.id === next); if (!S.account || !S.key) return '';
  if (i < 0 && all.length >= MAX_KEPT) return FULL;
  const p = getProfile(), me = { id: S.id, key: S.key, code: S.code, account: S.account, name: p.name, avatar: p.avatar, told: S.told, photo: photos?.get() ?? null, pic: S.pic, picOut: S.picOut };
  if (i < 0) all.push(me); else all[i] = me;
  return keepAll(all) ? '' : '這台裝置存不下更多帳號，請先登出再登入';
}
const FULL = `最多記住 ${MAX_KEPT + 1} 個帳號，請先移除一個`;

// ---- 給畫面用 ----
/** 自己的完整檔案。格式見 achievements.js 的 normalize，另有 rank（全體名次或 null）、total（上榜人數）、saved（雲端有存檔）。 */
export function getProfile() {
  const s = ready(); if (shown) return shown;
  let p = normalize({ ...(s.base ?? newProfile({ id: s.id, name: myName() })), id: s.id });
  for (const r of s.over) p = applyReport(p, r, r.me).profile;
  p = normalize({ ...p, ...s.card, id: s.id, ...(myName() && { name: myName() }) });
  return shown = { ...p, rank: s.rank, total: s.total, saved: !!s.base };
}
export const onChange = fn => { listeners.add(fn); return () => listeners.delete(fn); };
/** 給同房的人看的摘要：只有名片用得到的欄位，內部 id、救援碼都不在裡面。 */
export function publicProfile() {
  const p = getProfile(), { solo, winRate, ...stats } = p.stats, keep = new Set([...p.shown, 'last_full', 'quads_single', 'sf_quads', 'comeback26', 'catch50', 'liar5', 'honest_win', 'one_left', 'sflush1']); // 稱號靠這些成就驗證
  return { v: 1, no: p.no, avatar: p.avatar, xpTotal: p.xpTotal, title: p.title, frame: p.frame, badges: p.badges, bare: p.bare, stats, achievements: Object.fromEntries(Object.entries(p.achievements).filter(([k, x]) => x.at && keep.has(k))) };
}
/** 同房的人的名片。對方送來的一律重新檢查；電腦與沒有檔案的人用預設名片。 */
export function profileOf(member) {
  const raw = !member.bot && obj(member.profile), p = normalize({ ...(raw ? { ...raw, id: undefined } : { no: String(member.pid ?? 0).padStart(4, '0').slice(-4) }), name: member.name, avatar: member.avatar });
  return { ...p, id: '', bot: member.bot ?? null, guest: !raw && !member.bot };
}
let typed = '';
const myName = () => { try { return tidyName(JSON.parse(localStorage.getItem('rj-name'))) || typed; } catch { return typed; } };
const keepName = n => { typed = n; shown = null; try { localStorage.setItem('rj-name', JSON.stringify(n)); } catch { /* 同上 */ } };
let saving = null;
/** 首頁輸入的名字。名片上的名字就是它。要和雲端的比，不能和 getProfile() 比：main.js 會先寫 rj-name。 */
export function setName(raw) {
  const n = tidyName(raw), s = ready(); if (n) { keepName(n); if (n !== (s.card.name ?? s.base?.name)) { edit(s => { s.card.name = n; }, true); saveSoon(); } }
  getTicket().then(emit);
}
/** 換頭像、稱號、名片框、徽章、名字、不上排行榜。沒解鎖的會被忽略。回傳新的檔案。 */
export function updateCard(patch) {
  const before = getProfile(), picked = patch?.badges ? { ...patch, bare: !patch.badges.length } : patch ?? {}, next = normalize({ ...before, ...Object.fromEntries(CARD.filter(k => k in picked).map(k => [k, picked[k]])) }), name = tidyName(patch?.name);
  if (name) keepName(name);
  edit(s => { for (const k of CARD) if (JSON.stringify(next[k]) !== JSON.stringify(before[k]) || (patch?.badges && (k === 'badges' || k === 'bare'))) s.card[k] = next[k]; if (name && name !== (s.card.name ?? s.base?.name)) s.card.name = name; });
  saveSoon(); return getProfile();
}
const dirty = () => Object.keys(ready().card).length > 0;
const saveSoon = () => { cancel(saving); if (dirty()) saving = after(() => saveCard(), 8000); }; // 連續改好幾項只存一次
/** 用帳號登入的裝置沒有救援碼，回空字串。 */
export const recoveryCode = () => ready().code.replace(/(.{4})(?=.)/g, '$1-');
export const markCodeSaved = () => edit(s => { s.told = true; });
/** 打完第一局、雲端也存好了，還沒抄過救援碼。 */
export const needCode = () => !ready().told && !!S.base && !!S.code;
export const syncState = () => ({ pending: ready().out.length, saved: !!S.base, busy: state.busy, error: state.error });

// ---- 連線 ----
async function post(body, { keepalive, ms = 9000 } = {}) {
  const stop = new AbortController(), t = setTimeout(() => stop.abort(), ms);
  try {
    const r = await fetch('/api/profile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: stop.signal, keepalive: !!keepalive });
    const x = obj(await r.json()); return x && typeof x.ok === 'boolean' ? x : { ok: false, later: true, error: '雲端存檔暫時連不上' };
  } catch { return { ok: false, later: true, error: '現在連不上雲端，先記在這台裝置' }; } finally { clearTimeout(t); }
}
const self = () => (ready().key ? { id: S.id, key: S.key } : { id: S.id, code: S.code });
/** 用自己的身分連線。等回應的時候換了身分，結果就不能用。 */
async function mine(body, opt) { const id = ready().id, x = await post({ ...body, ...self() }, opt); return S.id === id ? x : { ok: false, stale: true, later: true, error: '' }; }
/** 換成另一個身分（next 省略就是全新的）。還沒送出的牌局先附上舊身分的票券，之後照樣送，同桌的人才不會少一局。
    photo：新身分的頭像照片；省略時，離開帳號就拿掉，免得下一個人用到；沒登入時選的留著。 */
function become(next, name, photo = S.account ? null : undefined) {
  const t = usable(), own = S.id; cancel(saving);
  const out = S.out.map(o => ({ ...o, id: o.id ?? own, tickets: t && (o.id ?? own) === own && !o.tickets[o.me] ? { ...o.tickets, [o.me]: t } : o.tickets })).filter(o => Object.keys(o.tickets).length);
  if (name) keepName(name);
  edit(s => Object.assign(s, create(), next, { out }), true); if (photo !== undefined && photos && photo !== photos.get()) photos.set(photo); const all = kept(); keepAll(all); emit(); /* 換成的那個不用再記 */ secret(); getTicket().then(emit); syncPhoto();
}
// 這個身分在別的裝置刪掉了，或改了密碼：這台裝置登出，重新開始
function gone(x) { if (x.stale) return true; if (x.code !== 'gone' && x.code !== 'logout') return false; note('玩家檔案', x.code); const had = S.account; become(); state.notice = x.code === 'gone' ? '這份玩家資料已經在別的裝置刪除' : `帳號 ${had ?? ''} 已在這台裝置登出，請重新登入`; emit(); return true; }
/** 要告訴玩家的事，只拿得到一次。 */
export const takeNotice = () => { const t = state.notice; state.notice = ''; return t; };

let asking = null;
/** 取得票券（12 小時有效，剩不到 3 小時就換新的）。拿不到回 null，不影響進房。 */
export function getTicket() {
  const s = ready(), name = getProfile().name; if (!name) return Promise.resolve(null);
  const key = JSON.stringify([s.id, name, getProfile().avatar, getProfile().hide, 'keep']), t = s.ticket;
  if (t?.key === key && t.exp - Date.now() > 3 * 3600e3) return Promise.resolve(t.text);
  return asking ??= (async () => {
    const x = await mine({ op: 'ticket', name, avatar: getProfile().avatar, hide: getProfile().hide, keep: true }); // keep：這張票券不改雲端的名字，改名只走 saveCard
    if (x.ok && typeof x.ticket === 'string') { const ms = Math.min(12 * 3600e3, Number(x.exp) - Date.now() || 0); edit(s => { s.ticket = { text: x.ticket, exp: Date.now() + (ms > 0 ? ms : 12 * 3600e3), key }; }); return x.ticket; }
    gone(x); return usable();
  })().finally(() => { asking = null; });
}
const usable = () => { const t = ready().ticket; return t && t.exp > Date.now() && JSON.parse(t.key)[0] === S.id ? t.text : null; };
/** 進房時交給房主的東西。票券還沒拿到就先給 null，拿到後再送一次。 */
export const ident = () => ({ ticket: usable(), profile: publicProfile() });

function took(x) { // 雲端回來的自己的檔案；比手上舊的（別的執行個體還沒更新）就不收
  edit(s => {
    if (x.profile && (!s.base || x.profile.rev >= (s.base.rev ?? 0))) {
      s.base = x.profile; if (x.seen) s.seen = x.seen; if ('rank' in x) { s.rank = x.rank; s.total = x.total; } if ('pic' in x) s.cloud = x.pic;
      const n = tidyName(x.profile.name); if (s.card.name === n) delete s.card.name; if (n && !s.card.name) keepName(n); // 別台裝置改的名字；這台有還沒存的就以這台為準
    }
    if ('account' in x && (x.profile || !s.base)) s.account = x.account;
    s.over = s.over.filter(r => !s.seen.includes(r.gameId) && Date.now() - r.at < KEEP_MS + 864e5);
  });
}
/** fresh：請雲端重讀，才看得到別台裝置剛改的東西。 */
export async function refresh(fresh) { const x = await mine({ op: 'get', ...(fresh && { fresh: true }) }); if (x.ok) took(x); else gone(x);
  if (x.ok && x.account && !S.key && S.code) { const id = S.id, y = await post({ op: 'recover', code: S.code }); if (y.ok && y.key && S.id === id) edit(s => { s.key = y.key; }); } // 以前用救援碼找回的裝置，也換成金鑰，之後改密碼才登得出去
  if (x.ok) syncPhoto(); return x.ok; }
let woke = 0;
/** 開網頁、回到畫面、恢復連線、打開自己的名片時：拿別台裝置改的東西，順便補存這台的。太密集就略過。 */
export async function wake() {
  if (!(ready().base || S.account) || Date.now() - woke < WAKE_MS) return; woke = Date.now();
  if (await refresh(true) && dirty()) await saveCard();
}

// ---- 頭像照片：登入帳號才上雲端。圖本身由 ui/photo.js 保管，這裡只決定什麼時候送、什麼時候拿 ----
/* 只有登入後親手選的、或按了「存到雲端」的圖才會上傳。更新前就在這台裝置的圖、沒登入時選的圖，當初說好不上傳，不會自動送。
   雲端已經有圖的帳號，以雲端的為準。 */
let photos = null, moving = null, picTimer = null, picTries = 0, picError = '';
/** 由 career.js 接上。box：{ get() → 圖或 null, set(圖|null) } */
export const photoBox = box => { photos = box; };
const verOfMine = () => { const x = photos?.get(); return x ? verOf(x) : null; };
/** guest 沒登入、none 沒有圖、local 只在這台裝置、wait 等著上傳（或移除）、saved 雲端有了 */
export const photoState = () => { const s = ready(), v = verOfMine(); return !s.account ? 'guest' : s.picOut ? 'wait' : !v ? 'none' : v === s.pic ? 'saved' : 'local'; };
const photoSoon = ms => { cancel(picTimer); picTimer = after(() => syncPhoto(), ms); };
/** 使用者親手換了或移除了圖。 */
export function photoPicked() { if (!ready().account) return; const v = verOfMine(); picError = ''; edit(s => { s.picOut = v ?? 'off'; }); photoSoon(1500); }
/** 「存到雲端」按鈕。 */
export async function savePhoto() { photoPicked(); await moving; if (S.picOut) await syncPhoto(); return S.picOut || picError ? { ok: false, error: picError || '現在連不上，連上網會自動補存' } : { ok: true }; }
/** 有等著上傳的就送，沒有就看雲端是不是換了。同時只跑一個。 */
export function syncPhoto() {
  if (!photos || !ready().account) return Promise.resolve(); const id = S.id;
  return moving ??= (S.picOut ? pushPhoto() : pullPhoto()).catch(e => fault('頭像同步', e)).finally(() => { moving = null; if (S.id !== id) syncPhoto(); });
}
async function pushPhoto() {
  cancel(picTimer); const sent = S.picOut, v = sent === 'off' ? null : sent, data = v && photos.get();
  if (v && verOfMine() !== v) return edit(s => { s.picOut = null; }); // 瀏覽器不給存圖，重新整理後就沒了
  const x = await mine({ op: 'photo-set', photo: data }, { ms: 20000 });
  if (x.ok) { picTries = 0; picError = ''; took(x); edit(s => { s.pic = s.cloud = v; if (s.picOut === sent) s.picOut = null; }); if (S.picOut) photoSoon(1500); return; } // 送的時候又換了一張：再送一次
  if (gone(x)) return; picError = x.error ?? '';
  if (['photo', 'account'].includes(x.code)) { note('頭像同步', x.code); edit(s => { if (s.picOut === sent) s.picOut = null; }); } else photoSoon([30e3, 2 * 60e3, 10 * 60e3][Math.min(2, picTries++)]);
}
async function pullPhoto() {
  const want = S.cloud, have = verOfMine();
  if (!want) { if (S.pic) { if (have === S.pic) photos.set(null); edit(s => { s.pic = null; }); } return; } // 別台裝置移除了；沒上傳過的圖不動
  if (have !== want) {
    const x = await mine({ op: 'photo-get', v: want }); if (!x.ok) return void gone(x);
    if (S.picOut || S.cloud !== want || x.pic !== want || !checkPhoto(x.photo) || verOf(x.photo) !== want) return; // 等的時候這台又換了圖
    photos.set(x.photo);
  }
  if (S.pic !== want) edit(s => { s.pic = want; });
}
async function saveCard(keepalive) {
  cancel(saving); if (!dirty() || !ready().base) return true; const sent = { ...S.card };
  const x = await mine({ op: 'save', card: sent }, { keepalive });
  if (x.ok && x.profile) {
    took(x); // 先收雲端版本，它已經算進去的局會從 over 拿掉
    edit(s => {
      // 還有局沒上雲端時，雲端可能還不認得新徽章、新稱號而沒收：留著，等戰績送到再存一次
      const pending = s.over.length || s.out.length, refused = k => k in sent && JSON.stringify(x.profile[k]) !== JSON.stringify(sent[k]);
      for (const k of Object.keys(sent)) if (JSON.stringify(s.card[k]) === JSON.stringify(sent[k]) && !(pending && ['badges', 'bare', 'title'].includes(k) && refused(k === 'bare' ? 'badges' : k))) delete s.card[k];
    });
    return true;
  }
  if (!gone(x)) state.error = x.error ?? ''; return !!x.ok;
}
export async function fetchLeaderboard() {
  try { const r = await fetch('/api/profile?op=leaderboard', { signal: AbortSignal.timeout?.(9000) }), x = await r.json(); if (x.ok && Array.isArray(x.rows)) return { ok: true, total: x.total, rows: x.rows.slice(0, 100).map((p, i) => ({ ...normalize({ ...p, id: undefined }), rank: i + 1, me: p.no === getProfile().no && p.name === getProfile().name })) }; } catch { /* 下面統一處理 */ }
  return { ok: false, error: '排行榜暫時讀不到，等一下再試' };
}
const identity = x => ({ id: x.id, key: x.key ?? null, account: x.account ?? null, base: x.profile, seen: list(x.seen), rank: x.rank, total: x.total, told: true, cloud: x.pic ?? null });
const valid = x => x.ok && /^[0-9a-f]{32}$/.test(x.id) && /^[0-9a-f]{64}$/.test(x.key) && !!obj(x.profile);

// ---- 帳號（選用）。密碼只在送出時經過，不存、不記 ----
export const account = () => ready().account;
/** 換成別的身分會失去的東西：有打過牌才算。 */
export const hasRecord = () => { const p = getProfile(); return !!(p.saved || p.stats.games || p.stats.solo.games); };
/** 把這台裝置的戰績綁上帳號。 */
export async function register(user, pw) {
  await flush(true); const p = getProfile(), x = await mine({ op: 'register', user, pw, name: p.name, avatar: p.avatar }); if (!valid(x)) return { ok: false, code: x.code, error: x.error || '現在連不上，等一下再試' };
  edit(s => { s.key = x.key; s.account = x.account; }, true); secret(); took(x); if (dirty()) saveCard(); return { ok: true };
}
/** 換成帳號的戰績，這台裝置原本的不會合併。原本就登入著別的帳號時，那個帳號會被記住，連同頭像照片。 */
export async function login(user, pw) {
  const why = await settle(); return why ? { ok: false, error: why } : enter(await post({ op: 'login', user, pw }));
}
/** 離開現在的身分前，先把戰績和名片存好。已登入的帳號沒存完就不能換，回傳原因；沒登入的照舊，畫面已經提醒過。 */
async function settle() {
  await flush(true); const saved = await saveCard();
  return S.account && (S.out.length || !saved) ? '有戰績還沒存到雲端，連上網再試一次' : '';
}
/** 這台裝置記住的其他帳號，只給畫面要用的欄位。 */
export const savedAccounts = () => { ready(); return kept().map(({ id, account, name, avatar, code }) => ({ id, account, name, avatar, code: code ? code.replace(/(.{4})(?=.)/g, '$1-') : '' })); };
export const accountsFull = () => { ready(); return kept().length >= MAX_KEPT; };
/** 從這台裝置移除，雲端的戰績不動。 */
export const forgetAccount = id => { ready(); return keepAll(kept().filter(a => a.id !== id)); };
/** 換成記住的帳號，不用密碼。先向雲端確認金鑰還有效，才離開現在的帳號。頭像照片跟著各自的帳號走。 */
export async function switchAccount(id) {
  ready(); const a = kept().find(x => x.id === id); if (!a) return { ok: false, error: '這台裝置沒有記住這個帳號' };
  const x = await post({ op: 'get', id: a.id, key: a.key, fresh: true });
  if (x.code === 'logout' || x.code === 'gone') { forgetAccount(id); return { ok: false, code: x.code, error: x.code === 'gone' ? `帳號 ${a.account} 已經刪除` : `帳號 ${a.account} 在別的裝置改過密碼，請重新登入` }; }
  if (!x.ok || !obj(x.profile)) return { ok: false, error: x.later || x.ok ? '現在連不上，等一下再試' : x.error };
  const why = await settle() || keepMine(id); if (why) return { ok: false, error: why };
  become({ ...identity({ ...x, id: a.id, key: a.key, account: x.account ?? a.account }), code: typeof a.code === 'string' ? a.code : '', told: !!a.told, pic: a.pic ?? null, picOut: a.picOut ?? null }, x.profile.name, checkPhoto(a.photo) ? a.photo : null);
  return { ok: true, profile: getProfile() };
}
let draft = null; // 還沒成功的新帳號：重試時用同一個身分，上次其實成功也接得回來
/** 已經登入時再註冊一個全新的帳號，原本的會留在這台裝置。 */
export async function registerAnother(user, pw, name) {
  if (accountsFull()) return { ok: false, error: FULL };
  const why = await settle(); if (why) return { ok: false, error: why };
  draft ??= { id: newId(), code: newRecoveryCode() }; hide([draft.id, draft.code]);
  const r = enter(await post({ op: 'register', user, pw, name: tidyName(name), ...draft }), draft.code, false); if (r.ok) draft = null; return r;
}
/** 改密碼要舊密碼；忘記時用救援碼。成功後其他裝置都會登出。 */
export async function changePassword(old, pw) {
  const x = await mine({ op: 'password', old, pw }); if (!valid(x)) { gone(x); return { ok: false, code: x.code, error: x.error || '現在連不上，等一下再試' }; }
  edit(s => { s.key = x.key; }, true); secret(); took(x); return { ok: true };
}
export async function resetPassword(code, pw) { const why = await settle(); return why ? { ok: false, error: why } : enter(await post({ op: 'password', rescue: code, pw }), String(code).toUpperCase().replace(/[^A-Z0-9]/g, '')); }
function enter(x, code = '', told = true) {
  if (!valid(x)) return { ok: false, code: x.code, error: x.later && !x.code ? '現在連不上，等一下再試' : x.error || '現在連不上，等一下再試' };
  if (x.id === S.id) { edit(s => { s.key = x.key; s.account = x.account; }, true); secret(); took(x); syncPhoto(); return { ok: true, profile: getProfile() }; }
  const old = kept().find(a => a.id === x.id), had = !!S.account, why = keepMine(x.id); if (why) return { ok: false, error: why };
  // 從別的帳號換過來，照片就換成這個帳號的；沒登入時選的圖先留著，雲端有圖再換掉
  become({ ...identity(x), code: code || old?.code || '', told, pic: old?.pic ?? null, picOut: old?.picOut ?? null }, x.profile.name, had || old ? (checkPhoto(old?.photo) ? old.photo : null) : undefined);
  return { ok: true, profile: getProfile() };
}
/** 登出：先補送戰績和頭像照片；送不完就回 { ok:false, pending:還沒送的局數, photo:照片還沒存好 }，force 才照樣登出，照片會拿掉。只動這台裝置。 */
export async function logout(force) {
  const waits = !!ready().picOut; if (waits) { await moving; if (S.picOut) await syncPhoto(); }
  if (!force) {
    await flush(true); const saved = await saveCard(), n = S.over.length + S.out.length, pending = S.out.length || !saved ? S.out.length || n || 1 : 0, photo = waits && ['wait', 'local'].includes(photoState());
    if (pending || photo) return { ok: false, pending, photo };
  }
  become(); return { ok: true };
}
export async function recover(code) {
  await flush(true); const text = String(code).toUpperCase().replace(/[^A-Z0-9]/g, ''), x = await post({ op: 'recover', code: text });
  if (!x.ok || !/^[0-9a-f]{32}$/.test(x.id)) return { ok: false, error: x.error ?? '找不到這組救援碼' };
  become({ ...identity(x), code: text }, x.profile.name);
  return { ok: true, profile: getProfile() };
}
/** 刪掉雲端與這台裝置的資料，並換一個全新的身分。連不上雲端時不做任何事，請使用者稍後再試。 */
export async function deleteMe() {
  const x = await mine({ op: 'delete' }); if (x.code === 'logout') gone(x); if (!x.ok) return { ok: false, error: x.later ? '現在連不上雲端，請稍後再刪除' : x.error };
  cancel(saving); S.ticket = null; edit(s => { s.ticket = null; }, true); become(); return { ok: true }; // 票券作廢，不用附給待送的牌局
}

// ---- 牌局結果 ----
// 只留伺服器要的欄位；名字與票券不放進報告
const slim = r => ({ v: 1, gameId: r.gameId, game: r.game, mode: r.mode, finish: r.finish, at: r.at, ranked: r.ranked, weight: 1, players: r.players.map(p => ({ pid: p.pid, bot: p.bot ?? null, quit: !!p.quit, win: !!p.win, delta: p.delta, left: p.left, f: p.f ?? {} })) });
const waiting = new Map(); // gameId → 等雲端回覆的人
/** 房主端：排進待送佇列並馬上送。回 { cloud:bool, weight, ranked, mine:雲端算好的自己的結果|null }，最多等 ms 毫秒，逾時或失敗就由各裝置自己先算。 */
export function submit(report, me, ms = 5000) {
  const r = slim(report), solo = !!report.practice || !report.ranked, tickets = Object.fromEntries(report.players.filter(p => p.ticket && p.pid !== me).map(p => [p.pid, p.ticket]));
  edit(s => {
    s.out.push({ report: r, me, tickets, solo, id: s.id });
    while (s.out.length > MAX_OUT) { const i = s.out.findIndex(o => o.solo); s.out.splice(Math.max(0, i), 1); } // 太多時先丟單人練習
  }, true);
  const done = solo ? Promise.resolve(null) : new Promise(ok => { waiting.set(r.gameId, ok); setTimeout(ok, ms, null); });
  flush(); return done.then(x => { waiting.delete(r.gameId); return { cloud: !!x, weight: x?.weight ?? 1, ranked: x ? !!x.ranked : r.ranked, mine: x?.players?.find(p => p.pid === me) ?? null }; });
}
/** 各裝置：把這局算進自己的檔案。report 只需要自己的事實；cloud 表示房主已經存好。回 applyReport 的結果，重複或格式不對回 null。 */
export function record(report, me, { weight = 1, ranked = report?.ranked, cloud = false } = {}) {
  const r = obj(report); if (!r || typeof r.gameId !== 'string' || r.gameId.length > 40 || !['bigtwo', 'bluff'].includes(r.game) || !Array.isArray(r.players) || r.players.length > 8 || !r.players.every(obj)) return null;
  if (ready().over.some(x => x.gameId === r.gameId) || S.seen.includes(r.gameId)) return null;
  const clean = { ...slim(r), at: Date.now(), ranked: !!ranked, weight: Math.min(1, Math.max(0, Number(weight) || 0)), me }, mine = clean.players.find(p => p.pid === me); if (!mine) return null;
  for (const p of clean.players) p.f = p === mine ? Object.fromEntries(Object.keys(FACTS).filter(k => Number.isFinite(p.f[k])).map(k => [k, p.f[k]])) : {};
  const res = applyReport(getProfile(), clean, me);
  edit(s => { s.over.push(clean); s.over = s.over.slice(-MAX_OUT - 20); });
  if (cloud) after(() => refresh(), 1500 + Math.random() * 2500); // 房主存好了，換成雲端的版本
  return res;
}
let flushing = null;
/** 送出待送的報告。單人練習最多每 10 分鐘送一次，或搭有真人的牌局一起送。 */
export async function flush(all) { // all：不管 10 分鐘的間隔，全部送完（登入登出前用）
  if (all) { await flushing; for (let i = 0, n; i < 4 && (n = ready().out.length); i++) { await (flushing = send(true).catch(e => fault('戰績補送', e)).finally(() => { flushing = null; })); if (S.out.length >= n) break; } return; }
  return flushing ??= send().catch(e => fault('戰績補送', e)).finally(() => { flushing = null; if (needsFlush()) flush(); }); }
const needsFlush = () => ready().out.some(o => waiting.has(o.report.gameId) && !o.tried);
async function send(all) {
  cancel(retry); const now = Date.now(); if (ready().out.some(o => now - o.report.at > KEEP_MS)) edit(s => { s.out = s.out.filter(o => now - o.report.at <= KEEP_MS); }); // 伺服器只收 7 天內的
  const soloOk = all || now - S.soloAt >= SOLO_MS, batch = S.out.some(o => !o.solo) || soloOk ? [...S.out.filter(o => !o.solo), ...S.out.filter(o => o.solo)].slice(0, BATCH) : [];
  if (!batch.length) { if (S.out.length) later(Math.max(1000, SOLO_MS - (now - S.soloAt))); return; }
  state.busy = true; const ids = batch.map(o => o.report.gameId); edit(s => { for (const o of s.out) if (ids.includes(o.report.gameId)) o.tried = 1; }, true);
  const own = S.id, ticket = await getTicket(), x = ticket || batch.some(o => Object.keys(o.tickets).length) ? await post({ op: 'report', now: Date.now(), reports: batch.map(o => ({ report: o.report, tickets: ticket && (o.id ?? own) === own ? { ...o.tickets, [o.me]: ticket } : o.tickets })) }) : { ok: false, later: true };
  state.busy = false;
  if (!x.ok) { // 整批沒送成：先放著
    state.error = x.error ?? '現在連不上雲端，先記在這台裝置'; for (const id of ids) waiting.get(id)?.(null);
    if (!x.later && x.code) { note('戰績被退回', x.code); edit(s => { s.out = s.out.filter(o => !ids.includes(o.report.gameId)); }); return; }
    note('戰績待送', String(S.out.length)); later([30e3, 2 * 60e3, 10 * 60e3][Math.min(2, tries++)]); emit(); return;
  }
  tries = 0; state.error = '';
  for (const res of list(x.results)) {
    const o = batch.find(b => b.report.gameId === res.gameId), p = o && (o.id ?? own) === own && S.id === own && list(res.players).find(q => q.pid === o.me); if (!o) continue; // 換了身分之後，舊身分的結果不算進來
    if (!res.ok) note('戰績被退回', res.code ?? '');
    edit(s => { s.out = s.out.filter(b => b.report.gameId !== res.gameId); if (o.solo) s.soloAt = Date.now(); if (p) s.seen = [...s.seen.filter(g => g !== res.gameId), res.gameId].slice(-40); }, true);
    if (p) took({ profile: p.profile }); waiting.get(res.gameId)?.(res.ok ? res : null);
  }
  emit(); if (dirty()) await saveCard(); if (S.out.length) later(1000);
}
const later = ms => { cancel(retry); retry = after(() => flush(), ms); };

// ---- 開機 ----
export function start() {
  ready(); getTicket().then(emit);
  after(async () => { if (S.base || S.account) await wake(); else if (S.over.length || S.out.length) await refresh(); if (dirty()) await saveCard(); if (S.out.length) flush(); }, 1200); // 讓首頁先畫好
  addEventListener('online', () => after(() => { getTicket().then(emit); if (S.out.length) flush(); woke = 0; wake(); }, 1000));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
  addEventListener('storage', e => { if (e.key === KEY || e.key === 'rj-name') { S = read() ?? S; shown = null; emit(); } });
  addEventListener('pagehide', () => { if (dirty()) saveCard(true); });
}
