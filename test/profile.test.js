import test from 'node:test';
import assert from 'node:assert/strict';
import { createApi, memoryStore, Conflict } from '../api/_profile.js';
import { ACHIEVEMENTS, FACTS, FRAMES, TITLES, achievement, applyReport, levelOf, needText, newProfile, normalize, tidyName, xpFor } from '../src/achievements.js';
import { feed, makeReport, newTally, reportFor } from '../src/tally.js';
import bigtwo from '../src/engine/bigtwo.js';
import bluff from '../src/engine/bluff.js';

const DAY = 864e5, T0 = Date.UTC(2026, 11, 25, 4), copy = x => JSON.parse(JSON.stringify(x));
let serial = 0;
// ---- 產生報告：w 是贏家的位置；f 是第一位玩家的事實 ----
function rep({ game = 'bigtwo', n = 2, w = 0, bots = [], f = {}, finish = 'first', at = T0, quit = [], pids } = {}) {
  const players = Array.from({ length: n }, (_, i) => ({ pid: pids?.[i] ?? i + 1, name: `P${i}`, bot: bots[i] ?? null, quit: quit.includes(i), win: i === w, delta: i === w ? 5 * (n - 1) : -5, left: i === w ? 0 : 5, f: i ? {} : f }));
  if (finish === 'last') { let k = 1; for (const p of players) p.delta = p.win ? n - 1 : n - 1 - 2 * k++; }
  return { v: 1, gameId: `game-${String(++serial).padStart(14, '0')}`, game, mode: 'classic', finish, at, ranked: players.filter(p => !p.bot).length > 1, weight: 1, players };
}
const me = (p = {}) => normalize({ ...newProfile({ id: 'ab'.repeat(16), name: '阿明' }), ...p });
const got = (r, p, pid = 1) => applyReport(p ?? me(), r, pid).unlocked;

// ---- 成就：每一個都有會觸發與不會觸發的案例 ----
const prog = (id, progress) => me({ achievements: { [id]: { at: null, progress } } }), streak = n => me({ stats: { games: n, wins: n, streak: n, bestStreak: n } });
const CASES = {
  first_game: [[rep()], [rep({ quit: [0] })]],
  first_win: [[rep()], [rep({ w: 1 })]],
  first_full: [[rep({ f: { fullhouse: 1 } })], [rep({ f: { straight: 1 } })]],
  straight10: [[rep({ f: { straight: 1 } }), prog('straight10', 9)], [rep({ f: { straight: 1 } }), prog('straight10', 8)]],
  quads1: [[rep({ f: { quads: 1 } })], [rep({ f: { fullhouse: 1 } })]],
  quads_single: [[rep({ f: { quadsOnSingle: 1 } })], [rep({ f: { quads: 1 } })]],
  sflush1: [[rep({ f: { straightflush: 1 } })], [rep({ f: { quads: 1 } })]],
  sf_quads: [[rep({ f: { sfOnQuads: 1 } })], [rep({ f: { straightflush: 1 } })]],
  last_full: [[rep({ f: { lastFull: 1 } })], [rep({ w: 1, f: { lastFull: 1 } })]],
  one_left: [[rep({ w: 1, f: { atOne: 1 } })], [rep({ w: 0, f: { atOne: 1 } })]],
  snatch: [[rep({ f: { rivalLeft: 1 } })], [rep({ f: { rivalLeft: 2 } })]],
  no_pass: [[rep({ f: { passes: 0 } })], [rep({ f: { passes: 1 } })]],
  comeback26: [[rep({ f: { behind: 10 } })], [rep({ n: 3, f: { behind: 10 } })]],
  crush: [[rep({ n: 3, f: { rivalLeft: 10 } })], [rep({ n: 2, f: { rivalLeft: 26 } })]],
  catch1: [[rep({ game: 'bluff', f: { caught: 1 } })], [rep({ game: 'bluff', f: { wrong: 1 } })]],
  catch50: [[rep({ game: 'bluff', f: { caught: 2 } }), prog('catch50', 48)], [rep({ game: 'bluff', f: { caught: 1 } }), prog('catch50', 48)]],
  liar5: [[rep({ game: 'bluff', f: { fooledRun: 5, lies: 5 } })], [rep({ game: 'bluff', f: { fooledRun: 4, fooled: 9 } }), prog('liar5', 4)]],
  honest_win: [[rep({ game: 'bluff' })], [rep({ game: 'bluff', f: { lies: 1 } })]],
  bait10: [[rep({ game: 'bluff', f: { baited: 1 } }), prog('bait10', 9)], [rep({ game: 'bluff', f: { baited: 1 } })]],
  quad_drop: [[rep({ game: 'bluff', f: { quadSets: 1 } })], [rep({ game: 'bluff' })]],
  big_take: [[rep({ game: 'bluff', f: { maxTake: 20 } })], [rep({ game: 'bluff', f: { maxTake: 19 } })]],
  take_win: [[rep({ game: 'bluff', f: { maxTake: 15 } })], [rep({ game: 'bluff', w: 1, f: { maxTake: 15 } })]],
  last_lie: [[rep({ game: 'bluff', f: { lastLie: 1 } })], [rep({ game: 'bluff', f: { lies: 3 } })]],
  streak3: [[rep(), streak(2)], [rep({ w: 1 }), streak(2)]],
  streak7: [[rep(), streak(6)], [rep(), streak(5)]],
  hard_win: [[rep({ bots: [null, 'hard'] })], [rep({ bots: [null, 'normal'] })]],
  games100: [[rep(), prog('games100', 99)], [rep({ bots: [null, 'hard'] }), prog('games100', 99)]],
};
test('成就：清單完整，每個都有觸發與不觸發案例', async t => {
  assert.ok(ACHIEVEMENTS.length >= 24); assert.equal(new Set(ACHIEVEMENTS.map(a => a.id)).size, ACHIEVEMENTS.length);
  assert.deepEqual(Object.keys(CASES).sort(), ACHIEVEMENTS.map(a => a.id).sort());
  for (const a of ACHIEVEMENTS) await t.test(a.id, () => {
    assert.ok(a.name && [...a.name].length <= 8 && a.desc && a.rarity >= 1 && a.rarity <= 6 && a.goal >= 1);
    const [yes, no] = CASES[a.id]; assert.ok(got(...yes).includes(a.id), '應該解鎖'); assert.ok(!got(...no).includes(a.id), '不該解鎖');
    const again = applyReport(applyReport(yes[1] ?? me(), yes[0], 1).profile, yes[0], 1); assert.ok(!again.unlocked.includes(a.id), '不會重複解鎖');
  });
});
test('單人練習只拿得到標了 solo 的成就，也不算戰績', () => {
  const f = Object.fromEntries(Object.entries(FACTS).map(([k, v]) => [k, v]));
  for (const game of ['bigtwo', 'bluff']) for (const w of [0, 1]) {
    const r = applyReport(me(), rep({ game, w, bots: [null, 'hard'], f }), 1);
    assert.ok(r.unlocked.every(id => achievement(id).solo), r.unlocked.join()); assert.equal(r.profile.stats.games, 0); assert.equal(r.profile.stats.solo.games, 1);
  }
});
test('稱號與名片框：數量、條件與解鎖', () => {
  assert.equal(TITLES.length, 12); assert.deepEqual(FRAMES.map(f => f.id), ['ab', 'ac']);
  for (const x of [...TITLES, ...FRAMES]) assert.ok(needText(x.need));
  const p = me(); assert.deepEqual(p.unlocked, { titles: ['rookie'], frames: ['ab', 'ac'] });
  const all = me({ xpTotal: 1e6, stats: { games: 100, wins: 50 }, achievements: Object.fromEntries(ACHIEVEMENTS.map(a => [a.id, { at: 1, progress: a.goal }])) });
  assert.equal(all.unlocked.titles.length, 12);
  assert.equal(me({ title: 'bloom' }).title, 'rookie'); assert.equal(me({ title: 'bloom', achievements: { sflush1: { at: 1, progress: 1 } } }).title, 'bloom');
  assert.equal(me({ frame: 'ac' }).frame, 'ac'); assert.equal(me().frame, 'ab');
});
test('舊存檔：段位、背景、段位外框讀得進來，欄位丟掉，其餘不變', () => {
  const p = me({ rp: 1200, peak: 1300, tier: 'legend', theme: 'aurora', frame: 'gold', title: 'legend', badges: ['legend', 'first_game'], stats: { games: 9, wins: 4 }, achievements: { legend: { at: 1, progress: 1 }, first_game: { at: 1, progress: 1 } } });
  for (const k of ['rp', 'peak', 'tier', 'theme']) assert.ok(!(k in p), k);
  assert.deepEqual([p.frame, p.title, p.badges, p.stats.wins, Object.keys(p.achievements)], ['ab', 'rookie', ['first_game'], 4, ['first_game']]);
});
const owned = (...ids) => Object.fromEntries(ids.map(id => [id, { at: 1, progress: achievement(id).goal }]));
test('名片徽章：沒挑過就放最稀有的 3 枚', () => {
  const achievements = owned('first_game', 'quads1', 'sflush1', 'first_win', 'no_pass');
  const p = me({ achievements, badges: [] }); // 舊存檔沒挑過就是空清單
  assert.deepEqual([p.badges, p.bare, p.shown], [[], false, ['no_pass', 'sflush1', 'quads1']]);
  assert.deepEqual(me({ achievements, badges: ['first_game'] }).shown, ['first_game'], '挑過的照挑的');
  assert.deepEqual(me({ achievements, badges: [], bare: true }).shown, [], '自己全部拿掉');
  assert.equal(me({ achievements, badges: ['first_game'], bare: true }).bare, false);
  assert.deepEqual(me({ achievements: owned('first_game') }).shown, ['first_game']); assert.deepEqual(me().shown, []);
  assert.deepEqual(me({ achievements: { quads1: { at: null, progress: 1 } } }).shown, [], '沒解鎖的不算');
});
test('等級', () => {
  assert.deepEqual(levelOf(0), { level: 1, xp: 0, xpNext: 60 }); assert.equal(levelOf(59).level, 1); assert.equal(levelOf(60).level, 2); assert.equal(levelOf(1e9).level, 99); assert.ok(xpFor(5) > xpFor(4));
});
test('退出的人：代打贏了也不算，連勝中斷', () => {
  const r = applyReport(streak(2), rep({ quit: [0], f: { fullhouse: 1 } }), 1); assert.equal(r.win, false); assert.equal(r.profile.stats.streak, 0); assert.equal(r.profile.stats.games, 3); assert.deepEqual(r.unlocked, []); assert.equal(r.xpGain, 0);
});
test('normalize：壞資料、過大數值、原型污染與名字', () => {
  for (const x of [null, 1, 'x', [], { stats: 5, achievements: [], badges: {} }, { xpTotal: -5 }, JSON.parse('{"__proto__":{"xpTotal":900}}')]) { const p = normalize(x); assert.equal(p.xpTotal, 0); assert.equal(p.level, 1); }
  assert.equal(normalize({ stats: { games: 1, wins: 50 } }).stats.wins, 1);
  assert.equal(tidyName('\u202e壞\u200b人\u0000 \n'), '壞人'); assert.equal([...tidyName('😀'.repeat(50))].length, 10); assert.equal(tidyName({}), '');
  assert.equal(me().tag, `阿明#${me().no}`); assert.match(me().no, /^\d{4}$/);
});

