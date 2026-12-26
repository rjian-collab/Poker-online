import test from 'node:test';
import assert from 'node:assert/strict';
import { Room, cleanAction, cleanProfile, cleanTicket, GRACE_MS, NUDGE_MS, ROUND_MS, EARLY_MS, REVEAL_MS, SEAT_MS, PROXY_MS, BACK_MS, EASE_MS, AVATARS } from '../src/room.js';
import { Outbox, Receipts, RETRY_MS, MAX_TRIES } from '../src/outbox.js';
import bigtwo from '../src/engine/bigtwo.js';
import bluff from '../src/engine/bluff.js';
const engine = (id, maxPlayers = 4) => ({
  id, name: id, minPlayers: 2, maxPlayers, modes: ['a', 'b', 'c'].map(x => ({ id: x, label: x, help: x, rules: { r: x } })),
  create: ({ playerCount, prev, rules }) => ({ turn: 0, n: playerCount, over: false, prev, rules }),
  act(s, i, a) { return i !== s.turn ? { ok: false, error: '還沒輪到你' } : { ok: true, state: { ...s, turn: (i + 1) % s.n, over: a.type === 'play' }, events: [] }; },
  tick: () => null, autoAct: () => ({ type: 'pass' }),
  view: (s, i) => ({ me: i, turn: s.turn, phase: s.over ? 'over' : 'playing', window: null, notices: [{ type: 'dealer' }], ...(s.over ? { result: { winner: 0, scores: [3, -3], delta: [3, -3] } } : {}) }),
});
const tok = i => `token-0123456789-${i}`;
const add = (r, i, now = 0) => r.join(tok(i), 'P' + i, now);
function setup(n = 2, engines = [engine('small'), engine('big', 8)], rng) { const r = new Room({ engines, code: 'ABCDEF', now: 0, rng }); for (let i = 1; i <= n; i++) add(r, i); return r; }
const V = (r, t, pid = 1) => r.lobbyFor(pid, t).vote;
// 從 t 開始投完每一輪，回傳發牌的時間
function toDeal(r, t = 0, game = 'small', mode = 'a', finish = 'first') {
  assert.ok(r.start(1, t).ok);
  for (const [kind, x] of [['game', game], ['mode', mode], ['finish', finish]]) {
    if (V(r, t)?.kind !== kind) continue;
    for (const m of r.d.members) if (m.connected) assert.ok(r.vote(m.pid, x, t).ok);
    r.tick(t += EARLY_MS); r.tick(t += REVEAL_MS);
  }
  assert.equal(r.d.phase, 'playing'); return t;
}

