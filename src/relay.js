// 備援線路：直連打不通時，經公開 MQTT broker 轉送。broker 只看得到雜湊過的主題與密文。
// 封包：[類型1][連線識別碼16]…；DATA 後面接 [計數8][AES-GCM 密文]，明文是 [種類1][序號4][確認4][內容]。
import { after, cancel, every, safe } from './health.js';
export const BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt', 'wss://test.mosquitto.org:8081/mqtt'];
const HELLO = 1, ACK = 2, DATA = 3, RESET = 4, K_DATA = 0, K_ACK = 1, K_NACK = 2, K_BYE = 3;
const HEAD = 17, PUB = 65, MAC = 32, MAX_PENDING = 24, PENDING_MS = 15000, AHEAD = 256, REPLAY = 1024, MAX_TRIES = 16;
const ROTATE_MS = 240000, HOLD_MS = 8000; // Vercel 函式每 300 秒切斷一次：提早換新連線，新的通了才關舊的
export const TO_HOST_MAX = 16384, TO_CLIENT_MAX = 262144;
const te = new TextEncoder(), td = new TextDecoder(), curve = { name: 'ECDH', namedCurve: 'P-256' };
const hex = u => Array.from(u, b => b.toString(16).padStart(2, '0')).join('');
const rand = n => crypto.getRandomValues(new Uint8Array(n));
const bytes = x => typeof x === 'string' ? te.encode(x) : x;
function cat(...parts) {
  const a = parts.map(bytes), out = new Uint8Array(a.reduce((n, x) => n + x.length, 0));
  let i = 0; for (const x of a) { out.set(x, i); i += x.length; }
  return out;
}
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const view = u => new DataView(u.buffer, u.byteOffset, u.byteLength);
const hkdf = async (key, salt, info, bits) => new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info: bytes(info) }, key, bits));

// 房號 -> 主題名與房間金鑰。PBKDF2 讓人不容易從主題名反推房號。
export async function roomKeys(code, iterations = 200000) {
  const S = crypto.subtle, base = await S.importKey('raw', te.encode(code), 'PBKDF2', false, ['deriveBits']);
  const master = await S.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: te.encode('rjpoker-relay-v1'), iterations }, base, 256);
  const hk = await S.importKey('raw', master, 'HKDF', false, ['deriveBits']), none = new Uint8Array();
  const secret = await hkdf(hk, none, 'auth', 256);
  return { root: `rjpk1/${hex(await hkdf(hk, none, 'topic', 128))}`, secret, mac: await S.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']) };
}
const sign = async (room, ...p) => new Uint8Array(await crypto.subtle.sign('HMAC', room.mac, cat(...p)));
const check = (room, tag, ...p) => crypto.subtle.verify('HMAC', room.mac, tag, cat(...p));
export async function newPair() {
  const k = await crypto.subtle.generateKey(curve, false, ['deriveBits']);
  return { priv: k.privateKey, pub: new Uint8Array(await crypto.subtle.exportKey('raw', k.publicKey)) };
}
// 臨時 ECDH 加上房間金鑰，得到兩個方向各自的 AES-GCM 金鑰
export async function sessionKeys(room, priv, theirs, cid, pubC, pubH) {
  const S = crypto.subtle, pub = await S.importKey('raw', theirs, curve, false, []);
  const hk = await S.importKey('raw', await S.deriveBits({ name: 'ECDH', public: pub }, priv, 256), 'HKDF', false, ['deriveBits']);
  const one = async dir => S.importKey('raw', await hkdf(hk, room.secret, cat(dir, cid, pubC, pubH), 256), 'AES-GCM', false, ['encrypt', 'decrypt']);
  return { c2h: await one('c2h'), h2c: await one('h2c') };
}