// ---- 統計：用真的引擎跑 ----
const lay = (hands, turn = 0, extra) => ({ ...bigtwo.create({ playerCount: hands.length, rules: { finish: 'first' }, rng: Math.random }), hands, turn, mustInclude: null, pending: [], ...extra });
function run(e, s, steps) { const t = newTally(s.hands.length); feed(t, null, s, []); for (const [p, a, now = 0] of steps) { const r = p === null ? e.tick(s, now) : e.act(s, p, a, now); assert.ok(r && r.ok !== false, r?.error); feed(t, s, r.state, r.events); s = r.state; } return { t, s }; }
const play = (...cards) => ({ type: 'play', cards }), PASS = { type: 'pass' };
test('統計：大老二', () => {
  let { t, s } = run(bigtwo, lay([['4C', '4D', '4H', '4S', '9C', '3D', '3H', '3S', '6C', '6D'], ['KH', '8C']], 1), [[1, play('KH')], [0, play('4C', '4D', '4H', '4S', '9C')], [1, PASS], [0, play('3D', '3H', '3S', '6C', '6D')]]);
  assert.equal(s.phase, 'over'); assert.deepEqual(t.f[0], { behind: 9, quads: 1, quadsOnSingle: 1, fullhouse: 1, lastFull: 1, rivalLeft: 1 }); assert.deepEqual(t.f[1], { passes: 1, atOne: 1 });
  const r = makeReport(t, { game: 'bigtwo', mode: 'classic', finish: 'first', seats: [7, 9], result: s.result, member: pid => ({ name: `n${pid}`, bot: pid === 9 ? 'hard' : null }), at: 5 });
  assert.equal(r.ranked, false); assert.equal(r.players[0].win, true); assert.equal(r.players[0].delta + r.players[1].delta, 0); assert.deepEqual(reportFor(r, 9).players[0].f, {}); assert.equal(reportFor(r, 7).players[0].f.quads, 1);
  ({ t } = run(bigtwo, lay([['4C', '4D', '4H', '4S', '9C', '5S'], ['5H', '6H', '7H', '8H', '9H', '8C']]), [[0, play('4C', '4D', '4H', '4S', '9C')], [1, play('5H', '6H', '7H', '8H', '9H')]])); assert.equal(t.f[1].sfOnQuads, 1);
});
test('統計：吹牛', () => {
  const base = bluff.create({ playerCount: 2, rules: {}, rng: Math.random }), lay2 = (a, b) => ({ ...base, hands: [a, b], turn: 0, leader: 0, claim: null, discard: [], gone: {}, notices: [], order: [], phase: 'playing', result: null });
  const say = (claim, ...cards) => ({ type: 'play', cards, claim }), TRUST = { type: 'trust' }, GRAB = { type: 'challenge' };
  let { t } = run(bluff, lay2(['3C', '4C', '5C'], ['9C', '9D', 'KC']), [[0, say('9', '3C')], [1, TRUST], [1, say('9', '9C')], [0, GRAB], [1, say('9', '9D')], [0, TRUST], [0, say('9', '4C')], [1, GRAB]]);
  assert.deepEqual([t.f[0].lies, t.f[0].fooled, t.f[0].wrong, t.f[0].busted, t.f[0].fooledRun, t.f[0].maxTake], [2, 1, 1, 1, 1, 2]); assert.deepEqual([t.f[1].baited, t.f[1].caught, t.f[1].lies ?? 0], [1, 1, 0]);
  let s; ({ t, s } = run(bluff, lay2(['3C'], ['9C', '9D']), [[0, say('9', '3C')], [null, null, 1e9]])); assert.equal(s.phase, 'over'); assert.equal(t.f[0].lastLie, 1); assert.equal(t.f[0].fooledRun, 1);
  const q = { ...lay2(['3C', '4C'], ['9C', '9D', '9H', 'KC']), pile: ['9S'], claim: '9' }; ({ t } = run(bluff, q, [[0, say('9', '3C')], [1, TRUST], [1, say('9', '9C')], [0, TRUST], [0, say('9', '4C')], [1, GRAB]])); assert.ok(t.f[0].maxTake >= 4);
});

