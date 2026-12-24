import bigtwo from './engine/bigtwo.js';
import bluff from './engine/bluff.js';
import { Room, cleanName, VERSION } from './room.js';
import { Outbox, Receipts } from './outbox.js';
import { hostNet, clientNet, newCode, normCode, validCode } from './net.js';
import { toast, clearToast, closeDialog, mount, h } from './ui/dom.js';
import { renderHome } from './ui/home.js';
import { renderLobby, clearLobby } from './ui/lobby.js';
import { renderVote, clearVote } from './ui/vote.js';
import { renderTable, unmountTable } from './ui/table.js';
import './net.css';

const store = {
  get(k) { try { return JSON.parse(sessionStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch { /* 無痕模式可能不給存 */ } },
  del(k) { try { sessionStorage.removeItem(k); } catch { /* 同上 */ } },
};
const newToken = () => { const t = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join(''); store.set('rj-token', t); return t; };
let token = store.get('rj-token') || newToken();
// 複製分頁會連身分一起複製。用瀏覽器鎖確認這個身分沒有別的分頁在用；有的話就當成新玩家
async function claimTab() {
  if (!navigator.locks) return;
  const take = () => new Promise(ok => navigator.locks.request(`rj-tab-${token}`, { ifAvailable: true }, lock => { ok(!!lock); return lock ? new Promise(() => {}) : null; }).catch(() => ok(true)));
  for (let i = 0; i < 6; i++) { if (await take()) return; await new Promise(r => setTimeout(r, 100)); } // 重新整理時，舊頁面可能晚一點才放開
  token = newToken(); store.del('rj-host'); store.del('rj-joined'); await take();
}
const setUrl = code => { const u = new URL(location.href); code ? u.searchParams.set('room', code) : u.searchParams.delete('room'); history.replaceState(null, '', u); };

const app = {
  engines: [bigtwo, bluff], name: store.get('rj-name') || '', wanted: normCode(new URLSearchParams(location.search).get('room')),
  lobby: null, view: null, status: { state: 'ok', text: '' }, session: null, selected: new Set(), claim: null, sort: 'rank', log: [], events: [], eventSeq: 0, nudgeAt: Infinity, windowEnd: 0, windowTotal: 1,
  send(m) { this.session?.send(m); },
  outbox: new Outbox({ send: m => app.session?.vote(m), onChange: () => app.render(), onFail: text => toast(text) }),
  castVote(id) { const v = this.lobby?.vote; if (v && !v.result) this.outbox.push(id, v.ballot); },
  // 自己的票：還在路上的先算數，畫面馬上有反應
  myVote() {
    const l = this.lobby, v = l?.vote, p = this.outbox.pending; if (!v) return null;
    return p && p.ballot === v.ballot && !v.result ? p.value : Object.keys(v.votes).find(k => v.votes[k].includes(l.me)) ?? null;
  },
  seatName(i) { const l = this.lobby; const pid = l.seats[i]; return pid === l.me ? '你' : l.members.find(m => m.pid === pid)?.name || `玩家 ${i + 1}`; },
  takeName(raw) { const n = cleanName(raw); if (!n) { toast('請先輸入你的名字'); document.getElementById('name')?.focus(); return false; } this.name = n; store.set('rj-name', n); return true; },
  create(raw) { if (this.takeName(raw)) this.session = hostSession(newCode(), null); },
  join(raw, c) {
    const code = normCode(c); if (!this.takeName(raw)) return;
    if (!validCode(code)) return toast('房號是 6 碼英文和數字，不含 0、1、I、L、O');
    setUrl(code); this.wanted = code; this.session = clientSession(code);
  },
  leave() {
    const host = this.lobby?.me === this.lobby?.hostId;
    if (this.lobby && !confirm(host ? '你是房主，離開後這一桌會結束。確定要離開嗎？' : '確定要離開這一桌嗎？')) return;
    this.session?.leave(); this.reset();
  },
  reset(msg) {
    this.session = this.lobby = this.view = null; this.outbox.clear(); this.selected.clear(); this.log = []; this.events = []; this.status = { state: 'ok', text: '' }; this.wanted = '';
    store.del('rj-joined'); store.del('rj-host'); setUrl(''); closeDialog(); this.render(); if (msg) toast(msg);
  },
  setStatus(state, text, net) { this.status = { state, text, net }; this.render(); },
  receive(m) {
    if (m.t === 'lobby') {
      if (this.lobby && this.lobby.roundNo !== m.roundNo) { this.log = []; this.selected.clear(); closeDialog(); }
      if (this.lobby?.phase !== m.phase) { clearToast(); if (m.phase === 'voting') closeDialog(); }
      this.lobby = m; this.nudgeAt = m.nudgeIn == null ? Infinity : performance.now() + m.nudgeIn;
      if (this.outbox.pending && this.outbox.pending.ballot !== m.vote?.ballot) this.outbox.clear();
      if (['playing', 'over'].includes(m.phase) && m.seats.includes(m.me)) return; // 後面一定跟著 view，等它一起畫
      this.view = null;
    } else if (m.t === 'view') {
      const o = this.view, n = m.view;
      if (o && (o.turn !== n.turn || o.phase !== n.phase || !o.window !== !n.window)) clearToast();
      this.view = n;
      if (m.view.window) { this.windowEnd = performance.now() + m.view.window.remaining; this.windowTotal = Math.max(1000, (Number(this.lobby?.rules?.window) || m.view.window.remaining / 1000) * 1000); }
    } else if (m.t === 'events') { // 比 view 早到，牌桌畫的時候就看得到這批事件
      this.events = m.events; this.eventSeq++;
      for (const e of m.events) if (e.text) this.log.push(e.text.replace(/\{p(\d+)\}/g, (_, i) => this.seatName(+i)));
      this.log = this.log.slice(-20); return;
    } else if (m.t === 'ack') { this.outbox.ack(m.n); return; }
    else if (m.t === 'nack') { this.outbox.nack(m.n, m.text); return; }
    else if (m.t === 'error') { toast(String(m.text)); if (m.fatal) { this.session?.leave(); this.reset(String(m.text)); } return; }
    else if (m.t === 'kicked') { this.session?.leave(); this.reset(String(m.text)); return; }
    else return;
    this.render();
  },
  render() {
    const l = this.lobby, on = this.session && l, kind = !on ? 'none' : this.view && ['playing', 'over'].includes(l.phase) ? 'table' : l.phase === 'voting' ? 'vote' : 'lobby';
    // 場景一直在，換階段時各自收掉自己放的東西
    if (kind !== this.kind) { if (this.kind === 'table') unmountTable(); if (this.kind === 'vote') clearVote(); if (this.kind === 'lobby') clearLobby(); this.kind = kind; }
    if (!this.session) return renderHome(this);
    if (!l) return renderJoining(this);
    ({ table: renderTable, vote: renderVote, lobby: renderLobby })[kind](this);
  },
  paintTimer() {
    const t = document.querySelector('.timer'); if (!t) return;
    const left = Math.max(0, this.windowEnd - performance.now());
    t.firstChild.style.transform = `scaleX(${Math.min(1, left / this.windowTotal)})`; t.lastChild.textContent = `${Math.ceil(left / 1000)} 秒`;
  },
};

let joining = null;
function renderJoining(a) {
  if (!joining?.root.isConnected) {
    joining = { h1: h('h1'), p: h('p', { role: 'alert' }) };
    joining.root = h('main', { class: 'waiting' }, joining.h1, joining.p, h('button', { onclick: () => a.leave() }, '回首頁')); mount(joining.root);
  }
  joining.h1.textContent = a.status.state === 'fail' ? '沒辦法連線' : '正在進房'; joining.p.textContent = a.status.text || '正在等房主回應。';
}

function hostSession(code, saved) {
  if (saved?.v !== VERSION) saved = null; // 改版前留下的牌局格式不同，重新開桌
  const room = new Room({ engines: app.engines, code, now: Date.now(), saved });
  const pids = new Map(), receipts = new Receipts(); // pids：連線 -> pid，身分只看這裡
  const me = room.join(token, app.name, Date.now()).pid;
  const save = () => store.set('rj-host', { code, data: room.serialize() });
  function emit(pid, events, to) {
    const now = Date.now(), v = room.viewFor(pid, now);
    to(room.lobbyFor(pid, now)); if (events?.length) to({ t: 'events', events }); if (v) to(v);
  }
  function sync(events) { save(); for (const [c, pid] of pids) emit(pid, events, m => net.send(c, m)); emit(me, events, m => app.receive(m)); }
  function handle(pid, m, reply, key) {
    const now = Date.now(); let r;
    switch (m.t) {
      case 'vote': {
        let fresh = false;
        const out = receipts.handle(key, m.n, () => { const x = room.vote(pid, m.value, now, m.ballot); fresh = x.ok; return x; });
        if (fresh) sync(); reply(out); return;
      }
      case 'avatar': r = room.setAvatar(pid, m.id); break;
      case 'act': r = room.act(pid, m.action, now); break;
      case 'start': r = room.start(pid, now); break;
      case 'nudge': r = room.nudge(pid, now); break;
      case 'rematch': r = room.rematch(pid, now); break;
      case 'revote': r = room.revote(pid, now); break;
      case 'kick': r = room.kick(pid, m.pid);
        if (r.ok) for (const [c, p] of pids) if (p === m.pid) { net.send(c, { t: 'kicked', text: '房主把你移出房間了' }); pids.delete(c); setTimeout(() => net.drop(c), 500); }
        break;
      default: return;
    }
    r.ok ? sync(r.events) : reply({ t: 'error', text: r.error });
  }
  const seated = c => pids.has(c) && !!room.member(pids.get(c));
  const net = hostNet({
    code, restoring: !!saved, onStatus: (s, t, n) => app.setStatus(s, t, n),
    onTaken() { clearInterval(clock); document.removeEventListener('visibilitychange', beat); app.session = hostSession(newCode(), null); },
    onLost(c) { receipts.forget(c); const pid = pids.get(c); if (pid === undefined) return; pids.delete(c); room.disconnect(pid, Date.now()); sync(); },
    onMessage(c, m) {
      if (m.t === 'join') {
        if (seated(c)) return;
        if (m.token === token) return net.send(c, { t: 'error', fatal: true, text: '這個分頁是從房主複製來的，請用新的分頁開啟連結' });
        const r = room.join(m.token, m.name, Date.now());
        if (!r.ok) return net.send(c, { t: 'error', fatal: true, text: r.error });
        for (const [o, p] of pids) if (p === r.pid && o !== c) { pids.delete(o); net.send(o, { t: 'kicked', text: '你已經在別的分頁進了這一桌' }); setTimeout(() => net.drop(o), 500); }
        pids.set(c, r.pid); return sync();
      }
      if (m.t === 'leave' && !seated(c)) return net.drop(c);
      if (!seated(c)) return net.send(c, { t: 'rejoin' }); // 沒入座的連線說什麼都不默默吞掉
      const pid = pids.get(c); if (m.t === 'ping') return;
      if (m.t === 'leave') { pids.delete(c); room.leave(pid); net.drop(c); return sync(); }
      handle(pid, m, x => net.send(c, x), c);
    },
  });
  let seen = Date.now();
  const beat = () => { const gap = Date.now() - seen; seen = Date.now(); if (gap > 1500) { room.pause(gap); sync(); return; } const r = room.tick(Date.now()); if (r) sync(r.events); }, clock = setInterval(beat, 250); // 沒變化就不廣播
  document.addEventListener('visibilitychange', beat);
  setUrl(code); setTimeout(() => sync());
  const own = m => handle(me, m, x => app.receive(x), 'me');
  return { send: own, vote: own, leave() { document.removeEventListener('visibilitychange', beat); for (const c of pids.keys()) net.send(c, { t: 'kicked', text: '房主離開了，這一桌已經結束' }); clearInterval(clock); net.close(); } };
}
function clientSession(code) {
  store.set('rj-joined', code);
  const join = () => net.send({ t: 'join', name: app.name, token });
  const net = clientNet({ code, onStatus: (s, t, n) => app.setStatus(s, t, n), onOpen() { join(); app.outbox.flush(); },
    onMessage(m) { if (!app.session) return; if (m.t === 'rejoin') { join(); app.outbox.flush(); } else app.receive(m); } });
  return {
    send(m) { if (app.status.state !== 'ok') toast('還在重新連線，請稍等'); else net.send(m); },
    vote(m) { if (app.status.state !== 'ok') return false; net.send(m); }, // 斷線時先留著，接回後自動補送
    leave() { net.send({ t: 'leave' }); net.close(); },
  };
}

claimTab().then(() => {
  const kept = store.get('rj-host');
  if (kept?.data && kept.code === app.wanted) app.session = hostSession(kept.code, kept.data);
  else if (app.wanted && app.name && store.get('rj-joined') === app.wanted) app.session = clientSession(app.wanted);
  app.render();
});
setInterval(() => app.paintTimer(), 200);
// 有人發呆滿 30 秒，房主畫面才出現代打按鈕
setInterval(() => { const n = document.querySelector('.nudge'); if (n) n.hidden = performance.now() < app.nudgeAt; }, 500);
let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (app.view) app.render(); }, 150); });
