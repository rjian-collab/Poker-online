// 長時間穩定性測試。執行：NODE_PATH=/opt/npm-tools/node_modules node test/stability.mjs [情境名稱的一部分]
// 先把目前的原始碼編譯到暫存資料夾再測，測試途中改檔不會影響結果。ROOT 可指定別的版本，PORT 起連用 4 個埠，MINUTES 是長局分鐘數，SKIP_LONG=1 略過長局，DIAG=1 失敗時印診斷紀錄。
import { createRequire } from 'node:module';
import { spawn, spawnSync } from 'node:child_process';
import http from 'node:http';
import { createReadStream, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join, normalize } from 'node:path';
import net from 'node:net';
import assert from 'node:assert/strict';
import vercelBroker from '../api/mqtt.js';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');
const HERE = fileURLToPath(new URL('..', import.meta.url)), ROOT = process.env.ROOT || HERE, ONLY = process.argv[2], PORT = Number(process.env.PORT) || 5400;
const LONG = (Number(process.env.MINUTES) || 6.2) * 60000, PEER = PORT + 1, MQ = PORT + 2, BASE = `http://127.0.0.1:${PORT}/`;
const DIRECT = `peerhost=127.0.0.1&peerport=${PEER}`, BOTH = `${DIRECT}&relay=ws://127.0.0.1:${MQ}`, RELAY = `relay=ws://127.0.0.1:${MQ}&forcerelay=1`;
const sleep = ms => new Promise(r => setTimeout(r, ms)), bin = n => join(HERE, 'node_modules/.bin', n);
const out = mkdtempSync(join(tmpdir(), 'rj-stab-')), built = spawnSync(bin('vite'), ['build', '--outDir', out, '--emptyOutDir'], { cwd: ROOT, encoding: 'utf8' });
if (built.status) { console.error(built.stderr); process.exit(1); }
const run = (name, cwd, ...a) => spawn(bin(name), a.map(String), { cwd, stdio: 'ignore' });
// 自己開靜態伺服器，不占用專案的 vite preview
const MIME = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', webp: 'image/webp', woff2: 'font/woff2', png: 'image/png' };
const web = http.createServer((q, r) => {
  const path = new URL(q.url, BASE).pathname, file = normalize(join(out, path === '/' ? 'index.html' : decodeURIComponent(path)));
  if (!file.startsWith(out) || !existsSync(file)) { r.statusCode = 404; return r.end(); }
  r.setHeader('content-type', MIME[file.split('.').pop()] ?? 'application/octet-stream'); createReadStream(file).pipe(r);
}).listen(PORT, '127.0.0.1');
let peer; const startPeer = () => { peer = run('peerjs', HERE, '--port', PEER, '--host', '127.0.0.1'); }; startPeer();
// 用正式的 api/mqtt.js 當 broker，前面加一層可以隨時切斷的 TCP 轉接
vercelBroker.listen(MQ + 1, '127.0.0.1'); const socks = new Set(); let blocked = false;
const gate = net.createServer(a => {
  if (blocked) return a.destroy();
  const b = net.connect(MQ + 1, '127.0.0.1'); for (const s of [a, b]) { socks.add(s); s.on('error', () => {}); s.on('close', () => { socks.delete(s); a.destroy(); b.destroy(); }); }
  a.pipe(b); b.pipe(a);
}).listen(MQ, '127.0.0.1');
const cutBroker = () => { for (const s of socks) s.destroy(); };