test('完整流程：等候室 → 選遊戲 → 選玩法 → 自動發牌', () => {
  const r = setup(3); assert.equal(r.d.phase, 'lobby'); assert.equal(r.start(2, 0).ok, false);
  assert.ok(r.start(1, 0).ok); let v = V(r, 0);
  assert.deepEqual([v.round, v.kind, v.remaining, v.result], [1, 'game', ROUND_MS, null]); assert.equal(ROUND_MS, 10000);
  r.vote(2, 'big', 100); r.vote(3, 'big', 100); r.vote(1, 'small', 100);
  assert.deepEqual(V(r, 100).votes, { small: [1], big: [2, 3] });
  assert.equal(r.tick(100 + EARLY_MS - 1), null); assert.ok(r.tick(100 + EARLY_MS));
  v = V(r, 1100); assert.deepEqual(v.result, { id: 'big', tied: [], void: [], startsIn: REVEAL_MS });
  assert.equal(r.vote(1, 'big', 1200).ok, false); // 揭曉後不能再投
  assert.equal(r.tick(1100 + REVEAL_MS - 1), null); assert.ok(r.tick(1100 + REVEAL_MS));
  v = V(r, 3600); assert.deepEqual([v.round, v.kind, v.gameId, v.remaining], [2, 'mode', 'big', ROUND_MS]);
  for (const p of [1, 2, 3]) r.vote(p, 'c', 3700);
  r.tick(4700); assert.equal(V(r, 4700).final, false); r.tick(4700 + REVEAL_MS);
  v = V(r, 7200); assert.deepEqual([v.round, v.kind, v.gameId, v.final, v.remaining, v.options.map(o => o.id)], [3, 'finish', 'big', true, ROUND_MS, ['first', 'last']]);
  for (const p of [1, 2, 3]) r.vote(p, 'last', 7200); r.tick(8200); const x = r.tick(8200 + REVEAL_MS); assert.equal(x.events[0].type, 'dealer');
  const l = r.lobbyFor(2, 11000); assert.equal(l.finish, 'last'); assert.equal(r.d.state.rules.finish, 'last'); assert.deepEqual([l.phase, l.gameId, l.modeId, l.modeLabel, l.roundNo, l.vote, l.rules.r], ['playing', 'big', 'c', 'c', 1, null, 'c']);
});
test('每輪 10 秒；沒投的人是廢票', () => {
  const r = setup(3); r.start(1, 0); r.vote(2, 'big', 10);
  assert.equal(r.tick(ROUND_MS - 1), null); r.tick(ROUND_MS);
  assert.deepEqual([V(r, ROUND_MS).result.id, V(r, ROUND_MS).result.void], ['big', [1, 3]]);
});
test('全部廢票就用第一個選項', () => {
  const r = setup(2); r.start(1, 0); r.tick(10000); assert.deepEqual([V(r, 10000).result.id, V(r, 10000).result.void, V(r, 10000).result.tied], ['small', [1, 2], []]);
  r.tick(12500); r.tick(22500); r.tick(25000); assert.deepEqual([r.d.phase, r.d.game, r.d.mode], ['playing', 'small', 'a']);
});
test('平手隨機抽，房主沒有特權，只從平手的選項抽', () => {
  const hit = { small: 0, big: 0 };
  for (let k = 0; k < 200; k++) { const r = setup(2); r.start(1, 0); r.vote(1, 'small', 0); r.vote(2, 'big', 0); r.tick(1000); const x = V(r, 1000).result; assert.deepEqual(x.tied, ['small', 'big']); hit[x.id]++; }
  assert.ok(hit.small > 50 && hit.big > 50, JSON.stringify(hit));
  for (const [n, want] of [[0, 'b'], [.99, 'c']]) {
    const r = setup(5, undefined, () => n); r.start(1, 0); assert.equal(V(r, 0).kind, 'mode');
    r.vote(1, 'a', 0); r.vote(2, 'b', 0); r.vote(3, 'b', 0); r.vote(4, 'c', 0); r.vote(5, 'c', 0); r.tick(1000); assert.equal(V(r, 1000).result.id, want);
  }
});
test('倒數內可改票，只算最後一次；亂投被拒', () => {
  const r = setup(3); r.start(1, 0); r.vote(2, 'small', 0); r.vote(2, 'big', 50); assert.deepEqual(V(r, 50).votes, { small: [], big: [2] });
  for (const x of ['zzz', '__proto__', 'constructor', 7, null, undefined]) assert.equal(r.vote(2, x, 60).ok, false);
  assert.equal(r.vote(99, 'big', 60).ok, false); assert.equal(r.vote(2, 'small', 60, 999).ok, false); // 上一輪的票
  assert.equal(setup().vote(1, 'small', 0).ok, false);
});
test('人數：太少不能開始；只適合一個遊戲就跳過選遊戲', () => {
  const one = setup(1); assert.match(one.start(1, 0).error, /至少要 2 人/); assert.match(one.lobbyFor(1, 0).startError, /現在 1 人/);
  const five = setup(5); five.start(1, 0); const v = V(five, 0); assert.deepEqual([v.round, v.kind, v.gameId], [2, 'mode', 'big']); assert.match(v.note, /5 人，只能玩big/);
});
test('選遊戲時有第 5 人進來：人數不合的選項標出原因、不能投、已投的不算', () => {
  const r = setup(4); r.start(1, 0); r.vote(1, 'small', 0); r.vote(2, 'small', 0); add(r, 5, 100);
  const v = V(r, 100); assert.match(v.options[0].off, /最多 4 人，現在 5 人/); assert.deepEqual(v.votes.small, []); assert.match(r.vote(5, 'small', 100).error, /最多 4 人/);
  r.tick(10000); assert.equal(V(r, 10000).result.id, 'big');
});
test('揭曉後才超過人數：改玩合適的遊戲並說明', () => {
  const r = setup(4); r.start(1, 0); for (const p of [1, 2, 3, 4]) r.vote(p, 'small', 0); r.tick(1000); add(r, 5, 1500); r.tick(3500);
  assert.equal(V(r, 3500).gameId, 'big'); assert.match(V(r, 3500).note, /現在 5 人，small最多 4 人，改玩big/);
});
test('投票期間進房能投；提早收尾中進來的人拿回原本的時間', () => {
  const r = setup(2); r.start(1, 0); r.vote(1, 'small', 100); r.vote(2, 'small', 100); assert.equal(V(r, 100).remaining, EARLY_MS);
  add(r, 3, 500); assert.equal(V(r, 500).remaining, 9500); assert.ok(r.vote(3, 'big', 600).ok); assert.deepEqual(V(r, 600).votes, { small: [1, 2], big: [3] }); assert.equal(V(r, 600).remaining, EARLY_MS);
});
test('還沒投的人離線，剩下的人都投了就提早收尾', () => {
  const r = setup(3); r.start(1, 0); r.vote(1, 'big', 0); r.vote(2, 'big', 0); assert.equal(r.tick(200), null);
  r.disconnect(3, 300); assert.ok(r.tick(400)); assert.equal(V(r, 400).remaining, EARLY_MS); assert.equal(r.tick(500), null); // 沒變化就不廣播
});
test('投票中途人走光：回等候室並說明', () => {
  const r = setup(2); r.start(1, 0); r.leave(2); assert.ok(r.tick(1));
  assert.equal(r.d.phase, 'lobby'); assert.match(r.lobbyFor(1, 1).notice, /人數不夠了/); add(r, 3); r.start(1, 9000); assert.equal(r.d.notice, '');
});
test('房主重新整理：倒數接續、票還在，玩家接回前不會揭曉', () => {
  const r = setup(2); r.start(1, 0); r.vote(1, 'big', 1000);
  const load = (x, now) => { const b = new Room({ engines: r.engines, saved: x.serialize(), now }); b.join(tok(1), 'P1', now); return b; };
  const b = load(r, 2000); assert.equal(V(b, 2000).remaining, 8000); assert.deepEqual(V(b, 2000).votes.big, [1]);
  assert.equal(b.tick(11000), null); assert.equal(V(b, 11000).result, null); // 玩家還沒接回，先等
  b.join(tok(2), 'P2', 12000); assert.equal(V(b, 12000).remaining, BACK_MS); assert.ok(b.vote(2, 'big', 12300).ok); b.tick(13300); b.tick(15800); assert.equal(V(b, 15800).kind, 'mode');
  const c = load(b, 18000); assert.equal(c.tick(20500), null); c.tick(18000 + GRACE_MS); assert.equal(c.d.phase, 'lobby'); // 等太久就放棄
});
test('房主裝置睡著：倒數停住，醒來接著數', () => {
  const r = setup(2); r.start(1, 0); r.pause(60000); assert.equal(r.tick(60000), null); assert.equal(V(r, 60000).remaining, ROUND_MS); r.vote(1, 'big', 60000); r.vote(2, 'big', 60000); r.tick(61000);
  r.pause(9000); assert.equal(r.tick(70000), null); assert.ok(r.tick(61000 + REVEAL_MS + 9000)); assert.equal(V(r, 73000).kind, 'mode');
});
test('座位：剛斷線幾秒的人仍入座', () => {
  const r = setup(3); r.start(1, 0); r.tick(10000); r.tick(12500); r.tick(22500); r.tick(25000); r.tick(35000); r.disconnect(3, 36500); r.tick(37500); assert.deepEqual(r.d.seats, [1, 2, 3]);
  const q = setup(3); q.start(1, 0); q.disconnect(3, 100); q.tick(10000); q.tick(12500); q.tick(22500); q.tick(25000); q.tick(35000); q.tick(37500); assert.ok(25000 - 100 > SEAT_MS); assert.deepEqual(q.d.seats, [1, 2]);
});
test('牌局中與結算時進房：不能出牌，重新投票就能投', () => {
  const r = setup(2), t = toDeal(r); add(r, 3, t); assert.equal(r.viewFor(3, t), null); assert.equal(r.act(3, { type: 'pass' }, t).ok, false);
  r.act(1, { type: 'play', cards: ['3C'] }, t); assert.equal(r.d.phase, 'over'); add(r, 4, t);
  assert.equal(r.revote(2, t).ok, false); assert.ok(r.revote(1, t).ok); assert.ok(r.vote(3, 'big', t).ok); assert.ok(r.vote(4, 'big', t).ok); assert.deepEqual(V(r, t, 3).votes.big, [3, 4]); assert.equal(r.viewFor(1, t), null);
});
test('再來一局：同玩法、帶入成績、roundNo 加 1、新人入座', () => {
  const r = setup(2), t = toDeal(r, 0, 'small', 'b'); add(r, 3, t); r.act(1, { type: 'play', cards: ['3C'] }, t);
  assert.equal(r.rematch(2, t).ok, false); assert.ok(r.rematch(1, t).ok); assert.deepEqual(r.d.state.prev, { winner: 0, scores: [3, -3, 0] });
  assert.deepEqual([r.d.mode, r.d.roundNo, r.seatOf(3)], ['b', 2, 2]);
});
test('超過人數時輪流坐，房主一定入座', () => {
  const r = setup(4), t = toDeal(r); add(r, 5, t); r.act(1, { type: 'play', cards: ['3C'] }, t); assert.ok(r.rematch(1, t).ok);
  assert.equal(r.d.seats.length, 4); assert.ok(r.d.seats.includes(5) && r.d.seats.includes(1));
});
test('重連回原座位，斷線滿 20 秒代打', () => {
  const r = setup(), t = toDeal(r); assert.ok(r.act(1, { type: 'pass' }, t).ok); r.disconnect(2, t); assert.equal(r.tick(t + GRACE_MS - 1), null);
  const back = new Room({ engines: r.engines, saved: r.serialize(), now: t }); assert.equal(back.join(tok(2), 'x', t).pid, 2); assert.equal(back.seatOf(2), 1);
  assert.ok(r.tick(t + GRACE_MS)); assert.equal(r.d.state.turn, 0);
});
test('座位資料不外洩 token，動作格式嚴格', () => {
  assert.ok(!JSON.stringify(setup().lobbyFor(2, 0)).includes('token-'));
  for (const a of [null, { type: 'x' }, { type: 'play', cards: [] }, { type: 'play', cards: ['3C', '3C'] }, { type: 'play', cards: ['ZZ'] }, { type: 'play', cards: ['3C'], claim: 7 }]) assert.equal(cleanAction(a), null);
  assert.deepEqual(cleanAction({ type: 'play', cards: ['3C#2'], claim: 'T', evil: 1 }), { type: 'play', cards: ['3C#2'], claim: 'T' });
});
test('角色：預設依 pid，只接受清單內的', () => {
  const r = setup(3), l = r.lobbyFor(1, 0); assert.deepEqual(l.members.map(m => m.avatar), AVATARS.slice(0, 3));
  assert.ok(r.setAvatar(2, 'a7').ok); assert.equal(r.member(2).avatar, 'a7'); for (const x of ['a9', '__proto__', 1, null]) assert.equal(r.setAvatar(2, x).ok, false);
});
test('房主可替發呆滿 30 秒的玩家代打，其他情況一律拒絕', () => {
  const r = setup(3), t = toDeal(r); assert.equal(r.nudge(1, t + NUDGE_MS).ok, false); // 輪到房主自己
  r.act(1, { type: 'pass' }, t);
  assert.equal(r.nudge(1, t + NUDGE_MS - 1).ok, false); assert.equal(r.nudge(3, t + NUDGE_MS).ok, false);
  assert.equal(r.lobbyFor(1, t).nudgeIn, NUDGE_MS); assert.equal(r.lobbyFor(3, t).nudgeIn, null);
  assert.ok(r.nudge(1, t + NUDGE_MS).ok); assert.equal(r.d.state.turn, 2); assert.equal(r.nudge(1, t + NUDGE_MS + 1).ok, false);
});
test('真的引擎：每種玩法都能經投票發牌', () => {
  for (const e of [bigtwo, bluff]) for (const m of e.modes) for (const n of [2, 3, 4]) {
    const r = setup(n, [bigtwo, bluff]); toDeal(r, 0, e.id, m.id); assert.deepEqual([r.d.game, r.d.mode], [e.id, m.id]);
    assert.equal(r.d.state.hands.flat().length + (r.d.state.discard?.length ?? 0) + (r.d.state.pending?.length ?? 0), m.rules.jokers === 'wild' ? 54 : 52); if (e.id === 'bigtwo') assert.ok(r.d.state.hands[r.d.state.turn].includes('3C'));
  }
});

