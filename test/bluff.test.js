import test from 'node:test';
import assert from 'node:assert/strict';
import E from '../src/engine/bluff.js';
import { rankOf } from '../src/engine/cards.js';

const base = E.modes[0].rules;
const variants = [...E.modes, { label: '相鄰點數', rules: { ...base, sequence: 'adjacent' } }];
// 手工擺牌，方便測規則
const mk = (hands, rules = {}, extra = {}) => ({
  ...E.create({ playerCount: hands.length, rules: { ...base, ...rules } }), hands, turn: 0, leader: 0, ...extra });
const ok = (s, p, a, now = 0) => { const r = E.act(s, p, a, now); assert.ok(r.ok, r.error); return r.state; };
const no = (s, p, a, now = 0) => { const r = E.act(s, p, a, now); assert.equal(r.ok, false); assert.match(r.error, /[一-龥]/); };
const play = (claim, ...cards) => ({ type: 'play', cards, claim });
const T = { type: 'trust' }, C = { type: 'challenge' }, P = { type: 'pass' };
const H = () => [['3C', '4C', '5C'], ['3D', '4D', '5D'], ['3H', '4H', '5H']];
const settle = (s) => E.tick(s, s.window.until).state;

test('規則資料完整，modes 的值都合法', () => {
  for (const r of E.rules) assert.ok(r.label && r.help && r.options.some((x) => x.value === r.default) && r.options.every((x) => x.label && x.help));
  assert.deepEqual(E.modes.map((m) => [m.id, m.rules.sequence, m.rules.jokers]), [['classic', 'same', 'none'], ['sequence', 'up', 'none'], ['joker', 'same', 'wild']]);
  for (const p of variants) for (const r of E.rules) assert.ok(r.options.some((x) => x.value === p.rules[r.key]));
});
test('同點：跟同點、pass 清牌堆、領出者不可 pass', () => {
  let s = mk(H());
  no(s, 0, P); no(s, 1, play('3', '3D'));
  s = settle(ok(s, 0, play('3', '3C')));
  no(s, 1, play('4', '4D'));
  s = ok(ok(s, 1, P), 2, P);
  assert.deepEqual([s.turn, s.pile, s.discard, s.claim], [0, [], ['3C'], null]);
  no(s, 0, P); ok(s, 0, play('9', '4C'));
});
test('遞增、相鄰、上下或同點', () => {
  let s = mk(H(), { sequence: 'up' });
  no(s, 0, play('2', '3C'));
  s = settle(ok(s, 0, play('A', '3C')));
  assert.deepEqual(E.view(s, 1).allowedClaims, ['2']);
  assert.deepEqual(E.view(mk(H(), { sequence: 'up' }, { claim: 'K' }), 0).allowedClaims, ['A']);
  assert.deepEqual(E.view(mk(H(), { sequence: 'adjacent' }, { claim: 'A' }), 0).allowedClaims, ['K', '2']);
  assert.deepEqual(E.view(mk(H(), { sequence: 'near' }, { claim: '7' }), 0).allowedClaims, ['6', '7', '8']);
  no(mk(H(), { sequence: 'adjacent' }, { claim: '7' }), 0, play('7', '3C'));
});
test('其他模式的 pass 由規則決定，且不清牌堆', () => {
  no(settle(ok(mk(H(), { sequence: 'up' }), 0, play('A', '3C'))), 1, P);
  let s = settle(ok(mk(H(), { sequence: 'up', pass: 'yes' }), 0, play('A', '3C')));
  s = ok(ok(s, 1, P), 2, P);
  assert.equal(s.pile.length, 1); no(s, 0, P); ok(s, 0, play('2', '4C'));
});
test('質疑資格', () => {
  const a = ok(mk(H()), 0, play('3', '3C'));
  no(a, 0, C); ok(a, 2, C);
  const b = ok(mk(H(), { challenger: 'next' }), 0, play('3', '3C'));
  no(b, 2, C); no(b, 2, T); ok(b, 1, C);
  assert.equal(ok(b, 1, T).window, null);
  const c = ok(a, 1, T); no(c, 1, C); assert.ok(c.window); assert.equal(ok(c, 2, T).window, null);
});
test('說謊被抓、抓錯、輕罰與先手', () => {
  const x = { pile: ['9C', '9D'] };
  let s = ok(ok(mk(H(), {}, x), 0, play('3', '4C')), 2, C);
  assert.deepEqual([s.hands[0].length, s.turn, s.reveal.loser, s.pile.length], [5, 2, 0, 0]);
  s = ok(ok(mk(H(), {}, x), 0, play('3', '3C')), 2, C);
  assert.deepEqual([s.hands[2].length, s.turn, s.reveal.honest], [6, 0, true]);
  s = ok(ok(mk(H(), { penalty: 'light' }, x), 0, play('3', '3C')), 2, C);
  assert.deepEqual([s.hands[2].length, s.pile], [4, ['9C', '9D']]);
  s = ok(ok(mk(H(), { penalty: 'light' }, x), 0, play('3', '4C')), 2, C);
  assert.equal(s.hands[0].length, 5);
  assert.ok(E.view(s, 1).reveal);
  assert.equal(ok(s, 2, play('3', '3H')).reveal, null);
});
test('鬼牌萬用；混入別的牌仍算說謊', () => {
  const hs = [['X1', '7C', '8C', '9C'], ['3D']];
  assert.equal(ok(ok(mk(hs), 0, play('7', 'X1', '7C')), 1, C).reveal.honest, true);
  assert.equal(ok(ok(mk(hs), 0, play('7', 'X1', '8C')), 1, C).reveal.honest, false);
});
test('副數、鬼牌數與張數上限', () => {
  const total = (playerCount, r) => E.create({ playerCount, rules: { ...base, ...r } }).hands.flat();
  for (const [n, r, k] of [[4, {}, 52], [5, {}, 104], [8, { decks: '1' }, 52], [2, { decks: '2', jokers: 'wild' }, 106], [2, { jokers: 'wild' }, 54]]) {
    const d = total(n, r); assert.equal(d.length, k); assert.equal(new Set(d).size, k);
  }
  const big = [['3C', '3D', '3H', '3S', '3C#2', '3D#2', '3H#2', '3S#2', 'X1', '4C'], ['5C']];
  const five = play('3', ...big[0].slice(0, 5));
  no(mk(big, { decks: '2' }), 0, five);
  no(mk(big, { maxCards: 'all', decks: '1' }), 0, five);
  const s = mk(big, { maxCards: 'all', decks: '2' });
  const r = ok(ok(s, 0, play('3', ...big[0].slice(0, 8))), 1, C);
  assert.equal(r.reveal.honest, true);
  no(s, 0, play('3', ...big[0].slice(0, 9)));
});
test('最後一手：可質疑或自動翻牌', () => {
  const hs = () => [['3C'], ['4D', '5D'], ['6D']];
  let s = ok(mk(hs()), 0, play('3', '3C'));
  assert.equal(s.phase, 'playing');
  assert.deepEqual(settle(s).result.delta, [3, -2, -1]);
  const w = ok(s, 1, C); assert.equal(w.result.winner, 0); assert.deepEqual(w.result.delta, [4, -3, -1]);
  s = ok(ok(mk(hs()), 0, play('9', '3C')), 1, C);
  assert.deepEqual([s.phase, s.hands[0], s.turn], ['playing', ['3C'], 1]);
  assert.equal(ok(mk(hs(), { lastCard: 'flip' }), 0, play('3', '3C')).phase, 'over');
  s = ok(mk(hs(), { lastCard: 'flip' }), 0, play('9', '3C'));
  assert.deepEqual([s.phase, s.hands[0], s.turn, s.reveal.challenger], ['playing', ['3C'], 1, null]);
});
test('質疑窗時間', () => {
  for (const w of ['5', '8', '15']) {
    const s = ok(mk(H(), { window: w }), 0, play('3', '3C'), 1000), end = 1000 + w * 1000;
    assert.equal(s.window.until, end);
    assert.equal(E.tick(s, end - 1), null); ok(s, 1, C, end - 1); no(s, 1, C, end);
    no(s, 1, play('3', '3D')); assert.equal(E.tick(s, end).state.window, null);
  }
});
test('不合法輸入被拒，且不改動原狀態', () => {
  const s = mk(H()), before = JSON.stringify(s);
  for (const a of [null, {}, { type: 'x' }, play('3'), play('3', '3D'), play('3', '3C', '3C'), play('Z', '3C'), { type: 'play', cards: '3C', claim: '3' }, T, C]) no(s, 0, a);
  no(s, 9, P); no(s, '0', P); ok(s, 0, play('3', '3C'));
  assert.equal(JSON.stringify(s), before);
});
test('上局贏家先出並累計分數', () => {
  const s = E.create({ playerCount: 3, rules: base, prev: { winner: 2, scores: [1, 2, -3] } });
  assert.equal(s.turn, 2); assert.deepEqual(s.scores, [1, 2, -3]);
});

