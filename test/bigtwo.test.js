import test from 'node:test';
import assert from 'node:assert/strict';
import { makeDeck, shuffle } from '../src/engine/cards.js';
import G, { classify, legalReason, suggest } from '../src/engine/bigtwo.js';

const c = (s) => s.split(' ');
const TW = G.presets[0].rules;
const seeded = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
function st(hands, r = {}, table = null, extra = {}) {
  const s = G.create({ playerCount: hands.length, rules: { ...TW, ...r }, rng: seeded(1) });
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
test('suitOrder', () => { wins('5D', '5C'); wins('5C', '5D', { suitOrder: 'hk' }); wins('5S 5C', '5H 5D'); });
test('straight 台式', () => {
  wins('2C 3D 4D 5D 6D', 'TS JD QD KD AS'); wins('TC JD QD KD AC', '9S TD JS QS KS');
  wins('4D 5C 6C 7S 8C', 'AS 2S 3S 4S 5D');
  wins('2S 3D 4D 5D 6C', '2H 3S 4S 5S 6S'); // 比 2 的花色
  wins('AC 2C 3D 4D 5S', 'AS 2S 3S 4S 5H'); // 比 5 的花色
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
  assert.equal(type('JC QD KD AD 2D', { ...r, jqka2: 'yes' }), null);
  wins('TC JD QD KD AC', '9S TD JS QS KS', r);
});
test('jqka2 與不合法的繞圈順子', () => {
  assert.equal(type('JC QD KD AD 2D'), null);
  for (const straight of ['tw', 'hk']) {
    wins('JC QD KD AD 2C', '2S 3S 4S 5S 6D', { straight, jqka2: 'yes' });
    for (const x of ['QC KD AD 2D 3D', 'KC AD 2D 3D 4D']) assert.equal(type(x, { straight, jqka2: 'yes' }), null);
  }
});
test('flush', () => {
  assert.equal(type('3C 5C 7C 9C JC'), null); assert.equal(type('3C 4C 5C 6C 7C'), 'straightflush');
  wins('3S 5S 7S 9S JS', '4H 6H 8H TH 2H', { flush: 'suit' }); wins('4H 6H 8H TH 2H', '3S 5S 7S 9S JS', { flush: 'rank' });
  wins('4H 5H 7H 9H JH', '3H 5H 7H 9H JH', { flush: 'suit' }); wins('3S 5S 7S 9S JS', '3H 5H 7H 9H JH', { flush: 'rank' });
});
test('triple 與葫蘆、鐵支、壞牌型', () => {
  assert.equal(type('5C 5D 5H'), null); assert.equal(type('5C 5D 5H', { triple: 'yes' }), 'triple');
  wins('6C 6D 6H', '5C 5D 5H', { triple: 'yes' });
  wins('6C 6D 6H 3D 3H', '5C 5D 5H 2D 2H');
  assert.equal(type('5C 5D 5H 5S'), null); assert.equal(type('5C 5D 5H 5S 9C'), 'quads');
  for (const x of ['5C 6D', '5C 5D 6C 6D 7H', '5C 5D 5H 6D 7H', '5C 5C']) assert.equal(type(x), null);
});
test('bombs', () => {
  const q = '5C 5D 5H 5S 9C', sf = '4C 5C 6C 7C 8C';
  wins(q, '2S'); wins(q, '2S 2H'); wins(q, 'AC AD AH KC KD'); wins(sf, '2C 2D 2H 2S 9C');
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
test('發牌與 firstLead', () => {
  for (const [n, sum] of [[2, 26], [3, 52], [4, 52]]) {
    const s = G.create({ playerCount: n, rules: TW }), v = G.view(s, s.turn);
    assert.equal(s.hands.flat().length, sum); assert.equal(v.mustInclude, v.hand[0]);
    if (n === 3) assert.equal(v.hand.length, 18);
    assert.match(legalReason(v, [v.hand[1]]), /第一手/); assert.equal(legalReason(v, [v.hand[0]]), null);
  }
  const prev = { winner: 2, scores: [1, 2, -3, 0] };
  const a = G.create({ playerCount: 4, rules: TW, prev });
  assert.equal(a.turn, 2); assert.equal(a.mustInclude, null); assert.deepEqual(a.base, prev.scores);
  assert.ok(G.create({ playerCount: 4, rules: { ...TW, firstLead: 'lowest' }, prev }).mustInclude);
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
  assert.equal(type(sg('3C 6C 6D 6H 6S', '2S').join(' ')), 'quads');
  assert.equal(type(sg('3C 4D 5D 6D 7S KS', null).join(' ')), 'straight');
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

const variants = [...G.presets, { id: 'tw+禁2收尾', rules: { ...TW, lastTwo: 'ban' } }];
for (const p of variants) for (const n of [2, 3, 4]) test(`模擬 ${p.id} ${n} 人 50 局`, () => {
  let prev = null;
  for (let g = 0; g < 50; g++) {
    const rng = seeded(g * 97 + n);
    let s = G.create({ playerCount: n, rules: p.rules, rng, prev }), steps = 0;
    const all = s.hands.flat().sort(), played = [];
    assert.equal(new Set(all).size, n === 2 ? 26 : 52);
    while (s.phase === 'playing') {
      assert.ok(++steps < 1000, '沒有結束');
      for (let i = 0; i < n; i++) {
        const text = JSON.stringify(G.view(s, i));
        s.hands.forEach((h, k) => k !== i && h.forEach((x) => assert.ok(!text.includes(`"${x}"`), '洩漏手牌')));
      }
      const auto = G.autoAct(s, s.turn);
      assert.ok(G.act(s, s.turn, auto).ok, 'autoAct 不合法');
      const hint = rng() < 0.6 ? suggest(G.view(s, s.turn)) : null;
      const r = G.act(s, s.turn, hint ? { type: 'play', cards: hint } : auto);
      assert.ok(r.ok, r.error);
      for (const e of r.events) if (e.type === 'play') played.push(...e.cards);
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