function box(send) { const q = [], fails = []; let id = 0; const o = new Outbox({ send, onFail: t => fails.push(t), later: (f, ms) => { q.push({ f, ms, id: ++id }); return id; }, cancel: i => { const k = q.findIndex(x => x.id === i); if (k >= 0) q.splice(k, 1); } }); return { o, q, fails, run: () => q.shift()?.f() }; }
test('送票：1.5 秒沒回應就重送，最多 4 次，然後明說失敗', () => {
  const sent = [], b = box(m => { sent.push(m); }); b.o.push('x', 5); assert.equal(b.o.pending.value, 'x'); assert.equal(b.q[0].ms, RETRY_MS);
  while (b.q.length) b.run();
  assert.equal(sent.length, MAX_TRIES); assert.ok(sent.every(m => m.n === 1 && m.ballot === 5)); assert.equal(b.o.pending, null); assert.match(b.fails[0], /沒有送到/);
});
test('送票：ack 停止重送；舊的 ack 不影響新票；nack 顯示原因', () => {
  const b = box(() => {}); b.o.push('x', 1); b.o.push('y', 1); assert.equal(b.o.ack(1), false); assert.equal(b.o.pending.value, 'y'); assert.ok(b.o.ack(2)); assert.equal(b.q.length, 0); assert.equal(b.fails.length, 0);
  b.o.push('z', 1); b.o.nack(3, '這一輪投票已經結束'); assert.deepEqual([b.o.pending, b.fails], [null, ['這一輪投票已經結束']]);
});
test('送票：斷線時先留著，接回後補送；房主同步回覆也不重送', () => {
  let up = false; const sent = [], b = box(m => { if (!up) return false; sent.push(m); }); b.o.push('x', 1); assert.equal(sent.length + b.q.length, 0); assert.ok(b.o.pending); up = true; b.o.flush(); assert.equal(sent.length, 1);
  const h = box(m => h.o.ack(m.n)); h.o.push('x', 1); assert.equal(h.q.length, 0); assert.equal(h.o.pending, null);
});
test('收票：重送只回覆不重做，較舊的編號不蓋掉新票', () => {
  const c = new Receipts(); let k = 0; const run = () => { k++; return { ok: true }; };
  assert.deepEqual([c.handle('a', 1, run), c.handle('a', 1, run), k], [{ t: 'ack', n: 1 }, { t: 'ack', n: 1 }, 1]); c.handle('a', 3, run); assert.equal(c.handle('a', 2, run).t, 'ack'); assert.equal(k, 2);
  assert.deepEqual(c.handle('a', 4, () => ({ ok: false, error: '不行' })), { t: 'nack', n: 4, text: '不行' }); assert.equal(c.handle('a', 4, run).t, 'nack'); assert.equal(c.handle('b', 1, run).t, 'ack'); assert.equal(c.handle('a', 'x', run).t, 'nack');
});
test('同一個動作補送兩次只做一次；編號較舊的也不再執行', () => {
  const r = setup(2); const t = toDeal(r), i = r.d.state.turn, p = r.d.seats[i], a = { type: 'pass' };
  assert.ok(r.act(p, a, t, 100).ok); assert.equal(r.d.state.turn, (i + 1) % 2); assert.ok(r.act(r.d.seats[r.d.state.turn], a, t, 5).ok);
  const again = r.act(p, a, t, 100); assert.ok(again.ok && again.dup); assert.equal(r.d.state.turn, i); // 又輪到自己時，補送的「不出」不可算數
  const back = new Room({ engines: r.engines, code: 'ABCDEF', now: t, saved: r.serialize() }); assert.ok(back.act(p, a, t, 100).dup); // 房主重新載入後也記得
  for (const n of [0, -1, 1.5, 'x', null]) assert.equal(r.act(p, a, t, n).ok, false); assert.ok(r.act(p, a, t, 101).ok);
});
test('房主睡醒：別人的斷線寬限與質疑時間都補回來，但不會無限延長', () => {
  const r = setup(3), t = toDeal(r); r.disconnect(2, t); r.pause(60000, t + 61000); assert.equal(r.member(2).lostAt, t + 60000);
  r.pause(60000, t + 121000); assert.equal(r.member(2).lostAt, t + 60000); r.join(tok(2), 'P2', t + 121000); assert.equal(r.member(2).eased, false);
  r.d.state.window = { until: t + 1000 }; r.pause(60000, t + 61000); assert.equal(r.d.state.window.until, t + 61000 + EASE_MS);
  r.pause(60000, t + 121000); assert.equal(r.d.state.window.until, t + 61000 + EASE_MS);
});
test('進房被拒時帶原因代碼，玩家端才知道該不該回首頁', () => {
  const r = setup(12, [engine('small'), engine('big', 12)]); assert.equal(add(r, 20).code, 'full'); assert.equal(r.join('短', 'x', 0).code, 'token'); assert.equal(r.join(tok(21), ' ', 0).code, 'name');
  r.kick(1, 2); assert.equal(add(r, 2).code, 'banned');
});
test('結束後只有房主能帶大家回等候室；回去後能再開始', () => {
  const r = setup(3), t = toDeal(r); assert.equal(r.toLobby(1).ok, false); r.d.phase = 'over';
  assert.equal(r.toLobby(2).ok, false); assert.ok(r.toLobby(1).ok); assert.equal(r.d.phase, 'lobby'); assert.equal(r.viewFor(1, t), null); assert.equal(r.lobbyFor(2, t).phase, 'lobby');
  assert.ok(add(r, 9, t).ok); assert.ok(r.start(1, t).ok);
});

