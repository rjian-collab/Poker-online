// 離線版「小主機」：一台電腦同時負責發網頁、牽線與存戰績，同一個 Wi-Fi 的裝置不用網際網路就能一起玩。
// 只用一個埠號：TCP 給網頁與牽線，UDP 同號給 STUN（告訴裝置自己的區網位址）。打包方式見 build.mjs。
import dgram from 'node:dgram';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { PeerServer } from 'peer';
import { createApi, memoryStore } from '../api/_profile.js';

const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', avif: 'image/avif', woff2: 'font/woff2', mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg' };
const VIRTUAL = /vethernet|virtual|vmware|vbox|hyper-v|wsl|docker|tailscale|zerotier|vpn|loopback|bluetooth|藍牙/i, WIFI = /wi-?fi|wlan|wireless|無線|區域連線/i;

/** 這台電腦在區網裡的位址，最可能是 Wi-Fi 的排最前面；192.168.137.1 是 Windows 行動熱點固定的位址，有它就代表熱點開著，優先用。169.254 開頭代表沒連上任何網路，不算。 */
export function lanAddresses(all = os.networkInterfaces()) {
  const score = ({ name, address }) => (address === '192.168.137.1' ? 20 : 0) + (VIRTUAL.test(name) ? -10 : 0) + (WIFI.test(name) ? 3 : 0) + (address.startsWith('192.168.') ? 2 : /^(10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(address) ? 1 : 0);
  return Object.entries(all).flatMap(([name, list]) => (list ?? []).filter(a => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')).map(a => ({ name, address: a.address })))
    .sort((a, b) => score(b) - score(a));
}

/** STUN 的「你的位址是什麼」回應。瀏覽器會把區網位址藏成 .local 代號，有些 Wi-Fi 查不到代號；有了這個就能拿真的位址連線。 */
export function stunReply(msg, { address, port }) {
  if (msg.length < 20 || msg.readUInt16BE(0) !== 1 || msg.readUInt32BE(4) !== 0x2112a442) return null;
  const r = Buffer.alloc(32); r.writeUInt16BE(0x0101, 0); r.writeUInt16BE(12, 2); msg.copy(r, 4, 4, 20);
  r.writeUInt16BE(0x0020, 20); r.writeUInt16BE(8, 22); r[25] = 1; r.writeUInt16BE(port ^ 0x2112, 26);
  address.split('.').forEach((n, i) => { r[28 + i] = Number(n) ^ msg[4 + i]; });
  return r;
}

function serveFile(root, q, r) {
  let name; try { name = decodeURIComponent(new URL(q.url, 'http://x').pathname); } catch { r.writeHead(400).end(); return; }
  const file = path.join(root, name === '/' ? 'index.html' : name);
  if (!file.startsWith(root + path.sep) || name.includes('\0')) { r.writeHead(403).end(); return; }
  fs.stat(file, (e, s) => {
    if (e || !s.isFile()) { r.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('找不到'); return; }
    r.writeHead(200, { 'content-type': TYPES[path.extname(file).slice(1)] ?? 'application/octet-stream', 'content-length': s.size, 'cache-control': name.startsWith('/assets/') ? 'max-age=31536000, immutable' : 'no-cache' });
    if (q.method === 'HEAD') r.end(); else fs.createReadStream(file).on('error', () => r.destroy()).pipe(r);
  });
}

async function serveProfile(api, q, r) {
  try {
    const body = []; let size = 0;
    for await (const b of q) { if ((size += b.length) > 300000) { r.writeHead(413).end(); return; } body.push(b); }
    const x = await api(new Request(`http://${q.headers.host}${q.url}`, { method: q.method, headers: q.headers, ...(size && { body: Buffer.concat(body) }) }));
    r.writeHead(x.status, Object.fromEntries(x.headers)).end(await x.text());
  } catch (e) { console.error('戰績存檔出錯：', e.message); if (!r.headersSent) r.writeHead(500); r.end(); }
}

const free = port => new Promise(ok => { const s = net.createServer().once('error', () => ok(false)).listen(port, '0.0.0.0', () => s.close(() => ok(true))); });

/** 啟動小主機。web 是網頁檔資料夾，data 是戰績資料夾。回 { port }。 */
export async function start({ web, data, port = 8080, tries = 10 }) {
  web = path.resolve(web); fs.mkdirSync(data, { recursive: true });
  const last = port + tries; while (!await free(port)) if (++port >= last) throw new Error(`埠號 ${last - tries} 到 ${last - 1} 都被別的程式用掉了`);
  const file = n => path.join(data, n);
  const api = createApi({ limits: { rate: 100 }, store: memoryStore({
    load: n => { try { return fs.readFileSync(file(n), 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } },
    save: (n, t) => { fs.writeFileSync(file(n + '.tmp'), t); fs.renameSync(file(n + '.tmp'), file(n)); }, // 寫到一半關機也不會弄壞舊檔
  }) });
  const server = await new Promise(ok => PeerServer({ port, host: '0.0.0.0', path: '/peer' }, ok));
  const peers = server.listeners('request'); server.removeAllListeners('request');
  server.on('request', (q, r) => {
    const p = q.url.split('?')[0];
    if (p.startsWith('/peer/')) for (const f of peers) f.call(server, q, r);
    else if (p === '/api/profile') serveProfile(api, q, r);
    else if (q.method === 'GET' || q.method === 'HEAD') serveFile(web, q, r);
    else r.writeHead(405).end();
  });
  const stun = dgram.createSocket('udp4');
  stun.on('message', (m, from) => { const r = stunReply(m, from); if (r) stun.send(r, from.port, from.address); });
  stun.on('error', e => { console.error('STUN 沒有啟動：', e.message); try { stun.close(); } catch { /* 已關閉 */ } });
  stun.bind(port, '0.0.0.0');
  return { port };
}

async function main() {
  const here = path.dirname(process.argv[1]);
  console.log('\n  來一桌（離線版）\n');
  let ips = lanAddresses();
  if (!ips.length) console.log('  這台電腦還沒連上 Wi-Fi。請先連上（不能上網也沒關係），連好會自動繼續……\n');
  while (!ips.length) { await new Promise(r => setTimeout(r, 2000)); ips = lanAddresses(); }
  const { port } = await start({ web: path.join(here, 'web'), data: path.join(here, '戰績') });
  const url = ip => `http://${ip}:${port}`;
  console.log(`  已啟動，網址是：${url(ips[0].address)}\n`);
  console.log('  1. 電腦會自動打開遊戲，請按「開房間」。');
  console.log('  2. 手機連同一個 Wi-Fi，用相機掃遊戲畫面上的 QR code。');
  console.log('  3. 玩的時候不要關掉這個視窗，也不要讓電腦睡眠。\n');
  if (ips.length > 1) { console.log('  手機打不開時，在電腦的瀏覽器改用下面的網址，再重開房間：'); for (const x of ips.slice(1)) console.log(`     ${url(x.address)}  （${x.name}）`); console.log(''); }
  if (process.platform === 'win32' && !process.env.NO_OPEN) spawn('cmd', ['/c', 'start', '', url(ips[0].address)], { stdio: 'ignore', windowsHide: true }).on('error', () => {});
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(e => { console.error('\n  沒有啟動成功：' + e.message + '\n'); process.exitCode = 1; });
