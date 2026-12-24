import test from 'node:test';
import assert from 'node:assert/strict';
import { Room, tally, cleanAction, FORCE_MS, GRACE_MS, NUDGE_MS } from '../src/room.js';
const engine = id => ({
  id, name: id, minPlayers: 2, maxPlayers: 4,
  rules: [{ key: 'r', label: 'r', help: '', default: 'a', options: ['a', 'b', 'c'].map(value => ({ value, label: value })) }],
  presets: [{ id: 'p', label: 'p', rules: { r: 'c' } }],
  create: ({ playerCount, prev }) => ({ turn: 0, n: playerCount, over: false, prev }),
  act(s, i, a) { return i !== s.turn ? { ok: false, error: '還沒輪到你' } : { ok: true, state: { ...s, turn: (i + 1) % s.n, over: a.type === 'play' }, events: [] }; },
  tick: () => null, autoAct: () => ({ type: 'pass' }),
  view: (s, i) => ({ me: i, turn: s.turn, phase: s.over ? 'over' : 'playing', window: { until: 5000 , player: 0 }, ...(s.over ? { window: null, result: { winner: 0, scores: [3, -3], delta: [3, -3] } } : s.n ? { window: null } : {}) }),
});
const tok = i => `token-0123456789-${i}`;
function setup(n = 2) { const r = new Room({ engines: [engine('one'), engine('two')], code: 'ABCDEF', now: 0 }); for (let i = 1; i <= n; i++) r.join(tok(i), '阿明', 0); return r; }
const T = (votes, hostId = 1) => tally({ options: ['a', 'b', 'c'], def: 'a', hostId, votes: votes.map(([pid, value]) => ({ pid, value })) });

test('多數決勝過房主', () => { const t = T([[1, 'b'], [2, 'c'], [3, 'c']]); assert.equal(t.winner, 'c'); assert.deepEqual(t.voters.c, [2, 3]); });
test('平手以房主票為準', () => { const t = T([[1, 'c'], [2, 'b']]); assert.equal(t.winner, 'c'); assert.equal(t.tied, true); });
test('平手且房主沒投用預設', () => assert.equal(T([[2, 'c'], [3, 'b']]).winner, 'a'));
test('平手但房主投的不在領先者中，用預設', () => assert.equal(T([[1, 'a'], [2, 'b'], [3, 'b'], [4, 'c'], [5, 'c']]).winner, 'a'));
test('沒人投用預設，無效選項不計', () => { assert.equal(T([]).winner, 'a'); assert.equal(T([[1, '__proto__']]).winner, 'a'); });
test('改票只算最後一次，套用組合後可再改', () => {
  const r = setup(); r.vote(1, 'one.preset', 'p'); assert.equal(r.results().rules.r, 'c');
  r.vote(1, 'one.r', 'b'); assert.equal(r.results().rules.r, 'b'); assert.equal(r.results().tallies.r.counts.c, 0);
  assert.equal(r.vote(1, 'one.r', 'zzz').ok, false); assert.equal(r.vote(1, 'constructor.r', 'a').ok, false);
});
test('全員完成或滿 60 秒才能開始，且限房主', () => {
  const r = setup(); assert.equal(r.start(1, 10).ok, false); assert.equal(r.start(2, FORCE_MS).ok, false);
  r.ready(1, true); r.ready(2, true); assert.equal(r.start(1, 10).ok, true);
  assert.equal(setup().start(1, FORCE_MS).ok, true); assert.equal(setup(1).start(1, FORCE_MS).ok, false); assert.equal(setup(5).start(1, FORCE_MS).ok, false);
});
test('重連回原座位，斷線滿 20 秒代打', () => {
  const r = setup(); r.start(1, FORCE_MS); assert.equal(r.act(1, { type: 'pass' }, FORCE_MS).ok, true);
  const t = FORCE_MS + 1; r.disconnect(2, t); assert.equal(r.tick(t + GRACE_MS - 1), null);
  const back = new Room({ engines: r.engines, saved: r.serialize(), now: t }); assert.equal(back.join(tok(2), 'x', t).pid, 2); assert.equal(back.seatOf(2), 1);
  assert.ok(r.tick(t + GRACE_MS)); assert.equal(r.d.state.turn, 0);
});
test('中途加入等下一局，再來一局入座並帶入成績', () => {
  const r = setup(); r.start(1, FORCE_MS); r.join(tok(3), '小華', FORCE_MS); assert.equal(r.viewFor(3, 0), null);
  assert.equal(r.act(3, { type: 'pass' }, 0).ok, false); r.act(1, { type: 'play', cards: ['3C'] }, FORCE_MS); assert.equal(r.d.phase, 'over');
  assert.equal(r.rematch(2, 0).ok, false); assert.equal(r.rematch(1, 0).ok, true); assert.deepEqual(r.d.state.prev, { winner: 0, scores: [3, -3, 0] }); assert.equal(r.seatOf(3), 2);
});
test('座位資料不外洩 token，動作格式嚴格', () => {
  assert.ok(!JSON.stringify(setup().lobbyFor(2, 0)).includes('token-'));
  for (const a of [null, { type: 'x' }, { type: 'play', cards: [] }, { type: 'play', cards: ['3C', '3C'] }, { type: 'play', cards: ['ZZ'] }, { type: 'play', cards: ['3C'], claim: 7 }]) assert.equal(cleanAction(a), null);
  assert.deepEqual(cleanAction({ type: 'play', cards: ['3C#2'], claim: 'T', evil: 1 }), { type: 'play', cards: ['3C#2'], claim: 'T' });
});
test('房主可替發呆滿 30 秒的玩家代打，其他情況一律拒絕', () => {
  const r = setup(3), t = FORCE_MS; r.start(1, t);
  assert.equal(r.nudge(1, t + NUDGE_MS).ok, false); // 輪到房主自己
  r.act(1, { type: 'pass' }, t);
  assert.equal(r.nudge(1, t + NUDGE_MS - 1).ok, false);
  assert.equal(r.nudge(3, t + NUDGE_MS).ok, false);
  assert.equal(r.lobbyFor(1, t).nudgeIn, NUDGE_MS); assert.equal(r.lobbyFor(3, t).nudgeIn, null);
  const auto = r.byId.one.autoAct; r.byId.one.autoAct = () => null;
  assert.equal(r.nudge(1, t + NUDGE_MS).ok, false); r.byId.one.autoAct = auto;
  assert.equal(r.nudge(1, t + NUDGE_MS).ok, true); assert.equal(r.d.state.turn, 2);
  assert.equal(r.nudge(1, t + NUDGE_MS + 1).ok, false); // 換下一位後重新計時
});