// ---- 第三輪：有人出完後 ----
test('第三輪：平手隨機、廢票採第一個；2 人局不問，一律第一名就結束', () => {
  const r = setup(3); r.start(1, 0); for (const t of [10000, 12500, 22500, 25000]) r.tick(t); assert.equal(V(r, 25000).kind, 'finish'); assert.deepEqual(V(r, 25000).options.map(o => o.label), ['第一名就結束', '打到剩一人']);
  assert.equal(r.vote(1, 'a', 25000).ok, false); r.tick(35000); assert.deepEqual([V(r, 35000).result.id, V(r, 35000).result.void], ['first', [1, 2, 3]]); r.tick(37500); assert.equal(r.d.rules.finish, 'first');
  const q = setup(2), t = toDeal(q, 0, 'small', 'b', 'last'); assert.deepEqual([q.d.phase, q.d.rules.finish, t], ['playing', 'first', 2 * (EARLY_MS + REVEAL_MS)]); assert.equal(q.lobbyFor(1, t).finish, 'first');
  const hit = { first: 0, last: 0 }; for (let k = 0; k < 100; k++) { const x = setup(4); x.d.phase = 'voting'; x.openFinish(x.byId.small, 'a', 0); x.vote(1, 'first', 0); x.vote(2, 'first', 0); x.vote(3, 'last', 0); x.vote(4, 'last', 0); x.tick(1000); hit[V(x, 1000).result.id]++; } assert.ok(hit.first > 20 && hit.last > 20);
});
test('再來一局沿用選擇；人數變 2 人用 first，人回來又照原本的', () => {
  const r = setup(3), over = () => r.act(r.d.seats[r.d.state.turn], { type: 'play', cards: ['3C'] }, t); let t = toDeal(r, 0, 'small', 'b', 'last');
  over(); assert.ok(r.rematch(1, t).ok); assert.deepEqual([r.d.mode, r.d.rules.finish], ['b', 'last']); over(); r.leave(3); assert.ok(r.rematch(1, t).ok); assert.equal(r.d.rules.finish, 'first');
  over(); add(r, 4, t); assert.ok(r.rematch(1, t).ok); assert.equal(r.d.rules.finish, 'last');
});
const real = (n, game, finish = 'last') => { const r = setup(n, [bigtwo, bluff]), t = toDeal(r, 0, game, 'classic', finish); while (r.d.state.pending?.length) assert.ok(r.apply(r.d.state.turn, { type: 'claim' }, t).ok); return [r, t]; };
test('舊存檔沒有 finish、order、gone 也能接著打', () => {
  for (const g of ['bigtwo', 'bluff']) {
    const [r, t] = real(3, g, 'first'), d = r.serialize(); delete d.finish; delete d.kept; delete d.rules.finish; delete d.state.rules.finish; delete d.state.order; delete d.state.gone; delete d.state.notices; delete d.state.swept;
    const b = new Room({ engines: [bigtwo, bluff], saved: d, now: t }); for (const i of [1, 2, 3]) add(b, i, t); assert.equal(b.lobbyFor(1, t).finish, 'first'); assert.ok(b.viewFor(1, t));
    let now = t; b.member(1).quit = b.member(2).quit = true; b.disconnect(3, t - GRACE_MS); for (let k = 0; k < 9000 && b.d.phase === 'playing'; k++) b.tick(now += PROXY_MS * 3); assert.equal(b.d.phase, 'over'); assert.ok(b.rematch(1, now).ok); assert.equal(b.d.rules.finish, 'first');
  }
});
test('出完的人斷線、離開或重連都不影響牌局', () => {
  const [r, t] = real(3, 'bigtwo'); r.d.state = { ...r.d.state, hands: [['3C'], ['4C', '5C'], ['6C', '7C']], turn: 0, mustInclude: null };
  assert.ok(r.act(1, { type: 'play', cards: ['3C'] }, t).ok); assert.deepEqual([r.d.state.order, r.d.state.turn], [[0], 1]); r.disconnect(1, t); assert.equal(r.tick(t + GRACE_MS + 5000), null); assert.equal(r.act(1, { type: 'pass' }, t).ok, false);
  add(r, 1, t); assert.deepEqual(r.viewFor(1, t).view.hand, []); assert.deepEqual(r.viewFor(1, t).view.order, [0]); assert.equal(r.nudge(1, t + NUDGE_MS).ok, true); assert.equal(r.d.state.turn, 2); // 代打的是 2 號
  r.leave(2); let now = t; for (let k = 0; k < 40 && r.d.phase === 'playing'; k++) { r.tick(now += 2000); if (r.d.state.turn === 2) r.act(3, { type: 'play', cards: [r.d.state.hands[2][0]] }, now); } assert.equal(r.d.phase, 'over'); assert.deepEqual([r.d.state.result.order[0], r.d.state.result.delta.reduce((a, b) => a + b)], [0, 0]);
});
// ---- 退出這局、留在房間 ----
test('退出這局：約 0.7 秒代打一步、旁觀看不到任何手牌、下一局自動入座', () => {
  for (const g of ['bigtwo', 'bluff']) for (const finish of ['first', 'last']) {
    const [r, t] = real(3, g, finish), me = r.d.seats[r.d.state.turn], x = r.quitGame(me, t); assert.ok(x.ok); assert.match(x.events[0].text, /退出這局，由系統代打/); assert.equal(r.member(me).connected, true); assert.equal(r.lobbyFor(1, t).members.find(m => m.pid === me).quit, true);
    const v = r.viewFor(me, t).view, text = JSON.stringify({ ...v, notices: [] }); assert.deepEqual([v.quit, v.hand, v.canPass], [true, [], false]); r.d.state.hands.flat().forEach(c => assert.ok(!text.includes(`"${c}"`)));
    assert.match(r.act(me, { type: 'pass' }, t).error, /退出了這局/); assert.equal(r.tick(t + PROXY_MS - 1), null); assert.ok(r.tick(t + PROXY_MS)); assert.equal(r.tick(t + PROXY_MS + 10), null);
    for (const m of r.d.members) if (m.pid !== 1) m.quit = true; r.member(1).quit = false; let now = t + 5000; // 只剩 1 號真人
    for (let k = 0; k < 20000 && r.d.phase === 'playing'; k++) { r.tick(now += PROXY_MS); const s = r.d.state; if (r.d.phase === 'playing' && !s.window && s.turn === 0) r.act(1, r.byId[g].autoAct(s, 0), now); else if (s.window && r.viewFor(1, now).view.canChallenge) r.act(1, { type: 'trust' }, now); }
    assert.equal(r.d.phase, 'over'); assert.equal(r.d.state.result.delta.reduce((a, b) => a + b), 0); assert.ok(r.rematch(1, now).ok); assert.equal(r.d.seats.length, 3); assert.ok(r.d.members.every(m => !m.quit)); assert.ok(r.viewFor(me, now).view.hand.length);
  }
});
test('退出後回到這局；重新載入保留；出完就不能回來', () => {
  const [r, t] = real(3, 'bigtwo'); assert.equal(r.resumeGame(2, t).ok, false); r.quitGame(2, t); const b = new Room({ engines: [bigtwo, bluff], saved: r.serialize(), now: t }); for (const i of [1, 2, 3]) add(b, i, t); assert.equal(b.viewFor(2, t).view.quit, true);
  assert.ok(b.resumeGame(2, t).ok); assert.ok(b.viewFor(2, t).view.hand.length); assert.ok(!b.viewFor(2, t).view.quit);
  b.quitGame(2, t); b.d.state.order = [1]; b.d.state.hands[1] = []; assert.match(b.resumeGame(2, t).error, /已經出完/); assert.equal(b.quitGame(9, t).ok, false);
});
test('質疑窗：退出的人一律相信，不必等滿 8 秒', () => {
  const [r, t] = real(3, 'bluff'), i = r.d.state.turn, me = r.d.seats[i], rest = r.d.seats.filter(p => p !== me); r.quitGame(rest[0], t); r.quitGame(rest[1], t);
  assert.ok(r.act(me, bluff.autoAct(r.d.state, i), t).ok); assert.ok(r.d.state.window); assert.equal(r.tick(t + 100), null); assert.ok(r.tick(t + PROXY_MS)); assert.ok(r.tick(t + 2 * PROXY_MS)); assert.equal(r.d.state.window, null);
});
test('吹牛斷線超時：代打出牌而不是跳過，舊房間帶 pass=yes 也一樣', () => {
  const [r, t] = real(3, 'bluff'), first = r.d.state.turn; assert.ok(r.apply(first, bluff.autoAct(r.d.state, first), t).ok); assert.ok(r.tick(t + 60000));
  r.d.state.rules.pass = r.d.rules.pass = 'yes';
  const i = r.d.state.turn, pid = r.d.seats[i], n = r.d.state.hands[i].length; assert.equal(r.act(pid, { type: 'pass' }, t + 60000).ok, false);
  r.disconnect(pid, t + 60000); assert.ok(r.tick(t + 60000 + GRACE_MS + 2000)); assert.equal(r.d.state.hands[i].length, n - 1); assert.equal(r.d.state.lastPlay.player, i);
});
test('全員退出就作廢；離開的人也算；房主退出仍是房主', () => {
  const [r, t] = real(3, 'bigtwo'); r.quitGame(1, t); r.quitGame(2, t); assert.equal(r.d.phase, 'playing'); assert.equal(r.d.hostId, 1); assert.ok(r.lobbyFor(1, t).nudgeIn >= 0); r.quitGame(3, t);
  assert.equal(r.d.phase, 'lobby'); assert.match(r.lobbyFor(2, t).notice, /作廢/); assert.equal(r.viewFor(1, t), null); assert.ok(r.start(1, t).ok); assert.ok(r.d.members.every(m => !m.quit));
  const [q] = real(3, 'bluff'); q.quitGame(1, t); q.quitGame(2, t); q.leave(3); assert.equal(q.d.phase, 'lobby'); assert.equal(q.d.members.length, 2);
});
test('房主結束這局：不計分，累計回到上一局；投票中可取消', () => {
  const r = setup(3), t = toDeal(r); r.act(1, { type: 'play', cards: ['3C'] }, t); r.d.state.over = true; assert.ok(r.rematch(1, t).ok); assert.equal(r.endGame(2).ok, false); assert.ok(r.endGame(1).ok);
  assert.deepEqual([r.d.phase, r.d.notice], ['lobby', '房主結束了這局']); assert.equal(r.endGame(1).ok, false); add(r, 4, t); const u = toDeal(r, t); assert.deepEqual(r.d.state.prev, { winner: 0, scores: [3, -3, 0, 0] }); assert.ok(u > t);
  const q = setup(2); q.start(1, 0); assert.equal(q.cancelVote(2).ok, false); assert.ok(q.cancelVote(1).ok); assert.equal(q.lobbyFor(2, 0).phase, 'lobby'); assert.equal(q.tick(100), null); assert.ok(q.start(1, 200).ok);
});