const T = (p, id) => p.locator(`[data-testid="${id}"]`).first();
const see = async (p, id) => await T(p, id).isVisible().catch(() => false) && await T(p, id).isEnabled().catch(() => false);
const tap = (p, id) => T(p, id).tap({ timeout: 4000 });
const hand = p => p.locator('[data-testid="hand-card"]').evaluateAll(e => e.map(x => x.dataset.card).sort().join());
const hands = ps => Promise.all(ps.map(hand)).then(JSON.stringify);
async function until(fn, what, ms = 15000) {
  const end = Date.now() + ms; let last;
  while (Date.now() < end) { try { last = await fn(); if (last) return last; } catch (e) { last = e.message.split('\n')[0]; } await sleep(80); }
  throw new Error(`逾時：${what}（${last}）`);
}
// 頁面內的紀錄器（回到首頁、斷線標示、狀態列、線路切換），加上降速與斷網的開關
function recorder() {
  const every = setInterval.bind(window), seen = { home: 0, off: 0, status: 0, texts: [], nets: [] }; window.__seen = seen; window.__pcs = []; let prev = Date.now();
  every(() => {
    const now = Date.now(), dt = Math.min(500, now - prev); prev = now;
    if (document.querySelector('.home')) seen.home++;
    if (document.querySelector('.seat.off')) seen.off += dt;
    const s = document.querySelector('.status')?.firstChild?.textContent; if (s) { seen.status += dt; if (seen.texts.at(-1) !== s) seen.texts.push(s); }
    const n = document.querySelector('.net')?.textContent.slice(0, 7); if (n && seen.nets.at(-1) !== n) seen.nets.push(n);
  }, 100);
  // 背景頁降速：__throttle 毫秒內，頁面計時器最多觸發一次（Worker 不受影響，和 Chromium 相同）
  const st = window.setTimeout.bind(window), si = window.setInterval.bind(window), ct = window.clearTimeout.bind(window), moved = new Map(), slot = () => Math.floor(Date.now() / window.__throttle);
  window.setTimeout = (f, ms, ...a) => { const id = st(() => { const th = window.__throttle; if (!th || typeof f !== 'function') return f(...a); moved.set(id, st(() => { moved.delete(id); f(...a); }, th - Date.now() % th)); }, ms); return id; };
  window.clearTimeout = id => { ct(id); ct(moved.get(id)); moved.delete(id); };
  window.setInterval = (f, ms, ...a) => { let last = null; return si(() => { if (window.__throttle) { const n = slot(); if (n === last) return; last ??= n; if (n === last) return; last = n; } f(...a); }, ms); };
  let hidden = false; for (const [k, v] of [['hidden', () => hidden], ['visibilityState', () => hidden ? 'hidden' : 'visible']]) Object.defineProperty(document, k, { get: v, configurable: true });
  window.__hide = (on, ms) => { hidden = on; window.__throttle = on ? ms : 0; document.dispatchEvent(new Event('visibilitychange')); };
  const RPC = window.RTCPeerConnection; window.RTCPeerConnection = class extends RPC {
    constructor(c, ...a) { super(window.__noRtc ? { iceServers: [], iceTransportPolicy: 'relay' } : c, ...a); window.__pcs.push(this); }
    createDataChannel(...a) { const d = super.createDataChannel(...a); d.addEventListener('message', e => window.__noRtc && e.stopImmediatePropagation()); d.addEventListener('open', () => st(() => window.__flap && this.close(), 2500)); return d; }
  };
  const send = RTCDataChannel.prototype.send; RTCDataChannel.prototype.send = function (...a) { if (!window.__noRtc) return send.apply(this, a); };
}
let browser; const errors = [];
const watch = p => { p.on('pageerror', e => errors.push(e.message)); p.on('dialog', d => d.dismiss().catch(() => {})); return p; };
async function openPage(c, url) { const p = watch(await c.newPage()); await p.goto(url); return p; }
async function phone() { const c = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' }); await c.addInitScript(recorder); return c; }
const names = ['阿明', '小美', '大華'];
async function table(q) {
  const t = { ctx: [], ps: [], q };
  for (const [i, name] of names.entries()) {
    const c = await phone(); t.ctx.push(c); const p = await openPage(c, `${BASE}?${i ? `room=${t.code}&` : ''}${q}`); t.ps.push(p);
    await T(p, 'name').fill(name); await tap(p, i ? 'join-room' : 'create-room');
    if (!i) t.code = await until(() => new URL(p.url()).searchParams.get('room'), '房號');
    await until(async () => (await p.locator('.seat').count()) === i + 1, `${name}入座`, 25000);
  }
  await until(() => see(t.ps[0], 'start-game'), '可以開始'); return t;
}
async function begin(t, mid) {
  await until(() => see(t.ps[0], 'start-game'), '可以開始'); await tap(t.ps[0], 'start-game'); await mid?.();
  for (const id of ['bigtwo', 'classic', ...(t.ps.length > 2 ? ['first'] : [])]) { await until(async () => (await Promise.all(t.ps.map(p => T(p, `vote-card-${id}`).isVisible()))).every(Boolean), id, 20000); await Promise.all(t.ps.map(p => tap(p, `vote-card-${id}`))); }
  await until(async () => (await Promise.all(t.ps.slice(mid ? 1 : 0).map(hand))).every(Boolean), '拿到手牌', 20000);
  await until(async () => { for (const p of t.ps) if (await see(p, 'take')) await tap(p, 'take').catch(() => {}); return !(await Promise.all(t.ps.slice(mid ? 1 : 0).map(p => T(p, 'refill').count()))).some(Boolean); }, '領完補牌', 25000);
}
const zero = t => Promise.all(t.ps.map(p => p.evaluate(() => Object.assign(window.__seen, { home: 0, off: 0, status: 0, texts: [], nets: [] }))));
const seen = t => Promise.all(t.ps.map(p => p.evaluate(() => window.__seen)));
// 出一手。回傳是否有人成功動作
async function move(t) {
  for (const p of t.ps) if (await see(p, 'take')) { await tap(p, 'take').catch(() => {}); await sleep(100); }
  for (const p of t.ps) if (await see(p, 'hint')) {
    const n = await hand(p); await tap(p, 'hint').catch(() => {}); await sleep(40);
    if (await see(p, 'play')) await tap(p, 'play').catch(() => {}); else await tap(p, 'pass').catch(() => {});
    return !!await until(async () => await hand(p) !== n || !await see(p, 'hint'), '房主接受這一手', 6000).catch(() => 0);
  }
  return false;
}
async function playOn(t, n = 4) {
  let done = 0; await until(async () => { if (await see(t.ps[0], 'rematch')) await tap(t.ps[0], 'rematch'); if (await move(t)) done++; return done >= n; }, `再出 ${n} 手`, 30000);
}
async function settled(t, before, ms = 30000) {
  await until(async () => await hands(t.ps) === before, '手牌不變', ms);
  await until(async () => { for (const p of t.ps) if (await p.locator('.status').count() || await p.locator('.seat.off').count()) return false; return true; }, '所有人連線正常', ms);
  assert.deepEqual(await Promise.all(t.ps.map(p => p.locator('.seat').count())), [3, 3, 3], '座位數');
}
// 凍結頁面。CDP 的 Page.setWebLifecycleState 在無頭模式沒有作用（計時器照跑），所以改用：
// stop＝把該分頁的程序整個暫停，和 Android 凍結背景分頁相同，連 WebRTC 也停；pause＝只卡住主執行緒，連線仍活著
let cdp;
async function pidOf(p) { // 讓這一頁忙 250 毫秒，看哪個程序的 CPU 時間增加最多
  const cpu = async () => new Map((await cdp.send('SystemInfo.getProcessInfo')).processInfo.filter(x => x.type === 'renderer').map(x => [x.id, x.cpuTime]));
  const a = await cpu(); await p.evaluate(() => { const e = performance.now() + 250; while (performance.now() < e); }); const b = await cpu();
  return [...b].map(([id, t]) => [id, t - (a.get(id) ?? 0)]).sort((x, y) => y[1] - x[1])[0][0];
}
async function freeze(p, ms, how = 'stop') {
  if (how === 'stop') { const pid = await pidOf(p); process.kill(pid, 'SIGSTOP'); try { await sleep(ms); } finally { process.kill(pid, 'SIGCONT'); } return; }
  const c = await p.context().newCDPSession(p); await c.send('Debugger.enable'); await c.send('Debugger.pause'); p.evaluate(() => 0).catch(() => {}); await sleep(ms); await c.send('Debugger.resume'); await c.send('Debugger.disable'); await c.detach();
}
const results = [];
async function scene(name, q, fn, { inGame = true } = {}) {
  if (ONLY && !name.includes(ONLY) || process.env.SKIP_LONG && name.startsWith('長局')) return;
  const t0 = Date.now(), n = errors.length; let t, bad = '';
  try {
    t = await table(q); if (inGame) { await begin(t); await playOn(t, 3); }
    await zero(t); await fn(t, await hands(t.ps));
    assert.ok((await seen(t)).every(s => !s.home), '有人回到首頁');
  } catch (e) { bad = e.message.split('\n')[0]; }
  const s = t && await Promise.race([seen(t).catch(() => null), sleep(3000)]);
  if (s && s.some(x => x.home) && !bad.includes('首頁')) bad += '；有人回到首頁';
  const info = s ? s.map((x, i) => `${['房主', '玩家1', '玩家2'][i]}[首頁${x.home ? '有' : '無'} 斷線標示${(x.off / 1000).toFixed(1)}s 狀態列${(x.status / 1000).toFixed(1)}s]`).join(' ') : '';
  console.log(`${bad ? 'FAIL' : 'PASS'} ${name} ${((Date.now() - t0) / 1000).toFixed(0)}s ${bad}\n     ${info}${s ? ' ' + [...new Set(s.flatMap(x => x.texts))].map(x => x.slice(0, 28)).join('｜') : ''}${errors.length > n ? ` 頁面例外：${errors.slice(n, n + 2)}` : ''}`);
  if (bad && process.env.DIAG && t) for (const p of t.ps) console.log('     診斷', await Promise.race([p.evaluate(() => (JSON.parse(localStorage.getItem('rj-diag')) || []).slice(-25).map(x => x.join(' ')).join('\n       ')).catch(() => ''), sleep(2000)]));
  results.push([name, !bad]); await Promise.all((t?.ctx ?? []).map(c => c.close().catch(() => {})));
}
const quiet = async (t, what) => assert.ok((await seen(t)).every(x => !x.off && !x.status), `${what}出現斷線標示`);
async function longGame(t, each) {
  const end = Date.now() + LONG; let cut = Date.now() + 60000, moves = 0;
  while (Date.now() < end) {
    if (Date.now() > cut) { cut += 60000; await each?.(); }
    if (await see(t.ps[0], 'rematch')) await tap(t.ps[0], 'rematch').catch(() => {});
    if (await move(t)) moves++; await sleep(900);
  }
  console.log(`     長局共 ${moves} 手`); assert.ok(moves > 60, `只出了 ${moves} 手`); await quiet(t, '途中');
}
const same = async (t, before) => { await settled(t, before); await playOn(t); };
const onRelay = (t, i = 1) => until(async () => /備援/.test(await T(t.ps[i], 'net').innerText({ timeout: 500 })), '改走備援', 45000);
const LINES = [['直連', DIRECT], ['備援', RELAY]];

try {
  await until(async () => (await fetch(BASE)).ok && (await fetch(`http://127.0.0.1:${PEER}/`)).ok, '本機伺服器', 60000);
  browser = await chromium.launch({ executablePath: ['/opt/pw-browsers/chromium', '/usr/bin/google-chrome'].find(existsSync), args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] }); cdp = await browser.newBrowserCDPSession();
  for (const [via, q] of LINES) {
    for (const s of [10, 25, 60]) await scene(`${via}：房主凍結 ${s} 秒`, q, async (t, b) => { await freeze(t.ps[0], s * 1000); await sleep(1500); await same(t, b); });
    for (const s of [20, 60]) await scene(`${via}：玩家凍結 ${s} 秒`, q, async (t, b) => { await freeze(t.ps[1], s * 1000); await sleep(1500); await same(t, b); });
  }
  await scene('直連：玩家主執行緒卡住 25 秒', DIRECT, async (t, b) => { await freeze(t.ps[1], 25000, 'pause'); await sleep(1500); await same(t, b); });
  await scene('直連：房主主執行緒卡住 25 秒', DIRECT, async (t, b) => { await freeze(t.ps[0], 25000, 'pause'); await sleep(1500); await same(t, b); });
  for (const [via, q, s] of [['直連', DIRECT, 25], ['備援', RELAY, 60]]) await scene(`等候室（${via}）：房主切去傳連結 ${s} 秒`, q, async (t, b) => { await freeze(t.ps[0], s * 1000); await sleep(1500); await settled(t, b); await begin(t); await playOn(t); }, { inGame: false });
  for (const [via, q] of LINES) for (const [who, i] of [['房主', 0], ['玩家', 1]]) for (const [rate, ms, wait] of [['每秒 1 次', 1000, 40000], ['每分鐘 1 次', 60000, 150000]])
    await scene(`背景降速（${via}）：${who} ${rate}`, q, async (t, b) => { await t.ps[i].evaluate(x => window.__hide(true, x), ms); await sleep(wait); await quiet(t, '背景期間'); await t.ps[i].evaluate(() => window.__hide(false)); await sleep(1000); await same(t, b); });
  await scene('背景降速：房主每分鐘 1 次時投票與發牌照常', DIRECT, async t => {
    const t0 = Date.now(); await tap(t.ps[0], 'start-game'); await t.ps[0].evaluate(() => window.__hide(true, 60000));
    for (const id of ['bigtwo', 'classic', ...(t.ps.length > 2 ? ['first'] : [])]) { await until(async () => (await Promise.all(t.ps.slice(1).map(p => T(p, `vote-card-${id}`).isVisible()))).every(Boolean), id, 15000); await Promise.all(t.ps.slice(1).map(p => tap(p, `vote-card-${id}`))); }
    await until(async () => (await Promise.all(t.ps.slice(1).map(hand))).every(Boolean), '玩家拿到手牌', 20000); console.log(`     投票到發牌 ${Date.now() - t0} 毫秒`);
    await t.ps[0].evaluate(() => window.__hide(false)); await playOn(t);
  }, { inGame: false });
  await scene('直連：只有牽線服務中斷 8 秒，已連上的人不受影響', DIRECT, async (t, b) => { peer.kill('SIGKILL'); await sleep(8000); startPeer(); await sleep(15000); await quiet(t, '牽線中斷後'); await same(t, b); });
  for (const [via, q] of LINES) await scene(`${via}：玩家離線 5 秒，牽線與轉送同時中斷`, q, async (t, b) => {
    await t.ctx[1].setOffline(true); peer.kill('SIGKILL'); blocked = true; cutBroker(); await sleep(5000);
    startPeer(); blocked = false; await t.ctx[1].setOffline(false); await sleep(2000); await same(t, b);
  });
  for (const [via, q] of LINES) for (const [who, i] of [['玩家', 1], ['房主', 0]]) {
    await scene(`${via}：${who}重新載入`, q, async (t, b) => { await t.ps[i].reload(); await settled(t, b, 45000); await playOn(t); });
    await scene(`${via}：${who}關分頁後重開`, q, async (t, b) => { const url = t.ps[i].url(); await t.ps[i].close(); await sleep(1500); t.ps[i] = await openPage(t.ctx[i], url); await settled(t, b, 45000); await playOn(t); });
  }
  await scene('關分頁後用沒有房號的網址重開', DIRECT, async (t, b) => { await t.ps[1].close(); t.ps[1] = await openPage(t.ctx[1], `${BASE}?${DIRECT}`); await settled(t, b, 45000); await playOn(t); });
  await scene('連續重新載入 4 次', DIRECT, async (t, b) => { for (let i = 0; i < 4; i++) { await t.ps[1].reload(); await sleep(500); } await settled(t, b, 45000); await playOn(t); });
  for (const [who, i] of [['玩家', 1], ['房主', 0]]) await scene(`${who}的分頁程序當掉（SIGKILL）後重開`, DIRECT, async (t, b) => {
    const pid = await pidOf(t.ps[i]); await sleep(2100); process.kill(pid, 'SIGKILL'); await sleep(1500); const url = `${BASE}?room=${t.code}&${t.q}`; await t.ps[i].close(); t.ps[i] = await openPage(t.ctx[i], url); await settled(t, b, 60000);
    await until(() => t.ps[i].evaluate(() => document.documentElement.classList.contains('lite') && /偵測到當掉/.test(localStorage.getItem('rj-diag'))), '自動開省電模式', 6000); await playOn(t);
  });
  await scene('舊頁面還占著分頁鎖時重新載入', DIRECT, async (t, b) => {
    const other = await t.ctx[1].newPage(); await other.goto(`${BASE}favicon.svg`);
    await other.evaluate(async () => { for (const l of (await navigator.locks.query()).held) navigator.locks.request(l.name, () => new Promise(() => {})); });
    await t.ps[1].reload(); await settled(t, b, 30000); await playOn(t);
  });
  for (const [who, i] of [['玩家', 1], ['房主', 0]]) await scene(`按返回鍵與離開再回來：${who}`, DIRECT, async (t, b) => {
    const p = t.ps[i]; await p.goBack({ timeout: 3000, waitUntil: 'commit' }).catch(() => {}); await sleep(800);
    assert.ok(p.url().includes(t.code), `返回後離開了牌桌：${p.url()}`); await until(() => p.locator('#dialog[open]').count(), '詢問是否離開', 3000); await p.locator('[data-testid="stay"]').tap(); await same(t, b);
    b = await hands(t.ps); await p.goto('about:blank'); await sleep(1500); await p.goBack(); await settled(t, b, 45000); await playOn(t);
  });
  await scene('直連突然收不到資料（無通知），改走備援', BOTH, async (t, b) => { const t0 = Date.now(); await t.ps[1].evaluate(() => { window.__noRtc = true; }); await onRelay(t); console.log(`     切換花了 ${Date.now() - t0} 毫秒`); await same(t, b); });
  await scene('直連被關閉，改走備援', BOTH, async (t, b) => { const t0 = Date.now(); await t.ps[1].evaluate(() => { window.__noRtc = true; window.__pcs.forEach(x => x.close()); }); await onRelay(t); console.log(`     切換花了 ${Date.now() - t0} 毫秒`); await same(t, b); });
  await scene('切換網路：直連失效加上 online 事件', BOTH, async (t, b) => { const t0 = Date.now(); await t.ps[1].evaluate(() => { window.__noRtc = true; dispatchEvent(new Event('online')); }); await onRelay(t); console.log(`     切換花了 ${Date.now() - t0} 毫秒`); await same(t, b); });
  await scene('直連每次連上 2.5 秒就斷，不可來回切換', BOTH, async (t, b) => {
    await t.ps[1].evaluate(() => { window.__flap = true; window.__pcs.forEach(x => x.close()); }); await sleep(12000); await zero(t); await sleep(30000);
    const s = (await seen(t))[1]; assert.ok(s.nets.length <= 1 && !s.status, `30 秒內線路顯示 ${s.nets.join('→')}，狀態列 ${s.status} 毫秒`); await same(t, b);
  });
  await scene('牽線服務說房號被占用時，不可換房號', BOTH, async () => {
    const c = await phone(); await c.routeWebSocket(u => u.port === String(PEER), ws => setTimeout(() => ws.send('{"type":"ID-TAKEN","payload":{"msg":"ID is taken"}}'), 2500));
    const p = await openPage(c, `${BASE}?${BOTH}`); await T(p, 'name').fill('阿明'); await tap(p, 'create-room'); const code = await until(() => new URL(p.url()).searchParams.get('room'), '房號');
    await p.locator('button', { hasText: '複製連結' }).first().tap(); await sleep(6000); const now = new URL(p.url()).searchParams.get('room'); await c.close(); assert.equal(now, code, '房號被換掉');
  }, { inGame: false });
  await scene('長局：直連 6 分鐘', DIRECT, t => longGame(t));
  await scene('長局：只有備援 6 分鐘，每 60 秒強制斷線', RELAY, t => longGame(t, cutBroker));
} catch (e) { console.log(e.stack); results.push(['執行', false]); }
finally { await browser?.close(); web.close(); peer.kill('SIGKILL'); gate.close(); cutBroker(); rmSync(out, { recursive: true, force: true }); }
console.log(`通過 ${results.filter(r => r[1]).length}／${results.length}；頁面例外 ${errors.length}`, errors.slice(0, 5)); console.log('失敗：', results.filter(r => !r[1]).map(r => r[0]));
process.exit(results.length && results.every(r => r[1]) ? 0 : 1);