// ---- API ----
const CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
let ids = 0;
const person = (name = '阿明') => { const n = ++ids; return { id: n.toString(16).padStart(8, '0').repeat(4), code: Array.from({ length: 16 }, (_, i) => CHARS[(n * 7 + i * i * 3 + (n >> i)) % 31]).join(''), name }; };
function rig({ store = memoryStore(), limits } = {}) {
  const c = { t: T0, store, api: null, ip: 0 }; c.boot = () => createApi({ store, now: () => c.t, limits }); c.api = c.boot();
  c.raw = (body, { api = c.api, headers = {}, method = 'POST', url = 'http://x.test/api/profile' } = {}) => api(new Request(url, { method, headers: { 'content-type': 'application/json', 'x-real-ip': `10.0.${c.ip >> 8}.${c.ip++ & 255}`, ...headers }, ...(method === 'POST' && { body: typeof body === 'string' ? body : JSON.stringify(body) }) }));
  c.call = async (body, o) => { const r = await c.raw(body, o); return { status: r.status, ...await r.json() }; };
  c.ticket = async (p, o) => { const r = await c.call({ op: 'ticket', ...p }, o); assert.ok(r.ok, r.error); return r.ticket; };
  c.send = async (who, r, o) => { const tickets = {}; for (let i = 0; i < who.length; i++) if (who[i]) tickets[i + 1] = typeof who[i] === 'string' ? who[i] : await c.ticket(who[i], o); return c.call({ op: 'report', now: c.t, reports: [{ report: r, tickets }] }, o); };
  c.board = async () => { const r = await c.raw(null, { method: 'GET', url: 'http://x.test/api/profile?op=leaderboard' }); return { headers: r.headers, ...await r.json() }; };
  c.db = () => JSON.parse(store.files.get('db.json'));
  return c;
}
test('第一次啟動建立資料庫；票券不寫入；打完一局三人都有戰績', async () => {
  const c = rig(), P = [person('阿明'), person('小美'), person('大華')], tickets = {};
  for (const [i, p] of P.entries()) tickets[i + 1] = await c.ticket(p);
  assert.equal(c.store.writes, 1); assert.equal(c.db().use.n, 1);
  const r = await c.call({ op: 'report', now: c.t, reports: [{ report: rep({ n: 3, w: 1 }), tickets }] });
  assert.ok(r.ok && r.results[0].ranked); assert.equal(r.results[0].players.length, 3); assert.equal(r.results[0].players[1].profile.stats.wins, 1); assert.equal(c.store.writes, 2, '一局只寫一次'); assert.equal(c.store.reads, 1);
  const g = await c.call({ op: 'get', ...P[1] }); assert.equal(g.profile.stats.wins, 1); assert.equal(g.profile.tag.split('#')[0], '小美'); assert.equal(g.rank, 1); assert.equal(g.total, 3); assert.equal(g.seen.length, 1);
  assert.equal((await c.call({ op: 'get', ...person() })).profile, null);
});
test('回應沒有密鑰、雜湊與內部 id；票券看不出 id', async () => {
  const c = rig(), a = person('甲'), b = person('乙'), out = [];
  out.push(await c.ticket(a), await c.send([a, b], rep()), await c.call({ op: 'get', ...a }), await c.board(), await c.call({ op: 'save', ...a, card: { avatar: 'a3' } }), await c.send([a, b], rep()));
  const text = JSON.stringify(out) + Buffer.from(out[0], 'base64url').toString('latin1'), d = c.db();
  for (const x of [d.secret, a.id, b.id, a.code, b.code, d.players[a.id].h, d.players[b.id].h]) assert.ok(!text.includes(x));
  assert.ok(!JSON.stringify(d).includes(a.code), '存檔只有救援碼的雜湊');
  assert.equal((await c.call({ op: 'recover', code: a.code })).id, a.id, '只有本人拿得到自己的 id');
});
test('票券：偽造、改過、過期、同一人兩張、別人的資料庫', async () => {
  const c = rig(), a = person('甲'), b = person('乙'), ta = await c.ticket(a), tb = await c.ticket(b), flip = tb.slice(0, 60) + (tb[60] === 'A' ? 'B' : 'A') + tb.slice(61);
  const other = rig(), foreign = await other.ticket(b);
  for (const bad of ['x'.repeat(100), flip, foreign, 5, null, {}, 'A'.repeat(9999)]) {
    const r = await c.call({ op: 'report', now: c.t, reports: [{ report: rep(), tickets: { 1: ta, 2: bad } }] });
    assert.equal(r.results[0].ranked, false, '只有一位有效就不計排行'); assert.equal(r.results[0].players[0].profile.stats.games, 0);
  }
  assert.equal((await c.call({ op: 'report', reports: [{ report: rep(), tickets: { 1: flip, 2: foreign } }] })).results[0].code, 'ticket');
  assert.equal((await c.call({ op: 'report', now: c.t, reports: [{ report: rep(), tickets: { 1: ta, 2: ta } }] })).results[0].ranked, false);
  assert.equal((await c.board()).total, 0);
  c.t += 13 * 3600e3; assert.equal((await c.call({ op: 'report', now: c.t, reports: [{ report: rep({ at: c.t }), tickets: { 1: ta, 2: tb } }] })).results[0].code, 'ticket', '12 小時後結束的牌局不認');
  const late = await c.call({ op: 'report', now: c.t, reports: [{ report: rep({ at: T0 + 3600e3 }), tickets: { 1: ta, 2: tb } }] }); assert.ok(late.results[0].ranked, '票券有效時打完、之後才補送，算數');
  c.t += 8 * DAY; assert.equal((await c.call({ op: 'report', now: c.t, reports: [{ report: rep({ at: T0 }), tickets: { 1: ta, 2: tb } }] })).results[0].ok, false, '超過 7 天不收');
});
test('裝置時鐘不準也能存', async () => {
  const c = rig(), a = person(), b = person(), tickets = { 1: await c.ticket(a), 2: await c.ticket(b) };
  for (const off of [-3 * DAY, 3 * DAY]) assert.ok((await c.call({ op: 'report', now: c.t + off, reports: [{ report: rep({ at: c.t + off - 5000 }), tickets }] })).results[0].ranked);
});
test('同一局送兩次只算一次；單人練習也是', async () => {
  const c = rig(), a = person(), b = person(), r = rep(), s = rep({ bots: [null, 'easy'] });
  await c.send([a, b], r); const again = await c.send([a, b], r); assert.ok(again.results[0].dup); assert.equal(again.results[0].players[0].profile.stats.games, 1);
  await c.send([a], s); const w = c.store.writes; assert.ok((await c.send([a], s)).results[0].dup); assert.equal(c.store.writes, w, '重複的不寫入'); assert.equal(c.db().players[a.id].stats.solo.games, 1); assert.equal(c.db().games.length, 1);
});
test('gameId 只留最近 500 個', async () => {
  const c = rig({ limits: { games: 5 } }), a = person(), b = person(); for (let i = 0; i < 8; i++) await c.send([a, b], rep()); assert.equal(c.db().games.length, 5);
});
test('衝突：兩個執行個體同時寫，一筆都不會少', async () => {
  const c = rig(), other = c.boot(), P = Array.from({ length: 24 }, (_, i) => person(`P${i}`)); await c.ticket(P[0]); await c.ticket(P[1], { api: other });
  await Promise.all(Array.from({ length: 12 }, (_, i) => c.send([P[i * 2], P[i * 2 + 1]], rep(), { api: i % 2 ? other : c.api }).then(r => assert.ok(r.results[0].ranked))));
  assert.equal(Object.keys(c.db().players).length, 24); assert.equal(c.db().games.length, 12);
});
test('衝突：寫入前被別人搶先，重讀後兩邊都保留，次數也算進去', async () => {
  const store = memoryStore(), c = rig({ store }), rival = c.boot(), [a, b, x, y] = [1, 2, 3, 4].map(() => person()), write = store.write.bind(store); await c.send([a, b], rep()); await c.ticket(x, { api: rival });
  let once = true; store.write = async (n, t, o) => { if (once && n === 'db.json') { once = false; await c.send([x, y], rep(), { api: rival }); } return write(n, t, o); };
  const before = c.db().use.n; await c.send([a, b], rep()); const d = c.db();
  assert.equal(d.players[a.id].stats.games, 2); assert.equal(d.players[x.id].stats.games, 1); assert.equal(d.games.length, 3); assert.equal(d.use.n, before + 3, '失敗的那次也算');
  store.write = async () => { throw new Conflict(); }; const r = await c.send([a, b], rep()); assert.equal(r.status, 503); assert.ok(r.later);
});
test('寫入結果不明（其實已寫入）時，重送不會算兩次', async () => {
  const c = rig(), a = person(), b = person(), write = c.store.write.bind(c.store), r = rep(); await c.send([a, b], rep());
  c.store.write = async (...x) => { await write(...x); throw new Error('timeout'); }; const bad = await c.send([a, b], r); assert.equal(bad.ok, false); assert.ok(bad.later);
  c.store.write = write; assert.ok((await c.send([a, b], r)).results[0].dup); assert.equal(c.db().players[a.id].stats.games, 2);
});
test('同時進來的報告併成一次寫入', async () => {
  const c = rig(), P = Array.from({ length: 10 }, () => person()), T = await Promise.all(P.map(p => c.ticket(p))), w = c.store.writes;
  await Promise.all([0, 2, 4, 6, 8].map(i => c.send([T[i], T[i + 1]], rep()))); assert.ok(c.store.writes - w <= 2); assert.equal(c.db().games.length, 5);
});
test('額度將滿：回 later，不寫入；刪除仍可以；下個月恢復', async () => {
  const c = rig(), a = person(), b = person(); await c.send([a, b], rep());
  const d = c.db(); d.use = { ...d.use, n: 1700 }; c.store.files.set('db.json', JSON.stringify(d)); c.api = c.boot(); const w = c.store.writes, r = rep();
  const x = await c.send([a, b], r); assert.deepEqual([x.ok, x.later, x.status], [false, true, 200]); assert.ok((await c.call({ op: 'save', ...a, card: { avatar: 'a5' } })).later); assert.equal(c.store.writes, w);
  assert.ok((await c.call({ op: 'get', ...a })).ok, '讀取不受影響'); assert.ok((await c.call({ op: 'delete', ...b })).ok);
  c.t = Date.UTC(2027, 0, 1, 1); assert.ok((await c.send([a, person()], rep({ at: c.t }))).results[0].ranked); assert.ok(c.db().use.n < 5); assert.equal(c.db().use.month, '2027-01');
  const e = rig({ limits: { writesDay: 3 } }); await e.send([a, b], rep()); assert.ok((await e.send([a, b], rep())).ok); assert.ok((await e.send([a, b], rep())).later, '單日上限'); e.t += DAY; assert.ok((await e.send([a, b], rep({ at: e.t }))).ok);
});
test('壞掉的 JSON 絕不覆寫', async () => {
  for (const bad of ['', '{', '[]', '{}', 'null', '{"v":1,"players":{}}']) {
    const store = memoryStore(); store.files.set('db.json', bad); const c = rig({ store }), a = person();
    for (const op of [{ op: 'ticket', ...a }, { op: 'get', ...a }, { op: 'delete', ...a }, { op: 'save', ...a, card: {} }, { op: 'recover', code: a.code }]) { const r = await c.call(op); assert.equal(r.ok, false); assert.equal(r.status, 503); }
    assert.equal(store.files.get('db.json'), bad); assert.equal(store.writes, 0); assert.equal((await c.board()).ok, false);
  }
  const c = rig(), a = person(), b = person(); await c.send([a, b], rep()); c.store.files.delete('db.json'); c.t += 3600e3; assert.equal((await c.call({ op: 'get', ...a })).ok, false, '用到一半不見了，也不可重新建立'); assert.ok(!c.store.files.has('db.json'));
});
test('備份：每天第一次寫入留一份，輪替 7 個檔名，算進額度', async () => {
  const c = rig(), a = person(), b = person(); await c.send([a, b], rep());
  for (let i = 0; i < 9; i++) { c.t += DAY; const n = c.db().use.n, m = c.db().use.month, old = c.store.files.get('db.json'); await c.send([a, b], rep({ at: c.t })); if (c.db().use.month === m) assert.equal(c.db().use.n, n + 2); assert.ok([...c.store.files.values()].includes(old)); await c.send([a, b], rep({ at: c.t })); }
  assert.equal([...c.store.files.keys()].filter(k => k.startsWith('backup-')).length, 7);
});
test('報告驗證', async () => {
  const c = rig(), a = person(), b = person(), bad = async (change, o) => { const r = rep(o); change(r); const x = await c.send([a, b], r); assert.equal(x.results?.[0].ok ?? x.ok, false, change.toString()); };
  await c.ticket(a); const w = c.store.writes;
  for (const f of [r => { r.players.pop(); }, r => { r.players[0].delta = 99; }, r => { r.players[1].win = true; }, r => { r.players[0].win = false; }, r => { r.players[0].pid = 2; }, r => { r.gameId = '短'; }, r => { r.game = 'x'; }, r => { r.mode = '<b>'; }, r => { r.at = 'x'; }, r => { r.players[0].delta = 5000.5; }, r => { r.players = 'x'; }, r => { r.players[1].bot = 'god'; }, r => { r.players[0].delta = 9999; r.players[1].delta = -9999; }, r => { r.v = 2; }]) await bad(f);
  await bad(() => {}, { n: 5 }); await bad(r => { [r.players[0].delta, r.players[1].delta] = [2, 0]; r.players[2].delta = -2; r.players[1].delta = 1; r.players[2].delta = -3; }, { n: 3, finish: 'last' });
  for (const x of [{ op: 'report' }, { op: 'report', reports: [] }, { op: 'report', reports: Array(21).fill({}) }]) assert.equal((await c.call(x)).ok, false);
  assert.equal(c.store.writes, w);
  assert.ok((await c.send([a, b], rep({ n: 2, finish: 'last' }))).results[0].ranked);
  await c.send([a, b], rep({ f: { quads: 1e9, straight: -5, fullhouse: 'x', __proto__: 1, evil: 5 } })); const s = c.db().players[a.id]; assert.equal(s.stats.bigtwo.quads, FACTS.quads); assert.equal(s.stats.bigtwo.fullhouse, 0); assert.ok(!JSON.stringify(s).includes('evil'));
});
test('防刷分：同一批人當天越打越少，隔天恢復', async () => {
  const c = rig(), a = person(), b = person(), w = []; for (let i = 0; i < 22; i++) w.push((await c.send([a, b], rep())).results[0].weight);
  assert.deepEqual([w[0], w[5], w[6], w[11], w[12], w[19], w[20], w[21]], [1, 1, .5, .5, .25, .25, 0, 0]); assert.equal(c.db().players[a.id].stats.games, 22);
  c.t += DAY; assert.equal((await c.send([a, b], rep({ at: c.t }))).results[0].weight, 1); c.t += 20 * DAY; await c.send([a, b], rep({ at: c.t })); assert.equal(Object.keys(c.db().pairs).length, 1, '舊的計數會清掉');
});
test('人數上限：淘汰最久沒玩、場數最少的；每日新玩家有上限', async () => {
  const c = rig({ limits: { players: 4 } }), old = [person('老手'), person('老友')], once = [person('路人'), person('過客')];
  for (let i = 0; i < 15; i++) await c.send(old, rep()); c.t += 5 * DAY; await c.send(once, rep({ at: c.t })); c.t += DAY; await c.send([person(), person()], rep({ at: c.t }));
  const d = c.db(); assert.equal(Object.keys(d.players).length, 4); assert.ok(old.every(p => d.players[p.id])); assert.ok(once.every(p => !d.players[p.id]));
  const e = rig({ limits: { newPerDay: 2 } }); await e.send([person(), person()], rep()); assert.equal((await e.send([person(), person()], rep())).results[0].ok, false);
});
test('save：沒解鎖的不能用；未知玩家不寫入；沒變化不寫入', async () => {
  const c = rig(), a = person('甲'), b = person(); let w = (await c.ticket(a), c.store.writes); assert.equal((await c.call({ op: 'save', ...a, card: { avatar: 'a2' } })).profile, null); assert.equal(c.store.writes, w);
  await c.send([a, b], rep({ f: { fullhouse: 1 } }));
  const r = await c.call({ op: 'save', ...a, card: { name: '  新名字\u202e ', avatar: 'a7', title: 'legend', frame: 'ac', theme: 'aurora', badges: ['first_full', 'legend', 'first_full', 'x'], hide: false, rp: 9999, stats: { games: 9 } } });
  assert.deepEqual([r.profile.name, r.profile.avatar, r.profile.title, r.profile.frame, r.profile.theme, r.profile.badges, r.profile.stats.games], ['新名字', 'a7', 'rookie', 'ac', undefined, ['first_full'], 1]);
  w = c.store.writes; await c.call({ op: 'save', ...a, card: { name: '新名字', avatar: 'a7' } }); assert.equal(c.store.writes, w);
  await c.send([await c.ticket({ ...a, name: '更新' }), b], rep()); assert.equal(c.db().players[a.id].name, '更新', '票券帶的新名字會更新');
  assert.equal((await c.call({ op: 'save', ...a, code: b.code, card: {} })).status, 401); assert.equal((await c.call({ op: 'ticket', ...a, code: b.code })).status, 401);
});
test('排行榜：排序、隱藏、快取標頭、只有真人牌局', async () => {
  const c = rig(), a = person('甲'), b = person('乙'), s = person('練習'); await c.send([a, b], rep()); await c.send([a, b], rep()); await c.send([s], rep({ bots: [null, 'hard'] }));
  let r = await c.board(); assert.deepEqual(r.rows.map(x => x.name), ['甲', '乙']); assert.equal(r.rows[0].rank, 1); assert.match(r.headers.get('vercel-cdn-cache-control'), /max-age=60/); assert.ok(!('id' in r.rows[0]));
  await c.call({ op: 'save', ...a, card: { hide: true } }); r = await c.board(); assert.deepEqual(r.rows.map(x => x.name), ['乙']); assert.equal((await c.call({ op: 'get', ...a })).rank, null);
  assert.equal((await c.raw(null, { method: 'GET', url: 'http://x.test/api/profile?op=leaderboard&x=1' })).status, 404, '不能用多餘的參數繞過快取'); assert.equal((await c.raw(null, { method: 'GET', url: 'http://x.test/api/profile?op=get' })).status, 404);
});
test('救援：大小寫與分隔都可以，錯的找不到，換裝置接續', async () => {
  const c = rig(), a = person('甲'); await c.send([a, person()], rep()); const typed = a.code.toLowerCase().replace(/(.{4})/g, '$1-');
  const r = await c.call({ op: 'recover', code: typed }); assert.equal(r.id, a.id); assert.equal(r.profile.stats.games, 1);
  assert.equal((await c.call({ op: 'recover', code: person().code })).status, 404); for (const x of ['', 'abc', 5, null, a.code + 'A', '0'.repeat(16)]) assert.equal((await c.call({ op: 'recover', code: x })).ok, false);
});
test('刪除：資料沒了，舊票券也不能復活', async () => {
  const c = rig(), a = person('甲'), b = person(), t = await c.ticket(a); await c.send([t, b], rep());
  assert.equal((await c.call({ op: 'delete', ...a, code: b.code })).status, 401); assert.ok((await c.call({ op: 'delete', ...a })).ok); assert.ok((await c.call({ op: 'delete', ...a })).ok, '再刪一次也算成功');
  assert.ok(!c.store.files.get('db.json').includes(a.id)); assert.equal((await c.send([t, b], rep())).results[0].ranked, false); assert.ok(!c.db().players[a.id]); assert.equal((await c.call({ op: 'get', ...a })).status, 410); assert.ok(!(await c.board()).rows.some(x => x.name === '甲'));
});
test('名字注入與惡意輸入', async () => {
  const c = rig(), evil = '<img src=x onerror=alert(1)>', a = person(evil), b = person('__proto__'); await c.send([a, b], rep());
  const r = (await c.board()).rows; assert.ok(r.every(x => [...x.name].length <= 10)); assert.equal(r[0].name, evil.slice(0, 10));
  assert.equal((await c.call({ op: 'ticket', ...person(' \u200b ') })).ok, false);
  for (const body of ['', '{', '[]', 'null', '5', { op: '__proto__' }, { op: 'constructor' }, { op: 5 }, { op: 'get' }, { op: 'get', id: '__proto__', code: a.code }, { op: 'get', id: {}, code: [] }, { op: 'save', ...a, card: 'x' }, { op: 'report', reports: [null, 5, { report: null }] }]) { const x = await c.call(body); assert.ok(x.status < 500, JSON.stringify(body)); }
  assert.equal((await c.raw({ op: 'ticket', name: 'x'.repeat(3e5) })).status, 413); assert.equal((await c.raw({ op: 'get' }, { headers: { 'content-type': 'text/plain' } })).status, 415); assert.equal((await c.raw({ op: 'get' }, { headers: { origin: 'https://evil.test' } })).status, 403); assert.notEqual((await c.raw({ op: 'get' }, { headers: { origin: 'http://x.test' } })).status, 403);
  assert.equal((await c.raw(null, { method: 'PUT' })).status, 405); assert.equal({}.xpTotal, undefined);
});
test('速率限制', async () => {
  const c = rig(), a = person(); let last; for (let i = 0; i < 22; i++) last = await c.call({ op: 'recover', code: a.code }, { headers: { 'x-real-ip': '1.2.3.4' } }); assert.equal(last.status, 429); assert.ok(last.later); assert.notEqual((await c.call({ op: 'recover', code: a.code }, { headers: { 'x-real-ip': '1.2.3.5' } })).status, 429);
  c.t += 6 * 60e3; assert.notEqual((await c.call({ op: 'recover', code: a.code }, { headers: { 'x-real-ip': '1.2.3.4' } })).status, 429);
});
test('正式環境不能用測試儲存', () => { process.env.VERCEL = '1'; try { assert.throws(() => memoryStore()); } finally { delete process.env.VERCEL; } });

