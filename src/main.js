import { after, cancel, every, fault, hide, note, safe } from './health.js'; // 要第一個載入：畫面出現前就套用省電模式
import bigtwo from './engine/bigtwo.js';
import bluff from './engine/bluff.js';
import { Room, cleanName, VERSION } from './room.js';
import { Outbox, Receipts } from './outbox.js';
import { hostNet, clientNet, newCode, normCode, validCode } from './net.js';
import { toast, clearToast, closeDialog, dialog, mount, h } from './ui/dom.js';
import { renderHome } from './ui/home.js';
import { diagButton, renderLobby, clearLobby } from './ui/lobby.js';
import { renderVote, clearVote } from './ui/vote.js';
import { renderTable, unmountTable, showTaunt } from './ui/table.js';
import { destroyScene } from './ui/scene.js';
import { getProfile, setName } from './profile.js';
import { show, take, wire } from './career.js';
import { brain } from './ai/runner.js';
import { PhotoDesk, dripper } from './photos.js';
import { enterRoom, fromDesk, leaveRoom, photoMessage } from './ui/photo.js';
import { openPractice } from './ui/practice.js';
import { allowAddress, joinByCode, joinHost } from './ui/offline.js';
import { identity, isCard, known, remember } from './lan/known.js';
import { LanGuest, LanHost } from './lan/peer.js';
import { looksLan, roomOf, unpack } from './lan/code.js';
import { keepOffline } from './pwa.js';
import './net.css';

const box = area => ({
  get(k) { try { return JSON.parse(area().getItem(k)); } catch { return null; } },
  set(k, v) { try { area().setItem(k, JSON.stringify(v)); } catch { /* 無痕模式或空間不足 */ } },
  del(k) { try { area().removeItem(k); } catch { /* 同上 */ } },
  keys() { try { return Object.keys(area()); } catch { return []; } },
});
// 座位身分存兩份。分頁裡的 rj-tab 認得「這個分頁」；localStorage 的 rj-seat-房號 讓分頁被系統收掉、重開後也能接回，6 小時有效。
// 房主的牌局另存在 rj-room-房號。
const store = box(() => localStorage), tabStore = box(() => sessionStorage), KEEP_MS = 6 * 3600e3;
const newToken = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
const tabId = newToken().slice(0, 12); let token = newToken(), stamp = 0;
const nextN = () => (stamp = Math.max(stamp + 1, Date.now())); // 重新載入後也只會變大，房主靠它分辨先後
const seats = () => store.keys().filter(k => k.startsWith('rj-seat-')).map(k => ({ ...store.get(k), code: k.slice(8) }));
for (const x of seats()) if (!(Date.now() - x.at < KEEP_MS)) { store.del(`rj-seat-${x.code}`); store.del(`rj-room-${x.code}`); store.del(`rj-lan-${x.code}`); }
// 複製分頁會連身分一起複製。問一聲有沒有別的分頁正在用；真的有人回答才算複製，沒回答（舊頁面已經不在）就保留身分
let held = null, asking = null, answered = null, away = false; const line = typeof BroadcastChannel === 'function' ? new BroadcastChannel('rj-tab') : null;
if (line) line.onmessage = ({ data: m }) => {
  if (away || !m || m.id === tabId) return;
  if (m.q === 'who' && (held === m.token || (asking === m.token && tabId < m.id))) line.postMessage({ q: 'here', token: m.token, to: m.id });
  if (m.q === 'here' && m.to === tabId && m.token === asking) answered?.(true);
};
async function inOtherTab(t) {
  if (!line) return false; asking = t;
  const ask = () => line.postMessage({ q: 'who', token: t, id: tabId }), again = setTimeout(ask, 150);
  const yes = await new Promise(ok => { answered = ok; ask(); setTimeout(() => ok(false), 400); });
  clearTimeout(again); asking = answered = null; return yes;
}
let mine = null; // 目前坐的位子 { code, host }
function hold(code, host) { mine = { code, host }; held = token; tabStore.set('rj-tab', { code, token, host }); touch(); }
function touch() { if (mine) store.set(`rj-seat-${mine.code}`, { token, host: mine.host, at: Date.now(), tab: tabId }); }
function release() {
  if (!mine) return; const k = `rj-seat-${mine.code}`, x = store.get(k);
  if (x?.token === token && x.tab === tabId) { store.del(k); if (mine.host) store.del(`rj-room-${mine.code}`); }
  store.del(`rj-lan-${mine.code}`); tabStore.del('rj-tab'); mine = held = null; token = newToken();
}
// 同一個身分被別的分頁接走（這一頁先前被凍結）：安靜退開，不影響牌局
const taken = () => { const x = mine && store.get(`rj-seat-${mine.code}`); return !!x && x.token === token && x.tab !== tabId; };
const setUrl = code => { const u = new URL(location.href); code ? u.searchParams.set('room', code) : u.searchParams.delete('room'); history.replaceState(history.state, '', u); };
// 進房後多放一筆瀏覽紀錄，手機按返回或邊緣滑動時留在牌桌
function enter(code) { setUrl(code); if (history.state?.rj !== 1) { history.replaceState({ rj: 0 }, ''); history.pushState({ rj: 1 }, ''); } }

