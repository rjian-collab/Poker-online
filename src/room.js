// 房主權威邏輯：不碰 DOM 與網路，時間一律由外部傳入。
// 流程：lobby → voting（選遊戲 → 選玩法 → 3 人以上再選有人出完後要不要繼續）→ playing → over → 再來一局或重新投票
import { randInt } from './engine/cards.js';
import { FINISH } from './engine/finish.js';
import { feed, makeReport, newTally } from './tally.js';
import { decide, LEVELS } from './ai/index.js';
import { freshMemory, recall, remember } from './ai/memory.js';
import { briefing, freshReads, STYLES, watch } from './ai/reads.js';
import { cleanTaunt } from './taunt.js';
export const GRACE_MS = 20000, NUDGE_MS = 30000, LOBBY_DROP_MS = 45000, MAX_MEMBERS = 12, VERSION = 3;
export const CLAIM_MS = 15000; // 補牌太久沒領就自動領
export const PROXY_MS = 700; // 代打的節奏，讓大家看得清楚
export const ROUND_MS = 10000, EARLY_MS = 1000, REVEAL_MS = 2500, SEAT_MS = 5000, BACK_MS = 2000, EASE_MS = 3000;
export const AVATARS = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8'];
// 電腦：出手 0.7–1.8 秒；質疑 0.9–2.6 秒；真人都決定好了就不拖。演出（發牌、翻牌、大牌字幕）播完才動
export const THINK_MS = [700, 1800], DOUBT_MS = [900, 2600], HURRY_MS = 400, MAX_BOTS_TABLE = 8, DEAL_MS = 3800, INTRO_MS = 2600, SHOW_MS = { reveal: 1700, quad: 900, finish: 1100, big: 700, flush: 8500, dragon: 5400 };
const BOT_NAMES = ['貢丸', '豆花', '滷蛋', '麻糬', '米粉', '花枝', '仙草', '皮蛋', '粉圓', '魚丸', '蔥餅', '芋圓'];
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const fail = (error, code) => ({ ok: false, error, code });

export function cleanName(s) {
  return typeof s === 'string' ? [...s.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim()].slice(0, 10).join('') : '';
}
export const validToken = t => typeof t === 'string' && /^[a-z0-9-]{16,64}$/i.test(t);

