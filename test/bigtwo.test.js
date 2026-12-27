import test from 'node:test';
import assert from 'node:assert/strict';
import { makeDeck, shuffle } from '../src/engine/cards.js';
import { readFileSync } from 'node:fs';
import { build } from '../scripts/rules.mjs';
import { Room, CLAIM_MS, PROXY_MS, cleanAction } from '../src/room.js';
import G, { classify, deal, dragonIn, jokerOutcomes, jokerText, legalReason, reading, suggest } from '../src/engine/bigtwo.js';

const c = (s) => s.split(' ');
const TW = G.modes[0].rules;
const HK = { ...TW, straight: 'hk', flush: 'suit', triple: 'yes', bombs: 'five', fiveRank: 'cross', passLock: 'free', scoring: 'hk' };
const EASY = { ...TW, straight: 'pure', fiveRank: 'cross', passLock: 'free', scoring: 'one' };
const seeded = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
// 把補牌都領完
const ready = (s) => { while (s.pending?.length) s = G.act(s, s.turn, { type: 'claim' }).state; return s; };
function st(hands, r = {}, table = null, extra = {}) {
  const s = G.create({ playerCount: hands.length, rules: { ...TW, ...r }, rng: seeded(1) });
  s.pending = [];
  return { ...s, hands: hands.map(c), turn: 0, mustInclude: null,
    table: table && { player: hands.length - 1, cards: c(table), combo: {} }, ...extra };
}
// a 能否壓過 b
const can = (a, b, r) => legalReason(G.view(st([a + ' 3C', '4C 4D'], r, b), 0), c(a)) === null;
const wins = (a, b, r) => { assert.ok(can(a, b, r), `${a} > ${b}`); assert.ok(!can(b, a, r), `!(${b} > ${a})`); };
const type = (s, r) => classify(c(s), { ...TW, ...r })?.type ?? null;

test('牌組與洗牌', () => {
  assert.equal(makeDeck().length, 52);
  const d = makeDeck({ decks: 2, jokers: 2 });
  assert.equal(new Set(d).size, 106);
  assert.deepEqual(shuffle(d).sort(), [...d].sort());
});
test('花色固定台式', () => { assert.ok(!G.rules.some((r) => r.key === 'suitOrder')); wins('5D', '5C'); wins('5D', '5C', { suitOrder: 'hk' }); wins('5S 5C', '5H 5D'); });
test('straight 台式', () => {
  wins('2C 3D 4D 5D 6D', 'TS JD QD KD AS'); wins('TC JD QD KD AC', '9S TD JS QS KS');
  wins('4D 5C 6C 7S 8C', 'AS 2S 3S 4S 5D');
  wins('2S 3D 4D 5D 6C', '2H 3S 4S 5S 6S'); // 比 2 的花色
  wins('AS 2S 3S 4S 5H', 'AC 2C 3D 4D 5S'); // A2345 比 2 的花色（5 的花色較大也沒用）
  wins('4C 5C 6C 7D 8S', '4S 5S 6S 7S 8H');
});
test('straight 港式', () => {
  const r = { straight: 'hk' };
  wins('AC 2C 3D 4D 5D', '2S 3S 4S 5S 6D', r); wins('2C 3C 4D 5D 6C', 'TS JS QS KS AD', r);
  wins('AC 2S 3D 4D 5C', 'AS 2H 3S 4S 5S', r);
});
test('straight 單純', () => {
  const r = { straight: 'pure' };
  assert.equal(type('2C 3D 4D 5D 6D', r), null); assert.equal(type('AC 2D 3D 4D 5D', r), null);
  assert.equal(type('JC QD KD AD 2D', r), null);
  wins('TC JD QD KD AC', '9S TD JS QS KS', r);
});
const why = (cards, r, table = null) => legalReason(G.view(st([cards + ' 3C', '4C 4D'], r, table), 0), c(cards));
test('JQKA2、QKA23、KA234 一律不是順', () => {
  assert.ok(!G.rules.some((r) => r.key === 'jqka2') && G.modes.every((p) => !('jqka2' in p.rules)));
  for (const straight of ['tw', 'hk', 'pure']) for (const x of ['JC QD KD AD 2D', 'QC KD AD 2D 3D', 'KC AD 2D 3D 4D', 'JC QC KC AC 2C']) {
    assert.equal(type(x, { straight, jqka2: 'yes' }), null);
  }
  assert.equal(why('JC QD KD AD 2D'), 'JQKA2 不算順'); assert.equal(why('QC KD AD 2D 3D'), 'QKA23 不算順');
  assert.equal(type('JC QC KC AC 2C', { flush: 'suit' }), 'flush'); // 仍可當普通同花
});
test('modes：六種玩法只差在兩對、小順、順、鬼牌', () => {
  assert.equal(G.presets, undefined); assert.ok(!G.rules.some((r) => r.key === 'firstLead'));
  const got = Object.fromEntries(G.modes.map((m) => [m.id, [m.rules.straightAllowed, m.rules.miniStraight, m.rules.twoPair, m.rules.jokers].join()]));
  assert.deepEqual(got, { classic: 'yes,no,no,none', twopair: 'yes,no,yes,none', mini: 'yes,yes,no,none', fancy: 'yes,yes,yes,none', nostraight: 'no,no,no,none', joker: 'yes,yes,yes,wild' });
  for (const m of G.modes) {
    assert.ok(m.label && m.help); assert.deepEqual(Object.keys(m.rules).sort(), G.rules.map((r) => r.key).sort());
    const { straight, bombs, fiveRank, passLock, scoring, triple, flush } = m.rules;
    assert.deepEqual([straight, bombs, fiveRank, passLock, scoring, triple, flush], ['tw', 'any', 'same', 'lock', 'tw', 'no', 'no']);
  }
});
test('twoPair 兩對', () => {
  const r = { twoPair: 'yes' };
  assert.equal(type('5C 5D 6C 6D 7H'), null); assert.equal(why('5C 5D 6C 6D 7H'), '這局不能出兩對');
  assert.equal(type('5C 5D 6C 6D 7H', r), 'twopair'); assert.equal(classify(c('5C 5D 6C 6D 7H'), r).label, '兩對');
  assert.equal(type('5C 5D 5H 5S 7H', r), 'quads'); assert.equal(type('5C 5D 5H 6S 6H', r), 'fullhouse');
  for (const bad of ['5C 5D 6C 7D 8H', '5C 5D 5H 6D 7H', '5C 5D 6C 6D']) assert.equal(type(bad, r), null);
  wins('9C 9D 3D 3H 4S', '8H 8S 7H 7S 2S', r); // 先比大配
  wins('9H 9S 4H 4D 2S', '9C 9D 5D 5H 4S', r); // 小配不看：大配花色大的贏
  wins('9C 9S 5C 5D 4S', '9H 9D 5H 5S 2S', r); // 大配最大花色
});
test('兩對的跨牌型順位最低', () => {
  const x = { twoPair: 'yes', fiveRank: 'cross', flush: 'suit' }, two = '2C 2D AH AS KS';
  const up = [two, '4D 5C 6C 7S 8C', '4H 6H 8H TH QH', '5C 5D 5H 6C 6D', '7C 7D 7H 7S 9C', '4D 5D 6D 7D 8D'];
  for (let i = 1; i < up.length; i++) for (let k = 0; k < i; k++) if (!up[k].split(' ').some((y) => up[i].includes(y))) wins(up[i], up[k], x);
  assert.ok(!can(up[1], two, { twoPair: 'yes' })); wins(up[4], two, { twoPair: 'yes', bombs: 'five' });
});
test('miniStraight 小順', () => {
  const r = { miniStraight: 'yes' };
  assert.equal(type('5S 6S 7S'), null); assert.equal(why('5S 6S 7S'), '這局不能出小順');
  assert.equal(classify(c('5S 6S 7S'), r).label, '小順');
  for (const bad of ['5S 6S 7H', '5S 6S 8S', '5S 6S', 'KS AS 2S']) assert.equal(type(bad, r), null);
  assert.equal(why('KS AS 2S', r), 'KA2 不算小順');
  wins('5S 6S 7S', '5H 6H 7H', r); wins('6C 7C 8C', '5S 6S 7S', r);
  wins('2C 3C 4C', 'QS KS AS', r); wins('QC KC AC', 'JS QS KS', r); wins('3D 4D 5D', 'AS 2S 3S', r);
  const hk = { ...r, straight: 'hk' };
  wins('AC 2C 3C', '2S 3S 4S', hk); wins('2C 3C 4C', 'QS KS AS', hk); wins('QC KC AC', 'JS QS KS', hk);
  const pure = { ...r, straight: 'pure' };
  for (const bad of ['AS 2S 3S', '2S 3S 4S', 'KS AS 2S']) assert.equal(type(bad, pure), null);
  wins('QC KC AC', 'JS QS KS', pure);
});
test('小順只壓小順，怪物牌看 bombs', () => {
  const r = { miniStraight: 'yes', triple: 'yes' }, m = '5S 6S 7S', q = '9C 9D 9H 9S TC', sf = '4C 5C 6C 7C 8C';
  assert.ok(!can('9C 9D 9H', m, r)); assert.ok(!can('8S 9S TS', '5C 5D 5H', r)); assert.equal(why('9C 9D 9H', r, m), '三條和小順不能互壓');
  assert.ok(!can('8S 9S TS', '5C', r)); assert.ok(!can('4D 5C 6C 7H 8C', m, r));
  wins(q, m, r); wins(sf, m, r);
  assert.ok(!can(q, m, { ...r, bombs: 'five' })); assert.ok(!can(sf, m, { ...r, bombs: 'five' }));
});
test('straightAllowed 選不行時只擋不同花的順', () => {
  const r = { straightAllowed: 'no' };
  assert.equal(type('4D 5C 6C 7S 8C'), 'straight'); assert.equal(type('4D 5C 6C 7S 8C', r), null);
  assert.equal(why('4D 5C 6C 7S 8C', r), '這局不能出順');
  assert.equal(type('4C 5C 6C 7C 8C', r), 'straightflush'); assert.equal(type('5S 6S 7S', { ...r, miniStraight: 'yes' }), 'ministraight');
  wins('2C 3C 4C 5C 6C', 'TS JS QS KS AS', r); // 順大小仍有作用
  assert.ok(G.rules.find((x) => x.key === 'straight').showIf === undefined);
});
test('flush', () => {
  assert.equal(type('3C 5C 7C 9C JC'), null); assert.equal(type('3C 4C 5C 6C 7C'), 'straightflush');
  wins('3S 5S 7S 9S JS', '4H 6H 8H TH 2H', { flush: 'suit' }); wins('4H 6H 8H TH 2H', '3S 5S 7S 9S JS', { flush: 'rank' });
  wins('4H 5H 7H 9H JH', '3H 5H 7H 9H JH', { flush: 'suit' }); wins('3S 5S 7S 9S JS', '3H 5H 7H 9H JH', { flush: 'rank' });
});
test('triple 與胡、鐵支、壞牌型', () => {
  assert.equal(type('5C 5D 5H'), null); assert.equal(type('5C 5D 5H', { triple: 'yes' }), 'triple');
  wins('6C 6D 6H', '5C 5D 5H', { triple: 'yes' });
  wins('6C 6D 6H 3D 3H', '5C 5D 5H 2D 2H');
  assert.equal(type('5C 5D 5H 5S'), null); assert.equal(type('5C 5D 5H 5S 9C'), 'quads');
  for (const x of ['5C 6D', '5C 5D 6C 6D 7H', '5C 5D 5H 6D 7H', '5C 5C']) assert.equal(type(x), null);
});
test('bombs', () => {
  const q = '5C 5D 5H 5S 9C', sf = '4C 5C 6C 7C 8C';
  wins(q, 'AS'); wins(q, 'AS AH'); wins(q, 'AC AD AH KC KD'); wins(sf, '2C 2D 2H 2S 9C');
  assert.ok(!can(q, '2S', { bombs: 'five' })); assert.ok(can(q, 'AC AD AH KC KD', { bombs: 'five' }));
});
test('fiveRank', () => {
  const f = '5C 5D 5H 9D 9C', s = 'TS JD QD KD AS';
  assert.ok(!can(f, s)); wins(f, s, { fiveRank: 'cross' });
  const fl = '4D 6D 8D TD QD', r = { fiveRank: 'cross', flush: 'suit' };
  wins(fl, s, r); wins(f, fl, r); assert.ok(!can(fl, s, { flush: 'suit' }));
});
test('passLock', () => {
  for (const [passLock, turn] of [['lock', 2], ['free', 1]]) {
    let s = st(['5C 9C TC', '6C 7C KC', '8C JC QC'], { passLock });
    for (const [p, a] of [[0, '5C'], [1, null], [2, '8C'], [0, '9C']]) {
      const r = G.act(s, p, a ? { type: 'play', cards: c(a) } : { type: 'pass' });
      assert.ok(r.ok, r.error); s = r.state;
    }
    assert.equal(s.turn, turn);
  }
});
test('一輪結束由最後出牌者重新出', () => {
  let s = st(['5C 9C', '6C 7C', '8C JC']);
  assert.equal(G.act(s, 0, { type: 'pass' }).ok, false);
  s = G.act(s, 0, { type: 'play', cards: ['5C'] }).state;
  s = G.act(s, 1, { type: 'pass' }).state; s = G.act(s, 2, { type: 'pass' }).state;
  assert.equal(s.turn, 0); assert.equal(s.table, null); assert.deepEqual(s.passed, [false, false, false]);
});
test('每一局都由梅花 3 先出，後續局也一樣', () => {
  const prev = { winner: 1, scores: [1, -1, 0, 0] };
  for (const jokers of ['none', 'wild']) for (const n of [2, 3, 4]) for (let k = 0; k < 40; k++) {
    const s = ready(G.create({ playerCount: n, rules: { ...TW, jokers, firstLead: 'winner' }, rng: seeded(k), prev: k % 2 ? { ...prev, scores: prev.scores.slice(0, n) } : null })), v = G.view(s, s.turn);
    assert.equal(v.mustInclude, '3C'); assert.equal(v.hand[0], '3C');
    assert.match(legalReason(v, [v.hand[1]]), /第一手/); assert.equal(legalReason(v, ['3C']), null);
    assert.equal(G.act(s, s.turn, { type: 'play', cards: [v.hand[1]] }).ok, false);
    if (k % 2) assert.deepEqual(s.base, prev.scores.slice(0, n));
  }
});