const app = {
  engines: [bigtwo, bluff], name: store.get('rj-name') || tabStore.get('rj-name') || '', wanted: normCode(new URLSearchParams(location.search).get('room')),
  lobby: null, view: null, status: { state: 'ok', text: '' }, session: null, selected: new Set(), claim: null, sort: 'rank', log: [], events: [], eventSeq: 0, nudgeAt: Infinity, windowEnd: 0, windowTotal: 1,
  // 給雲端存檔接的兩個口：ident() 回 { ticket, profile }，進房時帶上；onOver(report) 只在房主端、每局打完呼叫一次（格式見 room.js 的 report）
  ident: () => ({}), onOver: null,
  // 票券或名片更新後呼叫，會送給房主
  sendIdent() { this.session?.ident?.(safe(() => this.ident(), '玩家檔案') ?? {}); },
  send(m) { this.session?.send(m); },
  outbox: new Outbox({ send: m => app.session?.vote(m), onChange: () => app.render(), onFail: text => toast(text) }),
  castVote(id) { const v = this.lobby?.vote; if (v && !v.result) this.outbox.push(id, v.ballot); },
  // 自己的票：還在路上的先算數，畫面馬上有反應
  myVote() {
    const l = this.lobby, v = l?.vote, p = this.outbox.pending; if (!v) return null;
    return p && p.ballot === v.ballot && !v.result ? p.value : Object.keys(v.votes).find(k => v.votes[k].includes(l.me)) ?? null;
  },
  seatName(i) { const l = this.lobby; const pid = l.seats[i]; return pid === l.me ? '你' : l.members.find(m => m.pid === pid)?.name || `玩家 ${i + 1}`; },
  takeName(raw) { const n = cleanName(raw); if (!n) { toast('請先輸入你的名字'); document.getElementById('name')?.focus(); return false; } this.name = n; store.set('rj-name', n); setName(n); return true; },
  create(raw) { if (this.takeName(raw)) this.session = hostSession(newCode(), null); },
  // ---- 離線玩（沒有網際網路，見 src/lan/）。lan：{ host:true, desk:LanHost } 或 { host:false }；cards：同桌的人的離線身分 ----
  lan: null, cards: [],
  async createLan() { const me = await identity().catch(() => { throw new Error('這個瀏覽器不支援離線玩，請改用新版 Chrome。'); }); await allowAddress(); if (!this.session) this.session = hostSession(roomOf(me.fp), null, { me }); },
  async retryLan() { try { await allowAddress(); await this.lan?.desk?.refresh(true); } catch (e) { toast(e.message); } },
  // conn：已經接到房主的連線。同一位房主的房間若坐過，用原本的身分回原座位
  async joinLan(conn) {
    const me = await identity(), code = roomOf(conn.fp), seat = store.get(`rj-seat-${code}`); this.session?.park(); if (seat && !seat.host) token = seat.token;
    this.wanted = ''; this.parked = false; this.session = clientSession(code, { me, conn }); this.render();
  },
  join(raw, c) {
    if (looksLan(c)) return void (this.takeName(raw) && joinByCode(this, c));
    const code = normCode(c); if (!this.takeName(raw)) return;
    if (!validCode(code)) return toast('房號是 6 碼英文和數字，不含 0、1、I、L、O');
    this.wanted = code; this.session = clientSession(code); this.render();
  },
  // 單人練習：set 是設定；null 表示接著打上次沒打完的
  practice(set) {
    if (this.session?.practice) return this.session.send({ t: 'practice', set });
    const saved = set ? null : this.savedPractice(true); if (this.session || (!set && !saved)) return;
    this.session = practiceSession(saved); this.session.begin(set);
  },
  savedPractice(any) { const x = store.get('rj-practice'); return x?.v === VERSION && (x.phase === 'playing' || any && x.phase === 'over') && x.members?.length > 1 ? x : null; },
  leave() {
    if (this.lobby?.practice) {
      const end = f => () => { closeDialog(); f(); }, playing = this.lobby.phase === 'playing';
      return dialog('要離開練習嗎？', h('p', {}, playing ? '這局會留著，之後可以在「單人練習」接著打。' : '下次可以從首頁的「單人練習」再開始。'), h('div', { class: 'choices' },
        h('button', { tid: 'leave-yes', class: 'choice', onclick: end(() => { this.session?.leave(); this.reset(); }) }, h('b', {}, '回首頁')), h('button', { tid: 'practice-change', class: 'choice', onclick: end(() => openPractice(this)) }, h('b', {}, '換玩法或難度')), h('button', { tid: 'stay', class: 'choice primary', onclick: () => closeDialog() }, h('b', {}, playing ? '繼續玩' : '留在這裡'))));
    }
    const go = () => { note('離開', '自己離開'); this.session?.leave(); this.reset(); }; if (!this.lobby || this.parked) return this.parked ? this.reset() : go();
    const l = this.lobby, host = l.me === l.hostId, tell = t => () => { closeDialog(); this.send({ t }); }, opt = (tid, text, note, fn, cls = '') => h('button', { tid, class: `choice ${cls}`, onclick: fn }, h('b', {}, text), note && h('small', {}, note));
    if (l.phase === 'playing' && this.view) {
      const free = !this.view.quit && !this.view.order?.includes(this.view.me);
      return dialog('要離開嗎？', h('div', { class: 'choices' },
        free && opt('quit-game', '退出這局，留在房間', '這局由系統代打，下一局自動加入。', tell('quit-game')),
        host && opt('end-game', '結束這局，全桌回等候室', '這局不計分。', tell('end-game')),
        opt('leave-yes', '離開房間', host ? '你是房主，離開後這一桌會結束。' : '你的牌會由系統代打。', () => { closeDialog(); go(); }), opt('stay', '繼續玩', '', () => closeDialog(), 'primary')));
    }
    // 不用 confirm()：它會卡住整個頁面，房主開著它時全桌都收不到回應
    dialog('要離開這一桌嗎？', h('p', {}, this.lobby.me === this.lobby.hostId ? '你是房主，離開後這一桌會結束。' : l.phase === 'over' || l.phase === 'lobby' ? '離開後，可以用房號再進來。' : '離開後，這一輪就少你一票。'),
      host && l.phase === 'voting' && h('button', { tid: 'cancel-vote', style: 'width:100%', onclick: tell('cancel-vote') }, '取消投票，回等候室'),
      h('div', { class: 'row' }, h('button', { tid: 'leave-yes', onclick: () => { closeDialog(); go(); } }, '離開'), h('button', { tid: 'stay', class: 'primary', onclick: () => closeDialog() }, '留在牌桌')));
  },
  reset(msg) { // 只有三種情況會走到這裡：自己離開、房主移出、房主結束這一桌
    this.name = getProfile().name || this.name; // 在房間裡時別台裝置可能改了名字
    leaveRoom(); this.session = this.lobby = this.view = null; this.outbox.clear(); this.selected.clear(); this.log = []; this.events = []; this.status = { state: 'ok', text: '' }; this.wanted = ''; this.parked = this.shared = false; this.lan = null; this.cards = [];
    release(); setUrl(''); closeDialog(); this.render(); if (msg) toast(msg);
  },
  // 這個身分在別的分頁繼續了
  park() {
    if (!this.session || this.parked) return; note('讓位', '另一個分頁接手'); this.parked = true; held = null; const s = this.session; s.park();
    this.setStatus('fail', '這一桌已經在你的另一個分頁打開了。');
  },
  resumeHere() { tabStore.set('rj-force', 1); location.reload(); },
  setStatus(state, text, net) { if (state !== this.status.state) note('狀態', `${state} ${text}`); this.status = { state, text, net }; this.render(); },
  receive(m) {
    if (m.t === 'lobby') {
      for (const x of m.members) if (x.profile === undefined) x.profile = this.lobby?.members.find(y => y.pid === x.pid)?.profile ?? null;
      if (this.lobby && this.lobby.roundNo !== m.roundNo) { this.log = []; this.selected.clear(); closeDialog(); }
      if (this.lobby?.phase !== m.phase) { clearToast(); if (['voting', 'lobby'].includes(m.phase)) closeDialog(); }
      if (this.lobby?.phase !== m.phase) { note('階段', m.phase); this.before = this.lobby?.phase; after(show, 0); }
      if (m.members.length !== this.lobby?.members.length) hide([m.code, token, this.name, ...m.members.map(x => x.name)]);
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
    } else if (m.t === 'taunt') { // 不進出牌紀錄、不存任何地方
      if (!this.lobby) return; if (m.pid === this.lobby.me) { this.lobby.tauntUsed = true; this.render(); }
      showTaunt(m); return;
    }
    else if (m.t === 'ack') { this.outbox.ack(m.n); return; }
    else if (m.t === 'nack') { this.outbox.nack(m.n, m.text); return; }
    else if (m.t === 'result') { take(m); return; } // 這局的戰績，房主存好雲端後送來
    else if (m.t === 'error') { toast(String(m.text)); return; }
    else if (m.t === 'kicked') { note('回首頁', '房主移出或結束'); this.session?.leave(); this.reset(String(m.text)); return; }
    else return;
    this.render();
  },
  // 畫面出錯時記下來，整個場景重建一次；再錯就先保持原樣，下一則訊息會再畫
  render() {
    try { this.draw(); } catch (e) {
      fault('畫面', e); if (Date.now() - (this.fixedAt ?? 0) < 5000) return; this.fixedAt = Date.now();
      for (const f of [unmountTable, clearVote, clearLobby, destroyScene]) safe(f, '收拾畫面'); this.kind = null; safe(() => this.draw(), '重建畫面');
    }
  },
  draw() {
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
    joining.root = h('main', { class: 'waiting' }, joining.h1, joining.p, joining.here = h('button', { tid: 'resume-here', class: 'primary', onclick: () => a.resumeHere() }, '在這裡繼續'), h('button', { onclick: () => a.leave() }, '回首頁'), diagButton()); mount(joining.root);
  }
  joining.here.hidden = !a.parked; joining.h1.textContent = a.status.state === 'fail' ? '沒辦法連線' : '正在進房'; joining.p.textContent = a.status.text || '正在等房主回應。';
}

