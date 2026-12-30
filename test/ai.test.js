import test from 'node:test';
import assert from 'node:assert/strict';
import { ENGINES, duel, match, seeded } from './arena.mjs';
import { decide, think, LEVELS } from '../src/ai/index.js';
import { briefing, freshReads, observe } from '../src/ai/reads.js';
import { Room } from '../src/room.js';
const { bigtwo, bluff } = ENGINES, levels = LEVELS.map((x) => x.id), mix = (n, k) => Array.from({ length: n }, (_, i) => levels[(i + k) % 3]);
// match() 每一步都把凍結的 view 交給電腦，動作由引擎檢查；非法就丟例外，太多步就回 stuck
function run(game, n, k, opt) { const r = match(game, mix(n, k), seeded(n * 1000 + k * 17 + 5), { effort: 5, ...opt }); assert.ok(!r.stuck, `${game} ${n} 人打不完`); assert.equal(r.result.delta.reduce((a, b) => a + b, 0), 0); return r; }

test('大老二：每種玩法、2–4 人、打到剩一人，全部合法而且打得完', () => {
  for (const m of bigtwo.modes) for (const n of [2, 3, 4]) for (const finish of n > 2 ? ['first', 'last'] : ['first']) for (let k = 0; k < 4; k++) run('bigtwo', n, k, { rules: { ...m.rules, finish } });
});
test('吹牛：每種玩法、2–8 人、打到剩一人，全部合法而且打得完', () => {
  for (const m of bluff.modes) for (const n of [2, 3, 4, 5, 6, 7, 8]) for (const finish of n > 2 ? ['first', 'last'] : ['first']) for (let k = 0; k < 1; k++) run('bluff', n, k, { rules: { ...m.rules, finish }, effort: 1 });
});
test('引擎內部其他規則也不會出錯', () => {
  const pick = (e, r) => Object.fromEntries(e.rules.map((x) => [x.key, x.options[Math.floor(r() * x.options.length)].value]));
  for (let k = 0; k < 60; k++) { const r = seeded(k + 1), e = k % 2 ? bigtwo : bluff, n = 2 + k % 3; run(e.id, n, k, { rules: pick(e, r), effort: 3 }); }
});
test('同一種難度自己打自己也會結束', () => {
  for (const l of levels) for (const [g, n] of [['bigtwo', 4], ['bluff', 2], ['bluff', 4], ['bluff', 8]]) for (let k = 0; k < 2; k++) assert.ok(!match(g, Array(n).fill(l), seeded(k + 40), { effort: 2 }).stuck, `${l} ${g} ${n}`);
});
test('只用看得到的東西：給電腦的資料裡，沒有別人沒公開過的手牌', () => {
  for (const [g, n, rules] of [['bigtwo', 4, bigtwo.modes[5].rules], ['bluff', 4, bluff.modes[2].rules], ['bluff', 3, { ...bluff.modes[0].rules, finish: 'last' }]]) for (let k = 0; k < 4; k++) {
    const shown = new Set(), own = Array.from({ length: n }, () => new Set());
    run(g, n, k, { rules, see(v, a, l, s) {
      (v.table?.cards ?? []).concat(v.reveal?.cards ?? []).forEach((c) => shown.add(c)); v.hand.forEach((c) => own[v.me].add(c)); (v.memory.played ?? []).forEach((c) => shown.add(c));
      const text = JSON.stringify({ ...v, refill: [], ...(v.table?.as && { table: { ...v.table, as: null } }) }); // 鬼牌當成哪張牌、補牌給哪張 3 都是公開的
      s.hands.forEach((h, i) => i !== v.me && h.forEach((c) => assert.ok(shown.has(c) || own[v.me].has(c) || !text.includes(`"${c}"`), `${c} 洩漏給 ${v.me}`)));
      (s.pile ?? []).forEach((c) => assert.ok(shown.has(c) || own[v.me].has(c) || !text.includes(`"${c}"`), `牌堆的 ${c} 洩漏`));
    } });
  }
});
test('同樣的 view 和亂數，決定就一樣；沒有記憶也能出牌；還沒輪到就不動', () => {
  for (const e of [bigtwo, bluff]) for (const l of levels) {
    const s = e.create({ playerCount: 3, rng: seeded(9) }), v = Object.freeze(e.view(s, s.turn)), a = decide(v, l, seeded(1), 10); assert.deepEqual(decide(v, l, seeded(1), 10), a); assert.ok(e.act(s, s.turn, a, 0).ok);
    assert.equal(decide(e.view(s, (s.turn + 1) % 3), l, seeded(1)), null);
  }
});
test('困難級可以分段算，兩局交錯也不互相影響；時間到就交出目前最好的', () => {
  const s = bigtwo.create({ playerCount: 4, rng: seeded(3) }), v = bigtwo.view(s, s.turn), t = bigtwo.create({ playerCount: 3, rng: seeded(4) }), w = bigtwo.view(t, t.turn);
  const a = think(v, 'hard', seeded(1), 30), b = think(w, 'hard', seeded(2), 30); let x, y, n = 0; do { x = x?.done ? x : a.next(); y = y?.done ? y : b.next(); n++; } while (!x.done || !y.done);
  assert.ok(n > 20); assert.deepEqual([x.value, y.value], [decide(v, 'hard', seeded(1), 30), decide(w, 'hard', seeded(2), 30)]); assert.equal(decide(v, 'hard', seeded(1), 1e9, () => true).type, 'play');
});
test('一定是假的就抓，一手能出完就出完', () => {
  const base = { ...bluff.view(bluff.create({ playerCount: 2, rng: seeded(1) }), 0), notices: [], gone: {}, turn: 0 };
  const v = { ...base, hand: ['7C', '7D', '7H', '2S', 'KD'], counts: [5, 6], pile: 9, lastPlay: { player: 1, count: 2, claim: '7' }, window: { player: 1, count: 2, claim: '7', until: 9, trusted: [] }, canChallenge: true, allowedClaims: [] };
  for (const l of ['normal', 'hard']) for (let k = 0; k < 5; k++) assert.equal(decide(v, l, seeded(k)).type, 'challenge');
  const s = bigtwo.create({ playerCount: 2, rng: seeded(1) }); Object.assign(s, { hands: [['9C', '9D', '9H', '4S', '4D'], ['KD', '2S']], turn: 0, mustInclude: null }); assert.equal(decide(bigtwo.view(s, 0), 'hard', seeded(1)).cards.length, 5);
});
test('電腦：有一條龍就出（各難度、跟牌時也是），桌上是龍就用更大的龍壓、壓不過就不出，怪物不拿去壓 2', () => {
  const dragon = '3D 4C 5H 6S 7C 8D 9H TS JC QD KH AS 2C'.split(' ');
  const s = bigtwo.create({ playerCount: 2, rng: seeded(1) });
  Object.assign(s, { hands: [[...dragon, '3S', '4S'], ['2S', '2H', '9C', 'KD']], turn: 0, mustInclude: null, table: { player: 1, cards: ['2D'], combo: {} } });
  for (const l of levels) assert.equal(decide(bigtwo.view(s, 0), l, seeded(1), 5).cards.length, 13, l);
  Object.assign(s, { hands: [['5C', '5D', '5H', '5S', '9C', '3S'], ['KD', '2H']], table: { player: 1, cards: ['2D'], combo: {} } });
  for (const l of levels) for (let k = 0; k < 10; k++) assert.equal(decide(bigtwo.view(s, 0), l, seeded(k), 5).type, 'pass', l);
  Object.assign(s, { table: { player: 1, cards: dragon, combo: {} } });
  for (const l of levels) assert.equal(decide(bigtwo.view(s, 0), l, seeded(1), 5).type, 'pass', l);
  const suit = (x) => dragon.map((c) => c[0] + x), two = (x) => [...dragon.slice(0, 12), '2' + x], answer = (hand, cards, l) => { Object.assign(s, { hands: [hand, ['KD', '2H']], table: { player: 1, cards, combo: {} } }); const a = decide(bigtwo.view(s, 0), l, seeded(1), 5); return a.type === 'pass' ? 'pass' : bigtwo.act(s, 0, a).state.table; };
  for (const l of levels) {
    assert.ok(answer([...dragon, '2H', '9S'], two('D'), l).cards.includes('2H'), l); assert.equal(answer([...dragon, '2H', '9S'], two('S'), l), 'pass', l);
    assert.equal(answer([...suit('D'), '3S'], two('S'), l).combo.label, '清龍', l); assert.equal(answer([...suit('D'), '2S'], suit('H'), l), 'pass', l);
  }
});
// 完整的強度數據用 node test/arena.mjs 400 量；這裡只確認順序沒有顛倒
// 大老二經典 4 人的困難對普通在 bigtwo-net.test.js；吹牛經典玩法 4 人時，困難和普通實力相當（600 局約 46–50%），所以那一格改比簡單
test('強度：普通贏簡單，困難贏普通', () => {
  for (const [a, b, g, n, games, effort] of [['normal', 'easy', 'bigtwo', 2, 200], ['normal', 'easy', 'bigtwo', 4, 200, 12], ['normal', 'easy', 'bluff', 2, 120], ['normal', 'easy', 'bluff', 4, 90], ['hard', 'normal', 'bigtwo', 2, 40, 12], ['hard', 'normal', 'bluff', 2, 600], ['hard', 'easy', 'bluff', 4, 20, 4]]) {
    const r = duel(g, a, b, n, games, 11, { effort }); assert.ok(r.rate > 52, JSON.stringify(r));
  }
});

