import { Peer } from 'peerjs';
import { BROKERS, relayHost, relayClient } from './relay.js';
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

// 測試參數只在本機生效：?peerhost、?peerport、?relay=ws://127.0.0.1:埠、?forcerelay=1（停用直連）
function config() {
  const q = new URLSearchParams(location.search), local = ['localhost', '127.0.0.1'].includes(location.hostname);
  const peer = local && q.get('peerhost') ? { host: q.get('peerhost'), port: Number(q.get('peerport')) || 9000, path: '/', secure: false, debug: 0 } : { debug: 0 };
  const relay = local && q.get('relay');
  if (relay && /^ws:\/\/(127\.0\.0\.1|localhost):\d+$/.test(relay)) return { peer, urls: [relay], direct: q.get('forcerelay') !== '1' };
  return { peer, urls: peer.host ? null : local ? BROKERS : [...BROKERS, `wss://${location.host}/api/mqtt`], direct: true }; // 用本機牽線測試時不連公開 broker
}
const parse = (raw, max) => {
  if (typeof raw !== 'string' || raw.length > max) return null;
  try { const m = JSON.parse(raw); return m && typeof m === 'object' && typeof m.t === 'string' ? m : null; } catch { return null; }
};
const put = (c, m) => { try { if (c?.open) c.send(JSON.stringify(m)); } catch { /* 心跳會處理斷線 */ } };

// 房主端。onMessage(conn,msg)、onLost(conn)、onStatus(state,text,net)、onTaken()
export function hostNet({ code, restoring, onMessage, onLost, onStatus, onTaken }) {
  const cfg = config(), conns = new Map();
  let peer, dead = false, tries = 0, boots = 0, opened = restoring, timer, relay, shown = '';
  let peerOk = false, peerText = '', relayState = cfg.urls ? 'wait' : 'off';
  // 直連牽線或備援線路有一條可用就算開房成功；兩條都確定不通才顯示錯誤
  function report() {
    if (dead) return;
    const n = { direct: 0, relay: 0 }; for (const c of conns.keys()) n[c.via === 'relay' ? 'relay' : 'direct']++;
    const net = { host: true, ...n, canDirect: peerOk, canRelay: relayState === 'ok' };
    const out = peerOk || relayState === 'ok' ? ['ok', '', net] : peerText && relayState !== 'wait' ? ['retry', peerText + (cfg.urls ? '備援線路：公開伺服器也都連不上。' : ''), net] : null;
    if (out && shown !== (shown = JSON.stringify(out))) onStatus(...out);
  }
  const down = text => { peerOk = false; peerText = text; report(); };
  const drop = c => { if (conns.delete(c)) { onLost(c); report(); try { c.close(); } catch { /* 已關閉 */ } } };
  const attach = c => { conns.set(c, Date.now()); report(); };
  function receive(c, raw) {
    if (!conns.has(c)) return;
    conns.set(c, Date.now());
    const m = parse(raw, 4000); if (!m) return;
    if (m.t === 'ping') put(c, { t: 'pong' });
    onMessage(c, m); // ping 也往上送：沒入座的連線要請它重新 join
  }
  const again = ms => { clearTimeout(timer); if (!dead) timer = setTimeout(boot, ms); };
  function boot() {
    if (dead) return;
    if (peer && !peer.destroyed && peer.disconnected && peer.id) { try { peer.reconnect(); again(8000); return; } catch { /* 重建 */ } }
    if (peer && !peer.destroyed) { if (peer.open) { peerOk = true; report(); return; } peer.destroy(); }
    boots++;
    const p = peer = new Peer(PREFIX + code, cfg.peer);
    timer = setTimeout(() => { if (!p.open) { down(`直連：牽線服務沒有回應，正在重試。${HINT}`); p.destroy(); boot(); } }, 15000);
    p.on('open', () => { if (p !== peer || dead) return; clearTimeout(timer); tries = 0; opened = peerOk = true; console.info('[直連] 牽線服務已連上'); report(); });
    p.on('connection', c => {
      if (conns.size >= 24) { c.close(); return; }
      c.on('open', () => { if (dead || conns.size >= 24) c.close(); else attach(c); });
      c.on('data', raw => receive(c, raw));
      c.on('close', () => drop(c)); c.on('error', () => drop(c));
    });
    p.on('disconnected', () => { if (p === peer && !dead) { down('牽線服務中斷，重新連線中。已直連的人可以繼續玩。'); again(2000); } });
    p.on('error', e => {
      if (p !== peer || dead) return;
      console.info(`[直連] 牽線錯誤：${e.type}`);
      if (e.type === 'unavailable-id') {
        // 備援已經有人進來，或這是自己上一次沒收乾淨的登記時，不能換房號
        const mine = relayState === 'ok' && (boots > 1 || conns.size > 0);
        if (!opened && !mine) { stop(); onTaken(); return; }
        down('正在接回原本的房間，可能需要幾十秒。'); p.destroy(); again(2500); return;
      }
      if (e.type === 'browser-incompatible') { clearTimeout(timer); down('直連：這個瀏覽器不支援，請改用新版 Chrome、Safari 或 Firefox。'); return; }
      if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type)) { down(`直連：連不上牽線服務，正在重試。${HINT}`); again(Math.min(10000, 2000 * ++tries)); }
    });
  }
  const watch = setInterval(() => { for (const [c, at] of conns) if (Date.now() - at > 16000) drop(c); }, 3000);
  function stop() { dead = true; clearTimeout(timer); clearInterval(watch); peer?.destroy(); relay?.close(); }
  if (cfg.urls) relay = relayHost({
    code, urls: cfg.urls, onState: s => { relayState = s; report(); },
    onConn(c) {
      if (dead || conns.size >= 24) return false;
      c.ondata = raw => receive(c, raw); c.onclose = () => drop(c); attach(c); return true;
    },
  });
  if (cfg.direct) boot(); else peerText = '直連已停用。';
  return { send: put, drop, close() { dead = true; clearTimeout(timer); clearInterval(watch); setTimeout(stop, 600); } };
}