const ident = () => { const { ticket = null, profile = null } = safe(() => app.ident(), '玩家檔案') ?? {}; return { ticket, profile }; };
// 測試時可以讓電腦動快一點；只在本機網址有效
const PACE = ['localhost', '127.0.0.1'].includes(location.hostname) && Number(new URLSearchParams(location.search).get('botpace')) || 1;
/** 每 250 毫秒走一次時限與電腦；裝置睡著的時間要補回來 */
function clockwork(room, sync) {
  let seen = Date.now();
  const beat = () => { const now = Date.now(), gap = now - seen; seen = now; if (gap > 1500) room.pause(gap, now); const r = room.tick(now); if (r) sync(r.events); else if (gap > 1500) sync(); }, clock = every(beat, PACE < 1 ? 60 : 250); // 沒變化就不廣播
  document.addEventListener('visibilitychange', beat);
  return () => { cancel(clock); document.removeEventListener('visibilitychange', beat); };
}
// 單人練習：同一個 Room，沒有連線。牌局存在分頁裡，重新整理會接回；中途離開時另外留一份給「接著打」
function practiceSession(saved) {
  tabStore.set('rj-practice', 1); app.wanted = ''; setUrl(''); if (history.state?.rj !== 1) { history.replaceState({ rj: 0 }, ''); history.pushState({ rj: 1 }, ''); }
  const code = saved?.code ?? `P-${newToken().slice(0, 10)}`, room = new Room({ engines: app.engines, code, now: Date.now(), saved, practice: true, onOver: r => app.onOver?.(r), brain, pace: PACE });
  const me = room.join('practice-self-00', app.name || '我', Date.now(), { profile: ident().profile }).pid; let stop = null; enterRoom(app, me);
  const sync = events => {
    if (app.session !== self) return; const now = Date.now(), v = room.viewFor(me, now); store.set('rj-practice', room.serialize());
    app.receive(room.lobbyFor(me, now)); if (events?.length) app.receive({ t: 'events', events }); if (v) app.receive(v);
  };
  const send = m => {
    if (m.t === 'taunt') { const x = room.taunt(me, m); if (x.ok) store.set('rj-practice', room.serialize()); return app.receive(x.ok ? x.taunt : { t: 'error', text: x.error }); }
    const now = Date.now(), r = m.t === 'act' ? room.act(me, m.action, now) : m.t === 'rematch' ? room.rematch(me, now) : m.t === 'practice' ? room.startPractice(me, m.set, now) : m.t === 'ident' ? room.setIdentity(me, { profile: m.profile }) : m.t === 'nudge' ? room.nudge(me, now) : null;
    if (r) r.ok ? sync(r.events) : app.receive({ t: 'error', text: r.error });
  };
  const self = { practice: true, send, vote() {}, ident: x => send({ t: 'ident', ...x }), park() {},
    begin(set) { app.status = { state: 'ok', text: '' }; stop = clockwork(room, sync); set ? send({ t: 'practice', set }) : sync(); if (!app.lobby) { this.leave(); app.reset(); } },
    leave() { stop?.(); tabStore.del('rj-practice'); } };
  return self;
}
function hostSession(code, saved, lan) {
  tabStore.del('rj-practice');
  if (saved?.v !== VERSION) saved = null; // 改版前留下的牌局格式不同，重新開桌
  enter(code); hold(code, true); app.cards = []; app.lan = lan ? { host: true, desk: null } : null; lan ? store.set(`rj-lan-${code}`, { host: true }) : store.del(`rj-lan-${code}`);
  const room = new Room({ engines: app.engines, code, now: Date.now(), saved, onOver: r => app.onOver?.(r), brain, pace: PACE });
  const pids = new Map(), joins = new Map(), lost = new Map(), receipts = new Receipts(); // pids：連線 -> pid，身分只看這裡。joins：pid -> 最近一次 join
  const me = room.join(token, app.name, Date.now(), ident()).pid;
  // 上傳的頭像另外走，不進牌局的存檔與廣播
  const desk = new PhotoDesk({ has: p => !!room.member(p) && !room.member(p).gone, changed: () => { fromDesk(desk); for (const [c, p] of pids) photosTo(c, p); } }), photosTo = (c, p, fresh) => net.send(c, { t: 'photos', me: p, list: desk.list(), fresh }), drips = new Map(); // 每條連線各自慢慢送
  const slow = (c, list) => { for (const x of drips.keys()) if (!pids.has(x)) { drips.get(x).clear(); drips.delete(x); } if (!drips.has(c)) drips.set(c, dripper(m => pids.has(c) && net.send(c, m), after)); drips.get(c).add(list); };
  after(() => { enterRoom(app, me, desk); fromDesk(desk); }, 0);
  // 同桌的人互相記住離線身分，沒有網路時就能只掃一次。名字以座位上的為準，不信對方自己說的
  const cards = new Map(), addCard = (pid, c) => { cards.set(pid, { id: c.id, fp: c.fp }); const list = [...cards].filter(([p]) => room.member(p) && !room.member(p).gone).map(([p, x]) => ({ pid: p, ...x, name: room.member(p).name })); app.cards = list; remember(list, cards.get(me)?.id); for (const c2 of pids.keys()) net.send(c2, { t: 'cards', list }); app.lan?.desk?.sync(); };
  identity().then(x => app.session === self && addCard(me, x)).catch(() => {});
  const save = () => { if (!taken()) store.set(`rj-room-${code}`, room.serialize()); };
  function emit(pid, events, to) {
    const now = Date.now(), v = room.viewFor(pid, now);
    to(room.lobbyFor(pid, now)); if (events?.length) to({ t: 'events', events }); if (v) to(v);
  }
  // 名片很少變：這條線送過一樣的就不再附上，玩家端會沿用
  const told = new Map();
  function thin(c, m) {
    if (m.t !== 'lobby') return m; const k = JSON.stringify(m.members.map(x => [x.pid, x.profile]));
    if (told.get(c) === k) return { ...m, members: m.members.map(({ profile, ...x }) => x) };
    for (const x of told.keys()) if (!pids.has(x)) told.delete(x); told.set(c, k); return m;
  }
  function sync(events) { save(); for (const [c, pid] of pids) safe(() => emit(pid, events, m => net.send(c, thin(c, m))), '送出牌局'); emit(me, events, m => app.receive(m)); }
  function handle(pid, m, reply, key) {
    const now = Date.now(); let r;
    switch (m.t) {
      case 'vote': {
        let fresh = false;
        const out = receipts.handle(key, m.n, () => { const x = room.vote(pid, m.value, now, m.ballot); fresh = x.ok; return x; });
        if (fresh) sync(); reply(out); return;
      }
      case 'taunt': {
        const x = room.taunt(pid, m); if (!x.ok) return reply({ t: 'error', text: x.error });
        save(); for (const c of pids.keys()) net.send(c, x.taunt); app.receive(x.taunt); return;
      }
      case 'ident': r = room.setIdentity(pid, m); break;
      case 'avatar': r = room.setAvatar(pid, m.id); break;
      case 'act': r = room.act(pid, m.action, now, m.n);
        if (m.n !== undefined) { if (r.ok && !r.dup) sync(r.events); reply({ t: 'did', n: m.n, text: r.ok ? '' : r.error }); return; }
        break;
      case 'bot-add': r = room.addBot(pid, m.level); break;
      case 'bot-set': r = room.setBot(pid, m.pid, m.level); break;
      case 'start': r = room.start(pid, now); break;
      case 'nudge': r = room.nudge(pid, now); break;
      case 'rematch': r = room.rematch(pid, now); break;
      case 'lobby': r = room.toLobby(pid); break;
      case 'quit-game': r = room.quitGame(pid, now); break;
      case 'resume-game': r = room.resumeGame(pid, now); break;
      case 'end-game': r = room.endGame(pid); break;
      case 'cancel-vote': r = room.cancelVote(pid); break;
      case 'revote': r = room.revote(pid, now); break;
      case 'kick': r = room.kick(pid, m.pid);
        if (r.ok) for (const [c, p] of pids) if (p === m.pid) { net.send(c, { t: 'kicked', text: '房主把你移出房間了' }); pids.delete(c); after(() => net.drop(c), 500); }
        break;
      default: return;
    }
    r.ok ? sync(r.events) : reply({ t: 'error', text: r.error });
  }
  const seated = c => pids.has(c) && !!room.member(pids.get(c));
  function join(c, m) {
    if (seated(c)) return emit(pids.get(c), null, x => net.send(c, x));
    const no = (id, text) => net.send(c, { t: 'error', fatal: true, code: id, text });
    if (m.token === token) return no('token', '這個分頁是從房主複製來的');
    const r = room.join(m.token, m.name, Date.now(), { ticket: m.ticket, profile: m.profile }); if (!r.ok) return no(r.code, r.error);
    // 同一個人換了連線。訊息可能晚到，所以比編號：編號較小的是舊連線，直接關掉，不可動到現用的那條
    const n = Number.isSafeInteger(m.n) ? m.n : 0, cur = joins.get(r.pid), old = [...pids].filter(([, p]) => p === r.pid).map(x => x[0]);
    if (old.length && cur && n < cur.n && (m.sid === cur.sid || cur.n - n < KEEP_MS)) return net.drop(c); // 差太多是手機時鐘被調過，不算舊的
    for (const o of old) { pids.delete(o); if (cur?.sid !== m.sid) net.send(o, { t: 'replaced', sid: m.sid }); after(() => net.drop(o), 1500); }
    cancel(lost.get(r.pid)); lost.delete(r.pid); joins.set(r.pid, { n, sid: m.sid }); pids.set(c, r.pid); sync(); photosTo(c, r.pid, true);
  }
  const net = hostNet({
    code, restoring: !!saved, lan: lan && (() => app.lan.desk = new LanHost({ me: lan.me, people: known })), onStatus: (s, t, n) => app.setStatus(s, t, n), canMove: () => !lan && !app.shared && room.d.nextId === 2,
    onTaken() { note('換房號', '剛開房就撞號'); stop(); release(); app.session = hostSession(newCode(), null); },
    // 3 秒內接回來就當沒斷過，不讓座位閃「斷線」
    onLost(c) {
      receipts.forget(c); const pid = pids.get(c); if (pid === undefined) return; pids.delete(c); cancel(lost.get(pid));
      lost.set(pid, after(() => { lost.delete(pid); if ([...pids.values()].includes(pid)) return; room.disconnect(pid, Date.now()); sync(); }, 3000));
    },
    onMessage(c, m) {
      if (m.t === 'join') return join(c, m);
      if (m.t === 'leave' && !seated(c)) return net.drop(c);
      if (!seated(c)) return net.send(c, { t: 'rejoin' }); // 沒入座的連線說什麼都不默默吞掉
      const pid = pids.get(c); if (m.t === 'ping' || m.t === 'pong') return;
      if (m.t === 'leave') { pids.delete(c); room.leave(pid); net.drop(c); return sync(); }
      if (m.t === 'card') return void (isCard(m) && addCard(pid, m)); // 回來的人也要重收名單，所以一律重發
      if (desk.handle(pid, m, x => slow(c, x))) return;
      handle(pid, m, x => net.send(c, x), c);
    },
  });
  const rest = clockwork(room, sync), stop = () => { rest(); for (const t of lost.values()) cancel(t); lost.clear(); };
  after(() => app.session === self && sync(), 0);
  const own = m => handle(me, m, x => app.receive(x), 'me');
  const self = { send: own, vote: own, tell(pid, m) { for (const [c, p] of pids) if (p === pid) net.send(c, m); }, ident: x => own({ t: 'ident', ...x }), park() { stop(); net.close(); }, leave() { stop(); for (const c of pids.keys()) net.send(c, { t: 'kicked', text: '房主離開了，這一桌已經結束' }); net.close(); } };
  return self;
}
function clientSession(code, lan) {
  tabStore.del('rj-practice');
  enter(code); hold(code, false); enterRoom(app); app.cards = []; app.lan = lan ? { host: false } : null;
  const lanKey = `rj-lan-${code}`; let ready = lan?.conn ?? null; if (!lan) store.del(lanKey); else if (ready) store.set(lanKey, { host: false });
  let self = null, act = null, full = null, state = ['retry', '']; // act：還沒收到回覆的動作，換線後補送；房主用編號去重
  const join = () => { net.send({ t: 'join', name: app.name, token, n: nextN(), sid: tabId, ...ident() }); identity().then(x => net.send({ t: 'card', id: x.id, fp: x.fp })).catch(() => {}); app.outbox.flush(); if (act) Date.now() - act.at < 20000 ? net.send(act.m) : act = null; };
  const done = () => { cancel(full); act = null; };
  const guest = lan && (() => new LanGuest({ me: lan.me, take: () => { const c = ready; ready = null; return c; }, ticket: () => store.get(lanKey)?.ticket ?? null, onTicket: t => store.set(lanKey, { host: false, ticket: t }) }));
  const net = clientNet({ code, lan: guest, onStatus(...s) { state = s; if (self && app.session === self) app.setStatus(...s); else if (!self) app.status = { state: s[0], text: s[1], net: s[2] }; }, onOpen: () => join(),
    onMessage(m) {
      if (app.session !== self || app.parked) return;
      if (m.t === 'rejoin') return join();
      if (m.t === 'did') { if (act?.m.n === m.n) act = null; if (m.text) toast(String(m.text)); return; }
      if (m.t === 'replaced') { if (m.sid !== tabId) app.park(); return; }
      if (m.t === 'error' && m.fatal) return refused(m);
      if (photoMessage(m)) return;
      if (m.t === 'cards') { const list = Array.isArray(m.list) ? m.list.slice(0, 24).filter(isCard) : []; app.cards = list; identity().then(x => remember(list, x.id)).catch(() => {}); return; }
      if (m.t === 'lobby' && full) { cancel(full); full = null; app.status = { state: state[0], text: state[1], net: state[2] }; }
      app.receive(m);
    } });
  function refused(m) {
    note('進房被拒', m.code ?? '');
    if (m.code === 'token') { token = newToken(); hold(code, false); return join(); } // 身分重複或壞掉：換一個新的再進
    if (m.code === 'full') { cancel(full); full = after(join, 6000); return app.setStatus('retry', `${m.text}。有空位時會自動進去。`); }
    done(); net.close(); app.reset(String(m.text)); // 被房主移出，或名字不能用
  }
  self = {
    send(m) {
      if (app.status.state === 'retry' || app.status.state === 'fail') return toast('還在重新連線，請稍等');
      if (m.t !== 'act') return net.send(m);
      if (act && Date.now() - act.at < 5000 && JSON.stringify(act.m.action) === JSON.stringify(m.action)) return; // 連點
      act = { m: { ...m, n: nextN() }, at: Date.now() }; net.send(act.m);
    },
    ident(x) { if (net.up) net.send({ t: 'ident', ...x }); }, // 斷線時不用留，重連的 join 會帶最新的
    photo(m) { if (net.up) net.send(m); }, // 沒送到也沒關係，重連後房主會再給清單
    vote(m) { if (!net.up) return false; net.send(m); }, // 斷線時先留著，接回後自動補送
    park() { done(); net.close(); }, leave() { done(); net.send({ t: 'leave' }); net.close(); },
  };
  return self;
}