// ---- 局終報告、票券與名片 ----
const finishAll = (r, t) => { let now = t; for (let k = 0; k < 9000 && r.d.phase === 'playing'; k++) { r.tick(now += 3000); const s = r.d.state, i = s?.turn, m = r.d.phase === 'playing' && r.member(r.d.seats[i]); if (m && !m.bot && !s.window) r.apply(i, r.byId[r.d.game].autoAct(s, i), now); } return now; };
test('局終報告：每局恰好一次，重新載入不重複，作廢不送；票券不廣播', () => {
  for (const game of ['bigtwo', 'bluff']) {
    const got = [], open = (saved, now = 0) => new Room({ engines: [bigtwo, bluff], code: 'ABCDEF', now, saved, onOver: x => { got.push(x); throw new Error('接收端出錯也不影響牌局'); } });
    const error = console.error; console.error = () => {};
    try {
      let r = open(); for (const i of [1, 2, 3]) r.join(tok(i), 'P' + i, 0, { ticket: 'ticket.' + i, profile: { level: i, avatar: 'a5', evil: { a: 'x\u202e' + 'y'.repeat(200) } } });
      assert.equal(r.join(tok(1), 'P1', 0, { ticket: 'ticket.1', profile: { level: 1 } }).back, true); let t = toDeal(r, 0, game, 'classic', 'last');
      const l = JSON.stringify(r.lobbyFor(2, t)); assert.ok(!l.includes('ticket')); assert.equal(r.lobbyFor(2, t).members[1].profile.level, 2); assert.equal(r.member(2).avatar, 'a5'); assert.equal(r.member(2).profile.evil.a.length, 80);
      r = open(r.serialize(), t); for (const i of [1, 2, 3]) add(r, i, t); r.quitGame(3, t); t = finishAll(r, t); assert.equal(r.d.phase, 'over'); assert.equal(got.length, 1);
      const x = got[0]; assert.match(x.gameId, /^[0-9a-f]{24}$/); assert.deepEqual([x.game, x.mode, x.finish, x.practice], [game, 'classic', 'last', false]);
      assert.deepEqual(x.players.map(p => [p.pid, p.ticket, p.bot, p.quit]), [1, 2, 3].map(i => [i, 'ticket.' + i, null, i === 3])); assert.deepEqual(x.players.map(p => p.rank).sort(), [1, 2, 3]); assert.equal(x.players.find(p => p.rank === 1).win, true);
      for (const p of x.players) { assert.equal(p.delta, 4 - 2 * p.rank); assert.equal(typeof p.stats.left, 'number'); assert.ok(p.stats.topTier >= 0); }
      r = open(r.serialize(), t); r.tick(t); assert.equal(got.length, 1); add(r, 1, t); add(r, 2, t); add(r, 3, t); assert.ok(r.rematch(1, t).ok); assert.ok(r.endGame(1).ok); assert.equal(got.length, 1);
      r = open(r.serialize(), t); for (const i of [1, 2, 3]) add(r, i, t); t = toDeal(r, t, game, 'classic'); finishAll(r, t); assert.equal(got.length, 2); assert.notEqual(got[1].gameId, got[0].gameId);
    } finally { console.error = error; }
  }
});
test('票券與名片：格式不對就當作沒有', () => {
  assert.equal(cleanTicket('a b'), null); assert.equal(cleanTicket('x'.repeat(3000)), null); assert.equal(cleanTicket('abc.DEF-_'), 'abc.DEF-_'); assert.equal(cleanProfile([1]), null); assert.equal(cleanProfile({ a: 'x'.repeat(3000) }), null);
  assert.deepEqual(cleanProfile(JSON.parse('{"a":1,"__proto__":{"x":1},"b":[1,{"c":"d"}],"壞":1}')), { a: 1, b: [1, { c: 'd' }] });
});
// ---- 電腦玩家 ----
const withBots = (humans, bots, level = 'normal', opt = {}) => { const r = new Room({ engines: [bigtwo, bluff], code: 'ABCDEF', now: 0, rng: opt.rng, ...opt }); for (let i = 1; i <= humans; i++) add(r, i); for (let i = 0; i < bots; i++) assert.ok(r.addBot(1, level).ok); return r; };
const V2 = (r, t) => r.lobbyFor(1, t).vote;
function vote2(r, t, game, mode = 'classic', finish = 'first') {
  assert.ok(r.start(1, t).ok); for (const [k, x] of [['game', game], ['mode', mode], ['finish', finish]]) { if (V2(r, t)?.kind !== k) continue; for (const m of r.d.members) if (!m.bot && m.connected) assert.ok(r.vote(m.pid, x, t).ok, x); r.tick(t += EARLY_MS); assert.deepEqual(V2(r, t).result.void, []); r.tick(t += REVEAL_MS); }
  assert.equal(r.d.phase, 'playing'); return t;
}
test('加入、移除、調難度：只有房主、只在牌局外；電腦最多補到 8 人', () => {
  const r = withBots(2, 2); assert.equal(r.addBot(2, 'easy').ok, false); assert.equal(r.addBot(1, 'god').ok, false); assert.deepEqual(r.lobbyFor(2, 0).members.map(m => m.bot), [null, null, 'normal', 'normal']); assert.ok(!JSON.stringify(r.lobbyFor(2, 0)).includes('bot-'));
  assert.equal(new Set(r.d.members.map(m => m.name)).size, 4); assert.equal(new Set(r.d.members.map(m => m.avatar)).size, 4); assert.ok(r.setBot(1, 3, 'hard').ok); assert.equal(r.setBot(1, 2, 'hard').ok, false); assert.equal(r.setBot(2, 3, 'easy').ok, false);
  assert.equal(r.kick(2, 3).ok, false); assert.ok(r.kick(1, 3).ok); assert.equal(r.d.members.length, 3); assert.equal(r.d.banned.length, 0); for (let k = 0; k < 5; k++) assert.ok(r.addBot(1, 'easy').ok); assert.match(r.addBot(1, 'easy').error, /最多 8 人/);
  const bot = r.d.members.find(m => m.bot).name; r.join(tok(40), bot, 0); assert.equal(r.d.members.at(-1).name, bot); assert.equal(new Set(r.d.members.map(m => m.name)).size, r.d.members.length); // 名字讓給真人
  const one = withBots(1, 1); vote2(one, 0, 'bigtwo'); assert.equal(one.addBot(1, 'easy').ok, false); assert.equal(one.kick(1, 2).ok, false); assert.equal(one.setBot(1, 2, 'easy').ok, false);
});
test('電腦不投票、不算廢票，不影響提早收尾；一個真人加電腦就能開始', () => {
  const r = withBots(1, 3); assert.equal(r.startError(), null); r.start(1, 0); assert.equal(V2(r, 0).remaining, ROUND_MS); r.vote(1, 'bluff', 10); assert.equal(V2(r, 10).remaining, EARLY_MS);
  const q = withBots(2, 2); q.start(1, 0); q.vote(1, 'bluff', 0); q.tick(ROUND_MS); assert.deepEqual(V2(q, ROUND_MS).result.void, [2]); assert.equal(q.vote(3, 'bluff', 0).ok, false);
});
test('房主重新整理時，有電腦湊人數也會等真人接回才揭曉', () => {
  const r = withBots(2, 2); r.start(1, 0); r.vote(1, 'bluff', 100); const b = new Room({ engines: [bigtwo, bluff], saved: r.serialize(), now: 1000 }); add(b, 1, 1000); assert.ok(b.d.members.filter(m => m.bot).every(m => m.connected));
  assert.equal(b.tick(ROUND_MS + 500), null); assert.equal(V2(b, ROUND_MS + 500).result, null); add(b, 2, 12000); assert.ok(b.vote(2, 'bluff', 12100).ok); b.tick(13200); assert.equal(V2(b, 13200).result.id, 'bluff');
});
test('兩真人兩電腦：兩個遊戲、三種難度都打得完，出手與質疑有自然的時間', () => {
  for (const [game, level] of [['bigtwo', 'easy'], ['bigtwo', 'hard'], ['bluff', 'normal']]) {
    let k = 7; const rng = () => (k = (k * 48271) % 2147483647) / 2147483647, r = withBots(2, 2, level, { rng }); let now = vote2(r, 0, game, 'joker' , 'last'), since = now, first = true; const moves = [];
    for (let n = 0; n < 60000 && r.d.phase === 'playing'; n++) {
      now += 250; const s = r.d.state, spot = r.spot, x = r.tick(now); if (x && r.d.phase === 'playing') { const e = x.events[0]; if (e.type === 'play' && r.member(r.d.seats[e.player]).bot && !first) moves.push(now - since); first = false; }
      const t = r.d.state; if (r.d.phase === 'playing') for (const p of [1, 2]) { const i = r.seatOf(p); if (t.window ? r.byId[game].view(t, i).canChallenge : t.turn === i) r.act(p, r.byId[game].autoAct(t, i), now); } if (r.spot !== spot) since = now; void s;
    }
    assert.equal(r.d.phase, 'over'); assert.ok(moves.every(ms => ms >= 700), JSON.stringify(moves.slice(0, 9))); assert.ok(r.rematch(1, now).ok); assert.equal(r.d.seats.length, 4);
  }
});
test('質疑窗：真人都表態、只剩電腦時很快結束，不用等 8 秒', () => {
  const r = withBots(2, 4, 'easy', { rng: () => .999 }); const t = vote2(r, 0, 'bluff'); r.d.state = { ...r.d.state, turn: 0, leader: 0, hands: r.d.state.hands.map(h => h.filter(c => c[0] !== 'X')) }; r.d.step++;
  const c = r.d.state.hands[0][0]; assert.ok(r.act(1, { type: 'play', cards: [c], claim: c[0] }, t).ok); let now = t; for (let k = 0; k < 4; k++) r.tick(now += 100); assert.ok(r.d.state.window); assert.ok(r.act(2, { type: 'trust' }, now).ok); const from = now;
  while (r.d.state.window && now < from + 9000) r.tick(now += 50); assert.ok(now - from < 1500, `等了 ${now - from}`);
});
test('真人進來就取代最後加入的電腦；真人走了電腦補回來', () => {
  const r = withBots(3, 1); let t = vote2(r, 0, 'bigtwo'); assert.deepEqual(r.d.seats, [1, 2, 3, 4]); add(r, 9, t); r.d.phase = 'over'; r.d.state = { ...r.d.state, phase: 'over', result: { winner: 0, delta: [3, -1, -1, -1], scores: [3, -1, -1, -1], hands: [[], [], [], []] } };
  const pid = r.d.members.at(-1).pid; assert.ok(r.rematch(1, t).ok); assert.deepEqual(r.d.seats, [1, 2, 3, pid]); assert.ok(r.member(4).bot); r.d.phase = 'over'; r.d.state.phase = 'over'; r.leave(pid); assert.ok(r.rematch(1, t).ok); assert.ok(r.d.seats.includes(4));
  const q = withBots(2, 6); for (let i = 20; i < 25; i++) assert.ok(add(q, i).ok); assert.equal(q.d.members.length, 12); q.start(1, 0); assert.equal(V2(q, 0).kind, 'mode'); // 7 個真人，只能玩吹牛
  const s = withBots(2, 6); s.start(1, 0); assert.deepEqual(V2(s, 0).options.map(o => o.off), ['', '']); // 電腦太多不擋大老二，只是少坐幾個
});
test('真人全部退出就作廢，電腦不算真人；報告標出電腦難度', () => {
  const got = [], r = withBots(2, 2, 'hard', { onOver: x => got.push(x) }), t = vote2(r, 0, 'bigtwo'); r.quitGame(1, t); assert.equal(r.d.phase, 'playing'); r.quitGame(2, t); assert.equal(r.d.phase, 'lobby'); assert.equal(got.length, 0); assert.equal(r.d.members.length, 4);
  const u = vote2(r, t, 'bigtwo'); finishAll(r, u); assert.deepEqual(got[0].players.map(p => p.bot), [null, null, 'hard', 'hard']); assert.equal(got[0].ranked, true);
});
test('思考到一半局面變了：結果作廢，不會套到新的局面；算不出來就用保守的走法', () => {
  const jobs = [], r = withBots(1, 2, 'hard', { brain: (job, done) => jobs.push({ job, done }) }); let t = vote2(r, 0, 'bigtwo') + 20000; const bot = r.d.seats.findIndex(p => r.member(p).bot); r.d.state = { ...r.d.state, turn: bot, mustInclude: null, pending: [] }; r.d.step++;
  r.tick(t); const old = jobs.at(-1); assert.ok(old.job.alive()); assert.ok(r.apply(bot, { type: 'play', cards: [r.d.state.hands[bot][0]] }, t).ok); assert.equal(old.job.alive(), false); const before = JSON.stringify(r.d.state); old.done({ type: 'play', cards: ['2S'] }); r.tick(t += 100); assert.equal(JSON.stringify(r.d.state), before);
  const next = r.d.state.turn; if (r.member(r.d.seats[next]).bot) { jobs.at(-1).done(null); r.tick(t += 5000); assert.notEqual(r.d.state.turn, next); }
});
test('單人練習：直接發牌、可換設定、報告標示練習；重新載入接著打', () => {
  const got = [], r = new Room({ engines: [bigtwo, bluff], code: 'P-1', practice: true, onOver: x => got.push(x) }); r.join('practice-self-00', '我', 0);
  assert.equal(r.startPractice(1, { game: '__proto__', mode: 'x', level: 'easy', bots: 1 }, 0).ok, false); assert.ok(r.startPractice(1, { game: 'bluff', mode: 'classic', level: 'easy', bots: 5, finish: 'last' }, 0).ok); assert.deepEqual([r.d.seats.length, r.d.rules.finish, r.lobbyFor(1, 0).practice], [6, 'last', true]);
  assert.ok(r.startPractice(1, { game: 'bigtwo', mode: 'joker', level: 'hard', bots: 9 }, 0).ok); assert.deepEqual([r.d.seats.length, r.d.game, r.d.roundNo], [4, 'bigtwo', 2]); assert.ok(r.d.members.slice(1).every(m => m.bot === 'hard'));
  const b = new Room({ engines: [bigtwo, bluff], saved: r.serialize(), practice: true, now: 10, onOver: x => got.push(x) }); b.join('practice-self-00', '我', 10); assert.ok(b.viewFor(1, 10).view.hand.length); finishAll(b, 10); assert.equal(got.length, 1); assert.equal(got[0].practice, true); assert.ok(b.rematch(1, 1e6).ok);
  assert.equal(withBots(1, 1).startPractice(1, { game: 'bluff', mode: 'classic', level: 'easy', bots: 1 }, 0).ok, false);
});
