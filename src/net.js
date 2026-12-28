import { Peer } from 'peerjs';
import { BROKERS, relayHost, relayClient } from './relay.js';
import { after, cancel, every, note, safe } from './health.js';
const PREFIX = 'rjpoker-v1-', LIMIT = 60000;
// 房主 45 秒、玩家 30 秒沒消息才算斷線；玩家 10 秒沒消息就先在背景建新連線。計時器間隔超過 WAKE_MS 代表這台裝置剛睡醒
const HOST_GONE = 45000, GONE = 30000, QUIET = 10000, PING = 4000, WAKE_MS = 6000, SHOW_MS = 3000;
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
// 離線版（offline/，用 vite 的 offline 模式建置）：牽線與 STUN 都找發網頁的那台電腦。http 沒有 crypto.subtle，備援線路不能用
const OFFLINE = import.meta.env?.MODE === 'offline';
function config() {
  if (OFFLINE) return { peer: { host: location.hostname, port: Number(location.port) || 80, path: '/peer', secure: false, debug: 0, config: { iceServers: [{ urls: `stun:${location.hostname}:${location.port || 80}` }] } }, urls: null, direct: true };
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

// 頁面醒來、換網路時通知。wake(停了多久)；換網路只看 type，因為 Chrome 連訊號強弱變化都會發 change
function lifeline({ wake, moved }) {
  let seen = Date.now(), kind = navigator.connection?.type; const off = [];
  const on = (t, k, f) => { t?.addEventListener?.(k, f); off.push(() => t?.removeEventListener?.(k, f)); };
  const look = () => { const now = Date.now(), gap = now - seen; seen = now; return gap; }, up = () => { if (!document.hidden) wake(look()); };
  on(document, 'visibilitychange', up); on(document, 'resume', up); on(window, 'pageshow', e => { up(); if (e.persisted) moved(); });
  on(window, 'online', () => moved()); on(navigator.connection, 'change', () => { const k = navigator.connection.type; if (k !== kind) { kind = k; note('網路', `換成 ${k}`); if (k !== 'none') moved(); } });
  return { tick() { const gap = look(); if (gap > WAKE_MS) wake(gap); }, stop() { off.forEach(f => f()); } };
}

// 房主端。onMessage(conn,msg)、onLost(conn)、onStatus(state,text,net)、onTaken()。canMove()：還沒有人知道房號時才可以換號
export function hostNet({ code, restoring, onMessage, onLost, onStatus, onTaken, canMove }) {
  const cfg = config(), conns = new Map(); // 連線 -> { at 最後收到訊息, ping 最後詢問 }
  let peer, dead = false, tries = 0, boots = 0, opened = restoring, timer, relay, shown = '', good = false, holding = null;
  let peerOk = false, peerText = '', relayState = cfg.urls ? 'wait' : 'off';
  // 直連牽線或備援線路有一條可用，或還有人連著，就算正常。曾經正常的，中斷 6 秒內不顯示
  function report(late) {
    if (dead) return;
    const n = { direct: 0, relay: 0 }; for (const c of conns.keys()) n[c.via === 'relay' ? 'relay' : 'direct']++;
    const net = { host: true, ...n, canDirect: peerOk, canRelay: relayState === 'ok' };
    const out = peerOk || relayState === 'ok' || conns.size ? ['ok', '', net] : peerText && relayState !== 'wait' ? ['retry', peerText + (cfg.urls ? '備援線路：公開伺服器也都連不上。' : ''), net] : null;
    if (!out) return;
    if (out[0] === 'ok') { good = true; cancel(holding); holding = null; } else if (good && late !== true) { holding ||= after(() => { holding = null; good = false; report(true); }, 6000); return; }
    if (shown !== (shown = JSON.stringify(out))) onStatus(...out);
  }
  const down = text => { peerOk = false; peerText = text; report(); };
  const drop = (c, why = '') => { if (!conns.delete(c)) return; if (why) note('玩家連線中斷', `${c.via === 'relay' ? '備援' : '直連'}：${why}`); safe(() => onLost(c), '玩家離線'); report(); try { c.close(); } catch { /* 已關閉 */ } };
  const attach = c => { conns.set(c, { at: Date.now(), ping: 0 }); note('玩家連線', c.via === 'relay' ? '備援' : '直連'); report(); };
  function receive(c, raw) {
    const s = conns.get(c); if (!s) return;
    s.at = Date.now();
    const m = parse(raw, 8000); if (!m) return;
    if (m.t === 'ping') put(c, { t: 'pong' });
    safe(() => onMessage(c, m), '玩家訊息'); // ping 也往上送：沒入座的連線要請它重新 join
  }
  const again = ms => { cancel(timer); if (!dead) timer = after(boot, ms); };
  const inUse = () => [...conns.keys()].some(c => c.via !== 'relay');
  function boot() {
    if (dead) return;
    if (peer && !peer.destroyed) {
      if (peer.open) { peerOk = true; report(); return; }
      // 牽線斷了不影響已直連的人：用同一個物件接回。destroy() 會連直連一起關掉，還有人連著時不能用
      if (peer.disconnected && (opened || inUse())) { try { peer.reconnect(); again(8000); return; } catch { /* 重建 */ } }
      if (inUse()) { again(8000); return; }
      peer.destroy();
    }
    boots++;
    const p = peer = new Peer(PREFIX + code, cfg.peer);
    timer = after(() => { if (!p.open) { down(`直連：牽線服務沒有回應，正在重試。${HINT}`); if (!inUse()) p.destroy(); boot(); } }, 15000);
    p.on('open', () => { if (p !== peer || dead) return; cancel(timer); tries = 0; opened = peerOk = true; console.info('[直連] 牽線服務已連上'); report(); });
    p.on('connection', c => {
      if (conns.size >= 24) { c.close(); return; }
      c.via = 'direct';
      c.on('open', () => { if (dead || conns.size >= 24) c.close(); else attach(c); });
      c.on('data', raw => receive(c, raw));
      c.on('close', () => drop(c, '已關閉')); c.on('error', e => { if (!c.open) drop(c, e?.type ?? '錯誤'); });
    });
    p.on('disconnected', () => { if (p === peer && !dead) { note('牽線服務', '中斷'); down('牽線服務中斷，重新連線中。已直連的人可以繼續玩。'); again(Math.min(10000, 1000 * ++tries)); } });
    p.on('error', e => {
      if (p !== peer || dead) return;
      console.info(`[直連] 牽線錯誤：${e.type}`); note('牽線服務', e.type);
      if (e.type === 'unavailable-id') {
        // 只有剛開房、還沒有人知道房號時可以換號；其他情況多半是自己上一次的登記還沒過期，留著原房號一直試
        if (!opened && boots === 1 && !conns.size && canMove()) { stop(); onTaken(); return; }
        down('正在接回原本的房間，可能需要幾十秒。'); if (!inUse()) p.destroy(); again(2500); return;
      }
      if (e.type === 'browser-incompatible') { cancel(timer); down('直連：這個瀏覽器不支援，請改用新版 Chrome、Safari 或 Firefox。'); return; }
      if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type)) { down(`直連：連不上牽線服務，正在重試。${HINT}`); again(Math.min(10000, 2000 * ++tries)); }
    });
  }
  const ask = (c, s, now) => { if (now - s.ping >= PING) { s.ping = now; put(c, { t: 'ping' }); } };
  // 和外界的長連線在睡著或換網路後可能只剩空殼：重撥，已直連的不受影響
  function renew() { relay?.refresh(); if (!cfg.direct || dead) return; cancel(timer); if (peer?.open) { tries = 0; peer.disconnect(); } else boot(); }
  const life = lifeline({
    // 自己睡著的時間不能算在玩家頭上：每條連線都再給 15 秒，並主動詢問
    wake(gap) {
      const now = Date.now(); for (const [c, s] of conns) { s.at = Math.max(s.at, now - HOST_GONE + 15000); s.ping = 0; ask(c, s, now); }
      if (gap > WAKE_MS) note('房主醒來', `停了 ${Math.round(gap / 1000)} 秒`); if (gap > 15000) renew();
    },
    moved: () => renew(),
  });
  const watch = every(() => {
    life.tick(); const now = Date.now();
    for (const [c, s] of conns) if (now - s.at > HOST_GONE) drop(c, `${HOST_GONE / 1000} 秒沒回應`); else if (now - s.at > QUIET) ask(c, s, now);
  }, 2000);
  function halt() { dead = true; cancel(timer); cancel(watch); cancel(holding); life.stop(); }
  function stop() { halt(); peer?.destroy(); relay?.close(); }
  if (cfg.urls) relay = relayHost({
    code, urls: cfg.urls, onState: s => { if (relayState !== (relayState = s)) note('備援線路', s); report(); },
    onConn(c) {
      if (dead || conns.size >= 24) return false;
      c.ondata = raw => receive(c, raw); c.onclose = () => drop(c, '已關閉'); attach(c); return true;
    },
  });
  if (cfg.direct) boot(); else peerText = '直連已停用。';
  return { send: put, drop, close() { halt(); after(stop, 600); } };
}