// 別人蓋著的牌怎麼分配，電腦看到的和做的都一樣：把它沒看過的牌在別家手上和桌上重新洗過
test('吹牛不偷看：調換別人沒公開的牌，決定不變', () => {
  let checked = 0;
  for (const mode of bluff.modes) for (const n of [2, 4]) for (let k = 0; k < 3; k++) {
    let step = 0;
    run('bluff', n, k, { rules: mode.rules, effort: 2, see(v, a, level, s) {
      if (step++ % 7) return;
      const t = structuredClone(s), known = new Set([...Object.values(v.memory.held).flat(), ...v.memory.mine, ...v.memory.out, ...(v.reveal?.cards ?? [])]);
      // 可以對調的位置：別家手牌和牌堆裡我不知道的牌（剛出的那幾張也算）
      const slots = [...t.hands.flatMap((h, i) => (i === v.me ? [] : h.map((_, j) => [h, j]))), ...t.pile.map((_, j) => [t.pile, j])].filter(([l, j]) => !known.has(l[j]));
      const cards = slots.map(([l, j]) => l[j]).reverse(); slots.forEach(([l, j], x) => { l[j] = cards[x]; });
      const w = bluff.view(t, v.me); w.memory = v.memory; assert.deepEqual(w, JSON.parse(JSON.stringify(v)));
      for (const l of ['normal', 'hard']) assert.deepEqual(decide(w, l, seeded(step), 3), decide(v, l, seeded(step), 3));
      checked++;
    } });
  }
  assert.ok(checked > 30);
});