// ---- 帳號密碼 ----
const PW = 'mango-boat-77', PW2 = 'river_stone_88', auth = (p, x) => ({ id: p.id, key: x.key }), from = ip => ({ headers: { 'x-real-ip': ip } });
async function member(c, user = 'ming_01', p = person('阿明')) { await c.send([p, person()], rep()); const r = await c.call({ op: 'register', ...p, user, pw: PW }); assert.ok(r.ok, r.error); return { p, r }; }
test('註冊、登入：同一份戰績，憑證是裝置金鑰，存檔沒有明文', async () => {
  const c = rig(), { p, r } = await member(c, 'Ming_01'); assert.equal(r.account, 'ming_01'); assert.match(r.key, /^[0-9a-f]{64}$/);
  const x = await c.call({ op: 'login', user: ' MING_01 ', pw: PW }); assert.ok(x.ok, x.error); assert.equal(x.id, p.id); assert.equal(x.profile.stats.games, 1); assert.notEqual(x.key, r.key);
  const text = c.store.files.get('db.json'); for (const s of [PW, r.key, x.key, p.code]) assert.ok(!text.includes(s)); const { pw, dev } = c.db().players[p.id]; for (const s of [pw.k, pw.s, dev[0].h]) assert.ok(!JSON.stringify([r, x]).includes(s));
  for (const a of [auth(p, r), auth(p, x), p]) assert.equal((await c.call({ op: 'get', ...a })).account, 'ming_01', '金鑰與救援碼都有效');
  const t = await c.ticket({ ...auth(p, x), name: '阿明' }); assert.ok((await c.send([t, person()], rep())).results[0].ranked); assert.ok((await c.call({ op: 'save', ...auth(p, x), card: { avatar: 'a4' } })).ok);
  assert.equal((await c.call({ op: 'login', user: 'ming_01', pw: PW })).profile.stats.games, 2, '打牌、存設定後帳號還在'); assert.ok(!JSON.stringify(await c.board()).includes('ming_01'), '帳號名不公開');
});
test('註冊：沒打過牌也可以；重複、格式、弱密碼、重送', async () => {
  const c = rig(), a = person('甲'), b = person('乙'); assert.ok((await c.call({ op: 'register', ...a, user: 'abc', pw: PW })).ok); assert.equal((await c.board()).total, 0);
  assert.equal((await c.call({ op: 'register', ...b, user: 'ABC', pw: PW })).code, 'taken'); assert.ok((await c.call({ op: 'register', ...a, user: 'abc', pw: PW })).ok, '重送算成功'); assert.equal((await c.call({ op: 'register', ...a, user: 'other', pw: PW })).code, 'account'); assert.equal((await c.call({ op: 'register', ...a, user: 'abc', pw: PW2 })).ok, false);
  for (const user of ['ab', 'a'.repeat(17), '中文帳號', 'a b c', '<b>x', '__proto__x!', null, {}]) assert.equal((await c.call({ op: 'register', ...b, user, pw: PW })).code, 'account');
  for (const pw of ['1234567', '12345678', '87654321', 'aaaaaaaa', 'PASSWORD', 'abcdefgh', 'big_name1', 'x'.repeat(101), null, []]) assert.equal((await c.call({ op: 'register', ...b, user: 'big_name1', pw })).code, 'account', String(pw));
});
test('兩個執行個體同時註冊同一個帳號，只有一個成功', async () => {
  const c = rig(), other = c.boot(), a = person(), b = person(); await c.ticket(a); await c.ticket(b, { api: other });
  const r = await Promise.all([c.call({ op: 'register', ...a, user: 'same', pw: PW }), c.call({ op: 'register', ...b, user: 'same', pw: PW }, { api: other })]); assert.equal(r.filter(x => x.ok).length, 1); assert.equal(Object.values(c.db().players).filter(p => p.u === 'same').length, 1);
});
test('帳號不存在與密碼錯誤：回應相同、時間相近', async () => {
  const c = rig(), { p } = await member(c), took = { ming_01: 0, nobody: 0 }, seen = new Set();
  for (let i = 0; i < 4; i++) for (const user of Object.keys(took)) { const t = performance.now(), r = await c.call({ op: 'login', user, pw: `wrong-${i}-pass` }); took[user] += performance.now() - t; seen.add(JSON.stringify(r)); }
  assert.equal(seen.size, 1); const q = took.ming_01 / took.nobody; assert.ok(q > .4 && q < 2.5, `時間比 ${q}`); assert.ok(p);
});
test('別的執行個體剛登入：重讀後認得，不會誤判登出', async () => {
  const c = rig(), other = c.boot(), { p } = await member(c); await c.ticket(person(), { api: other }); const x = await c.call({ op: 'login', user: 'ming_01', pw: PW });
  assert.ok((await c.call({ op: 'get', ...auth(p, x) }, { api: other })).ok); const y = await c.call({ op: 'login', user: 'ming_01', pw: PW }); assert.ok((await c.call({ op: 'save', ...auth(p, y), card: { avatar: 'a8' } }, { api: other })).ok);
  const z = rig({ store: c.store, limits: { fresher: 0 } }); await z.ticket(person()); const w = await c.call({ op: 'login', user: 'ming_01', pw: PW }), r = await z.call({ op: 'get', ...auth(p, w) }); assert.equal(r.code, 'busy', '不能重讀時請對方稍後再試，不可以說已登出'); assert.ok(r.later);
});
test('裝置最多 5 台，最早的先登出', async () => {
  const c = rig(), { p, r } = await member(c), xs = []; for (let i = 0; i < 5; i++) xs.push(await c.call({ op: 'login', user: 'ming_01', pw: PW }));
  assert.equal((await c.call({ op: 'get', ...auth(p, r) })).code, 'logout'); for (const x of xs) assert.ok((await c.call({ op: 'get', ...auth(p, x) })).ok);
});
test('改密碼：要舊密碼或救援碼，其他裝置登出', async () => {
  const c = rig(), { p, r } = await member(c), x = await c.call({ op: 'login', user: 'ming_01', pw: PW });
  assert.equal((await c.call({ op: 'password', ...auth(p, x), old: 'wrong-pass', pw: PW2 })).code, 'login'); assert.equal((await c.call({ op: 'password', ...auth(p, x), pw: PW2 })).ok, false); assert.equal((await c.call({ op: 'password', ...auth(p, x), old: PW, pw: 'ming_01' })).ok, false);
  const y = await c.call({ op: 'password', ...auth(p, x), old: PW, pw: PW2 }); assert.ok(y.ok, y.error); for (const old of [r, x]) assert.equal((await c.call({ op: 'get', ...auth(p, old) })).code, 'logout'); assert.ok((await c.call({ op: 'get', ...auth(p, y) })).ok);
  assert.equal((await c.call({ op: 'login', user: 'ming_01', pw: PW })).code, 'login'); assert.ok((await c.call({ op: 'login', user: 'ming_01', pw: PW2 })).ok);
  const z = await c.call({ op: 'password', rescue: p.code.toLowerCase(), pw: PW }); assert.equal(z.account, 'ming_01'); assert.equal((await c.call({ op: 'get', ...auth(p, y) })).code, 'logout'); assert.ok((await c.call({ op: 'login', user: 'ming_01', pw: PW })).ok);
  assert.equal((await c.call({ op: 'password', rescue: person().code, pw: PW })).status, 404); const n = person(); await c.send([n, person()], rep()); assert.equal((await c.call({ op: 'password', rescue: n.code, pw: PW })).code, 'code');
  const k = await c.call({ op: 'recover', code: p.code }); assert.ok(k.key, '用救援碼找回有帳號的檔案，也發金鑰'); assert.ok((await c.call({ op: 'get', ...auth(p, k) })).ok);
});
test('防猜：只鎖那個網路，跨執行個體有效，只寫一次，15 分鐘後解除', async () => {
  const c = rig(), { p, r } = await member(c), other = c.boot(), w = c.store.writes, go = (pw, ip, api = c.api, user = 'ming_01') => c.call({ op: 'login', user, pw }, { ...from(ip), api });
  for (let i = 0; i < 5; i++) assert.equal((await go('bad-guess-1', '9.9.9.9')).code, 'login'); assert.equal((await go(PW, '9.9.9.9')).code, 'lock', '鎖住後正確的密碼也不行'); for (let i = 0; i < 10; i++) await go('bad-guess-1', '9.9.9.9'); assert.equal(c.store.writes, w + 1);
  assert.equal((await go(PW, '9.9.9.9', other)).code, 'lock', '另一個執行個體也擋'); assert.ok((await go(PW, '8.8.8.8', other)).ok, '本人從別的網路照樣登入'); assert.ok((await c.call({ op: 'get', ...auth(p, r) }, from('9.9.9.9'))).ok, '已登入的不受影響'); assert.ok((await c.call({ op: 'password', rescue: p.code, pw: PW }, from('9.9.9.9'))).ok);
  c.t += 16 * 60e3; assert.ok((await go(PW, '9.9.9.9')).ok);
  const d = rig(); for (let i = 0; i < 5; i++) await d.call({ op: 'login', user: 'ghost', pw: 'bad-guess-1' }, from('7.7.7.7')); assert.equal((await d.call({ op: 'login', user: 'ghost', pw: 'x' }, from('7.7.7.7'))).code, 'lock', '不存在的帳號表現一樣');
});
test('防猜：同時送很多個也只能猜 5 次；換網路猜到上限就停，但不會一直鎖著', async () => {
  const c = rig({ limits: { triesAll: 12, kdf: 99 } }); await member(c); const r = await Promise.all(Array.from({ length: 20 }, () => c.call({ op: 'login', user: 'ming_01', pw: 'bad-guess-1' }, from('6.6.6.6')))); assert.equal(r.filter(x => x.code === 'login').length, 5);
  const spray = async n => { for (let i = 0; i < n; i++) await c.call({ op: 'login', user: 'ming_01', pw: 'bad-guess-1' }, from(`5.5.${i}.1`)); }; await spray(12); assert.equal((await c.call({ op: 'login', user: 'ming_01', pw: PW }, from('1.1.1.1'))).code, 'lock');
  c.t += 16 * 60e3; await spray(30); assert.ok((await c.call({ op: 'login', user: 'ming_01', pw: PW }, from('1.1.1.1'))).ok, '解除後至少有 15 分鐘登得進去');
});
test('防猜：鎖定的寫入每天有上限', async () => {
  const c = rig({ limits: { locksDay: 2 } }); await c.ticket(person()); const w = c.store.writes; for (let u = 0; u < 5; u++) for (let i = 0; i < 6; i++) await c.call({ op: 'login', user: `user_${u}`, pw: 'bad-guess-1' }, from('4.4.4.4')); assert.equal(c.store.writes, w + 2); assert.equal((await c.call({ op: 'login', user: 'user_4', pw: 'x' }, from('4.4.4.4'))).code, 'lock', '沒寫入的也鎖在記憶體');
});
test('刪除連帳號一起刪，帳號名可以再用', async () => {
  const c = rig(), { p, r } = await member(c); assert.ok((await c.call({ op: 'delete', ...auth(p, r) })).ok); assert.ok(!c.store.files.get('db.json').includes('ming_01')); assert.equal((await c.call({ op: 'login', user: 'ming_01', pw: PW })).code, 'login'); assert.equal((await c.call({ op: 'get', ...auth(p, r) })).code, 'gone'); assert.ok((await c.call({ op: 'register', ...person(), user: 'ming_01', pw: PW })).ok);
});

