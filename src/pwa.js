// 把遊戲存進這台裝置，沒有網路也打得開。真正做事的是 sw.js（由 vite.config.js 在建置時產生）。
import { note } from './health.js';
let state = 'no'; const jobs = new Set();
const set = s => { state = s; for (const f of [...jobs]) f(); };
/** 'ok' 存好了、'saving' 正在存、'no' 這個瀏覽器不行 */
export const saved = () => state;
export const onSaved = f => { jobs.add(f); return () => jobs.delete(f); };
/** 真的連得到網站才算有網路；連著沒有網際網路的熱點時 navigator.onLine 仍是 true。 */
export async function online() {
  if (!navigator.onLine) return false; const c = new AbortController(), t = setTimeout(() => c.abort(), 5000);
  try { return (await fetch(`/favicon.svg?net=${Date.now()}`, { method: 'HEAD', cache: 'no-store', signal: c.signal })).ok; } catch { return false; } finally { clearTimeout(t); }
}
// 大動畫約 14 MB（平板、電腦再加寬版）：不用行動數據，等一下再慢慢存。沒存到只是少了動畫，不影響玩
const NAMES = ['dragon/wind', 'dragon/water', 'dragon/fire', 'dragon/earth', 'dragon/mist', 'flush/S', 'flush/H', 'flush/D', 'flush/C'];
const free = () => { const net = navigator.connection; return !(net?.saveData || (net?.type && !['wifi', 'ethernet'].includes(net.type))); };
let busy = false;
async function films() {
  if (busy || !free()) return; busy = true;
  try {
    if (!await online()) return;
    const box = await caches.open('rj-media'), wide = Math.min(screen.width, screen.height) >= 600;
    for (const n of [...(wide ? NAMES.map(x => `${x}-wide`) : []), ...NAMES]) { // 大螢幕播的是寬版，先存
      if (!free()) return; const url = `/${n}.mp4`, old = await box.match(url), tag = old?.headers.get('etag'); if (old && !tag) continue;
      if (!old) { const r = await fetch(url); if (!r.ok) return; await r.blob(); continue; } // sw.js 會順手存起來
      const r = await fetch(`${url}?net=1`, { headers: { 'If-None-Match': tag } }); if (r.status === 200) await box.put(url, r); else if (r.status !== 304) return; // 存過的只問有沒有換（?net 不經過 sw.js），沒換不會重抓
    }
  } finally { busy = false; }
}
export function keepOffline() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  set('saving'); navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready).then(() => { set('ok'); const soon = () => setTimeout(() => films().catch(() => {}), 15000); soon(); addEventListener('online', soon); }).catch(e => { note('離線存檔', e?.message); navigator.serviceWorker.getRegistration().then(r => set(r?.active ? 'ok' : 'no'), () => set('no')); });
}