export function cleanAction(a) {
  if (!a || typeof a !== 'object') return null;
  if (['pass', 'challenge', 'trust', 'claim'].includes(a.type)) return { type: a.type };
  if (a.type !== 'play' || !Array.isArray(a.cards) || !a.cards.length || a.cards.length > 60) return null;
  if (!a.cards.every(c => typeof c === 'string' && /^([A23456789TJQK][CDHS]|X[12])(#\d)?$/.test(c))) return null;
  if (new Set(a.cards).size !== a.cards.length) return null;
  const out = { type: 'play', cards: [...a.cards] };
  if (a.as !== undefined && a.as !== null) { // 大老二指定鬼牌代表的牌；合不合規則由引擎決定
    if (typeof a.as !== 'object' || Array.isArray(a.as)) return null;
    const list = Object.entries(a.as);
    if (list.length > 2 || !list.every(([k, v]) => out.cards.includes(k) && /^X[12]$/.test(k) && typeof v === 'string' && /^[A23456789TJQK][CDHS]$/.test(v))) return null;
    if (list.length) out.as = Object.fromEntries(list);
  }
  if (a.claim !== undefined) {
    if (typeof a.claim !== 'string' || !/^[A23456789TJQK]$/.test(a.claim)) return null;
    out.claim = a.claim;
  }
  return out;
}

/** 票券：只給房主端上傳戰績用，內容不解讀，也絕不廣播。 */
export const cleanTicket = t => typeof t === 'string' && /^[\x21-\x7e]{1,2048}$/.test(t) ? t : null;
/** 公開的玩家摘要（名片用）：只留單純的 JSON，限制大小、層數與字串長度。內容是玩家自己報的，不可當成已驗證。 */
export function cleanProfile(p) {
  const walk = (x, deep) => {
    if (x === null || typeof x === 'boolean') return x;
    if (typeof x === 'number') return Number.isFinite(x) ? x : 0;
    if (typeof x === 'string') return [...x.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '')].slice(0, 80).join('');
    if (typeof x !== 'object' || deep > 4) return null;
    if (Array.isArray(x)) return x.slice(0, 40).map(y => walk(y, deep + 1));
    return Object.fromEntries(Object.entries(x).filter(([k]) => /^\w{1,32}$/.test(k) && k !== '__proto__').slice(0, 60).map(([k, y]) => [k, walk(y, deep + 1)]));
  };
  if (!p || typeof p !== 'object' || Array.isArray(p)) return null;
  try { if (JSON.stringify(p).length > 2500) return null; } catch { return null; }
  return walk(p, 0);
}

export class Room {
  /** onOver(report)：每局打完恰好呼叫一次，格式見 report()。房主重新整理不會重複；作廢的局不呼叫。 */
  constructor({ engines, code, now = 0, saved, rng, onOver, practice = false, brain, pace = 1 }) {
    // brain({ view, level, alive }, done)：電腦的思考。瀏覽器裡用 ai/runner.js 分段算；預設直接算完。pace：電腦動作快慢，測試用
    this.brain = brain ?? (({ view, level }, done) => done(decide(view, level, this.rng ?? Math.random))); this.pace = pace; this.plans = new Map(); this.busy = 0;
    // 對手的出牌習慣：只放在房主記憶體，不進 this.d（不存檔、不廣播）。跨局保留；blur 表示這一手的思考時間不可信
    this.reads = freshReads(); this.blur = false; this.tempo = null;
    this.engines = engines; this.rng = rng; this.onOver = onOver; this.practice = practice;
    this.byId = Object.fromEntries(engines.map(e => [e.id, e]));
    this.d = saved || { v: VERSION, code, phase: 'lobby', members: [], seats: [], nextId: 1, hostId: null, ballot: null, ballots: 0, notice: '', roundNo: 0, game: null, mode: null, rules: null, state: null, turnAt: now, banned: [] };
    if (saved?.state?.pending?.length) this.d.refillAt = now; // 房主重新整理後重新計時
    if (saved) for (const m of this.d.members) if (m.pid !== this.d.hostId && m.connected && !m.bot) { m.connected = false; m.lostAt = now; }
    if (saved?.phase === 'playing' && !saved.tally) Object.assign(this.d, { reported: false, tally: newTally(saved.seats.length) }); // 改版前開打的局
  }
  serialize() { return JSON.parse(JSON.stringify(this.d)); }
  humans() { return this.d.members.filter(m => !m.bot); }
  member(pid) { return this.d.members.find(m => m.pid === pid); }
  seatOf(pid) { return ['playing', 'over'].includes(this.d.phase) ? this.d.seats.indexOf(pid) : -1; }

  // extra：{ ticket, profile }，都可省略。票券只留在房主端；profile 會廣播給全桌
  join(token, rawName, now, extra) {
    const d = this.d;
    if (!validToken(token)) return fail('連線資料不正確，請重新整理再試', 'token');
    if (d.banned.includes(token)) return fail('你已被房主移出這個房間', 'banned');
    let m = d.members.find(x => x.token === token);
    if (m) { this.blur = true; m.connected = true; m.lostAt = null; m.eased = false; this.setIdentity(m.pid, extra); this.welcome(m.pid, now); return { ok: true, pid: m.pid, back: true }; }
    const base = cleanName(rawName);
    if (!base) return fail('請先輸入名字', 'name');
    if (d.members.length >= MAX_MEMBERS) this.dropBot();
    if (d.members.length >= MAX_MEMBERS) return fail(`房間滿了，最多 ${MAX_MEMBERS} 人`, 'full');
    let name = base, n = 2;
    while (d.members.some(x => !x.bot && x.name === name)) name = `${base}${n++}`;
    m = { pid: d.nextId, token, name, avatar: AVATARS[(d.nextId++ - 1) % AVATARS.length], connected: true, lostAt: null, played: 0 };
    const twin = d.members.find(x => x.bot && x.name === name); if (twin) twin.name = this.botName(name); // 名字讓給真人
    d.members.push(m);
    this.setIdentity(m.pid, extra);
    if (d.hostId === null) d.hostId = m.pid;
    this.welcome(m.pid, now);
    return { ok: true, pid: m.pid };
  }
  disconnect(pid, now) { const m = this.member(pid); if (m?.connected) { this.blur = true; m.connected = false; m.lostAt = now; } }
  leave(pid) {
    const m = this.member(pid); if (!m) return;
    if (this.d.phase === 'playing' && this.d.seats.includes(pid)) { m.connected = false; m.lostAt = -GRACE_MS; m.gone = true; m.token = 'left-' + pid; }
    else this.d.members = this.d.members.filter(x => x !== m);
    if (this.deserted()) this.abort('大家都退出了，這局作廢');
  }
  kick(by, pid) {
    const m = this.member(pid);
    if (by !== this.d.hostId || !m || pid === by) return fail('只有房主可以移出玩家');
    if (m.bot) { if (this.d.phase === 'playing' && this.d.seats.includes(pid)) return fail('這局打完才能移除電腦'); this.d.members = this.d.members.filter(x => x !== m); return { ok: true }; }
    this.d.banned.push(m.token); this.leave(pid); return { ok: true };
  }

  // 只更新有帶的欄位；格式不對就當作沒有
  setIdentity(pid, extra) {
    const m = this.member(pid); if (!m || !extra || typeof extra !== 'object') return fail('資料格式不正確');
    if ('ticket' in extra) m.ticket = cleanTicket(extra.ticket);
    if ('profile' in extra) { m.profile = cleanProfile(extra.profile); if (AVATARS.includes(m.profile?.avatar)) m.avatar = m.profile.avatar; }
    return { ok: true };
  }
  setAvatar(pid, id) {
    const m = this.member(pid);
    if (!m || !AVATARS.includes(id)) return fail('沒有這個角色');
    m.avatar = id; return { ok: true };
  }

  // ---- 電腦玩家 ----
  // 電腦也是成員，但不投票、不能當房主。座位不夠時真人優先，多出來的電腦留在名單上等有空位
  addBot(by, level) {
    const d = this.d; if (by !== d.hostId) return fail('只有房主可以加入電腦');
    if (!['lobby', 'over'].includes(d.phase)) return fail('回到等候室才能加入電腦');
    if (!LEVELS.some(x => x.id === level)) return fail('沒有這個難度');
    if (d.members.filter(m => !m.gone).length >= MAX_BOTS_TABLE) return fail(`連電腦最多 ${MAX_BOTS_TABLE} 人`);
    const name = this.botName(), face = d.members.map(m => m.avatar), pid = d.nextId++;
    const m = { pid, token: `bot-${pid}`, name, avatar: [...AVATARS].reverse().find(a => !face.includes(a)) ?? AVATARS[pid % AVATARS.length], bot: level, connected: true, lostAt: null, played: 0 };
    d.members.push(m); return { ok: true, pid };
  }
  setBot(by, pid, level) {
    const m = this.member(pid); if (by !== this.d.hostId || !m?.bot) return fail('只有房主可以調整電腦');
    if (!['lobby', 'over'].includes(this.d.phase)) return fail('回到等候室才能調整難度'); if (!LEVELS.some(x => x.id === level)) return fail('沒有這個難度');
    m.bot = level; return { ok: true };
  }
  // 每個電腦的個性固定，同一桌盡量不一樣
  styleOf(pid) { return STYLES[([...String(this.d.code)].reduce((a, c) => a + c.charCodeAt(0), 0) + pid) % STYLES.length]; }
  dropBot() { const d = this.d, m = [...d.members].reverse().find(x => x.bot && !(d.phase === 'playing' && d.seats.includes(x.pid))); if (m) d.members = d.members.filter(x => x !== m); }
  botName(skip) { return BOT_NAMES.find(n => n !== skip && !this.d.members.some(x => x.name === n)) ?? `電腦${this.d.nextId}`; }
  /** 單人練習：直接換成這一桌並發牌 */
  startPractice(pid, { game, mode, level, bots, finish = 'first' }, now) {
    const d = this.d, e = Object.prototype.hasOwnProperty.call(this.byId, game) && this.byId[game]; if (!this.practice || !e || !LEVELS.some(x => x.id === level)) return fail('練習設定不正確');
    const n = Math.min(e.maxPlayers - 1, Math.max(e.minPlayers - 1, Math.trunc(bots) || 1)); d.phase = 'lobby'; d.members = d.members.filter(m => !m.bot).concat(d.members.filter(m => m.bot).slice(0, n));
    while (d.members.length <= n) { const r = this.addBot(pid, level); if (!r.ok) return r; } for (const m of d.members) if (m.bot) m.bot = level;
    if (d.game !== game) d.kept = null; d.members.forEach(m => { m.quit = false; });
    return this.deal(game, mode, this.pickSeats(e, now), now, finish);
  }
  // 局面編號：有人「相信」只是少一個人，不算新局面，其他電腦不用重想
  get spot() { return `${this.d.roundNo}:${this.d.step ?? 0}`; }
  tickBots(e, v, now) {
    const d = this.d, key = this.spot, able = i => e.view(d.state, i).canChallenge;
    const list = d.seats.map((p, i) => i).filter(i => this.member(d.seats[i])?.bot && (v.window ? able(i) : v.refill?.length ? v.refill.some(x => x.player === i) : i === v.turn)); if (!list.length) return null;
    // 真人都決定好了（或沒有真人能抓），剩下的電腦就快點表態
    const last = !!v.window && !d.seats.some((p, i) => { const m = this.member(p); return !m?.bot && !this.away(m, now) && able(i); }) && d.seats.some((p, i) => { const m = this.member(p); return !m?.bot && !m?.quit && i !== v.window.player && v.window.trusted.includes(i); });
    let best = -1;
    for (const i of list) {
      let p = this.plans.get(i);
      if (p?.key !== key) {
        const [a, b] = v.window ? DOUBT_MS : THINK_MS; p = { key, at: Math.max(now, this.busy) + (a + (b - a) * (this.rng ?? Math.random)()) * this.pace, ready: false, action: null }; this.plans.set(i, p);
        const mine = p, view = { ...e.view(d.state, i), memory: recall(d.memory, i) };
        if (d.game === 'bluff' && view.memory) Object.assign(view.memory, briefing(this.reads, d.seats), { style: this.styleOf(d.seats[i]) });
        this.brain({ view, level: this.member(d.seats[i]).bot, alive: () => this.plans.get(i) === mine && this.spot === key && d.phase === 'playing' }, action => { mine.action = action; mine.ready = true; });
      }
      if (last && !p.hurried) { p.hurried = true; p.at = Math.min(p.at, now + HURRY_MS * this.pace); }
      if (p.ready && now >= p.at && (best < 0 || p.at < this.plans.get(best).at)) best = i;
    }
    if (best < 0) return null;
    const p = this.plans.get(best); this.plans.delete(best); let r = p.action ? this.apply(best, p.action, now) : fail('');
    if (!r.ok) { const a = e.autoAct(d.state, best); r = a ? this.apply(best, a, now) : r; }
    return r.ok ? r : null;
  }

  // ---- 投票 ----
  // 在場的人：連著的，加上剛斷線幾秒的（多半正在重連）
  here(now) { return this.d.members.filter(m => !m.gone && (m.connected || now - m.lostAt < SEAT_MS)); }
  hereHumans(now) { return this.here(now).filter(m => !m.bot).length; }
  // 人數合不合這個遊戲。人太多時，仍可玩容納最多人的那個，多的人等下一局
  // n 是總人數，h 是真人：電腦太多時可以少坐幾個，所以上限只看真人
  fits(e, n, h = n) { return n >= e.minPlayers && (h <= e.maxPlayers || e.maxPlayers === Math.max(...this.engines.map(x => x.maxPlayers))); }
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
    const n = this.here(now).length, h = this.hereHumans(now), ok = this.engines.filter(e => this.fits(e, n, h));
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
    const e = this.byId[id], n = this.here(now).length, h = this.hereHumans(now);
    return this.fits(e, n, h) ? '' : n < e.minPlayers ? `至少 ${e.minPlayers} 人` : `最多 ${e.maxPlayers} 人，現在 ${h} 人`;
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
    const b = this.d.ballot, on = this.humans().filter(m => m.connected);
    if (b.early || b.result || !on.length || !on.every(m => own(b.votes, m.pid) && !this.offReason(b.votes[m.pid], now))) return false;
    b.early = true; b.endsAt = Math.min(b.endsAt, now + EARLY_MS); return true;
  }
  // 提早收尾途中有還沒投的人進來：把原本的時間還給他
  welcome(pid, now) {
    const b = this.d.ballot;
    if (this.d.phase !== 'voting' || b.result || own(b.votes, pid)) return;
    if (b.early) { b.early = false; b.endsAt = b.fullAt; }
    if (this.humans().filter(m => m.connected).length <= 2) b.endsAt = b.fullAt = Math.max(b.fullAt, now + BACK_MS); // 房主剛重新整理：路上的票還沒到
  }
  // 房主的裝置睡著時，倒數跟著停；那段時間也不能算進別人的斷線寬限。
  // 牌局中每個時限只延一次：計時器被降速時每次都會走到這裡，一直延會卡住
  pause(ms, now) {
    this.blur = true;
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
    b.result = { id: top[top.length > 1 ? randInt(top.length, this.rng) : 0], tied: top.length > 1 ? top : [], void: this.humans().filter(m => !m.gone && !Object.values(t).some(x => x.includes(m.pid))).map(m => m.pid), startsAt: now + REVEAL_MS };
  }
  tickVote(now) {
    const d = this.d, b = d.ballot, min = Math.min(...this.engines.map(e => e.minPlayers));
    if (d.members.filter(m => m.connected).length < min) {
      // 房主剛重新整理或大家同時斷線：先停著等人回來，等太久才放棄
      if (d.members.filter(m => !m.gone && (m.connected || now - m.lostAt < GRACE_MS)).length >= min) return null;
      Object.assign(d, { phase: 'lobby', ballot: null, notice: `人數不夠了，至少要 ${min} 人。等人到齊再開始。` });
      return { events: [] };
    }
    if (d.members.some(m => m.bot) && this.humans().filter(m => m.connected).length < 2 && this.humans().some(m => !m.gone && !m.connected && now - m.lostAt < GRACE_MS)) return null; // 有電腦湊人數時也一樣，先等真人回來
    if (!b.result) {
      const hurried = this.hurry(now);
      if (now < b.endsAt) return hurried ? { events: [] } : null;
      this.close(now); return { events: [] };
    }
    if (now < b.result.startsAt) return null;
    const n = this.here(now).length, h = this.hereHumans(now), e = this.byId[b.kind === 'game' ? b.result.id : b.gameId];
    if (b.kind === 'finish') return this.deal(e.id, b.modeId, this.pickSeats(e, now), now, b.result.id);
    if (b.kind === 'mode') {
      const seats = this.pickSeats(e, now);
      if (seats.length < 3) return this.deal(e.id, b.result.id, seats, now, 'first'); // 2 人局沒有差別，不問
      this.openFinish(e, b.result.id, now); return { events: [] };
    }
    if (this.fits(e, n, h)) this.openModes(e, now);
    else { const x = this.engines.find(y => this.fits(y, n, h)); this.openModes(x, now, `現在 ${h} 人，${e.name}最多 ${e.maxPlayers} 人，改玩${x.name}`); }
    return { events: [] };
  }
  // 人太多時，房主一定入座，真人優先，其他人玩過比較少局的優先；電腦照加入順序，最後加入的先讓位。座位順序盡量不變
  pickSeats(e, now) {
    const d = this.d, order = p => { const i = d.seats.indexOf(p); return i < 0 ? 100 + p : i; };
    return this.here(now).sort((a, b) => (b.pid === d.hostId) - (a.pid === d.hostId) || !!a.bot - !!b.bot || (a.bot ? a.pid - b.pid : a.played - b.played) || order(a.pid) - order(b.pid))
      .slice(0, e.maxPlayers).map(m => m.pid).sort((a, b) => order(a) - order(b));
  }

  // ---- 牌局 ----
  // finish 是大家選的；2 人局一律用 first，但選擇留著，之後人多了再來一局還是照舊
  deal(gameId, modeId, seats, now, finish = 'first') {
    const d = this.d, intro = d.phase === 'voting' || (this.practice && d.phase !== 'over'), e = this.byId[gameId], mode = e.modes.find(m => m.id === modeId) ?? e.modes[0];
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
    Object.assign(d, { reported: false, tally: newTally(seats.length), step: 0, memory: seats.some(p => this.member(p)?.bot) ? freshMemory(gameId, seats.length) : null }); this.plans.clear(); this.busy = 0; this.reads.cur = null; this.blur = false;
    for (const m of d.members) { m.quit = false; m.taunted = false; }
    for (const p of seats) this.member(p).played++;
    this.after(now, null, e.view(d.state, 0).notices); this.busy = now + (DEAL_MS + (intro ? INTRO_MS : 0)) * this.pace; d.refillAt = this.busy; return { ok: true, events: e.view(d.state, 0).notices ?? [] };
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
    const d = this.d; Object.assign(d, { phase: 'lobby', state: null, ballot: null, notice, tally: null, memory: null }); this.plans.clear(); d.members = d.members.filter(m => !m.gone); for (const m of d.members) m.quit = false;
  }
  endGame(pid) {
    if (pid !== this.d.hostId) return fail('只有房主可以結束這局');
    if (this.d.phase !== 'playing') return fail('現在沒有進行中的牌局');
    this.abort('房主結束了這局'); return { ok: true };
  }
  // 退出這局、留在房間：座位由系統代打，下一局自動加入
  deserted() { return this.d.phase === 'playing' && this.d.seats.every(p => { const m = this.member(p); return !m || m.bot || m.gone || m.quit; }); }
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
    // 真人出牌想了多久（從輪到他、畫面演完起算，含網路來回，所以只和他自己平常比）
    this.tempo = a.type === 'play' && !this.blur && !m.bot ? Math.max(0, now - Math.max(this.d.turnAt, this.busy)) : null;
    const r = this.apply(i, a, now); this.tempo = null; return r;
  }
  apply(i, a, now) {
    let r; try { r = this.byId[this.d.game].act(this.d.state, i, a, now); } catch (e) { console.error(e); return fail('這個動作無法處理'); }
    if (!r.ok) return r;
    const before = this.d.state; this.d.state = r.state; this.after(now, before, r.events, i, a); return { ok: true, events: r.events || [] };
  }
  // 嗆聲：只轉發、不存訊息內容。每人到下次輪到自己之前只能傳一則；限制記在房主端
  taunt(pid, raw) {
    const m = this.member(pid);
    if (this.d.phase !== 'playing' || this.seatOf(pid) < 0 || m.bot) return fail('牌局進行中才能嗆聲');
    const msg = cleanTaunt(raw); if (!msg) return fail('只能傳 20 字以內的文字');
    if (m.taunted) return fail('下回合再嗆');
    m.taunted = true; return { ok: true, taunt: { t: 'taunt', pid, ...msg } };
  }
  // 輪到誰，誰就可以再嗆一次。出完牌的人不會再輪到：改成牌權繞過他的座位時恢復
  refreshTaunts(from, to, order = []) {
    const { seats } = this.d, n = seats.length;
    if (from === to || !Number.isInteger(to)) return;
    seats.forEach((pid, i) => {
      const passed = Number.isInteger(from) && order.includes(i) && (i - from + n) % n <= (to - from + n) % n && i !== from;
      const m = (i === to || passed) && this.member(pid); if (m) m.taunted = false;
    });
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
  after(now, before, events, by, action) {
    const d = this.d, v = this.byId[d.game].view(d.state, 0);
    d.turnAt = now; // 只有成功的動作會走到這裡，重新計算發呆時間
    if (before) this.refreshTaunts(this.byId[d.game].view(before, 0).turn, v.turn, v.order);
    if (!(action?.type === 'trust' && v.window)) d.step = (d.step ?? 0) + 1;
    if (d.memory) try { remember(d.memory, events, by, action); } catch (e) { console.error(e); d.memory = null; }
    if (d.game === 'bluff') try { watch(this.reads, this.byId.bluff, d.seats, before, d.state, events, this.tempo); } catch (e) { console.error(e); this.reads = freshReads(); }
    if (action?.type !== 'trust' || !v.window) this.blur = false;
    this.busy = now + this.pace * (events ?? []).reduce((ms, x) => ms + (SHOW_MS[x.type] ?? ({ straightflush: SHOW_MS.flush, dragon: SHOW_MS.dragon, fullhouse: SHOW_MS.big, quads: SHOW_MS.big }[x.combo?.type] ?? 0)), 0);
    if (d.tally && d.state.hands) try { feed(d.tally, before, d.state, events); } catch (e) { console.error(e); } // 記錄出錯不可影響牌局
    if (v.phase === 'over') { d.phase = 'over'; this.settle(v.result, now); d.members = d.members.filter(m => !m.gone || d.seats.includes(m.pid)); }
  }
  // 局終通知。先記下「已通知」再呼叫：即使接收端出錯，也不會有第二次
  settle(result, now) {
    const d = this.d; if (d.reported || !d.tally || !d.state.hands || !result) return;
    d.reported = true;
    try { this.onOver?.(this.report(result, now)); } catch (e) { console.error(e); }
  }
  /**
   * 乙的 makeReport（src/tally.js）再補上房間才知道的欄位：
   * { v, gameId 隨機且唯一, game:'bigtwo'|'bluff', mode:玩法 id, finish:'first'|'last', at, ranked, weight, practice:是否單人練習,
   *   players:[{ pid, name, bot:難度|null, ticket:票券|null, rank:名次（1 起，同分同名次）, win, delta:這局得分, left:剩幾張, quit:局終時已退出或離開, f:{事實}, stats:{...f, left, topTier} }] }
   * stats 的事實欄位見 achievements.js 的 FACTS（沒有的當 0）；topTier 是最大單手稀有度 1–6；大老二的 behind 是 0 就代表一路領先。
   * 只留在房主端，不可廣播。
   */
  report(result, now) {
    const d = this.d, { delta } = result, r = makeReport(d.tally, { game: d.game, mode: d.mode, finish: d.rules?.finish ?? 'first', seats: d.seats, result, member: p => this.member(p), at: now });
    const tier = [['straightflush', 6], ['quads', 5], ['fullhouse', 4], ['straight', 3], ['flush', 3], ['triple', 2], ['ministraight', 2], ['twopair', 2]];
    return { ...r, practice: !!this.practice, players: r.players.map((p, i) => ({ ...p, ticket: this.member(p.pid)?.ticket ?? null, rank: 1 + delta.filter(x => x > delta[i]).length, stats: { ...p.f, left: p.left, topTier: tier.find(([k]) => p.f[k])?.[1] ?? (d.game === 'bigtwo' ? 1 : 0) } })) };
  }
  // 由系統代打的人：退出這局，或斷線超過寬限
  away(m, now) { return !!m && (m.quit || (!m.connected && now - m.lostAt >= GRACE_MS)); }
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
    if (t) { const before = d.state; d.state = t.state; this.after(now, before, t.events); return { events: t.events || [] }; }
    const v = e.view(d.state, 0), m = this.member(d.seats[v.turn]);
    // 補牌：真人超過時限、斷線或退出就自動領（兩個人各自算，不必等輪到）；電腦走平常的思考流程
    const late = v.refill?.find(({ player }) => { const x = this.member(d.seats[player]); return !x?.bot && (this.away(x, now) && now - d.turnAt >= PROXY_MS || now - (d.refillAt ?? d.turnAt) >= CLAIM_MS); });
    if (late) { const r = this.apply(late.player, { type: 'claim' }, now); return r.ok ? r : null; }
    const proxy = x => this.away(x, now), bots = this.tickBots(e, v, now); if (bots) return bots;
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
      t: 'lobby', tauntUsed: !!this.member(pid)?.taunted, practice: this.practice, code: d.code, phase: d.phase, me: pid, hostId: d.hostId, seats: d.seats,
      members: d.members.map(m => ({ pid: m.pid, name: m.name, avatar: m.avatar, connected: m.connected, gone: !!m.gone, quit: !!m.quit && d.phase === 'playing', bot: m.bot ?? null, profile: m.profile ?? null })), // 絕不放 ticket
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
    if (this.member(pid)?.quit) v = { ...v, hand: [], ...(v.fresh && { fresh: [] }), quit: v.phase === 'playing', mustInclude: null, canPass: false, ...('canChallenge' in v && { canChallenge: false, allowedClaims: [] }) };
    if (!v.window) return { t: 'view', view: v };
    const { until, ...w } = v.window;
    return { t: 'view', view: { ...v, window: { ...w, remaining: Math.max(0, until - now) } } };
  }
}