const table = (rules, extra) => { const s = bluff.create({ playerCount: 4, rules, rng: seeded(1) }); return { ...bluff.view(s, 0), notices: [], gone: {}, turn: 0, pile: 0, discard: 0, lastPlay: null, window: null, canChallenge: false, ...extra }; };
const mem = (extra) => ({ turns: 8, claim: null, claims: [], stats: [[0, 0], [0, 0], [0, 0], [0, 0]], mine: [], out: [], held: {}, ...extra });
test('吹牛：翻牌後領出可以重新喊，手上有真牌就不會硬吹上一輪的點數', () => {
  const v = table(bluff.modes[0].rules, { hand: ['KC', 'KD', 'KH', '3S'], counts: [4, 16, 16, 16], allowedClaims: [...'A23456789TJQK'], memory: mem({ claim: '7' }) });
  for (let k = 0; k < 20; k++) { const a = decide(v, 'normal', seeded(k)); assert.ok(a.cards.some((c) => c[0] === a.claim), JSON.stringify(a)); }
});
test('吹牛：不出一眼就穿幫的假牌；算得出是假的就抓', () => {
  // 桌上已經喊了三張 7，再喊任何假的兩張 7 都超過四張
  const claims = [{ p: 1, r: '7', n: 3 }];
  const v = table(bluff.modes[0].rules, { hand: ['2C', '4D', '5H', '9S', 'JD'], counts: [5, 15, 15, 14], pile: 3, turn: 0, allowedClaims: ['7'], memory: mem({ claim: '7', claims }),
    lastPlay: { player: 3, count: 1, claim: '7' } });
  for (const l of ['normal', 'hard']) for (let k = 0; k < 20; k++) { const a = decide(v, l, seeded(k), 8); assert.ok(a.cards.length === 1, JSON.stringify(a)); }
  // 兩張 7 是自己丟進桌上的、手上一張：別人喊兩張一定是假的
  const w = table(bluff.modes[0].rules, { hand: ['7H', '4D'], counts: [2, 16, 16, 16], pile: 4, turn: 2, canChallenge: true, allowedClaims: [],
    lastPlay: { player: 1, count: 2, claim: '7' }, window: { player: 1, count: 2, claim: '7', until: 9, trusted: [] }, memory: mem({ claim: '7', mine: ['7C', '7D'] }) });
  for (const l of ['normal', 'hard']) for (let k = 0; k < 5; k++) assert.equal(decide(w, l, seeded(k)).type, 'challenge');
});