test('排行榜：勝場多的在前，同勝場看勝率', async () => {
  const c = rig(), [a, b, d] = [person('阿明'), person('小美'), person('大華')];
  await c.send([a, b, d], rep({ n: 3 })); await c.send([b, d], rep()); await c.send([d, a], rep()); await c.send([d, a], rep());
  const { rows } = await c.board(); // 大華 2 勝 4 局、阿明 1 勝 3 局、小美 1 勝 2 局
  assert.deepEqual(rows.map(x => [x.name, x.stats.wins, x.stats.winRate]), [['大華', 2, 50], ['小美', 1, 50], ['阿明', 1, 33]]);
  assert.ok(rows.every(x => !('rp' in x) && !('tier' in x)));
});

test('排行榜與存檔：沒挑過的帶得到自動徽章，全部拿掉會記住', async () => {
  const c = rig(), a = person('甲'), b = person('乙'); await c.send([a, b], rep({ f: { straightflush: 1, quads: 1, passes: 1 } }));
  const row = async () => normalize({ ...(await c.board()).rows.find(x => x.name === '甲'), id: undefined });
  const auto = (await c.call({ op: 'get', ...a })).profile.shown;
  assert.equal(auto.length, 3); assert.equal(auto[0], 'sflush1'); assert.deepEqual((await row()).shown, auto);
  assert.ok(!('bare' in c.db().players[a.id]));
  const r = await c.call({ op: 'save', ...a, card: { badges: [], bare: true } });
  assert.deepEqual([r.profile.bare, r.profile.shown], [true, []]); assert.deepEqual((await row()).shown, []);
  await c.send([a, b], rep()); assert.equal(c.db().players[a.id].bare, true, '打完下一局也還在');
  assert.deepEqual((await c.call({ op: 'save', ...a, card: { badges: ['first_game'], bare: false } })).profile.shown, ['first_game']);
});