const seeded = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
function check(s, all, events) {
  assert.equal([...s.hands.flat(), ...s.pile, ...s.discard].sort().join(), all.join());
  const open = new Set([...(s.reveal?.cards ?? []), ...(s.result?.hands.flat() ?? [])]);
  const ids = (x) => JSON.stringify(x).match(/"(?:[A2-9TJQK][CDHS](?:#2)?|X[12])"/g) ?? [];
  s.hands.forEach((h, p) => {
    const seen = new Set([...h, ...open]);
    for (const c of ids(E.view(s, p))) assert.ok(seen.has(c.slice(1, -1)), `洩漏 ${c}`);
  });
  for (const c of ids(events)) assert.ok(open.has(c.slice(1, -1)), `事件洩漏 ${c}`);
}
function strategy(s, p, rnd) {
  const v = E.view(s, p);
  if (v.window) {
    const held = v.hand.filter((c) => rankOf(c) === v.window.claim).length;
    return v.canChallenge && (held + v.window.count > 4 * s.decks || rnd() < 0.06) ? C : T;
  }
  const best = v.allowedClaims.map((r) => [r, v.hand.filter((c) => rankOf(c) === r)]).sort((a, b) => b[1].length - a[1].length)[0];
  if (best[1].length) return play(best[0], ...best[1].slice(0, v.maxPlay));
  if (v.canPass && rnd() < 0.7) return P;
  return play(best[0], v.hand[Math.floor(rnd() * v.hand.length)]);
}
function run(n, rules, seed, auto) {
  const rnd = seeded(seed);
  let s = E.create({ playerCount: n, rules }), now = 0, steps = 0;
  const all = s.hands.flat().sort();
  check(s, all, []);
  while (s.phase === 'playing') {
    assert.ok(++steps < 20000, '沒有結束');
    now += 100;
    let r;
    if (s.window) {
      const w = s.window, who = [...Array(n).keys()].filter((p) => p !== w.player && !w.trusted.includes(p) && (rules.challenger !== 'next' || p === (w.player + 1) % n));
      const p = who[Math.floor(rnd() * who.length)];
      r = !auto && rnd() < 0.05 ? E.tick(s, now = w.until) : E.act(s, p, auto ? E.autoAct(s, p) : strategy(s, p, rnd), now);
    } else r = E.act(s, s.turn, auto ? E.autoAct(s, s.turn) : strategy(s, s.turn, rnd), now);
    assert.ok(r.ok !== false, r.error);
    s = JSON.parse(JSON.stringify(r.state));
    check(s, all, r.events);
  }
  assert.equal(s.result.delta.reduce((a, b) => a + b, 0), 0);
  assert.equal(s.hands[s.result.winner].length, 0);
}
for (const p of variants) for (const n of [2, 4, 6, 8])
  test(`模擬 ${p.label} ${n} 人 30 局`, () => { for (let i = 0; i < 30; i++) run(n, p.rules, i * 97 + n, false); });
test('全員 autoAct：所有喊法、pass、最後一手組合都會結束', () => {
  for (const sequence of ['same', 'up', 'adjacent', 'near']) for (const pass of ['no', 'yes']) for (const lastCard of ['challenge', 'flip'])
    for (const n of [2, 3, 5, 8]) for (const jokers of ['none', 'wild']) run(n, { ...base, sequence, pass, lastCard, jokers }, n, true);
});
test('出牌事件只帶喊的內容，看不出真假', () => {
  const ev = (cards) => E.act(mk([['TC', 'TD', '4C', '5C'], ['3D']]), 0, play('T', ...cards), 0).events[0];
  assert.deepEqual(ev(['TC', 'TD']), ev(['4C', '5C'])); assert.deepEqual([ev(['TC']).combo, ev(['TC']).count], [{ type: 'claim', key: '10' }, 1]);
});