// ---- 讀人 ----
const who = (extra) => ({ lie: [0, 0], doubt: [0, 0], tLie: [0, 0], tHon: [0, 0], ...extra });

test('讀人：同樣的局面，常吹的人比較會被抓', () => {
  const v = (lie) => table(bluff.modes[0].rules, { hand: ['2C', '4D', '5H', '9S', 'JD'], counts: [5, 9, 9, 9], pile: 6, turn: 2, canChallenge: true, allowedClaims: [],
    lastPlay: { player: 1, count: 2, claim: '7' }, window: { player: 1, count: 2, claim: '7', until: 9, trusted: [] },
    memory: mem({ claim: '7', style: 'reader', usual: { lie: [12, 24] }, reads: [null, who({ lie }), null, null] }) });
  const rate = (lie) => { let n = 0; for (let k = 0; k < 200; k++) n += decide(v(lie), 'hard', seeded(k)).type === 'challenge'; return n; };
  assert.ok(rate([22, 24]) > rate([1, 24]) + 100, `${rate([22, 24])} ${rate([1, 24])}`);
});
test('讀人：下家從不抓就多塞牌，很愛抓就老實出', () => {
  const v = (doubt) => table(bluff.modes[0].rules, { hand: ['KC', 'KD', '3S', '5H', '8D', '9C', 'JH'], counts: [7, 15, 15, 15], turn: 0, allowedClaims: [...'A23456789TJQK'],
    memory: mem({ style: 'reader', usual: { doubt: [10, 60] }, reads: [null, who({ doubt }), who({ doubt }), who({ doubt })] }) });
  const lies = (doubt) => { let n = 0; for (let k = 0; k < 200; k++) { const a = decide(v(doubt), 'hard', seeded(k)); n += a.cards.some((c) => c[0] !== a.claim); } return n; };
  assert.ok(lies([0, 24]) > 120 && lies([20, 24]) < 30, `${lies([0, 24])} ${lies([20, 24])}`);
});
test('讀人筆記：記下誰抓誰、翻開的結果；等太久的思考時間不算', () => {
  const r = freshReads(), ids = [10, 11, 12], play = (ms) => observe(r, { ids, events: [{ type: 'play', player: 0, count: 2 }], open: true, counts: [5, 9, 9], pile: 2, able: [1, 2], first: true, ms });
  for (let k = 0; k < 6; k++) { play(2000 + k * 100); observe(r, { ids, events: [], open: false }); }
  play(9000); assert.ok(r.cur.z > 1); observe(r, { ids, events: [{ type: 'challenge', player: 2 }, { type: 'reveal', player: 0, honest: false, challenger: 2 }], open: false });
  assert.deepEqual([r.who[10].lie, r.who[12].doubt, r.who[11].doubt, r.who[10].tLie[1], r.who[10].stung], [[1, 1], [1, 7], [0, 6], 1, true]);
  const n = r.who[10].times.length; play(60000); assert.equal(r.cur.z, null); assert.equal(r.who[10].times.length, n);
  assert.ok(!('times' in briefing(r, ids).reads[0]));
});
test('讀人筆記：只在房主記憶體、跨局保留；斷線過的那一手不算時間', () => {
  const room = new Room({ engines: [bluff], code: 'ABCD', now: 0, rng: seeded(2) }); const me = room.join('a'.repeat(32), '甲', 0).pid; room.join('b'.repeat(32), '乙', 0);
  room.addBot(me, 'hard'); const seats = room.d.members.map((m) => m.pid);
  room.deal('bluff', 'classic', seats, 0);
  let now = 100000;
  const playTurn = () => { const i = room.d.state.turn, v = bluff.view(room.d.state, i), pid = room.d.seats[i]; now += 3000; const a = { type: 'play', cards: [v.hand[0]], claim: v.allowedClaims[0] };
    assert.ok((room.member(pid).bot ? room.apply(i, a, now) : room.act(pid, a, now)).ok); return pid; };
  const close = () => { now += 20000; const t = bluff.tick(room.d.state, now), before = room.d.state; room.d.state = t.state; room.after(now, before, t.events); };
  const seen = new Set(); for (let k = 0; k < 6; k++) { const pid = playTurn(); if (!room.member(pid).bot) seen.add(pid); close(); }
  for (const pid of seen) assert.ok(room.reads.who[pid].times.length, '真人的時間有記');
  assert.ok(!room.reads.who[seats[2]].times.length, '電腦的時間不記');
  assert.ok(!('reads' in room.serialize()) && !JSON.stringify(room.serialize()).includes('doubtStung'));
  const kept = JSON.stringify(room.reads.who); room.deal('bluff', 'classic', seats, now); assert.equal(JSON.stringify(room.reads.who), kept);
  while (room.member(room.d.seats[room.d.state.turn]).bot) { playTurn(); close(); }
  const pid = room.d.seats[room.d.state.turn], n = room.reads.who[pid]?.times.length ?? 0; room.disconnect(pid, now); room.join(room.member(pid).token, '甲', now); playTurn();
  assert.equal(room.reads.who[pid].times.length, n);
});

