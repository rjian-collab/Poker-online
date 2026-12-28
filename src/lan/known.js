// 這台裝置的離線身分（憑證），以及記得的人。有網路時同桌就互相記住，沒網路時才能只掃一次。
// 憑證存在 IndexedDB，私鑰拿不出來；別人只會拿到指紋。記得的人只存在這台裝置，不上雲端。
import { FP, tag } from './code.js';
import { note } from '../health.js';
const KEY = 'rj-known', DAY = 864e5, KEEP_DAYS = 60, MAX = 40, ID = /^[0-9a-f]{16}$/;
export const KEEP = KEEP_DAYS;

const db = () => new Promise((ok, no) => { const q = indexedDB.open('rj-lan', 1); q.onupgradeneeded = () => q.result.createObjectStore('me'); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
async function store(mode, fn) { const d = await db(); try { return await new Promise((ok, no) => { const t = d.transaction('me', mode), q = fn(t.objectStore('me')); t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => no(t.error); }); } finally { d.close(); } }
let mine = null;
const full = me => ({ ...me, seatIn: host => host.seats.find(s => s.tag === tag(me.fp))?.at ?? [] });
/** { id, fp, cert, seatIn(房主的 QR 內容) → 留給我的 [{ ip, port }]，沒有就是空的 }。快到期（剩 60 天）就換新的；換新後要再同桌一次，別人才認得。存不了就只用這一次。 */
export const identity = () => mine ??= (async () => {
  const old = await store('readonly', s => s.get('me')).catch(() => null);
  if (old?.cert?.getFingerprints && old.cert.expires - Date.now() > 60 * DAY) return full(old);
  const cert = await RTCPeerConnection.generateCertificate({ name: 'ECDSA', namedCurve: 'P-256', expires: 365 * DAY });
  const f = cert.getFingerprints?.().find(x => x.algorithm === 'sha-256')?.value; if (!f) throw new Error('瀏覽器不支援離線身分');
  const me = { id: old?.id ?? [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join(''), fp: f.toUpperCase(), cert };
  await store('readwrite', s => s.put(me, 'me')).catch(e => note('離線身分', `存不了：${e?.name}`)); return full(me);
})().catch(e => { mine = null; throw e; });

const good = x => x && ID.test(x.id) && FP.test(x.fp);
/** 過期與太多的清掉；好友（star）不清。最近同桌的排前面，好友優先。 */
export function tidy(list, now = Date.now()) {
  const ok = (Array.isArray(list) ? list : []).filter(good).sort((a, b) => !!b.star - !!a.star || b.at - a.at); let n = 0;
  return ok.filter(x => x.star || (now - x.at < KEEP_DAYS * DAY && ++n <= MAX));
}
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
export const known = () => tidy(load());
const save = list => { try { localStorage.setItem(KEY, JSON.stringify(tidy(list))); } catch { /* 無痕模式或空間不足 */ } };
export function remember(cards, myId) {
  const all = new Map(known().map(x => [x.id, x]));
  for (const c of cards) if (good(c) && c.id !== myId) all.set(c.id, { id: c.id, fp: c.fp, name: [...String(c.name ?? '')].slice(0, 10).join('') || '玩家', at: Date.now(), star: !!all.get(c.id)?.star });
  save([...all.values()]);
}
export const isFriend = id => known().some(x => x.id === id && x.star);
export function setFriend(id, star) { save(known().map(x => x.id === id ? { ...x, star, at: star ? x.at : Date.now() } : x)); if (star) navigator.storage?.persist?.().catch(() => {}); }
export const forget = id => save(known().filter(x => x.id !== id));
export const isCard = c => good(c);