// 加密加可靠傳輸：依序、不重複；掉了就重送。transmit(packet, all)：all 表示走所有可用 broker。
export class Channel {
  constructor({ cid, sendKey, recvKey, transmit, onData, onClose, max, rto = 1200 }) {
    Object.assign(this, { sendKey, recvKey, transmit, onData, onClose, max, rto, head: cat(new Uint8Array([DATA]), cid) });
    this.ctr = 0; this.hi = 0; this.seen = new Set();
    this.seq = 0; this.out = new Map(); this.next = 1; this.ahead = new Map();
    this.tx = this.rx = Promise.resolve(); this.queued = 0; this.closed = false; this.nackAt = this.burstAt = 0;
    this.swept = Date.now(); this.timer = every(() => this.sweep(), Math.max(20, rto / 4));
  }
  emit(kind, seq, body, all) {
    this.tx = this.tx.then(async () => {
      const h = new Uint8Array(HEAD + 8); h.set(this.head); view(h).setBigUint64(HEAD, BigInt(++this.ctr));
      const p = new Uint8Array(9 + body.length), v = view(p);
      p[0] = kind; v.setUint32(1, seq); v.setUint32(5, this.next - 1); p.set(body, 9);
      const iv = new Uint8Array(12); iv.set(h.subarray(HEAD), 4);
      this.transmit(cat(h, new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: h }, this.sendKey, p))), all);
    }).catch(() => { /* 重送會補上 */ });
    return this.tx;
  }
  send(text) {
    if (this.closed) return;
    if (this.out.size >= 300) return this.stop();
    const body = te.encode(text), seq = ++this.seq;
    this.out.set(seq, { body, at: Date.now(), tries: 0 }); this.emit(K_DATA, seq, body, false);
  }
  control(kind) { if (!this.closed) this.emit(kind, 0, new Uint8Array(), false); }
  resend(limit, due) {
    const now = Date.now();
    for (const [seq, m] of this.out) {
      if (limit-- <= 0) break;
      if (due && now - m.at < this.rto * Math.min(4, 2 ** m.tries)) continue;
      if (++m.tries > MAX_TRIES) return this.stop();
      m.at = now; this.emit(K_DATA, seq, m.body, true);
    }
  }
  // 裝置剛睡醒時，睡著的那段不算對方沒回應
  sweep() {
    if (this.closed) return; const now = Date.now(), gap = now - this.swept; this.swept = now;
    if (gap > 5000) this.kick(); else this.resend(16, true);
  }
  kick() { if (this.closed) return; for (const m of this.out.values()) m.tries = 0; this.resend(32, false); } // 線路剛接回：馬上補送
  // 解不開、重放、格式不對的一律安靜丟棄
  receive(pkt, accepted) {
    if (this.closed || this.queued > 500 || pkt.length < HEAD + 8 + 16 + 9 || pkt.length > this.max) return this.rx;
    this.queued++;
    this.rx = this.rx.then(async () => {
      const h = pkt.slice(0, HEAD + 8), n = view(h).getBigUint64(HEAD), stale = () => n <= BigInt(this.hi - REPLAY) || this.seen.has(Number(n));
      if (this.closed || n > BigInt(Number.MAX_SAFE_INTEGER) || stale()) return;
      const iv = new Uint8Array(12); iv.set(h.subarray(HEAD), 4);
      const p = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: h }, this.recvKey, pkt.subarray(HEAD + 8)));
      const c = Number(n); this.seen.add(c); this.hi = Math.max(this.hi, c);
      if (this.seen.size > REPLAY * 2) for (const x of this.seen) if (x <= this.hi - REPLAY) this.seen.delete(x);
      if (this.closed) return;
      if (accepted?.() === false) return;
      this.handle(p);
    }).catch(() => { /* 解密失敗就丟棄 */ }).finally(() => { this.queued--; });
    return this.rx;
  }
  handle(p) {
    const v = view(p), kind = p[0], seq = v.getUint32(1), ack = v.getUint32(5), now = Date.now();
    if (kind === K_BYE) return this.stop();
    if (ack <= this.seq) for (const s of this.out.keys()) if (s <= ack) this.out.delete(s); else break;
    if (kind === K_NACK && now - this.burstAt > this.rto / 4) { this.burstAt = now; this.resend(8, false); }
    if (kind !== K_DATA) return;
    if (seq < this.next) return this.control(K_ACK);
    if (seq >= this.next + AHEAD) return;
    this.ahead.set(seq, p.subarray(9));
    while (this.ahead.has(this.next)) {
      const body = this.ahead.get(this.next); this.ahead.delete(this.next++);
      safe(() => this.onData(td.decode(body)), '備援訊息');
      if (this.closed) return;
    }
    if (this.ahead.size) { if (now - this.nackAt > this.rto / 4) { this.nackAt = now; this.control(K_NACK); } }
    else if (!this.ackTimer) this.ackTimer = after(() => { this.ackTimer = null; this.control(K_ACK); }, 40);
  }
  bye() { if (!this.closed) { this.emit(K_BYE, 0, new Uint8Array(), true); this.stop(); } }
  stop() { if (this.closed) return; this.closed = true; cancel(this.timer); cancel(this.ackTimer); this.out.clear(); this.ahead.clear(); this.onClose(); }
}

