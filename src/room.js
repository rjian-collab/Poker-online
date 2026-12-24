// 房主權威邏輯：不碰 DOM 與網路，時間一律由外部傳入。
// 流程：lobby → voting（選遊戲 → 選玩法 → 3 人以上再選有人出完後要不要繼續）→ playing → over → 再來一局或重新投票
import { randInt } from './engine/cards.js';
import { FINISH } from './engine/finish.js';
export const GRACE_MS = 20000, NUDGE_MS = 30000, LOBBY_DROP_MS = 45000, MAX_MEMBERS = 12, VERSION = 3;
export const PROXY_MS = 700; // 代打的節奏，讓大家看得清楚
export const ROUND_MS = 10000, EARLY_MS = 1000, REVEAL_MS = 2500, SEAT_MS = 5000, BACK_MS = 2000, EASE_MS = 3000;
export const AVATARS = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8'];
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const fail = (error, code) => ({ ok: false, error, code });

export function cleanName(s) {
  return typeof s === 'string' ? [...s.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim()].slice(0, 10).join('') : '';
}
export const validToken = t => typeof t === 'string' && /^[a-z0-9-]{16,64}$/i.test(t);

export function cleanAction(a) {
  if (!a || typeof a !== 'object') return null;
  if (['pass', 'challenge', 'trust'].includes(a.type)) return { type: a.type };
  if (a.type !== 'play' || !Array.isArray(a.cards) || !a.cards.length || a.cards.length > 60) return null;
  if (!a.cards.every(c => typeof c === 'string' && /^([A23456789TJQK][CDHS]|X[12])(#\d)?$/.test(c))) return null;
  if (new Set(a.cards).size !== a.cards.length) return null;
  const out = { type: 'play', cards: [...a.cards] };
  if (a.claim !== undefined) {
    if (typeof a.claim !== 'string' || !/^[A23456789TJQK]$/.test(a.claim)) return null;
    out.claim = a.claim;
  }
  return out;
}

export class Room {
  constructor({ engines, code, now = 0, saved, rng }) {
    this.engines = engines; this.rng = rng;
    this.byId = Object.fromEntries(engines.map(e => [e.id, e]));
    this.d = saved || { v: VERSION, code, phase: 'lobby', members: [], seats: [], nextId: 1, hostId: null, ballot: null, ballots: 0, notice: '', roundNo: 0, game: null, mode: null, rules: null, state: null, turnAt: now, banned: [] };
    if (saved) for (const m of this.d.members) if (m.pid !== this.d.hostId && m.connected) { m.connected = false; m.lostAt = now; }
  }
  serialize() { return JSON.parse(JSON.stringify(this.d)); }
  member(pid) { return this.d.members.find(m => m.pid === pid); }
  seatOf(pid) { return ['playing', 'over'].includes(this.d.phase) ? this.d.seats.indexOf(pid) : -1; }

  join(token, rawName, now) {
    const d = this.d;
    if (!validToken(token)) return fail('連線資料不正確，請重新整理再試', 'token');
    if (d.banned.includes(token)) return fail('你已被房主移出這個房間', 'banned');
    let m = d.members.find(x => x.token === token);
    if (m) { m.connected = true; m.lostAt = null; m.eased = false; this.welcome(m.pid, now); return { ok: true, pid: m.pid, back: true }; }
    const base = cleanName(rawName);
    if (!base) return fail('請先輸入名字', 'name');
    if (d.members.length >= MAX_MEMBERS) return fail(`房間滿了，最多 ${MAX_MEMBERS} 人`, 'full');
    let name = base, n = 2;
    while (d.members.some(x => x.name === name)) name = `${base}${n++}`;
    m = { pid: d.nextId, token, name, avatar: AVATARS[(d.nextId++ - 1) % AVATARS.length], connected: true, lostAt: null, played: 0 };
    d.members.push(m);
    if (d.hostId === null) d.hostId = m.pid;
    this.welcome(m.pid, now);
    return { ok: true, pid: m.pid };
  }
  disconnect(pid, now) { const m = this.member(pid); if (m?.connected) { m.connected = false; m.lostAt = now; } }
  leave(pid) {
    const m = this.member(pid); if (!m) return;
    if (this.d.phase === 'playing' && this.d.seats.includes(pid)) { m.connected = false; m.lostAt = -GRACE_MS; m.gone = true; m.token = 'left-' + pid; }
    else this.d.members = this.d.members.filter(x => x !== m);
    if (this.deserted()) this.abort('大家都退出了，這局作廢');
  }
  kick(by, pid) {
    const m = this.member(pid);
    if (by !== this.d.hostId || !m || pid === by) return fail('只有房主可以移出玩家');
    this.d.banned.push(m.token); this.leave(pid); return { ok: true };
  }

  setAvatar(pid, id) {
    const m = this.member(pid);
    if (!m || !AVATARS.includes(id)) return fail('沒有這個角色');
    m.avatar = id; return { ok: true };
  }

  // ---- 投票 ----
  // 在場的人：連著的，加上剛斷線幾秒的（多半正在重連）
  here(now) { return this.d.members.filter(m => !m.gone && (m.connected || now - m.lostAt < SEAT_MS)); }
  // 人數合不合這個遊戲。人太多時，仍可玩容納最多人的那個，多的人等下一局
  fits(e, n) { return n >= e.minPlayers && (n <= e.maxPlayers || e.maxPlayers === Math.max(...this.engines.map(x => x.maxPlayers))); }
  startError() {
    const n = this.d.members.filter(m => m.connected).length, min = Math.min(...this.engines.map(e => e.minPlayers));
    return n < min ? `至少要 ${min} 人才能開始，現在 ${n} 人` : null;
  }
  start(pid, now) {
    const d = this.d;
    if (pid !== d.hostId) return fail('只有房主可以開始');
    if (d.phase === 'voting') return fail('已經在投票了');
    if (d.phase === 'playing') return fail('牌局已經開始了');
    const err = this.startError(); if (err) return fail(err);
    d.phase = 'voting'; d.notice = ''; for (const m of d.members) m.quit = false;
    const n = this.here(now).length, ok = this.engines.filter(e => this.fits(e, n));
    if (ok.length === 1) this.openModes(ok[0], now, this.engines.length > 1 ? `現在 ${n} 人，只能玩${ok[0].name}` : '');
    else this.open({ round: 1, kind: 'game', gameId: null, options: this.engines.map(e => e.id), note: '' }, now);
    return { ok: true };
  }
  cancelVote(pid) {
    if (pid !== this.d.hostId || this.d.phase !== 'voting') return fail('只有房主能在投票時取消');
    Object.assign(this.d, { phase: 'lobby', ballot: null, notice: '房主取消了投票' }); return { ok: true };
  }
  open(b, now) { this.d.ballot = { ...b, id: ++this.d.ballots, votes: {}, fullAt: now + ROUND_MS, endsAt: now + ROUND_MS, early: false, result: null }; }
  openModes(e, now, note = '') { this.open({ round: 2, kind: 'mode', gameId: e.id, options: e.modes.map(m => m.id), note }, now); }
  openFinish(e, modeId, now) { this.open({ round: 3, kind: 'finish', gameId: e.id, modeId, options: FINISH.map(f => f.id), note: '' }, now); }
  // 選遊戲時，人數不合的選項不能投
  offReason(id, now) {
    if (this.d.ballot.kind !== 'game') return '';
    const e = this.byId[id], n = this.here(now).length;
    return this.fits(e, n) ? '' : n < e.minPlayers ? `至少 ${e.minPlayers} 人` : `最多 ${e.maxPlayers} 人，現在 ${n} 人`;
  }
  vote(pid, value, now, ballot) {
    const b = this.d.ballot;
    if (!this.member(pid) || this.d.phase !== 'voting') return fail('現在不能投票');
    if (b.result || (ballot !== undefined && ballot !== b.id)) return fail('這一輪投票已經結束');
    if (typeof value !== 'string' || !b.options.includes(value)) return fail('沒有這個選項');
    const off = this.offReason(value, now); if (off) return fail(off);
    b.votes[pid] = value; this.hurry(now); return { ok: true };
  }
  // 所有在線的人都投了，就提早收尾
  hurry(now) {
    const b = this.d.ballot, on = this.d.members.filter(m => m.connected);
    if (b.early || b.result || !on.length || !on.every(m => own(b.votes, m.pid) && !this.offReason(b.votes[m.pid], now))) return false;
    b.early = true; b.endsAt = Math.min(b.endsAt, now + EARLY_MS); return true;
  }
  // 提早收尾途中有還沒投的人進來：把原本的時間還給他
  welcome(pid, now) {
    const b = this.d.ballot;
    if (this.d.phase !== 'voting' || b.result || own(b.votes, pid)) return;
    if (b.early) { b.early = false; b.endsAt = b.fullAt; }
    if (this.d.members.filter(m => m.connected).length <= 2) b.endsAt = b.fullAt = Math.max(b.fullAt, now + BACK_MS); // 房主剛重新整理：路上的票還沒到
  }
  // 房主的裝置睡著時，倒數跟著停；那段時間也不能算進別人的斷線寬限。
  // 牌局中每個時限只延一次：計時器被降速時每次都會走到這裡，一直延會卡住
  pause(ms, now) {
    const d = this.d, b = d.ballot;
    if (d.phase === 'voting') { if (b.result) b.result.startsAt += ms; else { b.endsAt += ms; b.fullAt += ms; } }
    for (const m of d.members) if (!m.connected && !m.gone && !m.eased) { m.lostAt += Math.min(ms, Math.max(0, now - m.lostAt)); m.eased = true; }
    const w = d.phase === 'playing' && d.state?.window; if (w && w.until < now + EASE_MS && d.eased !== w.until) d.eased = w.until = now + EASE_MS;
  }
  tallies(now) {
    const b = this.d.ballot, out = Object.fromEntries(b.options.map(o => [o, []]));
    for (const m of this.d.members) if (!m.gone && own(b.votes, m.pid) && !this.offReason(b.votes[m.pid], now)) out[b.votes[m.pid]].push(m.pid);
    return out;
  }
  close(now) {
    const b = this.d.ballot, t = this.tallies(now), max = Math.max(...Object.values(t).map(x => x.length));
    const top = max ? b.options.filter(o => t[o].length === max) : [b.options.find(o => !this.offReason(o, now)) ?? b.options[0]];
    b.result = { id: top[top.length > 1 ? randInt(top.length, this.rng) : 0], tied: top.length > 1 ? top : [], void: this.d.members.filter(m => !m.gone && !Object.values(t).some(x => x.includes(m.pid))).map(m => m.pid), startsAt: now + REVEAL_MS };
  }
  tickVote(now) {
    const d = this.d, b = d.ballot, min = Math.min(...this.engines.map(e => e.minPlayers));
    if (d.members.filter(m => m.connected).length < min) {
      // 房主剛重新整理或大家同時斷線：先停著等人回來，等太久才放棄
      if (d.members.filter(m => !m.gone && (m.connected || now - m.lostAt < GRACE_MS)).length >= min) return null;
      Object.assign(d, { phase: 'lobby', ballot: null, notice: `人數不夠了，至少要 ${min} 人。等人到齊再開始。` });
      return { events: [] };
    }
    if (!b.result) {
      const hurried = this.hurry(now);
      if (now < b.endsAt) return hurried ? { events: [] } : null;
      this.close(now); return { events: [] };
    }
    if (now < b.result.startsAt) return null;
    const n = this.here(now).length, e = this.byId[b.kind === 'game' ? b.result.id : b.gameId];
    if (b.kind === 'finish') return this.deal(e.id, b.modeId, this.pickSeats(e, now), now, b.result.id);
    if (b.kind === 'mode') {
      const seats = this.pickSeats(e, now);
      if (seats.length < 3) return this.deal(e.id, b.result.id, seats, now, 'first'); // 2 人局沒有差別，不問
      this.openFinish(e, b.result.id, now); return { events: [] };
    }
    if (this.fits(e, n)) this.openModes(e, now);
    else { const x = this.engines.find(y => this.fits(y, n)); this.openModes(x, now, `現在 ${n} 人，${e.name}最多 ${e.maxPlayers} 人，改玩${x.name}`); }
    return { events: [] };
  }
  // 人太多時，房主一定入座，其他人玩過比較少局的優先；座位順序盡量不變
  pickSeats(e, now) {
    const d = this.d, order = p => { const i = d.seats.indexOf(p); return i < 0 ? 100 + p : i; };
    return this.here(now).sort((a, b) => (b.pid === d.hostId) - (a.pid === d.hostId) || a.played - b.played || order(a.pid) - order(b.pid))
      .slice(0, e.maxPlayers).map(m => m.pid).sort((a, b) => order(a) - order(b));
  }

  // ---- 牌局 ----
  // finish 是大家選的；2 人局一律用 first，但選擇留著，之後人多了再來一局還是照舊
  deal(gameId, modeId, seats, now, finish = 'first') {
    const d = this.d, e = this.byId[gameId], mode = e.modes.find(m => m.id === modeId) ?? e.modes[0];
    let prev = null;
    const res = d.state && d.game === gameId && e.view(d.state, 0).result, old = res ? { ...res, seats: d.seats } : d.kept?.game === gameId ? d.kept : null;
    if (old) {
      const w = seats.indexOf(old.seats[old.winner]);
      prev = { winner: w < 0 ? null : w, scores: seats.map(p => { const i = old.seats.indexOf(p); return i < 0 ? 0 : old.scores?.[i] ?? 0; }) };
    }
    d.kept = prev && { ...prev, game: gameId, seats }; // 這局若作廢，累計分數回到這裡
    const rules = { ...mode.rules, finish: seats.length < 3 ? 'first' : finish }, opt = { playerCount: seats.length, rules, prev };
    if (this.rng) opt.rng = this.rng;
    Object.assign(d, { state: e.create(opt), game: gameId, mode: mode.id, finish, rules, seats, phase: 'playing', ballot: null, notice: '', roundNo: d.roundNo + 1 });
    for (const m of d.members) m.quit = false;
    for (const p of seats) this.member(p).played++;
    this.after(now); return { ok: true, events: e.view(d.state, 0).notices ?? [] };
  }
  rematch(pid, now) {
    const d = this.d;
    if (pid !== d.hostId || d.phase !== 'over') return fail('等房主開下一局');
    const e = this.byId[d.game], seats = this.pickSeats(e, now);
    if (seats.length < e.minPlayers) return fail(`${e.name}至少要 ${e.minPlayers} 人，現在 ${seats.length} 人`);
    return this.deal(d.game, d.mode, seats, now, d.finish);
  }
  // 結束後回等候室邀人。分數留著，下次玩同一個遊戲會接著算
  toLobby(pid) {
    if (pid !== this.d.hostId || this.d.phase !== 'over') return fail('這局結束後，由房主帶大家回等候室');
    this.d.phase = 'lobby'; this.d.ballot = null; this.d.notice = ''; return { ok: true };
  }
  // 作廢這一局回等候室，不計分
  abort(notice) {
    const d = this.d; Object.assign(d, { phase: 'lobby', state: null, ballot: null, notice }); d.members = d.members.filter(m => !m.gone); for (const m of d.members) m.quit = false;
  }
  endGame(pid) {
    if (pid !== this.d.hostId) return fail('只有房主可以結束這局');
    if (this.d.phase !== 'playing') return fail('現在沒有進行中的牌局');
    this.abort('房主結束了這局'); return { ok: true };
  }
  // 退出這局、留在房間：座位由系統代打，下一局自動加入
  deserted() { return this.d.phase === 'playing' && this.d.seats.every(p => { const m = this.member(p); return !m || m.gone || m.quit; }); }
  quitGame(pid, now) {
    const i = this.seatOf(pid), m = this.member(pid);
    if (i < 0 || this.d.phase !== 'playing') return fail('你不在進行中的牌局裡');
    if (m.quit) return { ok: true };
    m.quit = true; if (this.deserted()) { this.abort('大家都退出了，這局作廢'); return { ok: true }; }
    this.d.turnAt = now; return { ok: true, events: [{ type: 'quit', player: i, text: `{p${i}} 退出這局，由系統代打` }] };
  }
  resumeGame(pid, now) {
    const i = this.seatOf(pid), m = this.member(pid);
    if (i < 0 || this.d.phase !== 'playing' || !m.quit) return fail('現在不能回到這局');
    if (this.byId[this.d.game].view(this.d.state, i).order?.includes(i)) return fail('你的牌已經出完了');
    m.quit = false; this.d.turnAt = now; return { ok: true, events: [{ type: 'resume', player: i, text: `{p${i}} 回到這局` }] };
  }
  revote(pid, now) { return this.d.phase === 'over' ? this.start(pid, now) : fail('這局結束後才能重新投票'); }
  // n：玩家端的動作編號，只會變大。換線後補送的同一個動作不會做第二次
  act(pid, raw, now, n) {
    const i = this.seatOf(pid), m = this.member(pid);
    if (n !== undefined) { if (!Number.isSafeInteger(n) || n < 1) return fail('動作格式不正確'); if (m && n <= (m.actN ?? 0)) return { ok: true, dup: true, events: [] }; if (m) m.actN = n; }
    if (i < 0 || this.d.phase !== 'playing') return fail('現在不能出牌');
    if (m.quit) return fail('你退出了這局，按「回到這局」才能出牌');
    const a = cleanAction(raw); if (!a) return fail('動作格式不正確');
    return this.apply(i, a, now);
  }
  apply(i, a, now) {
    let r; try { r = this.byId[this.d.game].act(this.d.state, i, a, now); } catch (e) { console.error(e); return fail('這個動作無法處理'); }
    if (!r.ok) return r;
    this.d.state = r.state; this.after(now); return { ok: true, events: r.events || [] };
  }
  // 房主替發呆的玩家代打一手
  nudgeIn(now) { return Math.max(0, NUDGE_MS - (now - this.d.turnAt)); }
  nudge(pid, now) {
    const d = this.d;
    if (pid !== d.hostId) return fail('只有房主可以幫人代打');
    if (d.phase !== 'playing') return fail('現在不能代打');
    const e = this.byId[d.game], v = e.view(d.state, 0);
    if (v.window) return fail('請等質疑時間結束');
    if (d.seats[v.turn] === pid) return fail('現在輪到你自己');
    if (this.nudgeIn(now) > 0) return fail('再等一下，對方可能還在想');
    const a = e.autoAct(d.state, v.turn);
    return a ? this.apply(v.turn, a, now) : fail('現在沒有可以代打的動作');
  }
  after(now) {
    const d = this.d, v = this.byId[d.game].view(d.state, 0);
    d.turnAt = now; // 只有成功的動作會走到這裡，重新計算發呆時間
    if (v.phase === 'over') { d.phase = 'over'; d.members = d.members.filter(m => !m.gone || d.seats.includes(m.pid)); }
  }
  // 回傳 null 表示沒變化
  tick(now) {
    const d = this.d;
    if (d.phase === 'voting') return this.tickVote(now);
    if (d.phase === 'lobby') {
      const n = d.members.length;
      d.members = d.members.filter(m => m.pid === d.hostId || (!m.gone && (m.connected || now - m.lostAt < LOBBY_DROP_MS)));
      return n === d.members.length ? null : { events: [] };
    }
    if (d.phase !== 'playing') return null;
    const e = this.byId[d.game], t = e.tick(d.state, now);
    if (t) { d.state = t.state; this.after(now); return { events: t.events || [] }; }
    const v = e.view(d.state, 0), m = this.member(d.seats[v.turn]);
    const proxy = x => !!x && (x.quit || (!x.connected && now - x.lostAt >= GRACE_MS)); // 由系統代打的人
    if (v.window) { // 代打的人一律相信，別人不必等滿時間
      const i = now - d.turnAt < PROXY_MS ? -1 : d.seats.findIndex((p, k) => proxy(this.member(p)) && e.view(d.state, k).canChallenge);
      const r = i >= 0 && this.apply(i, { type: 'trust' }, now); return r && r.ok ? r : null;
    }
    if (!proxy(m) || now - d.turnAt < (m.quit ? PROXY_MS : 1500)) return null;
    const r = this.apply(v.turn, e.autoAct(d.state, v.turn), now);
    if (!r.ok) { d.turnAt = now; return null; }
    return r;
  }
  lobbyFor(pid, now) {
    const d = this.d, e = d.game && this.byId[d.game], idle = ['lobby', 'over'].includes(d.phase);
    return {
      t: 'lobby', code: d.code, phase: d.phase, me: pid, hostId: d.hostId, seats: d.seats,
      members: d.members.map(m => ({ pid: m.pid, name: m.name, avatar: m.avatar, connected: m.connected, gone: !!m.gone, quit: !!m.quit && d.phase === 'playing' })),
      gameId: d.game, rules: d.rules, modeId: d.mode, modeLabel: e?.modes.find(m => m.id === d.mode)?.label ?? '', roundNo: d.roundNo, finish: d.game ? d.rules?.finish ?? 'first' : null,
      notice: d.notice, startError: idle ? this.startError() : null,
      nudgeIn: pid === d.hostId && d.phase === 'playing' ? this.nudgeIn(now) : null,
      vote: d.phase === 'voting' ? this.voteFor(now) : null,
    };
  }
  voteFor(now) {
    const b = this.d.ballot, r = b.result;
    const options = b.kind === 'game' ? this.engines.map(e => ({ id: e.id, label: e.name, help: e.about ?? '', off: this.offReason(e.id, now) }))
      : b.kind === 'finish' ? FINISH : this.byId[b.gameId].modes.map(({ id, label, help }) => ({ id, label, help }));
    return { ballot: b.id, round: b.round, kind: b.kind, gameId: b.gameId, note: b.note, final: b.kind === 'finish' || (b.kind === 'mode' && this.pickSeats(this.byId[b.gameId], now).length < 3), options, votes: this.tallies(now),
      remaining: Math.max(0, b.endsAt - now), result: r && { id: r.id, tied: r.tied, void: r.void, startsIn: Math.max(0, r.startsAt - now) } };
  }
  viewFor(pid, now) {
    const i = this.seatOf(pid); if (i < 0 || !this.d.state) return null;
    let v = this.byId[this.d.game].view(this.d.state, i);
    // 退出這局的人是旁觀：任何手牌都不送，也沒有可以做的動作
    if (this.member(pid)?.quit) v = { ...v, hand: [], quit: v.phase === 'playing', mustInclude: null, canPass: false, ...('canChallenge' in v && { canChallenge: false, allowedClaims: [] }) };
    if (!v.window) return { t: 'view', view: v };
    const { until, ...w } = v.window;
    return { t: 'view', view: { ...v, window: { ...w, remaining: Math.max(0, until - now) } } };
  }
}
