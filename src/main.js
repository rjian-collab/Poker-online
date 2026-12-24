import bigtwo from './engine/bigtwo.js';
import bluff from './engine/bluff.js';
import { Room, cleanName } from './room.js';
import { hostNet, clientNet, newCode, normCode, validCode } from './net.js';
import { toast, clearToast, closeDialog, mount, h } from './ui/dom.js';
import { renderHome } from './ui/home.js';
import { renderLobby } from './ui/lobby.js';
import { renderTable } from './ui/table.js';
import './net.css';

const store = {
  get(k) { try { return JSON.parse(sessionStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch { /* 無痕模式可能不給存 */ } },
  del(k) { try { sessionStorage.removeItem(k); } catch { /* 同上 */ } },
};
let token = store.get('rj-token');
if (!token) { token = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join(''); store.set('rj-token', token); }
const setUrl = code => { const u = new URL(location.href); code ? u.searchParams.set('room', code) : u.searchParams.delete('room'); history.replaceState(null, '', u); };

const app = {
  engines: [bigtwo, bluff], name: store.get('rj-name') || '', wanted: normCode(new URLSearchParams(location.search).get('room')),
  lobby: null, view: null, status: { state: 'ok', text: '' }, session: null, selected: new Set(), claim: null, sort: 'rank', log: [], forceAt: 0, nudgeAt: Infinity, windowEnd: 0, windowTotal: 1,
  send(m) { this.session?.send(m); },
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
    this.session = this.lobby = this.view = null; this.selected.clear(); this.log = []; this.status = { state: 'ok', text: '' }; this.wanted = '';
    store.del('rj-joined'); store.del('rj-host'); setUrl(''); closeDialog(); this.render(); if (msg) toast(msg);
  },
  setStatus(state, text, net) { this.status = { state, text, net }; this.render(); },
  receive(m) {
    if (m.t === 'lobby') {
      if (this.lobby && m.phase === 'playing' && this.lobby.phase !== 'playing') { this.log = []; this.selected.clear(); closeDialog(); }
      if (this.lobby?.phase !== m.phase) clearToast();
      this.lobby = m; this.forceAt = performance.now() + m.forceIn; this.nudgeAt = m.nudgeIn == null ? Infinity : performance.now() + m.nudgeIn;
      if (m.phase === 'lobby' || !m.seats.includes(m.me)) this.view = null;
      if (m.seats.includes(m.me) && m.phase !== 'lobby' && !this.view) return; // 等 view 一起畫
    } else if (m.t === 'view') {
      const o = this.view, n = m.view;
      if (o && (o.turn !== n.turn || o.phase !== n.phase || !o.window !== !n.window)) clearToast();
      this.view = n;
      if (m.view.window) { this.windowEnd = performance.now() + m.view.window.remaining; this.windowTotal = Math.max(1000, (Number(this.lobby?.rules?.window) || m.view.window.remaining / 1000) * 1000); }
    } else if (m.t === 'events') { for (const e of m.events) if (e.text) this.log.push(e.text.replace(/\{p(\d+)\}/g, (_, i) => this.seatName(+i))); this.log = this.log.slice(-20); }
    else if (m.t === 'error') { toast(String(m.text)); if (m.fatal) { this.session?.leave(); this.reset(String(m.text)); } return; }
    else if (m.t === 'kicked') { this.session?.leave(); this.reset(String(m.text)); return; }
    else return;
    this.render();
  },
  render() {
    if (!this.session) return renderHome(this);
    if (!this.lobby) return mount(h('main', { class: 'waiting' }, h('h1', {}, this.status.state === 'fail' ? '沒辦法連線' : '正在進房'), h('p', { role: 'alert' }, this.status.text || '正在等房主回應。'), h('button', { onclick: () => this.leave() }, '回首頁')));
    if (this.view && this.lobby.phase !== 'lobby') renderTable(this); else renderLobby(this);
  },
  paintTimer() {
    const t = document.querySelector('.timer'); if (!t) return;
    const left = Math.max(0, this.windowEnd - performance.now());
    t.firstChild.style.transform = `scaleX(${Math.min(1, left / this.windowTotal)})`; t.lastChild.textContent = `${Math.ceil(left / 1000)} 秒`;
  },
};

function hostSession(code, saved) {
  const room = new Room({ engines: app.engines, code, now: Date.now(), saved });
  const pids = new Map(); // 連線 -> pid，身分只看這裡
  const me = room.join(token, app.name, Date.now()).pid;
  const save = () => store.set('rj-host', { code, data: room.serialize() });
  function emit(pid, events, to) {
    const now = Date.now(), v = room.viewFor(pid, now);
    to(room.lobbyFor(pid, now)); if (v) to(v); if (events?.length) to({ t: 'events', events });
  }
  function sync(events) { save(); for (const [c, pid] of pids) emit(pid, events, m => net.send(c, m)); emit(me, events, m => app.receive(m)); }
  function handle(pid, m, reply) {
    const now = Date.now(); let r;
    switch (m.t) {
      case 'vote': r = room.vote(pid, m.key, m.value); break;
      case 'ready': r = room.ready(pid, m.ready); break;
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
  const net = hostNet({
    code, restoring: !!saved, onStatus: (s, t, n) => app.setStatus(s, t, n),
    onTaken() { clearInterval(clock); app.session = hostSession(newCode(), null); },
    onLost(c) { const pid = pids.get(c); if (pid === undefined) return; pids.delete(c); room.disconnect(pid, Date.now()); sync(); },
    onMessage(c, m) {
      if (m.t === 'join') {
        if (pids.has(c)) return;
        if (m.token === token) return net.send(c, { t: 'error', fatal: true, text: '這個分頁是從房主複製來的，請用新的分頁開啟連結' });
        const r = room.join(m.token, m.name, Date.now());
        if (!r.ok) return net.send(c, { t: 'error', fatal: true, text: r.error });
        for (const [o, p] of pids) if (p === r.pid) { pids.delete(o); net.drop(o); }
        pids.set(c, r.pid); return sync();
      }
      const pid = pids.get(c); if (pid === undefined) return;
      if (m.t === 'leave') { pids.delete(c); room.leave(pid); net.drop(c); return sync(); }
      handle(pid, m, x => net.send(c, x));
    },
  });
  const clock = setInterval(() => { const r = room.tick(Date.now()); if (r) sync(r.events); }, 250);
  setUrl(code); setTimeout(() => sync());
  return { send: m => handle(me, m, x => app.receive(x)), leave() { for (const c of pids.keys()) net.send(c, { t: 'kicked', text: '房主離開了，這一桌已經結束' }); clearInterval(clock); net.close(); } };
}
function clientSession(code) {
  store.set('rj-joined', code);
  const net = clientNet({ code, onStatus: (s, t, n) => app.setStatus(s, t, n), onOpen: () => net.send({ t: 'join', name: app.name, token }), onMessage: m => { if (app.session) app.receive(m); } });
  return { send(m) { if (app.status.state !== 'ok') toast('還在重新連線，請稍等'); else net.send(m); }, leave() { net.send({ t: 'leave' }); net.close(); } };
}

const kept = store.get('rj-host');
queueMicrotask(() => {
  if (kept?.data && kept.code === app.wanted) app.session = hostSession(kept.code, kept.data);
  else if (app.wanted && app.name && store.get('rj-joined') === app.wanted) app.session = clientSession(app.wanted);
  app.render();
});
setInterval(() => app.paintTimer(), 200);
// 有人發呆滿 30 秒，房主畫面才出現代打按鈕
setInterval(() => { const n = document.querySelector('.nudge'); if (n) n.hidden = performance.now() < app.nudgeAt; }, 500);
// 房主等 60 秒強制開始：每秒更新倒數，時間到就解鎖按鈕
setInterval(() => {
  const l = app.lobby;
  if (!app.session || l?.phase !== 'lobby' || l.me !== l.hostId || !/投票完成/.test(l.startError || '')) return;
  if (performance.now() > app.forceAt) { l.startError = null; app.render(); return; }
  const p = document.querySelector('.dock p'); if (p) p.textContent = `${l.startError}，${Math.ceil((app.forceAt - performance.now()) / 1000)} 秒後可直接開始`;
}, 1000);
let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (app.view) app.render(); }, 150); });