// 同時連多個 broker。onState：ok（至少一個可用）、wait（還在試）、down（全都連不上）
// 曾經連上的，短暫中斷 HOLD_MS 以內仍回報 ok；這段時間漏掉的封包由 Channel 補送。
export function mqttBus({ urls, onPacket, onUp, onState }) {
  const subs = new Set(), links = []; let closed = false, timer, holding, good = false;
  const report = late => {
    if (closed) return;
    if (links.some(l => l.up)) { cancel(holding); holding = null; good = true; return onState('ok'); }
    if (good && !late) { holding ||= after(() => { holding = null; good = false; report(true); }, HOLD_MS); return; }
    onState(links.length && links.every(l => l.tried) ? 'down' : 'wait');
  };
  async function boot() {
    let mqtt;
    try { const m = await import('mqtt'); mqtt = m.default?.connect ? m.default : m; }
    catch { console.info('[備援] 元件載入失敗，10 秒後重試'); if (!closed) { onState('down'); timer = after(boot, 10000); } return; }
    if (closed) return;
    for (const url of urls) {
      const name = new URL(url).host, link = { up: false, tried: false, c: null, next: null, wait: 1250, timer: null }; links.push(link);
      // 每次都開一條全新的連線；舊的還在時，等新的通了才換
      link.dial = () => {
        cancel(link.timer); if (closed || link.next) return;
        const t0 = Date.now(), c = link.next = mqtt.connect(url, { clientId: 'rj' + hex(rand(8)), clean: true, keepalive: 30, connectTimeout: 8000, reconnectPeriod: 0, queueQoSZero: false, resubscribe: false });
        let why = '連線被關閉'; const limit = after(() => lose('逾時'), 10000);
        const lose = text => {
          const was = link.c === c, trying = link.next === c; if (closed || (!was && !trying)) return;
          cancel(limit); if (trying) link.next = null; else { link.c = null; link.up = false; link.wait = 100; }
          link.tried = true; console.info(`[備援] ${name} ${was ? '已斷線' : '連不上'}：${text}`); c.end(true);
          if (!link.up) { link.wait = Math.min(60000, link.wait * 2); report(); } // 被擋的 broker 逐漸拉長重試間隔
          link.timer = after(link.dial, link.up ? 20000 : link.wait);
        };
        c.on('connect', () => {
          if (closed || link.next !== c) return c.end(true);
          cancel(limit); const old = link.c; link.c = c; link.next = null; link.up = link.tried = true; if (old) after(() => old.end(true), 1500); else console.info(`[備援] ${name} 已連上（${Date.now() - t0} 毫秒）`);
          for (const s of subs) c.subscribe(s, { qos: 0 }, e => e && console.info(`[備援] ${name} 訂閱失敗`));
          report(); onUp?.(link); if (url.endsWith('/api/mqtt')) link.timer = after(link.dial, ROTATE_MS);
        });
        c.on('message', (_, p, info) => { if (!closed && !info.retain && p.length <= TO_CLIENT_MAX) onPacket(new Uint8Array(p), link); });
        c.on('error', e => { why = e?.message || e?.type || '錯誤'; });
        c.on('close', () => lose(why));
      };
      link.dial();
    }
  }
  boot();
  const live = l => [l.c, l.next].filter(c => c?.connected);
  return {
    subscribe(t) { subs.add(t); for (const l of links) for (const c of live(l)) c.subscribe(t, { qos: 0 }); },
    unsubscribe(t) { subs.delete(t); for (const l of links) for (const c of live(l)) c.unsubscribe(t); },
    // 指定的 link 可用就只走它，否則走全部
    publish(topic, data, link) { for (const l of link?.up ? [link] : links) if (l.up) l.c.publish(topic, data, { qos: 0 }); },
    refresh() { for (const l of links) { l.wait = 1250; l.dial(); } }, // 換網路或睡醒：舊連線可能是空殼，直接重撥
    close() { if (closed) return; closed = true; cancel(timer); cancel(holding); for (const l of links) { cancel(l.timer); l.c?.end(true); l.next?.end(true); } },
  };
}
const wrap = () => ({ via: 'relay', open: false, ch: null, ondata() {}, onclose() {}, send(s) { if (this.open) this.ch.send(s); }, close() { this.open = false; this.ch?.bye(); } });

