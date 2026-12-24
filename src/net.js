import { Peer } from 'peerjs';
const PREFIX = 'rjpoker-v1-', LIMIT = 60000;
const CHARS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const HINT = '請改用同一個 Wi-Fi，或由其中一人開手機熱點給大家連，再試一次。';
export function newCode() {
  let s = '';
  while (s.length < 6) { const b = crypto.getRandomValues(new Uint8Array(1))[0]; if (b < 248) s += CHARS[b % 31]; }
  return s;
}
export const normCode = s => String(s || '').toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 6);
export const validCode = s => s.length === 6 && [...s].every(c => CHARS.includes(c));

function options() {
  const q = new URLSearchParams(location.search), local = ['localhost', '127.0.0.1'].includes(location.hostname);
  if (local && q.get('peerhost')) return { host: q.get('peerhost'), port: Number(q.get('peerport')) || 9000, path: '/', secure: false, debug: 0 };
  return { debug: 0 };
}
const parse = (raw, max) => {
  if (typeof raw !== 'string' || raw.length > max) return null;
  try { const m = JSON.parse(raw); return m && typeof m === 'object' && typeof m.t === 'string' ? m : null; } catch { return null; }
};
const put = (c, m) => { try { if (c?.open) c.send(JSON.stringify(m)); } catch { /* 心跳會處理斷線 */ } };

// 房主端。onMessage(conn,msg)、onLost(conn)、onStatus(state,text)、onTaken()
export function hostNet({ code, restoring, onMessage, onLost, onStatus, onTaken }) {
  let peer, dead = false, tries = 0, opened = restoring, timer;
  const conns = new Map();
  const drop = c => { if (conns.delete(c)) { onLost(c); try { c.close(); } catch { /* 已關閉 */ } } };
  const again = ms => { clearTimeout(timer); if (!dead) timer = setTimeout(boot, ms); };
  function boot() {
    if (dead) return;
    if (peer && !peer.destroyed && peer.disconnected && peer.id) { try { peer.reconnect(); again(8000); return; } catch { /* 重建 */ } }
    if (peer && !peer.destroyed) { if (peer.open) return; peer.destroy(); }
    const p = peer = new Peer(PREFIX + code, options());
    timer = setTimeout(() => { if (!p.open) { onStatus('retry', `連不上牽線服務，正在重試。${HINT}`); p.destroy(); boot(); } }, 15000);
    p.on('open', () => { clearTimeout(timer); tries = 0; opened = true; onStatus('ok', ''); });
    p.on('connection', c => {
      if (conns.size >= 24) { c.close(); return; }
      c.on('open', () => conns.set(c, Date.now()));
      c.on('data', raw => {
        if (!conns.has(c)) return;
        conns.set(c, Date.now());
        const m = parse(raw, 4000); if (!m) return;
        if (m.t === 'ping') put(c, { t: 'pong' }); else onMessage(c, m);
      });
      c.on('close', () => drop(c)); c.on('error', () => drop(c));
    });
    p.on('disconnected', () => { if (p === peer && !dead) { onStatus('retry', '牽線服務中斷，重新連線中。已在桌上的人可以繼續玩。'); again(2000); } });
    p.on('error', e => {
      if (p !== peer || dead) return;
      if (e.type === 'unavailable-id') {
        if (!opened) { dead = true; clearTimeout(timer); p.destroy(); onTaken(); return; }
        onStatus('retry', '正在接回原本的房間，可能需要幾十秒。'); p.destroy(); again(2500); return;
      }
      if (e.type === 'browser-incompatible') { onStatus('fail', '這個瀏覽器不支援連線，請改用新版 Chrome、Safari 或 Firefox。'); return; }
      if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type)) { onStatus('retry', `網路連不上，正在重試。${HINT}`); again(Math.min(10000, 2000 * ++tries)); }
    });
  }
  const watch = setInterval(() => { for (const [c, at] of conns) if (Date.now() - at > 16000) drop(c); }, 3000);
  boot();
  return { send: put, drop, close() { dead = true; clearTimeout(timer); clearInterval(watch); setTimeout(() => peer?.destroy(), 300); } };
}

// 玩家端：自動重連，連上後由 onOpen 送 join。
export function clientNet({ code, onOpen, onMessage, onStatus }) {
  let peer, conn, dead = false, last = 0, fails = 0, timer, ever = false, seq = 0;
  function retry(text) {
    if (dead) return;
    seq++; clearTimeout(timer); fails++;
    const old = conn; conn = null; try { old?.close(); } catch { /* 已關閉 */ }
    onStatus('retry', text || (ever ? '和房主斷線了，正在重新連線。房主若只是重新整理，會自動接回。' : fails > 1 ? `還連不到房主，可能是網路擋住了直連。${HINT}` : '正在連線到房主。'));
    timer = setTimeout(connect, Math.min(6000, 1000 * fails));
  }
  function connect() {
    if (dead) return;
    const my = ++seq;
    clearTimeout(timer); timer = setTimeout(() => my === seq && retry(), 14000);
    if (!peer || peer.destroyed || peer.disconnected) {
      peer?.destroy();
      const p = peer = new Peer(options());
      p.on('open', () => p === peer && my === seq && dial(my));
      p.on('error', e => {
        if (p !== peer || dead) return;
        if (e.type === 'browser-incompatible') { dead = true; clearTimeout(timer); onStatus('fail', '這個瀏覽器不支援連線，請改用新版 Chrome、Safari 或 Firefox。'); return; }
        if (e.type === 'peer-unavailable') { retry(ever ? '房主目前不在線上，持續重連中。如果房主已關掉網頁，這一桌就結束了。' : '找不到這個房間。請確認房號，並確定房主的網頁還開著。'); return; }
        if (!conn?.open) { p.destroy(); retry(`網路連不上。${HINT}`); }
      });
    } else dial(my);
  }
  function dial(my) {
    const c = conn = peer.connect(PREFIX + code, { reliable: true });
    c.on('open', () => { if (my !== seq || dead) return c.close(); clearTimeout(timer); last = Date.now(); fails = 0; ever = true; onStatus('ok', ''); onOpen(); });
    c.on('data', raw => { if (c !== conn) return; last = Date.now(); const m = parse(raw, LIMIT); if (m && m.t !== 'pong') onMessage(m); });
    c.on('close', () => c === conn && retry()); c.on('error', () => c === conn && retry());
  }
  const beat = () => { if (!conn?.open) return; if (Date.now() - last > 13000) retry(); else put(conn, { t: 'ping' }); };
  const hb = setInterval(beat, 4000);
  const wake = () => { if (!document.hidden) { if (conn?.open) { last = Math.max(last, Date.now() - 9000); beat(); } else if (!dead) { fails = 0; connect(); } } };
  document.addEventListener('visibilitychange', wake);
  onStatus('retry', '正在連線到房主。'); connect();
  return { send: m => put(conn, m), close() { dead = true; seq++; clearTimeout(timer); clearInterval(hb); document.removeEventListener('visibilitychange', wake); setTimeout(() => peer?.destroy(), 300); } };
}
