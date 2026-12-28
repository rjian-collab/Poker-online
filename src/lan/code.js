// 離線連線用的純函式：QR code 內容、短碼、連線帳密與 SDP。不碰瀏覽器連線，所以單元測試跑得到。
// 原理：雙方事先存過對方的憑證指紋，連線帳密就能各自算出來，現場只缺房主的「位址＋埠號」。
const te = new TextEncoder();
export const FP = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;
const fpBytes = fp => fp.split(':').map(x => parseInt(x, 16)), fpText = b => [...b].map(x => x.toString(16).toUpperCase().padStart(2, '0')).join(':');

// 小雜湊（FNV-1a 再打散）：只用來對號與檢查打錯字，不是安全用途；真正的身分由連線時的憑證指紋把關
export function tag(text, bits = 16) {
  let x = 0x811c9dc5; for (const b of te.encode(text)) x = Math.imul(x ^ b, 0x01000193) >>> 0;
  x ^= x >>> 15; x = Math.imul(x, 0x2c1b3c6d) >>> 0; x ^= x >>> 12; x = Math.imul(x, 0x297a2d39) >>> 0; x ^= x >>> 15; return (x >>> 0) % 2 ** bits;
}
const ROOM = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
/** 離線房的房號由房主的指紋算出來，雙方不必互傳就一致。只拿來記座位，不顯示。 */
export const roomOf = fp => Array.from({ length: 6 }, (_, i) => ROOM[tag(`room${i}|${fp}`) % ROOM.length]).join('');

// ---- 位址 ----
const nums = ip => ip.split('.').map(Number);
/** 家用網路與熱點的位址。越可能是 Wi-Fi 的分數越高，0 表示不是區網。192.168.137.x 是 Windows 自己開的基地台 */
export function lanScore(ip) {
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return 0; const [a, b] = nums(ip); if (nums(ip).some(n => n > 255)) return 0;
  return a === 192 && b === 168 ? (nums(ip)[2] === 137 ? 5 : 4) : a === 172 && b >= 16 && b < 32 ? 3 : a === 10 ? 2 : a === 127 || a === 0 || a >= 224 || (a === 169 && b === 254) ? 0 : 1;
}
export function candidates(sdp) { // 只要區網連得到的 IPv4 UDP；.local 代號代表瀏覽器把位址藏起來了
  const out = []; for (const m of sdp.matchAll(/^a=candidate:\S+ 1 udp \d+ (\S+) (\d+) typ host/gim)) if (lanScore(m[1]) && !out.some(x => x.ip === m[1])) out.push({ ip: m[1], port: Number(m[2]) });
  return out;
}

/** 兩個位址開頭有幾段相同；3 段相同幾乎就是同一個 Wi-Fi。 */
export const alike = (a, b) => { const x = nums(a), y = nums(b); let n = 0; while (n < 4 && x[n] === y[n]) n++; return n; };
/** 自己的位址裡，最可能和對方同一個 Wi-Fi 的排前面，最多 3 個。 */
export const nearest = (mine, theirs) => { const v = a => Math.max(0, ...theirs.map(b => alike(a.ip, b.ip))) * 10 + lanScore(a.ip); return [...mine].sort((a, b) => v(b) - v(a)).slice(0, 3); };
export const candidate = a => `candidate:${tag(a.ip)} 1 udp 2113937151 ${a.ip} ${a.port} typ host`;