// 房主端。onConn(conn) 回傳 false 表示人數已滿；要等對方送來第一則能解密的訊息才算連上。
export function relayHost({ code, urls = BROKERS, makeBus = mqttBus, iterations, rto, onConn, onState }) {
  const peers = new Map(); let room, bus, closed = false, resets = 0;
  const sweep = every(() => { resets = 0; for (const [id, p] of peers) if (!p.conn.open && Date.now() - p.at > PENDING_MS) kill(id); }, 1000);
  const kill = id => { const p = peers.get(id); if (!p) return; peers.delete(id); p.conn.ch?.stop(); };
  async function hello(pkt, id, cid, link) {
    if (pkt.length !== HEAD + PUB + MAC) return;
    const pubC = pkt.slice(HEAD, HEAD + PUB);
    if (!await check(room, pkt.slice(HEAD + PUB), 'hello', cid, pubC) || closed) return;
    const old = peers.get(id), topic = `${room.root}/c/${id}`;
    if (old) { if (old.ack && same(old.pubC, pubC)) bus.publish(topic, old.ack, link); return; }
    const wait = [...peers].filter(([, p]) => !p.conn.open); if (wait.length >= MAX_PENDING) kill(wait[0][0]);
    const conn = wrap(), p = { conn, pubC, at: Date.now(), link, ack: null }; peers.set(id, p);
    const mine = await newPair(), keys = await sessionKeys(room, mine.priv, pubC, cid, pubC, mine.pub);
    const ack = cat(new Uint8Array([ACK]), cid, mine.pub, await sign(room, 'ack', cid, pubC, mine.pub));
    if (closed || peers.get(id) !== p) return;
    conn.ch = new Channel({
      cid, sendKey: keys.h2c, recvKey: keys.c2h, max: TO_HOST_MAX, rto, onData: s => conn.ondata(s),
      transmit: (d, all) => bus.publish(topic, d, all ? null : p.link),
      onClose() { const was = conn.open; conn.open = false; if (peers.get(id) === p) peers.delete(id); if (was) conn.onclose(); },
    });
    p.ack = ack; bus.publish(topic, ack, link);
  }
  async function onPacket(pkt, link) {
    if (closed || pkt.length < HEAD || pkt.length > TO_HOST_MAX) return;
    const cid = pkt.slice(1, HEAD), id = hex(cid), p = peers.get(id);
    try {
      if (pkt[0] === HELLO) return await hello(pkt, id, cid, link);
      if (pkt[0] !== DATA) return;
      if (p?.conn.ch) return p.conn.ch.receive(pkt, () => {
        p.link = link; if (p.conn.open) return true;
        p.conn.open = true; if (onConn(p.conn) !== false) return true;
        p.conn.close(); return false;
      });
      // 房主重新整理後不認得舊連線：告訴對方重新握手
      if (!p && resets++ < 20) bus.publish(`${room.root}/c/${id}`, cat(new Uint8Array([RESET]), cid, await sign(room, 'reset', cid)), link);
    } catch { if (p && !p.conn.ch) kill(id); else if (!p) kill(id); }
  }
  roomKeys(code, iterations).then(r => {
    if (closed) return;
    room = r; bus = makeBus({ urls, onPacket, onState, onUp: () => { for (const p of peers.values()) p.conn.ch?.kick(); } }); bus.subscribe(`${r.root}/h`);
  }).catch(() => { console.info('[備援] 瀏覽器不支援加密功能'); if (!closed) onState('down'); });
  return { refresh() { bus?.refresh?.(); }, close() { if (closed) return; for (const p of peers.values()) p.conn.close(); closed = true; cancel(sweep); after(() => bus?.close(), 500); } };
}