test('排行榜：成就稱號帶得到需要的成就，客戶端整理後不會掉回新來的', async () => {
  const c = rig(), a = person('甲'), b = person('乙'); await c.send([a, b], rep({ f: { straightflush: 1 } }));
  await c.call({ op: 'save', ...a, card: { title: 'bloom', badges: [] } });
  const row = (await c.board()).rows.find(x => x.name === '甲');
  assert.equal(row.title, 'bloom'); assert.equal(normalize({ ...row, id: undefined }).title, 'bloom');
});

// ---- 跨裝置同步：名字與頭像照片 ----
const pic = (x = 7) => { const le = (n, k) => Array.from({ length: k }, (_, i) => n >> (8 * i) & 255), d = [0, 0, 0, 0x9d, 1, 0x2a, 0, 1, 0, 1, ...Array(40).fill(x)], b = [...Buffer.from('WEBPVP8 '), ...le(d.length, 4), ...d]; return `data:image/webp;base64,${Buffer.from([...Buffer.from('RIFF'), ...le(b.length, 4), ...b]).toString('base64')}`; };
const shots = c => [...c.store.files.keys()].filter(k => k.startsWith('photo/'));
async function joined(c, user = 'ming_01') { const p = person(), r = await c.call({ op: 'register', user, pw: PW, ...p }); assert.ok(r.ok, r.error); return { ...p, auth: { id: p.id, key: r.key } }; }
test('改名：帶 keep 的票券不會把別台裝置改好的名字蓋回去，新玩家仍用票券的名字', async () => {
  const c = rig(), a = person('舊名'), b = person(); await c.send([await c.ticket({ ...a, keep: true }), b], rep()); assert.equal(c.db().players[a.id].name, '舊名');
  await c.call({ op: 'save', ...a, card: { name: '新名' } }); c.t += 6e4; await c.send([await c.ticket({ ...a, keep: true }), b], rep({ at: c.t })); assert.equal(c.db().players[a.id].name, '新名');
});
test('get：fresh 看得到別的執行個體剛存的，讀取次數有上限', async () => {
  const c = rig({ limits: { sync: 2 } }), other = c.boot(), a = person('舊名'); await c.send([a, person()], rep()); await c.call({ op: 'get', ...a }, { api: other });
  const get = o => c.call({ op: 'get', ...a, ...o }, { api: other }).then(r => r.profile.name), name = n => c.call({ op: 'save', ...a, card: { name: n } }); await name('一'); c.t += 2e4;
  assert.equal(await get(), '舊名'); assert.equal(await get({ fresh: true }), '一'); const n = c.store.reads; await get({ fresh: true }); assert.equal(c.store.reads, n, '15 秒內不重讀');
  await name('二'); c.t += 2e4; assert.equal(await get({ fresh: true }), '二'); await name('三'); c.t += 2e4; assert.equal(await get({ fresh: true }), '二', '額度用完看快取'); c.t += 3e5; assert.equal(await get(), '三');
});
test('照片：只有帳號本人能存能拿；換圖、移除只留一個檔；別人看不到版本與檔名', async () => {
  const c = rig(), a = await joined(c), b = await joined(c, 'mei_02'), guest = person(); await c.send([guest, a], rep());
  assert.equal((await c.call({ op: 'photo-set', ...guest, photo: pic() })).code, 'account'); assert.equal((await c.call({ op: 'photo-set', id: a.id, key: b.auth.key, photo: pic() })).status, 401); assert.equal(shots(c).length, 0);
  for (const bad of [undefined, 5, '', 'x', {}, pic().replace('webp', 'png'), 'data:text/html;base64,AAAA']) assert.equal((await c.call({ op: 'photo-set', ...a.auth, photo: bad })).code, 'photo'); assert.equal(shots(c).length, 0);
  const n = c.db().use.n, r = await c.call({ op: 'photo-set', ...a.auth, photo: pic(1) }); assert.ok(r.ok && r.pic); assert.equal(c.db().use.n, n + 2, '圖和存檔各算一次'); const w = c.store.writes; assert.equal((await c.call({ op: 'photo-set', ...a.auth, photo: pic(1) })).pic, r.pic); assert.equal(c.store.writes, w, '同一張不重寫');
  assert.equal((await c.call({ op: 'photo-get', ...a.auth, v: r.pic })).photo, pic(1)); assert.equal((await c.call({ op: 'photo-get', ...b.auth })).photo, null); assert.equal((await c.call({ op: 'photo-get', id: a.id, key: b.auth.key })).status, 401);
  const [f] = shots(c), seen = JSON.stringify([r, await c.call({ op: 'get', ...a.auth }), await c.board()]); assert.ok(!seen.includes(f) && !seen.includes(f.slice(6, 38))); assert.ok(!/"pic"/.test(JSON.stringify(await c.board()))); assert.ok(!f.includes(a.id));
  const s = await c.call({ op: 'photo-set', ...a.auth, photo: pic(2) }); assert.notEqual(s.pic, r.pic); assert.equal(shots(c).length, 1); assert.notEqual(shots(c)[0], f, '舊檔刪掉');
  await c.call({ op: 'save', ...a.auth, card: { avatar: 'a4', name: '改過' } }); await c.send([await c.ticket(a.auth && { ...a.auth, name: '甲' }), b], rep()); assert.equal((await c.call({ op: 'login', user: 'ming_01', pw: PW })).pic, s.pic, '存名片、打牌、登入後都還在');
  assert.equal((await c.call({ op: 'photo-set', ...a.auth, photo: null })).pic, null); assert.equal(shots(c).length, 0); assert.ok(c.db().players[a.id].u);
});
test('照片：額度不夠就不寫；移除不受限；刪帳號與被淘汰時一起刪', async () => {
  const c = rig(), a = await joined(c); await c.call({ op: 'photo-set', ...a.auth, photo: pic(1) });
  const d = c.db(); d.use.n = 1699; c.store.files.set('db.json', JSON.stringify(d)); c.api = c.boot(); const w = c.store.writes; assert.ok((await c.call({ op: 'photo-set', ...a.auth, photo: pic(2) })).later); assert.equal(c.store.writes, w); assert.equal(shots(c).length, 1);
  d.use.n = 1700; c.store.files.set('db.json', JSON.stringify(d)); c.api = c.boot(); assert.ok((await c.call({ op: 'photo-set', ...a.auth, photo: null })).ok); assert.equal(shots(c).length, 0);
  const e = rig({ limits: { players: 2 } }), x = await joined(e); await e.call({ op: 'photo-set', ...x.auth, photo: pic(1) }); assert.equal(shots(e).length, 1); e.t += 200 * DAY; await e.send([person(), person()], rep({ at: e.t })); assert.ok(!e.db().players[x.id]); assert.equal(shots(e).length, 0, '被淘汰');
  const y = rig(), z = await joined(y); await y.call({ op: 'photo-set', ...z.auth, photo: pic(1) }); assert.ok((await y.call({ op: 'delete', ...z.auth })).ok); assert.equal(shots(y).length, 0, '刪帳號');
});
const LOST = (write, land) => async (n, ...x) => { const r = n === 'db.json' && !land ? null : await write(n, ...x); if (n === 'db.json') throw new Error('timeout'); return r; }; // 存檔沒收到回應；land：其實有寫進去
test('照片：存檔沒收到回應時，不刪可能還用得到的圖，下次存檔成功後才清', async () => {
  const c = rig(), a = await joined(c), write = c.store.write.bind(c.store), set = x => c.call({ op: 'photo-set', ...a.auth, photo: x }), used = () => c.db().players[a.id].pic.f; await set(pic(1)); const f = used();
  c.store.write = LOST(write, false); assert.ok((await set(pic(2))).later); assert.equal(used(), f); assert.ok(shots(c).includes(f)); assert.equal(shots(c).length, 2, '不確定，新圖先留著');
  c.store.write = LOST(write, true); assert.ok((await set(pic(3))).ok); assert.ok(shots(c).includes(used())); assert.ok(!shots(c).includes(f)); c.store.write = write; assert.ok((await set(pic(4))).ok); assert.deepEqual(shots(c), [used()]);
});
test('照片：存檔晚一步才生效，圖還在，重試後兩台都拿得到', async () => {
  const c = rig(), a = await joined(c), write = c.store.write.bind(c.store); let late; c.store.write = async (n, ...x) => { if (n !== 'db.json') return write(n, ...x); late = () => write(n, ...x); throw new Error('timeout'); };
  assert.ok((await c.call({ op: 'photo-set', ...a.auth, photo: pic(2) })).later); c.store.write = write; await late(); c.t += 6e4; assert.ok((await c.call({ op: 'photo-set', ...a.auth, photo: pic(2) })).ok); assert.equal((await c.call({ op: 'photo-get', ...a.auth }, { api: c.boot() })).photo, pic(2));
});
test('照片：刪帳號、移除時沒收到回應或刪檔失敗，重試或下次存檔會補刪', async () => {
  const c = rig(), a = await joined(c), b = await joined(c, 'mei_02'), write = c.store.write.bind(c.store), del = c.store.del.bind(c.store), call = (who, op, photo) => c.call({ op, ...who.auth, photo }, { api: c.boot() });
  await call(a, 'photo-set', pic(1)); await call(b, 'photo-set', pic(2));
  c.store.write = LOST(write, true); assert.equal((await call(b, 'photo-set', null)).ok, false); assert.equal((await call(a, 'delete')).ok, false); c.store.write = write; assert.equal(shots(c).length, 2);
  assert.ok((await call(b, 'photo-set', null)).ok); assert.ok((await call(a, 'delete')).ok); assert.equal(shots(c).length, 0);
  await call(b, 'photo-set', pic(3)); c.store.del = async () => { throw new Error('x'); }; assert.ok((await call(b, 'photo-set', pic(4))).ok); assert.equal(shots(c).length, 2); c.store.del = del; assert.equal((await call(b, 'photo-get')).photo, pic(4));
  await c.call({ op: 'save', ...b.auth, card: { avatar: 'a4' } }, { api: c.boot() }); await c.call({ op: 'save', ...b.auth, card: { avatar: 'a5' } }, { api: c.boot() }); assert.deepEqual(shots(c), [c.db().players[b.id].pic.f]); assert.ok(!JSON.stringify(await c.call({ op: 'get', ...b.auth })).includes('photo/'));
});
