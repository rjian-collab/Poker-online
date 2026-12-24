// 房主權威邏輯：不碰 DOM 與網路，時間一律由外部傳入。
export const FORCE_MS = 60000, GRACE_MS = 20000, NUDGE_MS = 30000, LOBBY_DROP_MS = 45000, MAX_MEMBERS = 12;
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const fail = error => ({ ok: false, error });

export function tally({ options, votes, hostId, def }) {
  const counts = {}, voters = {};
  for (const o of options) { counts[o] = 0; voters[o] = []; }
  let hostValue = null;
  for (const { pid, value } of votes) {
    if (!own(counts, value)) continue;
    counts[value]++; voters[value].push(pid);
    if (pid === hostId) hostValue = value;
  }
  const max = Math.max(0, ...Object.values(counts));
  if (!max) return { counts, voters, winner: def, tied: false };
  const top = options.filter(o => counts[o] === max);
  const winner = top.length === 1 ? top[0] : top.includes(hostValue) ? hostValue : def;
  return { counts, voters, winner, tied: top.length > 1 };
}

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
    this.d = saved || { code, phase: 'lobby', members: [], seats: [], nextId: 1, hostId: null, since: now, game: null, rules: null, state: null, turnAt: now, turn: null, banned: [] };
    if (saved) for (const m of this.d.members) if (m.pid !== this.d.hostId && m.connected) { m.connected = false; m.lostAt = now; }
  }
  serialize() { return JSON.parse(JSON.stringify(this.d)); }
  member(pid) { return this.d.members.find(m => m.pid === pid); }
  seatOf(pid) { return this.d.phase === 'lobby' ? -1 : this.d.seats.indexOf(pid); }

  join(token, rawName, now) {
    const d = this.d;
    if (!validToken(token)) return fail('連線資料不正確，請重新整理再試');
    if (d.banned.includes(token)) return fail('你已被房主移出這個房間');
    let m = d.members.find(x => x.token === token);
    if (m) { m.connected = true; m.lostAt = null; return { ok: true, pid: m.pid, back: true }; }
    const base = cleanName(rawName);
    if (!base) return fail('請先輸入名字');
    if (d.members.length >= MAX_MEMBERS) return fail(`房間滿了，最多 ${MAX_MEMBERS} 人`);
    let name = base, n = 2;
    while (d.members.some(x => x.name === name)) name = `${base}${n++}`;
    m = { pid: d.nextId++, token, name, connected: true, lostAt: null, ready: false, votes: {} };
    d.members.push(m);
    if (d.hostId === null) d.hostId = m.pid;
    return { ok: true, pid: m.pid };
  }
  disconnect(pid, now) { const m = this.member(pid); if (m?.connected) { m.connected = false; m.lostAt = now; } }
  leave(pid) {
    const m = this.member(pid); if (!m) return;
    if (this.d.phase === 'playing' && this.d.seats.includes(pid)) { m.connected = false; m.lostAt = -GRACE_MS; m.gone = true; m.token = 'left-' + pid; }
    else this.d.members = this.d.members.filter(x => x !== m);
  }
  kick(by, pid) {
    const m = this.member(pid);
    if (by !== this.d.hostId || !m || pid === by) return fail('只有房主可以移出玩家');
    this.d.banned.push(m.token); this.leave(pid); return { ok: true };
  }

  vote(pid, key, value) {
    const m = this.member(pid);
    if (!m || this.d.phase !== 'lobby') return fail('現在不能投票');
    if (typeof key !== 'string' || typeof value !== 'string' || key.length > 40 || value.length > 40) return fail('投票內容不正確');
    if (key === 'game') {
      if (!own(this.byId, value)) return fail('沒有這個遊戲');
      m.votes.game = value; return { ok: true };
    }
    const [gid, rk] = key.split('.');
    const e = own(this.byId, gid) && this.byId[gid];
    if (!e) return fail('沒有這個遊戲');
    if (rk === 'preset') {
      const p = e.presets.find(x => x.id === value); if (!p) return fail('沒有這個組合');
      for (const r of e.rules) m.votes[`${gid}.${r.key}`] = String(p.rules[r.key] ?? r.default);
      return { ok: true };
    }
    const r = e.rules.find(x => x.key === rk);
    if (!r || !r.options.some(o => o.value === value)) return fail('沒有這個選項');
    m.votes[key] = value; return { ok: true };
  }
  tallyKey(key, options, def) {
    return tally({ options, def, hostId: this.d.hostId, votes: this.d.members.filter(m => m.votes[key] !== undefined).map(m => ({ pid: m.pid, value: m.votes[key] })) });
  }
  results() {
    const game = this.tallyKey('game', this.engines.map(e => e.id), this.engines[0].id);
    const e = this.byId[game.winner], rules = {}, tallies = {};
    for (const r of e.rules) { const t = tallies[r.key] = this.tallyKey(`${e.id}.${r.key}`, r.options.map(o => o.value), r.default); rules[r.key] = t.winner; }
    return { game, gameId: e.id, rules, tallies };
  }
  ready(pid, v) {
    const m = this.member(pid);
    if (!m || typeof v !== 'boolean' || this.d.phase !== 'lobby') return fail('現在不能更改');
    m.ready = v; return { ok: true };
  }
  startError(now) {
    const e = this.byId[this.results().gameId], on = this.d.members.filter(m => m.connected);
    if (on.length < e.minPlayers) return `${e.name}至少要 ${e.minPlayers} 人，現在 ${on.length} 人`;
    if (on.length > e.maxPlayers) return `${e.name}最多 ${e.maxPlayers} 人，現在 ${on.length} 人，請改投其他遊戲`;
    const wait = on.filter(m => !m.ready).length;
    if (wait && now - this.d.since < FORCE_MS) return `還有 ${wait} 人沒按投票完成`;
    return null;
  }
  start(pid, now) {
    if (pid !== this.d.hostId) return fail('只有房主可以開始');
    if (this.d.phase !== 'lobby') return fail('牌局已經開始了');
    const err = this.startError(now); if (err) return fail(err);
    const { gameId, rules } = this.results();
    return this.deal(gameId, rules, this.d.members.filter(m => m.connected).map(m => m.pid), now);
  }
  deal(gameId, rules, seats, now) {
    const d = this.d, e = this.byId[gameId];
    let prev = null;
    const old = d.state && d.game === gameId && e.view(d.state, 0).result;
    if (old) {
      const w = seats.indexOf(d.seats[old.winner]);
      if (w >= 0) prev = { winner: w, scores: seats.map(p => { const i = d.seats.indexOf(p); return i < 0 ? 0 : old.scores?.[i] ?? 0; }) };
    }
    const opt = { playerCount: seats.length, rules: { ...rules }, prev };
    if (this.rng) opt.rng = this.rng;
    d.state = e.create(opt); d.game = gameId; d.rules = rules; d.seats = seats; d.phase = 'playing';
    this.after(now); return { ok: true, events: e.view(d.state, 0).notices ?? [] };
  }
  rematch(pid, now) {
    const d = this.d;
    if (pid !== d.hostId || d.phase !== 'over') return fail('等房主開下一局');
    const e = this.byId[d.game], on = d.members.filter(m => m.connected).map(m => m.pid);
    const seats = [...d.seats.filter(p => on.includes(p)), ...on.filter(p => !d.seats.includes(p))].slice(0, e.maxPlayers);
    if (seats.length < e.minPlayers) return fail(`${e.name}至少要 ${e.minPlayers} 人`);
    return this.deal(d.game, d.rules, seats, now);
  }
  revote(pid, now) {
    const d = this.d;
    if (pid !== d.hostId || d.phase !== 'over') return fail('等房主決定');
    d.phase = 'lobby'; d.since = now; for (const m of d.members) m.ready = false;
    return { ok: true };
  }
  act(pid, raw, now) {
    const i = this.seatOf(pid);
    if (i < 0 || this.d.phase !== 'playing') return fail('現在不能出牌');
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
    const mark = v.turn + ':' + (v.window ? 'w' : '');
    d.turn = mark; d.turnAt = now; // 只有成功的動作會走到這裡，重新計算發呆時間
    if (v.phase === 'over') { d.phase = 'over'; d.members = d.members.filter(m => !m.gone || d.seats.includes(m.pid)); }
  }
  // 回傳 null 表示沒變化
  tick(now) {
    const d = this.d;
    if (d.phase === 'lobby') {
      const n = d.members.length;
      d.members = d.members.filter(m => m.pid === d.hostId || (!m.gone && (m.connected || now - m.lostAt < LOBBY_DROP_MS)));
      return n === d.members.length ? null : { events: [] };
    }
    if (d.phase !== 'playing') return null;
    const e = this.byId[d.game], t = e.tick(d.state, now);
    if (t) { d.state = t.state; this.after(now); return { events: t.events || [] }; }
    const v = e.view(d.state, 0), m = this.member(d.seats[v.turn]);
    if (v.window || !m || m.connected || now - m.lostAt < GRACE_MS || now - d.turnAt < 1500) return null;
    const r = this.apply(v.turn, e.autoAct(d.state, v.turn), now);
    if (!r.ok) { d.turnAt = now; return null; }
    return r;
  }
  lobbyFor(pid, now) {
    const d = this.d, r = d.phase === 'lobby' ? this.results() : null;
    return {
      t: 'lobby', code: d.code, phase: d.phase, me: pid, hostId: d.hostId, seats: d.seats,
      members: d.members.map(m => ({ pid: m.pid, name: m.name, connected: m.connected, ready: m.ready, gone: !!m.gone })),
      gameId: r ? r.gameId : d.game, rules: r ? r.rules : d.rules, gameTally: r?.game, tallies: r?.tallies,
      startError: r ? this.startError(now) : null, forceIn: Math.max(0, FORCE_MS - (now - d.since)),
      nudgeIn: pid === d.hostId && d.phase === 'playing' ? this.nudgeIn(now) : null,
    };
  }
  viewFor(pid, now) {
    const i = this.seatOf(pid); if (i < 0 || !this.d.state) return null;
    const v = this.byId[this.d.game].view(this.d.state, i);
    if (!v.window) return { t: 'view', view: v };
    const { until, ...w } = v.window;
    return { t: 'view', view: { ...v, window: { ...w, remaining: Math.max(0, until - now) } } };
  }
}