// 玩家端。dial() 建一條新連線，每次都換識別碼和金鑰；broker 連線重複使用。
export function relayClient({ code, urls = BROKERS, makeBus = mqttBus, iterations, rto, onState }) {
  let room, bus, closed = false; const calls = new Map(); // 識別碼 -> 撥號；換線時新舊兩條會並存
  const self = {
    state: 'wait',
    dial({ onOpen, onData, onClose }) {
      const conn = wrap(), cid = rand(16), id = hex(cid); let link = null, helloPkt, topic, pair, busy = false, over = false, timer;
      conn.ondata = onData; conn.onclose = onClose;
      const say = () => { if (!conn.open && !over && helloPkt) bus.publish(`${room.root}/h`, helloPkt); };
      const finish = () => { if (over) return; over = true; cancel(timer); if (topic) bus.unsubscribe(topic); calls.delete(id); };
      calls.set(id, {
        say, kick: () => conn.ch?.kick(), finish: () => { finish(); conn.close(); },
        async packet(pkt, from) {
          if (over || pkt.length < HEAD || !same(pkt.subarray(1, HEAD), cid)) return;
          if (pkt[0] === DATA) return conn.ch?.receive(pkt, () => { link = from; return true; });
          if (pkt[0] === RESET && conn.open && pkt.length === HEAD + MAC) { if (await check(room, pkt.slice(HEAD), 'reset', cid)) conn.ch.stop(); return; }
          if (pkt[0] !== ACK || conn.ch || busy || pkt.length !== HEAD + PUB + MAC) return;
          busy = true;
          try {
            const pubH = pkt.slice(HEAD, HEAD + PUB);
            if (!await check(room, pkt.slice(HEAD + PUB), 'ack', cid, pair.pub, pubH)) return;
            const keys = await sessionKeys(room, pair.priv, pubH, cid, pair.pub, pubH);
            if (over) return;
            link = from; cancel(timer);
            conn.ch = new Channel({
              cid, sendKey: keys.c2h, recvKey: keys.h2c, max: TO_CLIENT_MAX, rto, onData: s => conn.ondata(s),
              transmit: (d, all) => bus.publish(`${room.root}/h`, d, all ? null : link),
              onClose() { const was = conn.open; conn.open = false; finish(); if (was) conn.onclose(); },
            });
            conn.open = true; onOpen(conn);
          } finally { busy = false; }
        },
      });
      conn.close = () => { conn.open = false; conn.ch?.bye(); finish(); };
      ready.then(async () => {
        if (over || closed || !room) return;
        pair = await newPair(); const tag = await sign(room, 'hello', cid, pair.pub);
        if (over || closed) return;
        helloPkt = cat(new Uint8Array([HELLO]), cid, pair.pub, tag); topic = `${room.root}/c/${id}`;
        bus.subscribe(topic); say(); timer = every(say, rto ? rto * 2 : 1500);
      });
      return conn;
    },
    refresh() { bus?.refresh?.(); },
    close() { if (closed) return; for (const c of [...calls.values()]) c.finish(); closed = true; after(() => bus?.close(), 500); },
  };
  const state = s => { self.state = s; if (!closed) onState?.(s); };
  const ready = roomKeys(code, iterations).then(r => {
    if (closed) return;
    room = r; bus = makeBus({ urls, onPacket: (p, l) => { if (p.length >= HEAD) calls.get(hex(p.subarray(1, HEAD)))?.packet(p, l).catch(() => {}); }, onUp: () => { for (const c of calls.values()) { c.say(); c.kick(); } }, onState: state });
  }).catch(() => { console.info('[備援] 瀏覽器不支援加密功能'); state('down'); });
  return self;
}