const WHY = {
  signal: '連不上牽線服務', dial: '找到房主了，但網路擋住直連', missing: '牽線服務上找不到這個房號', nosupport: '這個瀏覽器不支援', off: '已停用', later: '先前中斷過，先走備援',
  wait: '還沒連上公開伺服器', down: '公開伺服器都連不上', silent: '公開伺服器已連上，但房主沒有回應',
};
// 玩家端：直連先跑，4 秒沒通就同時跑備援，先通的先用。連上後由 onOpen 送 join。
// 換線原則：現有連線沒回應時在背景撥新的，新的通了才換；舊的先恢復就取消新的。直連失敗過就固定走備援，不來回切換。
export function clientNet({ code, onOpen, onMessage, onStatus }) {
  const cfg = config();
  let conn = null, peer = null, relay = null, dead = false, ever = false, shaky = false, stale = false;
  let last = 0, pinged = 0, probing = false, dialing = false, seq = 0, fails = 0, step = {}, lost = {}, relayTry = null, directTry = null;
  let timer, relayTimer, silentTimer, directTimer, holding = null, want = null, shown = '', good = false;
  // 狀態：ok、slow（還連著但沒回應，可以繼續按）、retry。從正常變不正常要持續 3 秒才顯示
  function emit() { good = want[0] === 'ok'; const k = JSON.stringify(want); if (k !== shown) { shown = k; onStatus(...want); } }
  function say(...s) {
    want = s; if (dead) return;
    if (s[0] === 'ok' || !good) { cancel(holding); holding = null; emit(); } else holding ||= after(() => { holding = null; emit(); }, SHOW_MS);
  }
  function explain(s) {
    const gone = ['missing', 'off', 'later'].includes(s.direct) && ['silent', undefined].includes(s.relay);
    if (gone) return ever ? '房主目前不在線上，持續重連中。如果房主已關掉網頁，這一桌就結束了。' : '找不到這個房間，持續重試中。請確認房號，並確定房主的網頁還開著。';
    return `還連不到房主，持續重試中。直連：${WHY[s.direct]}。${s.relay ? `備援線路：${WHY[s.relay]}。` : ''}${HINT}`;
  }
  const shut = c => { try { c?.close(); } catch { /* 已關閉 */ } };
  function retire(c) { shut(c); if (c.own && c.own !== peer) c.own.destroy(); }
  function halt() { // 停掉這一輪撥號，不動現有連線
    seq++; dialing = false; for (const t of [timer, relayTimer, silentTimer, directTimer]) cancel(t); timer = null;
    const a = relayTry, b = directTry; relayTry = directTry = null; shut(a); shut(b);
  }
  function giveUp() {
    const why = step; halt(); fails++; note('這一輪沒連上', `直連：${WHY[why.direct]}；備援：${WHY[why.relay] ?? '無'}`);
    if (!conn) say('retry', explain(why));
    timer = after(() => { timer = null; if (!conn || probing || Date.now() - last > QUIET) connect(); }, Math.min(8000, 1000 * fails) + Math.random() * 500);
  }
  function fail(my, path, why) {
    if (my !== seq || dead || !dialing || lost[path]) return;
    step[path] = why; lost[path] = true; console.info(`[${path === 'direct' ? '直連' : '備援'}] ${WHY[why]}`);
    if (path === 'direct' && cfg.urls && !relayTry && !lost.relay) tryRelay(my); // 直連已確定不通，不必等滿 4 秒
    if (path === 'relay' && step.direct === 'later') { cancel(directTimer); tryDirect(my); }
    if (lost.direct && (lost.relay || !cfg.urls)) giveUp();
  }
  function connect() {
    if (dead || dialing) return;
    cancel(timer); dialing = true; const my = ++seq, live = () => my === seq && dialing;
    step = { direct: 'signal', relay: cfg.urls ? 'wait' : undefined }; lost = {};
    timer = after(() => live() && giveUp(), cfg.urls ? 20000 : 14000);
    if (!cfg.direct) { step.direct = 'off'; lost.direct = true; }
    else if (shaky) { step.direct = 'later'; directTimer = after(() => live() && step.direct === 'later' && tryDirect(my), 7000); }
    if (cfg.urls && (ever || !cfg.direct)) tryRelay(my); else if (cfg.urls) relayTimer = after(() => live() && !relayTry && tryRelay(my), 4000);
    if (cfg.direct && !shaky) tryDirect(my);
  }
  // 先通的那條勝出，另一條關掉。舊連線晚一點才關，讓房主先收到新連線的 join
  function win(my, c) {
    if (my !== seq || dead || !dialing) { shut(c); return; }
    const old = conn, relayed = c.via === 'relay'; conn = c; if (relayed) relayTry = null; else directTry = null;
    halt(); last = Date.now(); fails = 0; ever = true; probing = false; if (relayed) shaky = true;
    console.info(relayed ? '[備援] 已接上房主' : '[直連] 已接上房主'); note(old ? '換線' : '接上房主', relayed ? '備援' : '直連');
    if (old) after(() => retire(old), 1500);
    after(() => { if (dead || dialing || conn !== c) return; if (relayed) { peer?.destroy(); peer = null; } else { relay?.close(); relay = null; } }, 2000);
    say('ok', '', { via: c.via }); onOpen();
  }
  function ended(c, why) {
    if (c !== conn || dead) return;
    note('和房主斷線', `${c.via === 'relay' ? '備援' : '直連'}：${why}`); conn = null; if (c.via !== 'relay' && cfg.urls) shaky = true;
    retire(c); say('retry', '和房主斷線了，正在重新連線。房主若只是重新整理，會自動接回。');
    if (!dialing) { fails = 0; connect(); }
  }
  function take(c, raw) {
    if (c !== conn) return;
    last = Date.now(); probing = false; fails = 0; if (dialing || timer) halt(); // 現有連線有反應：不用換了
    if (want?.[0] !== 'ok') say('ok', '', { via: c.via });
    const m = parse(raw, LIMIT); if (!m || m.t === 'pong') return;
    if (m.t === 'ping') return put(c, { t: 'pong' });
    safe(() => onMessage(m), '房主訊息');
  }
  function tryRelay(my) {
    if (!conn && !ever) say('retry', cfg.direct ? '直連還沒通，同時改走備援線路。' : '正在走備援線路連到房主。');
    relay ||= relayClient({ code, urls: cfg.urls, onState: relayStep }); if (relay.state === 'down') { relay.refresh(); step.relay = 'down'; }
    const c = relayTry = relay.dial({ onOpen: x => win(my, x), onData: raw => take(c, raw), onClose: () => ended(c, '已關閉') });
    if (relay.state === 'ok') relayStep('ok');
  }
  function relayStep(s) {
    if (!relayTry || !dialing || lost.relay) return;
    const my = seq;
    if (s === 'down') fail(my, 'relay', 'down');
    else if (s === 'ok' && step.relay !== 'silent') { step.relay = 'silent'; silentTimer = after(() => fail(my, 'relay', 'silent'), 10000); }
  }
  function tryDirect(my) {
    step.direct = 'signal';
    if (peer?.open && !stale) return dial(my, peer);
    if (peer && conn?.own !== peer) peer.destroy();
    stale = false; const p = peer = new Peer(cfg.peer);
    p.on('open', () => { if (p === peer && !dead && dialing && !directTry) dial(seq, p); });
    p.on('error', e => {
      if (p !== peer || dead || !dialing) return;
      if (e.type === 'browser-incompatible') { fail(seq, 'direct', 'nosupport'); return; }
      if (e.type === 'peer-unavailable') { fail(seq, 'direct', 'missing'); return; }
      const why = step.direct === 'dial' ? 'dial' : 'signal'; stale = true; if (conn?.own !== p) p.destroy(); fail(seq, 'direct', why);
    });
  }
  function dial(my, p) {
    step.direct = 'dial';
    const c = p.connect(PREFIX + code, { reliable: true }); if (!c) return fail(my, 'direct', 'signal');
    c.via = 'direct'; c.own = p; directTry = c;
    c.on('open', () => win(my, c));
    c.on('data', raw => take(c, raw));
    const end = why => c === conn ? ended(c, why) : fail(my, 'direct', 'dial');
    c.on('close', () => end('已關閉')); c.on('error', e => { if (!c.open) end(e?.type ?? '錯誤'); });
    // 短暫的 disconnected 會自己恢復，PeerJS 也只在 failed 時才關；持續 3 秒就先確認
    const pc = c.peerConnection, cut = () => c === conn && pc.iceConnectionState === 'disconnected';
    pc?.addEventListener('iceconnectionstatechange', () => { if (c === conn) note('直連狀態', pc.iceConnectionState); if (cut()) after(() => cut() && check(), 3000); });
  }
  const ping = () => { pinged = Date.now(); put(conn, { t: 'ping' }); };
  // 問一聲，2.5 秒沒回就在背景撥新的
  function check() { if (!conn) return; probing = true; ping(); after(() => { if (probing && conn && !timer) connect(); }, 2500); }
  const life = lifeline({
    wake(gap) {
      if (dead) return; if (gap > WAKE_MS) note('玩家醒來', `停了 ${Math.round(gap / 1000)} 秒`);
      if (conn) { if (gap > WAKE_MS) last = Math.max(last, Date.now() - PING); check(); } else if (!dialing) { fails = 0; connect(); }
    },
    moved() { // 換了網路：舊連線多半已經不通，馬上撥新的，也重撥備援；舊的若還通會先回應並取消
      if (dead) return; stale = true; relay?.refresh(); halt(); fails = 0; if (conn) { probing = true; ping(); } connect();
    },
  });
  const beat = every(() => {
    life.tick(); if (!conn) return;
    const now = Date.now(), q = now - last; if (now - pinged >= PING) ping();
    if (q > QUIET) { if (!dialing && !timer) connect(); say(...q > GONE ? ['retry', '房主沒有回應，持續重新連線中。房主回到這個網頁就會接上。'] : ['slow', '房主暫時沒回應，正在確認連線。']); }
  }, 2000);
  say('retry', '正在直連到房主。'); connect();
  return {
    send: m => put(conn, m), get up() { return !!conn?.open; },
    close() { dead = true; halt(); cancel(beat); cancel(holding); life.stop(); after(() => { shut(conn); conn?.own?.destroy(); peer?.destroy(); relay?.close(); }, 600); },
  };
}