// ---- 短碼 ----
// 種類 2 位元＋位址 16～32 位元＋埠號 16 位元＋檢查碼 6～8 位元，每 5 位元一個字：192.168 開頭 8 個字，10 開頭 10 個字
const CH = '0123456789ABCDEFGHJKMNPQRSTVWXYZ', KIND = [{ n: 16, c: 6 }, { n: 24, c: 8 }, { n: 20, c: 7 }, { n: 32, c: 5 }], SIZE = KIND.map(k => (2 + k.n + 16 + k.c) / 5);
const pair = (host, guest, body, bits) => tag(`code|${host}|${guest}|${body}`, bits);
export function makeCode({ ip, port }, host, guest) {
  const [a, b, c, d] = nums(ip), kind = a === 192 && b === 168 ? 0 : a === 10 ? 1 : a === 172 && b >= 16 && b < 32 ? 2 : 3;
  const where = [c * 256 + d, b * 65536 + c * 256 + d, (b - 16) * 65536 + c * 256 + d, a * 2 ** 24 + b * 65536 + c * 256 + d][kind], { n, c: k } = KIND[kind];
  const body = (((BigInt(kind) << BigInt(n)) | BigInt(where)) << 16n) | BigInt(port); let x = (body << BigInt(k)) | BigInt(pair(host, guest, body, k)), s = '';
  for (let i = 0; i < SIZE[kind]; i++) { s = CH[Number(x & 31n)] + s; x >>= 5n; } return s;
}
export const cleanCode = s => String(s ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
/** 6 個字是線上房號；長度不同的才當成離線短碼。 */
export const looksLan = s => { const n = cleanCode(s).length; return n >= Math.min(...SIZE) && n <= Math.max(...SIZE); };
export const showCode = s => `${s.slice(0, 4)}-${s.slice(4)}`;
/** hosts：這台裝置記得的指紋。回 [{ fp, ip, port }]，檢查碼對得上的才算；格式不對回 null。 */
export function readCode(text, hosts, guest) {
  const s = cleanCode(text); let x = 0n; for (const c of s) { const v = CH.indexOf(c); if (v < 0) return null; x = (x << 5n) | BigInt(v); }
  const kind = Number(x >> BigInt(Math.max(0, s.length * 5 - 2))), K = KIND[kind]; if (!K || SIZE[kind] !== s.length) return null;
  const check = Number(x & ((1n << BigInt(K.c)) - 1n)), body = x >> BigInt(K.c), port = Number(body & 65535n), v = Number((body >> 16n) & ((1n << BigInt(K.n)) - 1n));
  const low = [Math.floor(v / 65536) % 256, Math.floor(v / 256) % 256, v % 256], ip = [`192.168.${low[1]}.${low[2]}`, `10.${low.join('.')}`, `172.${16 + low[0]}.${low[1]}.${low[2]}`, `${Math.floor(v / 2 ** 24)}.${low.join('.')}`][kind];
  if (!port || !lanScore(ip)) return null;
  return hosts.filter(fp => pair(fp, guest, body, K.c) === check).map(fp => ({ fp, ip, port }));
}

// ---- QR code ----
// 一台裝置可能有好幾個位址（虛擬網卡、行動數據、熱點），事先分不出哪個通，所以新玩家的位子帶上全部，第一個是主要的。
// 房主：3、位址＋埠號…、指紋、新玩家位子的帳密、給記得的人的位子（指紋代號＋每個位址上的埠號，順序同前面，0 表示沒有）…
// 玩家（互掃時給房主看的）：4、要坐的位子、自己的位址＋埠號…、指紋、帳密
const b64 = b => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), un64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const u16 = n => [n >> 8, n & 255], str = s => [s.length, ...te.encode(s)], ICE = /^[A-Za-z0-9+/]{4,255}$/;
const ats = list => [list.length, ...list.flatMap(a => [...nums(a.ip), ...u16(a.port)])];
export const packHost = ({ fp, at, open, seats }) => b64([3, ...ats(at), ...fpBytes(fp), ...str(open.u), ...str(open.p), seats.length, ...seats.flatMap(s => [...u16(tag(s.fp)), ...at.flatMap((_, i) => u16(s.ports[i] ?? 0))])]);
export const packGuest = ({ fp, seat, at, u, p }) => b64([4, ...u16(seat), ...ats(at), ...fpBytes(fp), ...str(u), ...str(p)]);
/** 讀 QR code 的文字（整個網址或 #L= 後面那段）。不是我們的就回 null。 */
export function unpack(text) {
  try {
    const m = /(?:^|#L=)([\w-]{60,800})$/.exec(String(text).trim()); if (!m) return null;
    const b = un64(m[1]); let i = 0; const need = n => { if (i + n > b.length) throw 0; const x = b.slice(i, i + n); i += n; return x; }, n16 = () => { const [x, y] = need(2); return x * 256 + y; };
    const text8 = () => { const s = String.fromCharCode(...need(need(1)[0])); if (!ICE.test(s)) throw 0; return s; }, all = () => Array.from({ length: need(1)[0] }, () => ({ ip: [...need(4)].join('.'), port: n16() })), real = a => lanScore(a.ip) && a.port;
    const kind = need(1)[0]; let out;
    if (kind === 3) { const list = all(), at = list.filter(real), fp = fpText(need(32)), open = { u: text8(), p: text8() }, seats = Array.from({ length: need(1)[0] }, () => ({ tag: n16(), at: list.map(a => ({ ip: a.ip, port: n16() })).filter(real) })); if (!at.length) return null; out = { host: true, ip: at[0].ip, at, fp, open, seats }; }
    else if (kind === 4) { const seat = n16(), at = all().filter(real), fp = fpText(need(32)); out = { host: false, seat, at, fp, u: text8(), p: text8() }; }
    return out && i === b.length ? out : null;
  } catch { return null; }
}

// ---- 連線帳密與 SDP ----
/** 房主與玩家都記得對方指紋時，各自算出同一組帳密。who：'h' 房主那一側，'g' 玩家那一側。帳密不是祕密，身分靠指紋驗證。 */
export async function creds(host, guest, who) {
  const x = [...new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode(`rjlan1|${host}|${guest}|${who}`)))].map(b => b.toString(16).padStart(2, '0')).join('');
  return { u: x.slice(0, 8), p: x.slice(8, 40) };
}
export const readCreds = sdp => ({ u: /ice-ufrag:(\S+)/.exec(sdp)[1], p: /ice-pwd:(\S+)/.exec(sdp)[1] });
export const withCreds = (sdp, { u, p }) => sdp.replace(/ice-ufrag:\S+/, `ice-ufrag:${u}`).replace(/ice-pwd:\S+/, `ice-pwd:${p}`);
export const makeSdp = ({ u, p }, fp, setup, at = []) => ['v=0', 'o=- 1 2 IN IP4 127.0.0.1', 's=-', 't=0 0', 'a=group:BUNDLE 0', 'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0', `a=ice-ufrag:${u}`, `a=ice-pwd:${p}`,
  `a=fingerprint:sha-256 ${fp}`, `a=setup:${setup}`, 'a=mid:0', 'a=sctp-port:5000', 'a=max-message-size:262144', ...at.map(a => `a=${candidate(a)}`), ''].join('\r\n');