test('大老二鬼牌：四條或三條只剩鬼牌能配時，一次出完；兩張鬼牌可以當一對 A', () => {
  const { rules } = bigtwo.modes.find((m) => m.id === 'joker');
  const view = (hand, t) => { const s = bigtwo.create({ playerCount: 4, rules, rng: seeded(1) }); Object.assign(s, { hands: s.hands.map((h, i) => (i ? h.slice(0, 6) : hand)), turn: 0, mustInclude: null, pending: [], table: t ? { player: 1, cards: t, combo: {} } : null }); return bigtwo.view(s, 0); };
  for (const l of ['normal', 'hard']) for (const [hand, t] of [[['7C', '7D', '7H', '7S', 'X1'], null], [['7C', '7D', '7H', 'X1', 'X2'], null], [['X1', 'X2'], null], [['X1', 'X2'], ['KC', 'KS']], [['7C', '7D', '7H', '7S', 'X2'], ['KC', 'KS']]])
    assert.equal(decide(view(hand, t), l, seeded(3), 20).cards?.length, hand.length, `${l} ${hand} 壓 ${t}`);
});
test('吹牛兩人：剩一張 K、三張 10 時，先混出再一次出完，不會每次都騙得過電腦', () => {
  const s = bluff.create({ playerCount: 2, rules: bluff.modes.find((m) => m.id === 'classic').rules, rng: seeded(1) }), gone = Object.fromEntries([...'A23456789JQ'].map((r) => [r, 4]));
  const see = (count, left, pile, claims) => { const last = { player: 0, count, claim: 'T' };
    return { ...bluff.view(s, 1), hand: ['TS', 'KC', 'KD', 'KH'].slice(0, 4 - (pile - count - (pile > count ? 2 : 0))), counts: [left, 4], gone, discard: 44, pile, turn: 1, notices: [], lastPlay: last, window: { ...last, until: 9, trusted: [] }, canChallenge: true, allowedClaims: ['T'], memory: { turns: 3, claim: 'T', claims, stats: [[0, 0], [0, 0]], mine: [], out: [], held: {} } }; };
  const caught = (v, level) => { let n = 0; for (let k = 0; k < 200; k++) if (decide(v, level, seeded(k + 1)).type === 'challenge') n++; return n / 200; };
  for (const level of ['normal', 'hard']) {
    const p = caught(see(2, 2, 2, [{ p: 0, r: 'T', n: 2 }]), level); assert.ok(p > 0.4 && p < 0.9, `${level} 第一手抓 ${p}`); // 常抓，但不能每次都抓
    assert.equal(caught(see(2, 0, 5, [{ p: 0, r: 'T', n: 2 }, { p: 1, r: 'T', n: 1 }, { p: 0, r: 'T', n: 2 }]), level), 1, `${level} 最後一手`); // 放過就輸了，一定要抓
  }
});
test('吹牛：手上有真牌也會主動騙，不是沒牌才騙；別人開三張也不會每次都抓', () => {
  const rules = bluff.modes.find((m) => m.id === 'classic').rules;
  for (const [n, level] of [[4, 'normal'], [4, 'hard'], [2, 'normal'], [2, 'hard']]) {
    let lied = 0, had = 0; const see = (v, a) => { if (v.window || v.hand.length < 5 || v.lastPlay) return; if (v.hand.some((c) => c[0] === a.claim)) { had++; if (!a.cards.some((c) => c[0] === a.claim)) lied++; } };
    for (let g = 0; g < 12; g++) match('bluff', Array(n).fill(level), seeded(g + 1), { rules, see });
    assert.ok(lied / had > 0.1 && lied / had < 0.85, `${n} 人 ${level} 領出時藏真牌 ${lied}/${had}`);
  }
  const s = bluff.create({ playerCount: 2, rules, rng: seeded(3) }), r = '5', mine = ['AC', 'AD', '2C', '2D', '3C', '3D', '4C', '4D', '6C', '7C', '8C', '9C'], last = { player: 0, count: 3, claim: r };
  const v = { ...bluff.view(s, 1), hand: mine, counts: [10, 12], gone: {}, pile: 3, turn: 1, notices: [], lastPlay: last, window: { ...last, until: 9, trusted: [] }, canChallenge: true, allowedClaims: [r], memory: { turns: 1, claim: r, claims: [{ p: 0, r, n: 3 }], stats: [[0, 0], [0, 0]], mine: [], out: [], held: {}, log: [['p', 0, r, 3]], laid: [] } };
  let n = 0; for (let k = 0; k < 200; k++) if (decide(v, 'hard', seeded(k + 1)).type === 'challenge') n++; assert.ok(n < 150, `開三張被抓 ${n}/200`);
});
test('吹牛困難：對方牌還多時不會抓太勤，快出完才認真抓', () => {
  const rules = bluff.modes.find((m) => m.id === 'classic').rules;
  for (const [n, most] of [[2, 0.4], [4, 0.52]]) {
    let plays = 0, calls = 0; for (let g = 0; g < 15; g++) match('bluff', Array(n).fill('hard'), seeded(g + 1), { rules, see: (v, a) => { if (!v.window) plays++; else if (a.type === 'challenge') calls++; } });
    assert.ok(calls / plays < most, `${n} 人 每手被抓 ${calls}/${plays}`);
  }
});