const WHY = {
  signal: '連不上牽線服務', dial: '找到房主了，但網路擋住直連', missing: '牽線服務上找不到這個房號', nosupport: '這個瀏覽器不支援', off: '已停用',
  wait: '還沒連上公開伺服器', down: '公開伺服器都連不上', silent: '公開伺服器已連上，但房主沒有回應',
};
// 玩家端：直連先跑，4 秒沒通就同時跑備援，先通的先用。連上後由 onOpen 送 join。
export function clientNet({ code, onOpen, onMessage, onStatus }) {
  const cfg = config();
  let peer, conn, dead = false, last = 0, fails = 0, timer, relayTimer, silentTimer, ever = false, seq = 0;
  let relay, relayTry, usedRelay = false, step = {}, lost = {};
  function retry() {
    if (dead) return;
    const why = conn ? null : step;
    seq++; clearTimers(); fails++;
    const old = conn; conn = null; try { old?.close(); } catch { /* 已關閉 */ }
    relayTry?.close(); relayTry = null;
    if (relay && relay.state !== 'ok') { relay.close(); relay = null; }
    onStatus('retry', !why ? '和房主斷線了，正在重新連線。房主若只是重新整理，會自動接回。' : explain(why));
    timer = setTimeout(connect, Math.min(6000, 1000 * fails));
  }
  function explain(s) {
    const gone = ['missing', 'off'].includes(s.direct) && ['silent', undefined].includes(s.relay);
    if (gone) return ever ? '房主目前不在線上，持續重連中。如果房主已關掉網頁，這一桌就結束了。' : '找不到這個房間。請確認房號，並確定房主的網頁還開著。';
    return `還連不到房主，持續重試中。直連：${WHY[s.direct]}。${s.relay ? `備援線路：${WHY[s.relay]}。` : ''}${HINT}`;
  }
  const clearTimers = () => { clearTimeout(timer); clearTimeout(relayTimer); clearTimeout(silentTimer); };
  function fail(my, path, why) {
    if (my !== seq || dead || conn) return;
    step[path] = why; lost[path] = true; console.info(`[${path === 'direct' ? '直連' : '備援'}] ${WHY[why]}`);
    if (path === 'direct' && cfg.urls && !relayTry) tryRelay(my); // 直連已確定不通，不必等滿 4 秒
    if (lost.direct && (lost.relay || !cfg.urls)) retry();
  }
  function connect() {
    if (dead) return;
    const my = ++seq; clearTimers(); relayTry?.close(); relayTry = null;
    step = { direct: 'signal', relay: cfg.urls ? 'wait' : undefined }; lost = {};
    timer = setTimeout(() => my === seq && retry(), cfg.urls ? 20000 : 14000);
    if (cfg.urls && (usedRelay || !cfg.direct)) tryRelay(my); else if (cfg.urls) relayTimer = setTimeout(() => my === seq && !relayTry && tryRelay(my), 4000);
    if (cfg.direct) tryDirect(my); else { step.direct = 'off'; lost.direct = true; }
  }
  // 先通的那條勝出；另一條直接關掉，所以不會重複入座
  function win(my, c, via) {
    if (my !== seq || dead || conn) { try { c.close(); } catch { /* 已關閉 */ } return; }
    conn = c; clearTimers(); last = Date.now(); fails = 0; ever = true; usedRelay = via === 'relay';
    if (usedRelay) { peer?.destroy(); peer = null; } else { relayTry?.close(); relayTry = null; relay?.close(); relay = null; }
    console.info(usedRelay ? '[備援] 已接上房主' : '[直連] 已接上房主');
    onStatus('ok', '', { via }); onOpen();
  }
  const take = (c, raw) => { if (c !== conn) return; last = Date.now(); const m = parse(raw, LIMIT); if (m && m.t !== 'pong') onMessage(m); };
  function tryRelay(my) {
    if (!ever || !usedRelay) onStatus('retry', cfg.direct ? '直連還沒通，同時改走備援線路。' : '正在走備援線路連到房主。');
    relay ||= relayClient({ code, urls: cfg.urls, onState: relayStep });
    const c = relay.dial({ onOpen: x => win(my, x, 'relay'), onData: raw => take(c, raw), onClose: () => c === conn && retry() });
    relayTry = { close: () => c !== conn && c.close() };
    if (relay.state !== 'wait') relayStep(relay.state);
  }
  function relayStep(s) {
    if (!relayTry || conn || lost.relay) return;
    const my = seq;
    if (s === 'down') fail(my, 'relay', 'down');
    else if (s === 'ok' && step.relay !== 'silent') { step.relay = 'silent'; silentTimer = setTimeout(() => fail(my, 'relay', 'silent'), 10000); }
  }
  function tryDirect(my) {
    if (peer && !peer.destroyed && !peer.disconnected) return dial(my);
    peer?.destroy();
    const p = peer = new Peer(cfg.peer);
    p.on('open', () => { if (p === peer && !dead && !conn) dial(seq); });
    p.on('error', e => {
      if (p !== peer || dead) return;
      if (e.type === 'browser-incompatible') { fail(seq, 'direct', 'nosupport'); return; }
      if (e.type === 'peer-unavailable') { fail(seq, 'direct', 'missing'); return; }
      if (!conn) { const why = step.direct; p.destroy(); fail(seq, 'direct', why); }
    });
  }
  function dial(my) {
    step.direct = 'dial';
    const c = peer.connect(PREFIX + code, { reliable: true }); if (!c) return fail(my, 'direct', 'signal');
    c.on('open', () => win(my, c, 'direct'));
    c.on('data', raw => take(c, raw));
    const end = () => c === conn ? retry() : fail(my, 'direct', 'dial');
    c.on('close', end); c.on('error', end);
  }
  const beat = () => { if (!conn?.open) return; if (Date.now() - last > 13000) retry(); else put(conn, { t: 'ping' }); };
  const hb = setInterval(beat, 4000);
  const wake = () => { if (!document.hidden) { if (conn?.open) { last = Math.max(last, Date.now() - 9000); beat(); } else if (!dead && !conn) { fails = 0; connect(); } } };
  document.addEventListener('visibilitychange', wake);
  onStatus('retry', '正在直連到房主。'); connect();
  return { send: m => put(conn, m), close() { dead = true; seq++; clearTimers(); clearInterval(hb); document.removeEventListener('visibilitychange', wake); setTimeout(() => { peer?.destroy(); relay?.close(); }, 600); } };
}
