// Service worker：把遊戲存進裝置。VERSION 與 FILES 由 vite.config.js 在建置時加在最前面。
// 有網路時網頁一律先問網站，所以更新照常；連不上才拿存好的。存好的一版是整套一起換，不會新舊混用。
const SHELL = `rj-shell-${VERSION}`, MEDIA = 'rj-media', HASHED = /^\/assets\//;
let live = true; // 上一次開網頁時有沒有連上網站

self.addEventListener('install', e => e.waitUntil((async () => {
  const box = await caches.open(SHELL);
  await Promise.all(FILES.map(async f => {
    const old = HASHED.test(f) && await caches.match(f); if (old) return box.put(f, old); // 檔名帶指紋的沒變就不重抓
    const r = await fetch(f, { cache: 'reload' }); if (!r.ok || r.redirected) throw new Error(`${f} ${r.status}`); await box.put(f, r);
  }));
  await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('rj-shell-') && k !== SHELL) await caches.delete(k);
  await self.clients.claim();
})()));

const late = ms => new Promise((_, no) => setTimeout(no, ms, new Error('逾時')));
const fromShell = async f => (await caches.open(SHELL)).match(f);
async function page(q) {
  try { const r = await Promise.race([fetch(q), late(4000)]); if (r.status >= 500) throw new Error(r.status); live = true; return r; }
  catch (e) { live = false; const r = await fromShell('/'); if (r) return r; throw e; }
}
async function file(q, path) {
  const kept = await fromShell(path); if (kept && (HASHED.test(path) || !live || path.startsWith('/flush/'))) return kept; // 同花順的軌跡和影片一起用，也不能等
  if (kept) try { const r = await Promise.race([fetch(q), late(2000)]); return r.ok ? r : kept; } catch { return kept; }
  if (!path.endsWith('.mp4')) return fetch(q);
  // 影片存過就直接給，不先問網站：連著不能上網的 Wi-Fi 時，連線會卡很久才失敗，影片就趕不上出牌。有沒有新版由 pwa.js 在背景檢查
  const film = await (await caches.open(MEDIA)).match(path); if (film) return film;
  const r = await fetch(q); if (r.status === 200) { const copy = r.clone(); caches.open(MEDIA).then(b => b.put(path, copy)).catch(() => {}); } return r;
}
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/') || u.searchParams.has('net')) return;
  if (e.request.mode === 'navigate') { if (u.pathname === '/') e.respondWith(page(e.request)); return; }
  e.respondWith(file(e.request, u.pathname));
});