const twos = (h) => h.filter((x) => x[0] === '2').length;
// 讓 shuffle 洗出指定排列的 rng（Fisher–Yates 反推）
function rigged(...orders) {
  const seq = orders.flatMap(({ from, to }) => {
    const a = [...from], out = [];
    for (let i = a.length - 1; i > 0; i--) { const j = a.indexOf(to[i]); out.push((j + .5) / (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return out;
  });
  return () => { assert.ok(seq.length, 'rng 用完：重洗次數比預期多'); return seq.shift(); };
}
const D = makeDeck(), DJ = makeDeck({ jokers: 2 });
// 指定誰拿到什麼，其餘照 base 順序補滿。seats[p] 是座位 p 要拿的牌，left 是剩牌；發牌者是最後一位，所以從座位 0 開始發。
function order(base, n, seats, left = []) {
  const per = base.length / n | 0, to = Array(base.length).fill(null);
  seats.forEach((l, p) => l.split(' ').filter(Boolean).forEach((x, k) => { to[k * n + p] = x; }));
  left.forEach((x, k) => { to[per * n + k] = x; });
  const rest = base.filter((x) => !to.includes(x));
  return { from: base, to: to.map((x) => x ?? rest.shift()) };
}
const start = (n, ...orders) => { const f = rigged(...orders); let first = true; return () => { if (!first) return f(); first = false; return (n - .5) / n; }; };
const texts = (s) => s.notices.map((x) => x.text);
test('發牌：各人數張數與補牌對象', () => {
  for (let k = 0; k < 300; k++) for (const [n, J, total] of [[2, 0, 52], [3, 0, 52], [4, 0, 52], [2, 1, 54], [3, 1, 54], [4, 1, 54]]) {
    const { hands, drawn } = deal({ playerCount: n, deckHasJokers: !!J, rng: seeded(k * 7 + n), dealer: k % n });
    assert.equal(new Set(hands.flat()).size, total); assert.equal(hands.flat().length, total);
    assert.ok(hands.every((h) => twos(h) < 4));
    const base = { 2: J ? 27 : 26, 3: J ? 18 : 17, 4: 13 }[n], want = Array(n).fill(0), who = (x) => hands.findIndex((h) => h.includes(x));
    if (n === 3 && !J) want[who('3C')]++;
    if (n === 4 && J) { want[who('3C')]++; want[who('3D')]++; }
    assert.deepEqual(drawn, want); assert.deepEqual(hands.map((h) => h.length), want.map((x) => base + x));
  }
});
test('發牌：從發牌者下一家開始一張一張輪流', () => {
  const o = order(D, 4, ['2C', '2D', '2H', '2S']);
  for (let dealer = 0; dealer < 4; dealer++) {
    const { hands } = deal({ playerCount: 4, dealer, rng: rigged(o) });
    o.to.forEach((x, i) => assert.ok(hands[(dealer + 1 + i) % 4].includes(x)));
  }
});
test('發牌者：每人都會被選到，不影響誰先出', () => {
  for (const n of [2, 3, 4]) {
    const hit = Array(n).fill(0), rng = seeded(n);
    for (let k = 0; k < 600; k++) {
      const s = ready(G.create({ playerCount: n, rules: TW, rng })), v = G.view(s, 0); hit[s.dealer]++;
      assert.equal(v.dealer, s.dealer); assert.equal(texts(s)[0], `這局由 {p${s.dealer}} 發牌`);
      assert.ok(s.hands[s.turn].includes(s.mustInclude));
      assert.equal(s.mustInclude, '3C');
    }
    for (const x of hit) assert.ok(Math.abs(x - 600 / n) < 90, `${n} 人：${hit}`);
  }
});
test('發牌：四人鬼牌局同一人有 3C、3D 就補兩張', () => {
  const go = (seats) => ready(G.create({ playerCount: 4, rules: { jokers: 'wild' }, rng: start(4, order(DJ, 4, seats, ['X1', '9S'])) }));
  const one = go(['2C 3C 3D', '2D', '2H', '2S']), two = go(['2C 3C', '2D', '2H 3D', '2S']);
  assert.deepEqual(one.hands.map((h) => h.length), [15, 13, 13, 13]); assert.ok(one.hands[0].includes('X1') && one.hands[0].includes('9S'));
  assert.deepEqual(texts(one).slice(1), ['{p0} 有梅花 3 和方塊 3，領 2 張補牌']); assert.equal(one.hands[0].at(-1), 'X1'); // 鬼牌排最大
  assert.deepEqual(texts(two).slice(1), ['{p0} 有梅花 3，領 1 張補牌', '{p2} 有方塊 3，領 1 張補牌']);
  assert.ok(two.hands[0].includes('X1') && two.hands[2].includes('9S'));
});
test('發牌：3C 或 3D 在剩牌時重洗', () => {
  const ok = order(D, 3, ['2C 3C', '2D', '2H 2S'], ['9S']), bad = order(D, 3, ['2C', '2D', '2H 2S'], ['3C']);
  const a = deal({ playerCount: 3, rng: rigged(bad, ok) });
  assert.deepEqual(a.redeals, { twos: 0, left: 1 }); assert.deepEqual(a.drawn, [1, 0, 0]);
  assert.deepEqual(texts(G.create({ playerCount: 3, rules: TW, rng: start(3, bad, ok) })), ['這局由 {p2} 發牌', '剩下的牌有梅花 3，已重洗', '{p0} 有梅花 3，領 1 張補牌']);
  const okJ = order(DJ, 4, ['2C 3C 3D', '2D', '2H', '2S']);
  for (const left of [['3C', '9S'], ['9S', '3D']])
    assert.equal(deal({ playerCount: 4, deckHasJokers: true, rng: rigged(order(DJ, 4, ['2C', '2D', '2H', '2S'], left), okJ) }).redeals.left, 1);
});
test('發牌：有人拿到四張 2 就重洗，補牌湊成四張也算，鬼牌不算', () => {
  for (const n of [2, 4]) {
    const all = order(D, n, ['2C 2D 2H 2S']), ok = order(D, n, ['2C 2D', '2H 2S']);
    const s = G.create({ playerCount: n, rules: TW, rng: start(n, all, all, ok) });
    assert.deepEqual(texts(s).slice(1), ['有人拿到四張 2，已重洗']); assert.ok(s.hands.every((h) => twos(h) < 4));
    assert.equal(G.create({ playerCount: n, rules: TW, rng: start(n, ok) }).notices.length, 1);
  }
  const byDraw = order(D, 3, ['2C 2D 2H 3C'], ['2S']), ok = order(D, 3, ['2C 3C', '2D', '2H 2S'], ['9S']);
  assert.equal(deal({ playerCount: 3, rng: rigged(byDraw, ok) }).redeals.twos, 1);
  assert.equal(deal({ playerCount: 4, deckHasJokers: true, rng: rigged(order(DJ, 4, ['2C 2D 2H X1 X2 3C 3D', '2S'])) }).redeals.twos, 0);
});
test('發牌：假 rng 不會無限迴圈，條件仍成立', () => {
  // 每次都洗出同一副壞牌
  const loop = (o) => { const f = rigged(o), q = Array.from({ length: o.from.length - 1 }, f); return () => { let k = 0; return () => q[k++ % q.length]; }; };
  let forced = 0;
  for (const [n, J] of [[2, 0], [3, 0], [4, 0], [2, 1], [3, 1], [4, 1]]) {
    const B = J ? DJ : D, left = n === 3 && !J ? ['3C'] : n === 4 && J ? ['3C', '3D'] : [];
    for (const make of [() => () => 0, () => () => .5, () => () => 1 - 2 ** -32, loop(order(B, n, ['2C 2D 2H 2S'])), loop(order(B, n, ['2C 2D 2H 2S'], left))]) {
      const { hands, drawn, redeals } = deal({ playerCount: n, deckHasJokers: !!J, rng: make() });
      if (redeals.twos + redeals.left === 200) forced++;
      assert.equal(new Set(hands.flat()).size, J ? 54 : 52); assert.ok(hands.every((h) => twos(h) < 4));
      if (left.length) for (const x of left) assert.ok(drawn[hands.findIndex((h) => h.includes(x))] >= 1);
    }
  }
  assert.ok(forced >= 12, `強制換牌只測到 ${forced} 次`);
});
test('補牌蓋著，本人領了才進手牌，牌面不送給別人', () => {
  const s = G.create({ playerCount: 3, rules: TW, rng: start(3, order(D, 3, ['2C 3C', '2D 3D', '2H 2S'], ['9S'])) });
  assert.ok(!s.hands[0].includes('9S')); assert.deepEqual([s.turn, s.starter, s.mustInclude], [0, 0, '3C']);
  for (const p of [0, 1, 2]) {
    const v = G.view(s, p);
    assert.deepEqual([v.refill, v.counts, v.starter, v.mustInclude, v.canPass, v.fresh], [[{ player: 0, for: '3C' }], [17, 17, 17], 0, null, false, []]);
    assert.ok(!JSON.stringify(v).includes('"9S"'));
    assert.deepEqual(v.notices[1], { type: 'draw', player: 0, count: 1, text: '{p0} 有梅花 3，領 1 張補牌' });
  }
  assert.equal(legalReason(G.view(s, 0), ['3C']), '等大家領完補牌'); assert.equal(suggest(G.view(s, 0)), null);
  assert.equal(G.act(s, 0, { type: 'play', cards: ['3C'] }).error, '等大家領完補牌'); assert.equal(G.act(s, 1, { type: 'claim' }).ok, false);
  assert.equal(G.autoAct(s, 1), null); assert.deepEqual(G.autoAct(s, 0), { type: 'claim' });
  const r = G.act(s, 0, { type: 'claim' }); assert.ok(r.ok, r.error); assert.ok(!JSON.stringify(r.events).includes('9S'));
  assert.ok(r.state.hands[0].includes('9S')); assert.deepEqual([G.view(r.state, 0).fresh, G.view(r.state, 1).fresh, G.view(r.state, 0).refill, G.view(r.state, 0).counts], [['9S'], [], [], [18, 17, 17]]);
  assert.ok(!JSON.stringify(G.view(r.state, 1)).includes('"9S"'));
  assert.equal(G.act(r.state, 0, { type: 'claim' }).ok, false);
  let t = G.act(r.state, 0, { type: 'play', cards: ['3C'] }).state; assert.deepEqual([t.notices.length, G.view(t, 0).fresh], [2, []]);
  t = G.act(t, 1, { type: 'pass' }).state; t = G.act(t, 2, { type: 'pass' }).state; assert.deepEqual(G.view(t, 0).notices, []);
});
test('有鬼牌的 4 人局：兩人各領一張，誰先領都可以，領完梅花 3 先出', () => {
  const s = G.create({ playerCount: 4, rules: { jokers: 'wild' }, rng: start(4, order(DJ, 4, ['2C 3C', '2D', '2H 3D', '2S'], ['X1', '9S'])) });
  assert.deepEqual(G.view(s, 1).refill, [{ player: 0, for: '3C' }, { player: 2, for: '3D' }]); assert.deepEqual(G.view(s, 1).counts, [13, 13, 13, 13]);
  const a = G.act(s, 2, { type: 'claim' }).state; assert.deepEqual([a.turn, a.hands[2].includes('9S'), a.pending.length], [0, true, 1]);
  assert.ok(!JSON.stringify(G.view(a, 2)).includes('"X1"'));
  const b = G.act(a, 0, { type: 'claim' }).state; assert.deepEqual([b.turn, b.pending, b.hands[0].includes('X1')], [0, [], true]);
  assert.equal(legalReason(G.view(b, 0), ['3C']), null);
});
test('房間：補牌電腦自己領，真人逾時、斷線、退出自動領', () => {
  const setup = () => {
    const r = new Room({ engines: [G], code: 'ABCDEF', now: 0, rng: seeded(3) });
    for (let i = 1; i <= 3; i++) r.join(`token-0123456789-${i}`, `n${i}`, 0);
    r.deal('bigtwo', 'classic', [1, 2, 3], 0);
    const i = r.d.state.turn; return { r, i, pid: r.d.seats[i] };
  };
  const left = (r) => r.d.state.pending.length;
  let { r, i, pid } = setup(); const at = r.d.refillAt;
  assert.equal(r.tick(at + CLAIM_MS - 1), null); assert.equal(left(r), 1);
  assert.ok(r.tick(at + CLAIM_MS)); assert.deepEqual([left(r), r.d.state.hands[i].length], [0, 18]);
  ({ r, i, pid } = setup()); r.quitGame(pid, 100); assert.ok(r.tick(100 + PROXY_MS)); assert.equal(left(r), 0);
  ({ r, i, pid } = setup()); r.disconnect(pid, 0); assert.equal(r.tick(1000), null); assert.ok(r.tick(r.d.refillAt + CLAIM_MS)); assert.equal(left(r), 0);
  ({ r, i, pid } = setup()); r.leave(pid); assert.ok(r.tick(PROXY_MS)); assert.equal(left(r), 0);
  ({ r, i, pid } = setup()); assert.ok(r.act(pid, { type: 'claim' }, 10).ok); assert.equal(r.viewFor(pid, 10).view.fresh.length, 1);
  // 兩人待領：電腦排在真人後面也不用等
  r = new Room({ engines: [G], code: 'ABCDEF', now: 0, rng: start(4, order(DJ, 4, ['2C 3C', '2D', '2H 3D', '2S'], ['X1', '9S'])) });
  for (let k = 1; k <= 4; k++) r.join(`token-0123456789-${k}`, `n${k}`, 0);
  r.deal('bigtwo', 'classic', [1, 2, 3, 4], 0); r.d.state = G.create({ playerCount: 4, rules: { jokers: 'wild' }, rng: start(4, order(DJ, 4, ['2C 3C', '2D', '2H 3D', '2S'], ['X1', '9S'])) });
  r.member(r.d.seats[2]).bot = 'normal'; for (let u = 250; u < CLAIM_MS && left(r) > 1; u += 250) r.tick(u); assert.deepEqual(r.d.state.pending.map((x) => x.player), [0]);
  // 房主重新整理：重新計時
  ({ r } = setup()); const q = new Room({ engines: [G], saved: r.serialize(), now: 90000 }); assert.equal(q.d.refillAt, 90000); assert.equal(left(q), 1);
  ({ r, i, pid } = setup()); r.member(pid).bot = 'normal'; let t = 0; while (left(r) && t < 30000) r.tick(t += 250); assert.equal(left(r), 0); assert.ok(t < r.d.refillAt + 5000);
});
test('房間送出的 view 帶開局訊息，不含別人的牌', () => {
  const r = new Room({ engines: [G], code: 'ABCDEF', now: 0, rng: seeded(3) });
  for (let i = 1; i <= 3; i++) r.join(`token-0123456789-${i}`, '阿明', 0);
  const go = r.deal('bigtwo', 'classic', [1, 2, 3], 0); assert.ok(go.ok); assert.equal(go.events[0].type, 'dealer');
  for (const pid of [1, 2, 3]) { const { view } = r.viewFor(pid, 0); assert.equal(view.notices.filter((x) => x.type === 'draw').length, 1); assert.equal(view.hand.length, view.counts[pid - 1]); }
});
test('RULES.md 與引擎資料一致', () => {
  const md = readFileSync(new URL('../RULES.md', import.meta.url), 'utf8');
  assert.equal(md, build()); for (const t of G.fixedRules) assert.ok(md.includes(t));
});
// 暴力枚舉每種代替法，當作鬼牌解讀的標準答案
const ALL = { triple: 'yes', miniStraight: 'yes', twoPair: 'yes', flush: 'rank', jokers: 'wild' };
const PW = ['ministraight', 'triple', 'twopair', 'straight', 'flush', 'fullhouse', 'quads', 'straightflush'];
function brute(cards, r) {
  const real = cards.filter((x) => x[0] !== 'X'), k = cards.length - real.length, free = D.filter((x) => !real.includes(x) && x[0] !== '2'), best = {};
  const see = (...f) => { const sub = [...real, ...f], y = classify(sub, r); if (y && !(best[y.type]?.key >= y.key)) best[y.type] = { key: y.key, sub }; };
  free.forEach((a, i) => (k === 1 ? see(a) : free.slice(i + 1).forEach((b) => see(a, b))));
  return best;
}
const jokerRules = ['tw', 'hk', 'pure'].flatMap((straight) => ['suit', 'rank', 'no'].map((flush) => ({ ...TW, ...ALL, straight, flush })));
test('鬼牌解讀與暴力枚舉一致（含跟牌時的各牌型）', () => {
  const rng = seeded(11), pick = (n) => Math.floor(rng() * n), hits = {};
  for (let i = 0; i < 1200; i++) {
    const r = jokerRules[pick(9)], n = [1, 2, 3, 5, 5, 5, 5][pick(7)], k = n === 1 ? 1 : 1 + pick(2), at = pick(10), suit = 'CDHS'[pick(4)];
    // 混用不同牌源，比較容易湊成各種大牌
    const close = (x) => 'A23456789TJQKA'.slice(at, at + 5).includes(x[0]), same = (x) => x[1] === suit;
    const src = [D, D.filter(same), D.filter(close), D.filter((x) => close(x) && same(x)), D.filter((x) => 'A23456789TJQKA'.slice(at, at + 2).includes(x[0]))][pick(5)];
    const cards = [...shuffle(src, rng).slice(0, n - k), 'X1', 'X2'].slice(0, n), want = brute(cards, r), got = classify(cards, r);
    const types = Object.keys(want).sort((a, b) => PW.indexOf(b) - PW.indexOf(a)), where = `${cards} ${JSON.stringify(r)}`;
    assert.equal(got?.type, types[0], where);
    if (!got) continue;
    const sub = cards.map((x) => got.as[x] ?? x);
    assert.equal(got.key, want[got.type].key, where); assert.equal(new Set(sub).size, n); assert.equal(classify(sub, r).key, got.key);
    // 桌上放「剛好輸一級」的同牌型：只允許同牌型互壓時，也要找得到這個解讀
    for (const ty of types) {
      hits[ty] = (hits[ty] || 0) + 1;
      if (n === 1) continue;
      const v = (t) => ({ ...G.view(st([cards.join(' '), '4C'], { ...r, bombs: 'five', fiveRank: 'same' }), 0), table: { player: 1, cards: t, combo: {} } });
      const same2 = reading(v(want[ty].sub), cards); // 和最大解讀一樣大：同牌型壓不過
      assert.ok(!same2 || same2.type !== ty, where);
      const lower = below(ty, want[ty].key, r);
      if (lower) { const x = reading(v(lower), cards); assert.ok(x, `${where} 應壓過 ${lower}`); if (x.type === ty) assert.equal(x.key, want[ty].key, where); }
    }
  }
  for (const t of PW) assert.ok(hits[t] > 5, `${t} 只出現 ${hits[t]} 次`);
});
const pools = {};
function below(ty, key, r) {
  const id = [ty, r.straight, r.flush].join();
  if (!pools[id]) {
    const rng = seeded(5), size = { pair: 2, triple: 3, ministraight: 3 }[ty] ?? 5; pools[id] = [];
    for (let i = 0; i < 1500; i++) {
      const at = i % 9, near = 'A23456789TJQKA'.slice(at, at + (ty === 'pair' || ty === 'triple' ? 1 : ['twopair', 'fullhouse', 'quads'].includes(ty) ? 3 : 5));
      const src = D.filter((x) => (ty === 'flush' || near.includes(x[0])) && (!['flush', 'ministraight', 'straightflush'].includes(ty) || x[1] === 'CDHS'[i % 4]));
      const x = shuffle(src, rng).slice(0, size), y = classify(x, r);
      if (y?.type === ty) pools[id].push([y.key, x]);
    }
    pools[id].sort((a, b) => b[0] - a[0]);
  }
  return pools[id].find((x) => x[0] < key)?.[1];
}
test('鬼牌：基本用法與不可重複', () => {
  const as = (x, r) => { const y = classify(c(x), { ...TW, ...ALL, ...r }); return y && [y.type, ...Object.values(y.as)]; };
  assert.deepEqual(as('X1'), ['single', 'AS']); assert.deepEqual(as('X1 X2'), ['pair', 'AS', 'AH']);
  assert.equal(as('2S X1'), null); assert.equal(as('2C 2D X1'), null); assert.deepEqual(as('5S 6S X1'), ['ministraight', '7S']);
  assert.equal(as('3S 4S X1')[1], '5S'); assert.equal(as('KS AS X1')[1], 'QS'); assert.equal(as('3C 4D 5H 6S X1')[1], '7S');
  assert.equal(as('3C 4D 5H 6S X1', { straight: 'pure' })[0], 'straight'); assert.equal(as('2C 3D 4H 5S X1')[1], '6S'); assert.equal(as('3C 4D 5H AS X1'), null); // 缺 2 補不起來
  assert.deepEqual(as('2C 2D 2H X1 X2'), ['fullhouse', 'AS', 'AH']);
  assert.equal(as('5S 6D X1'), null); assert.equal(as('5S X1 X2')[0], 'triple');
  assert.deepEqual(as('5C 5D 5H 5S X1'), ['quads', 'AS']); assert.deepEqual(as('2C 2D 2H 2S X1'), ['quads', 'AS']); // 鬼牌只能當單張
  assert.deepEqual(as('JS QS KS AS X1'), ['straightflush', 'TS']);
  assert.equal(jokerText({ X1: 'TS', X2: '2H' }), '鬼牌當 ♠10、♥2');
  assert.equal(legalReason(G.view(st(['5S 6S X1', '4C'], { jokers: 'wild' }), 0), c('5S 6S X1')), '這局不能出小順');
});
test('鬼牌：一張要嚴格大於，桌面沿用出牌時的解讀', () => {
  assert.ok(can('X1', 'AH')); assert.ok(!can('X1', 'AS')); assert.ok(!can('X1', '2C'));
  let s = st(['X1 9C', 'AS 4C', '5C 6C']), q = G.act(s, 0, { type: 'play', cards: ['X1'] });
  assert.ok(q.ok); assert.deepEqual(G.view(q.state, 1).table.as, { X1: 'AS' }); assert.equal(q.events[0].text, '{p0} 出一張 鬼牌（鬼牌當 ♠A）');
  assert.equal(legalReason(G.view(q.state, 1), ['AS']), '要比桌上的牌大');
  s = st(['5C 5D 6H 6S X1 9C', '7C 7D 7H 3S 3H 4C', '8C'], {}, '3C 3D 3H 4D 4S');
  q = G.act(s, 0, { type: 'play', cards: c('5C 5D 6H 6S X1') }); assert.ok(q.ok, q.error);
  assert.equal(q.state.table.as.X1, '6D'); assert.equal(q.state.table.combo.type, 'fullhouse');
  assert.equal(legalReason(G.view(q.state, 1), c('7C 7D 7H 3S 3H')), null);
});
test('鬼牌：跟牌時改用壓得過的解讀', () => {
  const read = (h, t, r) => reading(G.view(st([h + ' 3C', '4C 4D'], { ...ALL, ...r }, t), 0), c(h));
  assert.equal(classify(c('5S X1 X2'), ALL).type, 'triple'); assert.equal(read('5S X1 X2', '4H 5H 6H').type, 'ministraight'); assert.equal(read('5S X1 X2', '4H 4D 4C').type, 'triple');
  const f = '9H TH QH KH X1'; // 領出是同花順；怪物之外的情形：不能跨種類時改當順
  assert.equal(read(f, '4C 5D 6D 7S 8C').type, 'straightflush');
  assert.equal(classify(c('8S TS JS X1 X2'), { ...ALL, flush: 'no' }).type, 'straightflush');
  assert.equal(classify(c('9S 9H TD TS X1'), ALL).type, 'fullhouse'); assert.equal(read('9S 9H TD TS X1', '3D 3H 4D 4S 5C').type, 'twopair');
});
test('鬼牌：最小牌、收尾、計分、張數', () => {
  const s = st(['3C X1 5D', '4C 4D'], ALL, null, { mustInclude: '3C' });
  assert.match(legalReason(G.view(s, 0), ['X1']), /第一手/); assert.equal(legalReason(G.view(s, 0), ['3C', 'X1']), null);
  const ban = { ...ALL, lastTwo: 'ban' };
  assert.equal(legalReason(G.view(st(['X1', '4C'], ban, 'AH'), 0), ['X1']), null); assert.match(legalReason(G.view(st(['2C 3D 4H 5S X1', '4C'], ban), 0), c('2C 3D 4H 5S X1')), /2/);
  assert.deepEqual(G.act(st(['5C', '6C X1 X2']), 0, { type: 'play', cards: ['5C'] }).state.result.delta, [3, -3]);
  assert.deepEqual(G.autoAct(st(['X1 X2 KC', '4C']), 0).cards, ['KC']);
  assert.deepEqual(suggest(G.view(st(['9C AS X1', '4C'], ALL, 'KS'), 0)), ['AS']); // 提示先用真牌
  for (const [n, k] of [[2, 27], [3, 18]]) assert.ok(ready(G.create({ playerCount: n, rules: { jokers: 'wild' } })).hands.every((h) => h.length === k));
});
test('lastTwo', () => {
  const r = { lastTwo: 'ban' }, why = (h, cards, t, x = r) => legalReason(G.view(st([h, '4C 4D'], x, t), 0), c(cards));
  assert.match(why('2S', '2S', 'AS'), /2/); assert.equal(why('2S', '2S', 'AS', {}), null);
  assert.equal(G.view(st(['2S', '4C'], r, 'AS'), 0).canPass, true);
  assert.equal(why('2S', '2S', null), null); assert.equal(why('2S 2H', '2S 2H', null), null);
  assert.match(why('2C 3C 4D 5D 6D', '2C 3C 4D 5D 6D', null), /2/); assert.equal(why('2S 3C', '2S', null), null);
});
test('scoring', () => {
  const d = (hand, scoring) => G.act(st(['5C', hand], { scoring }), 0, { type: 'play', cards: ['5C'] }).state.result.delta;
  const n = (k, two) => [...makeDeck().filter((x) => x[0] !== '2').slice(0, k - (two ? 1 : 0)), ...(two ? ['2S'] : [])].join(' ');
  for (const [k, m, x] of [[13, 'one', 13], [9, 'tw', 9], [10, 'tw', 20], [13, 'tw', 39], [7, 'hk', 7], [8, 'hk', 16], [10, 'hk', 30], [13, 'hk', 52]])
    assert.deepEqual(d(n(k), m), [x, -x]);
  assert.deepEqual(d(n(10, true), 'tw'), [40, -40]);
});
test('suggest', () => {
  const sg = (h, t, r) => suggest(G.view(st([h, '4C 4D'], r, t), 0));
  assert.deepEqual(sg('3C 6D 9H', '5S'), ['6D']); assert.equal(sg('3C 4D', '5S'), null);
  assert.equal(type(sg('3C 6C 6D 6H 9C 9D KS', '5C 5D 5H 4H 4S').join(' ')), 'fullhouse');
  assert.equal(type(sg('3C 6C 6D 6H 6S', 'AS').join(' ')), 'quads'); assert.equal(sg('3C 6C 6D 6H 6S', '2S'), null);
  assert.equal(type(sg('3C 4D 5D 6D 7S KS', null).join(' ')), 'straight');
  assert.deepEqual(sg('3C 4D 5D 6D 7S KS', null, { straightAllowed: 'no' }), ['3C']);
  assert.deepEqual(sg('3C 6S 8S TS 9H 9D 9C', '5S 6S 7S', { miniStraight: 'yes', triple: 'yes' }), null);
  assert.deepEqual(sg('3C 6S 7S 8S 9H 9D 9C', '5D 6D 7D', { miniStraight: 'yes', triple: 'yes' }), ['6S', '7S', '8S']);
  assert.equal(type(sg('3C 7S 7D 9H 9D KC', '5D 5H 8D 8S 4H', { twoPair: 'yes' }).join(' '), { twoPair: 'yes' }), 'twopair');
});
test('act 擋下亂來的輸入且不改動 state', () => {
  const s = st(['5C 6C', '7C 8C']), before = JSON.stringify(s);
  for (const a of [null, {}, { type: 'x' }, { type: 'play' }, { type: 'play', cards: '5C' }, { type: 'play', cards: [] },
    { type: 'play', cards: ['7C'] }, { type: 'play', cards: ['5C', '5C'] }, { type: 'play', cards: [null] }]) {
    const r = G.act(s, 0, a); assert.equal(r.ok, false); assert.match(r.error, /[一-龥]/);
  }
  assert.equal(G.act(s, 1, { type: 'play', cards: ['7C'] }).ok, false);
  assert.ok(G.act(s, 0, { type: 'play', cards: ['5C'] }).ok); assert.equal(JSON.stringify(s), before);
});

const NEW = { twoPair: 'yes', miniStraight: 'yes', triple: 'yes' };
test('怪物牌壓不了一張 2，可以壓一對 2', () => {
  const q = '5C 5D 5H 5S 9C', sf = '4C 5C 6C 7C 8C';
  for (const bombs of ['any', 'five']) for (const m of [q, sf]) { assert.ok(!can(m, '2C', { bombs })); assert.equal(can(m, '2C 2D', { bombs }), bombs === 'any'); }
  assert.equal(why(q, {}, '2S'), '怪物牌壓不了一張 2'); assert.equal(why(sf, {}, '2S'), '怪物牌壓不了一張 2');
  assert.ok(can(q, 'AS')); assert.ok(can(q, '2C 2D 2H', { triple: 'yes' })); assert.ok(can(q, '2C 2D 2H 3S 3H')); wins(sf, q);
  // 鬼牌單出是黑桃 A，不是 2
  const x = G.act(st(['X1 6D', q + ' 3C'], ALL), 0, { type: 'play', cards: ['X1'] });
  assert.equal(legalReason(G.view(x.state, 1), c(q)), null);
});
const DRAGON = '3D 4C 5H 6S 7C 8D 9H TS JC QD KH AS 2C', ALL52 = makeDeck(), pure = (s) => [...'3456789TJQKA2'].map((x) => x + s).join(' ');
test('一條龍：牌型與可壓任何牌', () => {
  assert.equal(type(DRAGON), 'dragon'); assert.equal(classify(c(DRAGON)).label, '一條龍'); assert.equal(classify(c(DRAGON)).size, 13);
  assert.equal(type(DRAGON.replace('2C', '3S')), null); assert.equal(type(DRAGON + ' 3S'), null); assert.equal(type(DRAGON.slice(3)), null);
  for (const t of [null, '2S', '2S 2H', '5C 5D 5H 5S 9C', '4S 5S 6S 7S 8S', 'AC AD AH KC KD', '3S 4H 5D 6C 7S'])
    for (const bombs of ['any', 'five']) assert.equal(why(DRAGON, { bombs }, t), null, String(t));
  for (const m of ['2S', '6C 6D 6H 6S 7C', '4S 5S 6S 7S 8S']) for (const [t, name] of [[DRAGON, '一條龍'], [pure('C'), '清龍']]) assert.equal(why(m, {}, t), `只有更大的一條龍能壓${name}`);
  // 26 張手牌遇到一條龍，提示要馬上回答（不能去試上千萬種 13 張組合）
  const big = ALL52.filter((x) => x[0] !== '2' && ('3579JK'.includes(x[0]) ? 'CD' : 'HS').includes(x[1])), at = Date.now();
  assert.equal(big.length, 24); // 每個點數都有，但湊不成清龍
  for (const [two, t] of [['2C 2D', DRAGON.replace('2C', '2S')], ['2S 2H', pure('C')]]) assert.equal(suggest(G.view(st([[...big, two].join(' '), '4C'], {}, t), 0)), null);
  const v = G.view(st([[...ALL52.filter((x) => 'DS'.includes(x[1]))].join(' '), '4C'], {}, pure('H')), 0); assert.equal(v.hand.length, 26);
  assert.deepEqual(suggest(v).sort(), c(pure('S')).sort()); assert.ok(Date.now() - at < 500);
});
test('一條龍互壓：一般比 2 的花色，清龍大於一般、彼此比花色，一樣大不能壓', () => {
  const plain = (s) => DRAGON.replace('2C', '2' + s);
  for (const [a, b] of [['D', 'C'], ['H', 'D'], ['S', 'H'], ['S', 'C']]) { wins(plain(a), plain(b)); wins(pure(a), pure(b)); }
  for (const a of 'CDHS') for (const b of 'CDHS') if (a !== b) wins(pure(a), plain(b)); // 清梅花龍也贏 ♠2 的一般龍
  wins(pure('S'), plain('S')); wins(pure('C'), '4S 5S 6S 7S 8S'); wins(pure('C'), '2S');
  // 兩副牌才會一樣大：都不能壓；其他 12 張再大也沒用
  for (const s of 'CDHS') { assert.equal(why(plain(s), {}, plain(s).replace('3D', '3H')), '要比桌上的牌大'); assert.equal(why(pure(s), {}, pure(s)), '要比桌上的牌大'); }
  assert.equal(why('3S 4S 5S 6S 7S 8S 9S TS JS QS KS AS 2D', {}, plain('H')), '要比桌上的牌大');
  const x = classify(c(pure('H'))), y = classify(c(DRAGON)); assert.deepEqual([x.type, x.label, x.clean, y.type, y.label, y.clean], ['dragon', '清龍', true, 'dragon', '一條龍', undefined]);
  const r = go(st([pure('H') + ' 3C', '4C'], {}, plain('S')), 0, pure('H')); assert.deepEqual(r.state.table.combo, { type: 'dragon', label: '清龍', key: '', clean: true }); assert.match(r.events[0].text, /出清龍 ♥3/);
});
test('清龍：鬼牌補得成就取清龍，2 要真的；可以自己選成一般的', () => {
  const w = pure('D').replace('7D', 'X1').replace('KD', 'X2'), y = classify(c(w), ALL); assert.deepEqual([y.label, y.as], ['清龍', { X1: '7D', X2: 'KD' }]);
  assert.equal(classify(c(pure('D').replace('2D', 'X1')), ALL), null); assert.equal(classify(c(w.replace('3D', '3S')), ALL).label, '一條龍');
  assert.ok(can(w, DRAGON.replace('2C', '2S'), ALL)); assert.ok(can(w, pure('C'), ALL)); assert.ok(!can(w, pure('H'), ALL));
  const v = G.view(st([w + ' 9S', '4C'], ALL, '2S'), 0); assert.equal(jokerOutcomes(v, c(w)), 2); assert.equal(reading(v, c(w), { X1: '7S', X2: 'KD' }).label, '一條龍');
  const u = G.view(st([w + ' 9S', '4C'], ALL, DRAGON.replace('2C', '2S')), 0); assert.equal(legalReason(u, c(w), { X1: '7S', X2: 'KD' }), '要比桌上的牌大');
});
test('dragonIn 和提示：找出手上最大的一條龍，壓得過桌上的龍才出', () => {
  const two = (h, m) => dragonIn(c(h), m)?.find((x) => x[0] === '2');
  assert.equal(two(DRAGON + ' 2H 2D'), '2H'); assert.equal(dragonIn(c(DRAGON + ' 3C')).includes('3C'), true); assert.equal(dragonIn(c(DRAGON.replace('2C', '3S'))), null);
  const mix = pure('D') + ' 2S 3C 4C'; // 清方塊龍，加一張更大的 2
  assert.equal(classify(dragonIn(c(mix))).label, '清龍'); assert.deepEqual([two(mix, '3C'), dragonIn(c(mix), '3C').includes('3C')], ['2S', true]); // 第一手要帶梅花 3，只能出一般的
  const jk = dragonIn(c(pure('D').replace('9D', '9S') + ' X1')); assert.ok(jk.includes('X1') && !jk.includes('9S')); // 沒有鬼牌也是龍，用了變清龍
  const hint = (h, t, r) => suggest(G.view(st([h, '4C'], r, t), 0));
  assert.ok(hint(DRAGON + ' 2H 9S', DRAGON.replace('2C', '2D')).includes('2H')); assert.equal(hint(DRAGON + ' 2H 9S', DRAGON.replace('2C', '2S')), null); assert.equal(hint(DRAGON + ' 2S 9S', pure('C')), null);
  assert.equal(classify(hint(mix, DRAGON.replace('2C', '2S'))).label, '清龍'); assert.equal(classify(hint(pure('D').replace('9D', 'X1') + ' 9S', pure('C'), ALL), ALL).label, '清龍');
});
test('一條龍：第一手要有梅花 3、提示、鬼牌補缺但不能當 2', () => {
  const s = st([DRAGON + ' 3C', '4C'], {}, null, { mustInclude: '3C' });
  assert.match(legalReason(G.view(s, 0), c(DRAGON)), /第一手/); assert.ok(suggest(G.view(s, 0)).includes('3C')); assert.equal(suggest(G.view(s, 0)).length, 13);
  const w = DRAGON.replace('7C', 'X1').replace('KH', 'X2'), y = classify(c(w), ALL);
  assert.equal(y.type, 'dragon'); assert.deepEqual(y.as, { X1: '7S', X2: 'KS' });
  assert.equal(classify(c(DRAGON.replace('2C', 'X1')), ALL), null);
  assert.deepEqual(suggest(G.view(st([w + ' 9S 4D', '4C'], ALL, '2S'), 0)).length, 13);
});
test('一條龍：計分、打到剩一人、牌權流轉', () => {
  let r = G.act(st([DRAGON, '6C 7C', '8C 9C'], {}, '2S'), 0, { type: 'play', cards: c(DRAGON) });
  assert.ok(r.ok, r.error); assert.equal(r.state.phase, 'over'); assert.deepEqual(r.result?.delta ?? r.state.result.delta, [4, -2, -2]);
  // 沒出完：其他人沒有更大的龍只能不出，清桌後由出龍的人領
  r = G.act(st([DRAGON + ' 3S', '2S 6C', '8C 9C'], {}, '2H'), 0, { type: 'play', cards: c(DRAGON) });
  assert.equal(r.events[0].combo.type, 'dragon'); assert.equal(r.events[0].combo.key, '');
  assert.equal(G.act(r.state, 1, { type: 'play', cards: ['2S'] }).ok, false);
  const t = steps(r.state, [[1, null], [2, null]]); assert.deepEqual([t.turn, t.table, t.passed], [0, null, [false, false, false]]);
  // 喊過不出的人這輪不能出
  const p = steps(st(['5C 4D', DRAGON + ' 3S', '8C 9C'], {}), [[0, '5C'], [1, null], [2, '8C'], [0, null]]);
  assert.equal(p.turn, 2);
  // 打到剩一人：最後一手是龍，下一位自由領出
  const l = go(st([DRAGON, '6C 7C', '8C 9C'], LAST), 0, DRAGON);
  assert.deepEqual([l.state.order, l.state.turn, l.state.table, l.state.swept.cards.length], [[0], 1, null, 13]);
});
test('指定鬼牌：照指定的算，不能是 2 或重複，房主端驗證', () => {
  const s = st(['5C 5D X1 X2 9C 3S', '4C 4D'], ALL), v = G.view(s, 0), cards = c('5C 5D X1');
  assert.equal(reading(v, cards).as.X1, '5S'); assert.equal(reading(v, cards, { X1: '5H' }).as.X1, '5H');
  const one = G.act(s, 0, { type: 'play', cards: ['X1'], as: { X1: '7H' } }); assert.ok(one.ok, one.error);
  assert.deepEqual([one.state.table.as, one.state.table.combo.key], [{ X1: '7H' }, '7']);
  assert.equal(legalReason(G.view(one.state, 1), ['4C']), '要比桌上的牌大');
  for (const [as, why_] of [[{ X1: '2S' }, '鬼牌不能當 2'], [{ X1: '5C' }, '鬼牌不能和同一手的牌重複'], [{}, '每張鬼牌都要指定'], [{ X2: '5H' }, '每張鬼牌都要指定'],
    [{ X1: 'ZZ' }, '鬼牌指定的牌不正確'], [{ X1: '9H' }, '這些牌湊不成牌型']]) {
    const r = G.act(s, 0, { type: 'play', cards, as }); assert.equal(r.ok, false); assert.equal(r.error, why_);
  }
  assert.equal(G.act(s, 0, { type: 'play', cards: c('5C 5D X1 X2 9C'), as: { X1: '5H', X2: '5H' } }).error, '鬼牌不能和同一手的牌重複');
  assert.deepEqual(cleanAction({ type: 'play', cards: ['X1'], as: { X1: '7H' } }), { type: 'play', cards: ['X1'], as: { X1: '7H' } });
  for (const as of [5, [], { X2: '7H' }, { X1: 7 }, { X1: '7H#2' }, { '7C': '7H' }]) assert.equal(cleanAction({ type: 'play', cards: ['X1'], as }), null, JSON.stringify(as));
});
test('順子：23456 和 A2345 都比 2 的花色', () => {
  wins('2S 3C 4C 5C 6C', '2H 3S 4S 5S 6S'); wins('AC 2S 3C 4D 5C', 'AS 2H 3S 4S 5S'); // 後面那手的 5 比較大，但輸在 2 的花色
});

const variants = [...G.modes, { id: 'hk', rules: HK }, { id: 'easy', rules: EASY }, { id: 'tw+禁2收尾', rules: { ...TW, lastTwo: 'ban' } },
  { id: 'tw+新規則全開', games: 120, rules: { ...TW, ...NEW } }, { id: 'hk+新規則全開', games: 120, rules: { ...HK, ...NEW, lastTwo: 'ban' } },
  { id: '新規則+不出順', games: 120, rules: { ...TW, ...NEW, straight: 'pure', fiveRank: 'cross', straightAllowed: 'no' } },
  { id: '鬼牌', games: 120, rules: { ...TW, jokers: 'wild' } }, { id: '鬼牌+tw新規則全開', games: 120, rules: { ...TW, ...NEW, jokers: 'wild', flush: 'rank' } },
  { id: '鬼牌+hk新規則全開', games: 120, rules: { ...HK, ...NEW, jokers: 'wild', lastTwo: 'ban' } }];
const seen = new Set();
for (const p of variants) for (const n of [2, 3, 4]) test(`模擬 ${p.id} ${n} 人 ${p.games ?? 50} 局`, () => {
  let prev = null;
  for (let g = 0; g < (p.games ?? 50); g++) {
    const rng = seeded(g * 97 + n);
    let s = ready(G.create({ playerCount: n, rules: p.rules, rng, prev })), steps = 0;
    const all = s.hands.flat().sort(), played = [];
    assert.equal(new Set(all).size, p.rules.jokers === 'wild' ? 54 : 52);
    while (s.phase === 'playing') {
      assert.ok(++steps < 1000, '沒有結束');
      for (let i = 0; i < n; i++) {
        const w = G.view(s, i); if (w.table) delete w.table.as; // 鬼牌代替成哪張本來就公開
        const text = JSON.stringify(w);
        s.hands.forEach((h, k) => k !== i && h.forEach((x) => assert.ok(!text.includes(`"${x}"`), '洩漏手牌')));
      }
      const auto = G.autoAct(s, s.turn);
      assert.ok(G.act(s, s.turn, auto).ok, 'autoAct 不合法');
      const hint = rng() < 0.6 ? suggest(G.view(s, s.turn)) : null;
      const r = G.act(s, s.turn, hint ? { type: 'play', cards: hint } : auto);
      assert.ok(r.ok, r.error);
      for (const e of r.events) if (e.type === 'play') { played.push(...e.cards); seen.add(e.combo.type); if (p.rules.straightAllowed === 'no') assert.notEqual(e.combo.type, 'straight'); if (e.cards.some((x) => x[0] === 'X')) seen.add('joker'); }
      s = JSON.parse(JSON.stringify(r.state));
      assert.deepEqual([...s.hands.flat(), ...played].sort(), all);
    }
    const { delta, scores, winner } = s.result;
    assert.equal(s.hands[winner].length, 0);
    assert.equal(delta.reduce((a, b) => a + b), 0); assert.equal(scores.reduce((a, b) => a + b), 0);
    assert.deepEqual(G.view(s, 0).result, s.result);
    prev = s.result;
  }
});
test('模擬中真的出現過新牌型', () => { for (const t of ['twopair', 'ministraight', 'straight', 'triple', 'joker']) assert.ok(seen.has(t), t); });
test('出牌事件帶字幕用的牌種與點數，鬼牌用代替後的牌', () => {
  const say = (h, r) => { const e = G.act(st([h + ' 3C', '4C'], { ...ALL, ...r }), 0, { type: 'play', cards: c(h) }); assert.ok(e.ok, e.error); const { type: t, label, key } = e.events[0].combo; assert.deepEqual(e.state.table.combo, e.events[0].combo); return `${key} ${label}|${t}`; };
  for (const [h, want] of [['TS', '10 一張|single'], ['KC KD', 'K 配|pair'], ['7C 7D 7H', '7 三條|triple'], ['7C 7D 7H 2S 2H', '7 胡|fullhouse'], ['5C 5D 5H 5S 2C', '5 鐵支|quads'], ['7C 7D 9H 9S KD', '9、7 兩對|twopair'],
    ['4C 5D 6H 7S 8D', '4–8 順|straight'], ['AC 2D 3H 4S 5D', 'A–5 順|straight'], ['2D 3H 4S 5D 6C', '2–6 順|straight'], ['TD JD QS KD AC', '10–A 順|straight'], ['QS KS AS', 'Q–A 小順|ministraight'], ['AS 2S 3S', 'A–3 小順|ministraight'],
    ['4S 5S 6S 7S 8S', '4–8 同花順|straightflush'], ['4S 6S 9S JS AS', 'A 同花|flush'], ['4S 5S 6S 7S X1', '4–8 同花順|straightflush'], ['9C 9D X1', '9 三條|triple'], ['X1', 'A 一張|single']]) assert.equal(say(h), want, h);
});

// ---- 打到剩一人 ----
const LAST = { ...TW, finish: 'last' };
const go = (s, p, a) => { const r = G.act(s, p, a ? { type: 'play', cards: c(a) } : { type: 'pass' }); assert.ok(r.ok, r.error); return r; };
const steps = (s, list) => list.reduce((x, [p, a]) => go(x, p, a).state, s);
test('last：預設是 first，舊狀態沒有 finish／order 照舊', () => {
  assert.equal(G.rules.find((r) => r.key === 'finish').default, 'first');
  const s = st(['5C', '6C 7C', '8C 9C']); delete s.rules.finish; delete s.order;
  const r = go(s, 0, '5C').state; assert.equal(r.phase, 'over'); assert.deepEqual(G.view(s, 0).order, []); assert.deepEqual(r.result.delta, [4, -2, -2]);
});
test('last：有人出完就清桌，下一位自由領出，之後跳過出完的人', () => {
  const r = go(st(['5C', '6C 7C 3S', '8C 9C 3D', '4C 4D'], LAST), 0, '5C');
  assert.deepEqual(r.events.map((e) => e.type), ['play', 'finish', 'round']); assert.match(r.events.at(-1).text, /\{p1\} 接手，自由出牌/);
  assert.deepEqual([r.state.phase, r.state.turn, r.state.order, r.state.table, r.state.swept.cards], ['playing', 1, [0], null, ['5C']]);
  assert.equal(G.act(r.state, 0, { type: 'pass' }).ok, false); assert.equal(G.autoAct(r.state, 0), null); assert.equal(suggest(G.view(r.state, 0)), null);
  // 出比贏家那手小的牌也可以，而且不能不出
  assert.equal(legalReason(G.view(r.state, 1), ['3S']), null); assert.equal(G.view(r.state, 1).canPass, false); assert.equal(G.view(r.state, 1).swept.player, 0);
  let s = steps(r.state, [[1, '3S']]); assert.equal(s.swept, null);
  s = steps(s, [[2, null], [3, null]]); assert.deepEqual([s.turn, s.table, s.passed], [1, null, [false, false, false, false]]);
  // 下一位也已出完：再往下找
  const t = steps(st(['5C', '6C', '8C 9C', '4C 4D'], LAST), [[0, '5C'], [1, '6C']]);
  assert.deepEqual([t.order, t.turn, t.table], [[0, 1], 2, null]);
});
test('last：跟牌出完時，之前不出的人也能再出', () => {
  const s = steps(st(['5C 3D', '6C 7C', '8C 9C', 'KC'], LAST), [[0, '5C'], [1, null], [2, null]]), r = go(s, 3, 'KC');
  assert.deepEqual([r.state.order, r.state.turn, r.state.table, r.state.passed], [[3], 0, null, [false, false, false, false]]);
});
test('last：剩兩人照常輪流直到結束並依名次計分', () => {
  let s = steps(st(['2S', '6C 6D 6H 6S 7C 9D', '8C 9C', '4C 4D'], LAST), [[0, '2S'], [1, '6C 6D 6H 6S 7C'], [2, null], [3, null]]);
  assert.deepEqual([s.turn, s.table], [1, null]); s = steps(s, [[1, '9D']]); assert.deepEqual([s.order, s.turn, s.table], [[0, 1], 2, null]);
  s = steps(s, [[2, '8C'], [3, null]]); assert.equal(s.turn, 2); // 剩兩人
  s = steps(s, [[2, '9C']]); assert.equal(s.phase, 'over');
  assert.deepEqual([s.result.order, s.result.winner, s.result.delta], [[0, 1, 2, 3], 0, [3, 1, -1, -3]]); assert.deepEqual(G.view(s, 0).order, [0, 1, 2, 3]);
  const x = steps(st(['5C', '4C 4D', '6C'], LAST, null, { base: [1, 2, -3] }), [[0, '5C'], [1, '4C'], [2, '6C']]).result; assert.deepEqual([x.order, x.delta, x.scores], [[0, 2, 1], [2, -2, 0], [3, 0, -3]]);
});

for (const m of G.modes) for (const n of [3, 4]) test(`模擬 last ${m.id} ${n} 人 60 局`, () => {
  let prev = null;
  for (let g = 0; g < 60; g++) {
    const rng = seeded(g * 131 + n); let s = ready(G.create({ playerCount: n, rules: { ...m.rules, finish: 'last' }, rng, prev })), k = 0; const all = s.hands.flat().sort(), played = [];
    while (s.phase === 'playing') {
      assert.ok(++k < 1500, '沒有結束'); assert.ok(s.hands[s.turn].length && !s.order.includes(s.turn) && !s.passed[s.turn]);
      s.hands.forEach((h, i) => { const w = G.view(s, i); delete w.table?.as; delete w.swept?.as; const text = JSON.stringify(w); s.hands.forEach((o, j) => j !== i && o.forEach((x) => assert.ok(!text.includes(`"${x}"`), '洩漏手牌'))); });
      const auto = G.autoAct(s, s.turn), hint = rng() < .6 ? suggest(G.view(s, s.turn)) : null; assert.ok(G.act(s, s.turn, auto).ok);
      const r = G.act(s, s.turn, hint ? { type: 'play', cards: hint } : auto); assert.ok(r.ok, r.error);
      for (const e of r.events) if (e.type === 'play') played.push(...e.cards);
      s = JSON.parse(JSON.stringify(r.state)); assert.deepEqual([...s.hands.flat(), ...played].sort(), all);
    }
    const { order, delta, scores, winner } = s.result; assert.deepEqual([...order].sort(), [...Array(n).keys()]); assert.equal(winner, order[0]);
    order.forEach((p, i) => { assert.equal(s.hands[p].length > 0, i === n - 1); assert.equal(delta[p], n - 1 - 2 * i); }); assert.equal(scores.reduce((a, b) => a + b), 0); prev = s.result;
  }
});
