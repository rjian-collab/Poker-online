// 沒有網際網路時的牽線。介面做得和 PeerJS 的 Peer 一樣，net.js 的心跳、換線、斷線判斷就能原封不動沿用。
// 房主替每個記得的人各留一個「位子」（一條先開好、等人來敲門的連線），另留一個給不認得的人。位子用掉就補新的，
// 並把新位子的埠號經由現有連線告訴對方（lan-ticket），所以斷線或重新整理後不必重掃。
import { alike, candidate, candidates, creds, lanScore, makeCode, makeSdp, nearest, packGuest, packHost, readCreds, withCreds } from './code.js';
import { note } from '../health.js';
const SEATS = 12, WAIT = 3000, RTC = cert => new RTCPeerConnection({ iceServers: [], certificates: [cert] });
const line = pc => pc.createDataChannel('rj', { negotiated: true, id: 0, ordered: true });

class Hub { #on = {}; on(k, f) { (this.#on[k] ??= []).push(f); return this; } emit(k, x) { for (const f of this.#on[k] ?? []) f(x); } }

class Conn extends Hub {
  via = 'direct'; fp = null; patient = false; #gone = false; #early = [];
  constructor(pc, ch) {
    super(); this.peerConnection = pc; this.ch = ch;
    ch.onmessage = ({ data }) => {
      if (typeof data === 'string' && data.startsWith('{"t":"lan-ticket"')) { let m; try { m = JSON.parse(data); } catch { return; } this.onticket?.(m); return; }
      if (this.#early) this.#early.push(data); else this.emit('data', data);
    };
    ch.onopen = () => { this.patient = false; this.onfirst?.(); this.emit('open'); }; ch.onclose = () => this.#end();
    pc.addEventListener('connectionstatechange', () => { if (pc.connectionState === 'closed' || (pc.connectionState === 'failed' && !this.patient)) this.close(); });
  }
  on(k, f) { super.on(k, f); if (k === 'data' && this.#early) { const list = this.#early; this.#early = null; for (const d of list) queueMicrotask(() => this.emit('data', d)); } return this; }
  get open() { return this.ch.readyState === 'open'; }
  send(s) { this.ch.send(s); }
  #end() { if (this.#gone) return; this.#gone = true; this.emit('close'); }
  close() { try { this.ch.close(); this.peerConnection.close(); } catch { /* 已關閉 */ } this.#end(); }
}
const gathered = pc => new Promise(ok => { const t = setTimeout(ok, WAIT), done = () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); ok(); } }; pc.addEventListener('icegatheringstatechange', done); done(); });
async function fixed(pc, desc, c) { // 指定連線帳密。瀏覽器不准就丟錯，改用互掃
  await pc.setLocalDescription({ type: desc.type, sdp: withCreds(desc.sdp, c) });
  if (readCreds(pc.localDescription.sdp).u !== c.u) throw new Error('瀏覽器不接受指定的連線帳密');
}

/** 房主端。people()：要留位子的人（{ fp }，前面的優先）。 */
export class LanHost extends Hub {
  open = false; destroyed = false; disconnected = false; ip = null; ips = []; canPin = true; #seats = new Map(); #conns = new Set(); #busy = null; #again = false; #watch = new Set();
  constructor({ me, people }) { super(); this.me = me; this.people = people; setTimeout(() => this.sync()); }
  watch(f) { this.#watch.add(f); return () => this.#watch.delete(f); }
  #changed() { for (const f of this.#watch) f(); }

  async #seat(fp) {
    const pc = RTC(this.me.cert), s = { fp, pc, conn: new Conn(pc, line(pc)), at: [] }; s.conn.fp = fp;
    try {
      const offer = await pc.createOffer(); if (fp) await fixed(pc, offer, await creds(this.me.fp, fp, 'h')); else await pc.setLocalDescription(offer);
      await gathered(pc); s.at = candidates(pc.localDescription.sdp); s.mine = readCreds(pc.localDescription.sdp);
      if (fp) await pc.setRemoteDescription({ type: 'answer', sdp: makeSdp(await creds(this.me.fp, fp, 'g'), fp, 'active') });
    } catch (e) { s.conn.close(); throw e; }
    s.conn.onfirst = () => this.#taken(s); s.conn.on('close', () => { this.#conns.delete(s.conn); if (this.#seats.get(fp ?? '') === s) { this.#seats.delete(fp ?? ''); this.sync(); } });
    return s;
  }
  #taken(s) { // 有人坐進來：交給 net.js，再替同一個人補位子
    if (this.#seats.get(s.fp ?? '') === s) this.#seats.delete(s.fp ?? '');
    this.#conns.add(s.conn); note('離線連線', s.guest ? '新玩家連上' : '記得的人連上'); this.emit('connection', s.conn); this.sync(); // 接著 Conn 會發 open
  }
  /** 讓位子和名單一致。同時只跑一個，跑的途中又被叫就再跑一次。 */
  sync() { if (this.destroyed) return Promise.resolve(); if (this.#busy) { this.#again = true; return this.#busy; } return this.#busy = this.#run().finally(() => { this.#busy = null; if (this.#again) { this.#again = false; this.sync(); } }); }
  async #run() {
    try {
      if (!this.#seats.has('')) await this.#put('');
      const free = this.#seats.get(''); this.ips = free.at.map(a => a.ip).sort((a, b) => lanScore(b) - lanScore(a));
      if (!this.ips.length) { this.#drop(free); this.open = false; this.#changed(); this.emit('error', { type: 'lan', text: '找不到這台裝置在 Wi-Fi 裡的位址。請確認已連上熱點或 Wi-Fi，並允許使用相機，再按「重試」。如果熱點是剛剛才開的，請重新整理網頁。' }); return; }
      if (!this.ips.includes(this.ip)) this.ip = this.ips[0];
      if (!this.open) { this.open = true; this.emit('open'); } this.#changed();
      const want = this.canPin ? [...new Set([...[...this.#conns].map(c => c.fp), ...this.people().map(p => p.fp)])].filter(f => f && f !== this.me.fp).slice(0, SEATS) : [];
      for (const [fp, s] of this.#seats) if (fp && !want.includes(fp)) this.#drop(s);
      for (const fp of want) if (!this.#seats.has(fp) && !this.destroyed) { try { await this.#put(fp); } catch (e) { this.canPin = false; note('離線連線', `不能只掃一次：${e?.message}`); break; } this.#ticket(fp); }
      this.#changed();
    } catch (e) { if (!this.destroyed) { note('離線連線', `開位子失敗：${e?.message}`); this.emit('error', { type: 'lan', text: '這個瀏覽器沒辦法離線開房，請改用新版 Chrome。' }); } }
  }
  async #put(fp) { const s = await this.#seat(fp || null); if (this.destroyed) return s.conn.close(); this.#seats.set(fp, s); }
  #drop(s) { for (const [k, x] of this.#seats) if (x === s) this.#seats.delete(k); s.conn.close(); }
  #at(fp) { return this.#seats.get(fp)?.at.find(a => a.ip === this.ip) ?? null; }
  #ticket(fp) { const at = this.#at(fp); if (at) for (const c of this.#conns) if (c.fp === fp && c.open) c.send(JSON.stringify({ t: 'lan-ticket', ...at })); }

  /** 換了網路或剛睡醒：位址變了就全部重開。已連上的人不受影響。 */
  async refresh(force) {
    await this.#busy; if (this.destroyed) return; let now = [];
    try { const p = await this.#seat(null); now = p.at.map(a => a.ip); p.conn.close(); } catch { /* 下面的 sync 會回報 */ }
    if (force || !this.ips.length || now.join() !== this.#seats.get('')?.at.map(a => a.ip).join()) { for (const s of [...this.#seats.values()]) this.#drop(s); this.ip = null; }
    return this.sync();
  }
  nextIp() { this.ip = this.ips[(this.ips.indexOf(this.ip) + 1) % this.ips.length]; for (const fp of this.#seats.keys()) this.#ticket(fp); this.#changed(); }
  get qr() {
    const s = this.#seats.get(''), main = this.#at(''); if (!main) return null;
    const at = [main, ...s.at.filter(a => a !== main).sort((a, b) => lanScore(b.ip) - lanScore(a.ip))].slice(0, 4);
    return packHost({ fp: this.me.fp, at, open: s.mine, seats: [...this.#seats].filter(([fp]) => fp).map(([fp, x]) => ({ fp, ports: at.map(a => x.at.find(b => b.ip === a.ip)?.port ?? 0) })) });
  }
  codeFor(fp) { const at = this.#at(fp); return at && makeCode(at, this.me.fp, fp); }
  /** 互掃的第二步：掃到新玩家的 QR code。回 { conn, near } 或 { bad: 錯誤文字 }。near：雙方像不像在同一個 Wi-Fi，不知道對方位址時是 null。 */
  async accept(g) {
    const s = this.#seats.get(''); if (!s || !s.at.some(a => a.port === g.seat)) return { bad: '這張 QR code 過期了，請對方重新掃你的 QR code。' };
    s.guest = true; s.conn.fp = g.fp; this.#seats.delete('');
    try { await s.pc.setRemoteDescription({ type: 'answer', sdp: makeSdp(g, g.fp, 'active', g.at) }); } catch (e) { s.conn.close(); this.sync(); note('離線連線', e?.message); return { bad: '這張 QR code 讀不出來，請對方重新掃你的 QR code。' }; }
    const near = g.at.length ? g.at.some(a => s.at.some(b => alike(a.ip, b.ip) >= 3)) : null; note('離線連線', `掃到新玩家，${near === null ? '對方沒有給位址' : near ? '同一個網段' : '不同網段'}，房主有 ${s.at.length} 個位址`);
    this.sync(); return { conn: s.conn, near };
  }
  disconnect() { this.refresh(); } // net.js 在睡醒或換網路時會叫
  reconnect() {}
  destroy() { if (this.destroyed) return; this.destroyed = true; this.open = false; for (const s of [...this.#seats.values()]) this.#drop(s); for (const c of [...this.#conns]) c.close(); this.#watch.clear(); }
}

/** 房主記得我：拿著位址敲門就好。回 Conn，之後看 open／close。 */
export function knock(me, { fp, ip, port, at = [{ ip, port }] }) {
  const pc = RTC(me.cert), c = new Conn(pc, line(pc)); c.fp = fp;
  (async () => {
    await pc.setRemoteDescription({ type: 'offer', sdp: makeSdp(await creds(fp, me.fp, 'h'), fp, 'actpass', at) });
    await fixed(pc, await pc.createAnswer(), await creds(fp, me.fp, 'g'));
  })().catch(e => { note('離線連線', e?.message); c.close(); });
  return c;
}
/** 房主不記得我：先用房主 QR code 裡的帳密準備好，回 { conn, qr }，qr 給房主掃。 */
export async function introduce(me, host) {
  const pc = RTC(me.cert), conn = new Conn(pc, line(pc)); conn.fp = host.fp; conn.patient = true;
  try {
    await pc.setRemoteDescription({ type: 'offer', sdp: makeSdp(host.open, host.fp, 'actpass') });
    await pc.setLocalDescription(await pc.createAnswer()); await gathered(pc);
  } catch (e) { conn.close(); throw e; }
  const at = nearest(candidates(pc.localDescription.sdp), host.at), near = host.at.map(a => new RTCIceCandidate({ sdpMid: '0', candidate: candidate(a) }));
  // 房主可能過很久才掃：每 4 秒重新敲一次門；房主掃完也會依 at 主動來敲
  const again = async () => { if (pc.signalingState === 'closed' || conn.open) return clearInterval(t); for (const x of near) try { await pc.addIceCandidate(x); } catch { /* 下次再試 */ } }, t = setInterval(again, 4000); again();
  return { conn, qr: packGuest({ fp: me.fp, seat: host.at[0].port, at, ...readCreds(pc.localDescription.sdp) }) };
}

/** 玩家端。ready：進房前已經接好的連線；之後斷線就用 ticket() 的位址重敲。 */
export class LanGuest extends Hub {
  open = false; destroyed = false; #mine = new Set();
  constructor({ me, take, ticket, onTicket }) { super(); Object.assign(this, { me, take, ticket, onTicket }); setTimeout(() => { if (this.destroyed) return; this.open = true; this.emit('open'); }); }
  connect() {
    const ready = this.take(), t = !ready && this.ticket(); if (!ready && !t) return null;
    const c = ready ?? knock(this.me, t); this.#mine.add(c); c.onticket = m => { if (lanScore(m.ip) && m.port > 0 && m.port < 65536) this.onTicket({ fp: c.fp, ip: m.ip, port: m.port }); };
    if (ready) setTimeout(() => ready.open ? ready.emit('open') : ready.emit('close')); return c;
  }
  destroy() { this.destroyed = true; this.open = false; for (const c of this.#mine) c.close(); }
}