wire(app); keepOffline();
const link = unpack(location.hash); if (location.hash.startsWith('#L=')) history.replaceState(history.state, '', location.pathname + location.search); // 用手機相機掃離線房的 QR code 進來的
(async () => {
  if (tabStore.get('rj-practice') && !app.wanted && app.name && app.savedPractice(true)) { note('自動接回', '單人練習'); app.practice(null); return app.render(); }
  if (link?.host && !app.wanted) { app.render(); if (app.name) joinHost(app, link); else askName(app, link); return; }
  const force = tabStore.get('rj-force'), tab = tabStore.get('rj-tab'); tabStore.del('rj-force');
  let code = app.wanted || tab?.code || seats().sort((a, b) => b.at - a.at)[0]?.code || '', seat = tab?.code === code ? tab : code && store.get(`rj-seat-${code}`);
  if (seat && !force && await inOtherTab(seat.token)) { note('身分', '另一個分頁正在使用，這一頁當成新玩家'); seat = null; tabStore.del('rj-tab'); }
  if (seat && validCode(code) && app.name) { token = seat.token; note('自動接回', seat.host ? '房主' : '玩家'); app.wanted = code;
    const off = store.get(`rj-lan-${code}`), lan = off && { me: await identity().catch(() => null) }; if (lan && !lan.me) { app.wanted = ''; return app.render(); }
    if (lan && seat.host) await allowAddress().catch(e => toast(e.message));
    app.session = seat.host ? hostSession(code, store.get(`rj-room-${code}`), lan) : clientSession(code, lan); }
  app.render();
})();
addEventListener('popstate', () => { if (!app.session) { app.wanted = ''; return setUrl(''); } history.pushState({ rj: 1 }, ''); setUrl(mine?.code); note('按了返回', '留在牌桌'); app.leave(); });
addEventListener('pagehide', () => { away = true; }); addEventListener('pageshow', e => { away = false; if (e.persisted && app.session) location.reload(); }); // 從保留狀態回來時連線都斷了，重新載入最可靠
addEventListener('storage', () => { if (taken()) app.park(); });
every(() => { if (!app.session || app.parked) return; if (taken()) app.park(); else if (Date.now() - (app.touched ?? 0) > 60000) { app.touched = Date.now(); touch(); } }, 1000);
addEventListener('rj-crashed', () => toast('偵測到剛才閃退，已改用省電模式'));
setInterval(() => safe(() => app.paintTimer(), '倒數'), 200);
// 有人發呆滿 30 秒，房主畫面才出現代打按鈕
setInterval(() => { const n = document.querySelector('.nudge'); if (n) n.hidden = performance.now() < app.nudgeAt; }, 500);
let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (app.view) app.render(); }, 150); });
