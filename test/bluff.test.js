import test from 'node:test';
import assert from 'node:assert/strict';
import E from '../src/engine/bluff.js';
import { rankOf } from '../src/engine/cards.js';

const base = E.modes[0].rules;
const variants = [...E.modes, { label: '相鄰點數', rules: { ...base, sequence: 'adjacent' } }];
// 手工擺牌，方便測規則
const mk = (hands, rules = {}, extra = {}) => ({
  ...E.create({ playerCount: hands.length, rules: { ...base, ...rules } }), hands, turn: 0, leader: 0, discard: [], gone: {}, notices: [], ...extra });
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
  const total = (playerCount, r) => E.create({ playerCount, rules: { ...base, ...r } }), all = (s) => [...s.hands.flat(), ...s.discard];
  for (const [n, r, k] of [[4, {}, 52], [5, {}, 104], [8, { decks: '1' }, 52], [2, { decks: '2', jokers: 'wild' }, 106], [2, { jokers: 'wild' }, 54]]) {
    const d = all(total(n, r)); assert.equal(d.length, k); assert.equal(new Set(d).size, k);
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
  for (const h of s.hands) for (const r of 'A23456789TJQK') assert.ok(h.filter((c) => rankOf(c) === r).length < 4, `還留著四張 ${r}`);
  if (s.phase === 'playing' && !s.window) { const l = E.view(s, s.turn).allowedClaims; assert.ok(l.length && s.hands[s.turn].length && !s.order.includes(s.turn)); const dead = (r) => (s.gone[r] ?? 0) >= 4 * s.decks; if ([...'A23456789TJQK'].some((r) => !dead(r))) assert.ok(!l.some(dead), '喊到丟光的點數'); }
  const open = new Set([...events.concat(s.notices).flatMap((e) => (e.type === 'quad' ? e.cards : [])), ...(s.reveal?.cards ?? []), ...(s.result?.hands.flat() ?? [])]);
  const ids = (x) => JSON.stringify(x).match(/"(?:[A2-9TJQK][CDHS](?:#2)?|X[12])"/g) ?? [];
  if (Math.random() < .1 || s.phase === 'over') s.hands.forEach((h, p) => {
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
  const all = [...s.hands.flat(), ...s.discard].sort();
  assert.equal(all.length, 52 * s.decks + (rules.jokers === 'wild' ? 2 : 0));
  check(s, all, []);
  while (s.phase === 'playing') {
    assert.ok(++steps < 20000, '沒有結束');
    now += 100;
    let r;
    if (s.window) {
      const w = s.window, who = [...Array(n).keys()].filter((p) => E.view(s, p).canChallenge); assert.ok(who.every((p) => !s.order.includes(p)));
      const p = who[Math.floor(rnd() * who.length)];
      r = !auto && rnd() < 0.05 ? E.tick(s, now = w.until) : E.act(s, p, auto ? E.autoAct(s, p) : strategy(s, p, rnd), now);
    } else r = E.act(s, s.turn, auto ? E.autoAct(s, s.turn) : strategy(s, s.turn, rnd), now);
    assert.ok(r.ok !== false, r.error);
    s = JSON.parse(JSON.stringify(r.state));
    check(s, all, r.events);
  }
  assert.equal(s.result.delta.reduce((a, b) => a + b, 0), 0);
  assert.equal(s.hands[s.result.winner].length, 0);
  if (rules.finish === 'last') s.result.order.forEach((p, i) => { if (i < n - 1) assert.equal(s.hands[p].length, 0); assert.equal(s.result.delta[p], n - 1 - 2 * i); });
}
for (const p of variants) for (const n of [2, 3, 4, 5, 6, 7, 8])
  test(`模擬 ${p.label} ${n} 人 60 局`, () => { for (let i = 0; i < 60; i++) run(n, p.rules, i * 97 + n, false); });
// 不含「自動翻牌＋非同點」：沒有玩法用到，全員都是不質疑的代打時可能原地打轉
test('全員 autoAct：所有喊法、pass 組合都會結束', () => {
  for (const sequence of ['same', 'up', 'adjacent', 'near']) for (const pass of ['no', 'yes']) for (const lastCard of sequence === 'same' ? ['challenge', 'flip'] : ['challenge'])
    for (const n of [2, 3, 5, 8]) for (const jokers of ['none', 'wild']) run(n, { ...base, sequence, pass, lastCard, jokers }, n, true);
});
test('出牌事件只帶喊的內容，看不出真假', () => {
  const ev = (cards) => E.act(mk([['TC', 'TD', '4C', '5C'], ['3D']]), 0, play('T', ...cards), 0).events[0];
  assert.deepEqual(ev(['TC', 'TD']), ev(['4C', '5C'])); assert.deepEqual([ev(['TC']).combo, ev(['TC']).count], [{ type: 'claim', key: '10' }, 1]);
});

// ---- 打到剩一人 ----
const L = { finish: 'last' };
const Q = () => [['3C'], ['4D', '5D'], ['6H', '7H'], ['8S', '9S']];
test('last：最後一手過關才算出完；被抓就收回繼續', () => {
  const w = ok(mk(Q(), L), 0, play('3', '3C')); assert.deepEqual([w.order, w.window.player], [[], 0]);
  const r = E.tick(w, w.window.until); assert.deepEqual([r.state.order, r.state.phase, r.state.turn, r.state.claim], [[0], 'playing', 1, '3']); assert.deepEqual(r.events.map((e) => [e.type, e.rank]), [['finish', 1]]);
  const t = ok(ok(ok(w, 1, T), 2, T), 3, T); assert.deepEqual(t.order, [0]);
  const bad = ok(ok(mk(Q(), L), 0, play('9', '3C')), 2, C); assert.deepEqual([bad.order, bad.hands[0], bad.turn], [[], ['3C'], 2]);
  const good = ok(ok(mk(Q(), L), 0, play('3', '3C')), 3, C); assert.deepEqual([good.order, good.hands[3].length, good.turn, good.claim, good.reveal.honest], [[0], 3, 1, null, true]); // 由出完者的下一位領出
});
test('last：出完者不能質疑、不算進全員相信與下家', () => {
  let s = ok(settle(ok(mk(Q(), L), 0, play('3', '3C'))), 1, play('3', '4D')); no(s, 0, C); no(s, 0, T); assert.equal(E.view(s, 0).canChallenge, false); assert.equal(E.autoAct(s, 0), null);
  assert.equal(ok(ok(s, 2, T), 3, T).window, null);
  s = mk([['3C', '4C'], ['5D'], ['6H', '7H'], ['8S', '9S']], { ...L, challenger: 'next' }, { order: [1], hands: [['3C', '4C'], [], ['6H', '7H'], ['8S', '9S']] }); s = ok(s, 0, play('3', '3C')); assert.equal(s.turn, 2); no(s, 1, C); no(s, 3, C); ok(s, 2, C); assert.equal(ok(s, 2, T).window, null);
});
test('last 同點：出完後大家都跳過，清牌堆並由下一位領出', () => {
  let s = settle(ok(mk(Q(), L), 0, play('3', '3C'))); s = ok(ok(s, 1, P), 2, P); assert.equal(s.pile.length, 1); s = ok(s, 3, P);
  assert.deepEqual([s.turn, s.leader, s.pile, s.discard, s.claim], [1, 1, [], ['3C'], null]); no(s, 1, P); ok(s, 1, play('5', '5D'));
  // 有人接著跟：換他是最後出牌的人
  let t = settle(ok(mk(Q(), L), 0, play('3', '3C'))); t = settle(ok(ok(t, 1, P), 2, play('3', '6H'))); t = ok(ok(t, 3, P), 1, P); assert.deepEqual([t.turn, t.claim], [2, null]);
});
test('last 遞增與相鄰：點數延續；可跳過時轉完一圈由下一位一定要出', () => {
  const s = settle(ok(mk(Q(), { ...L, sequence: 'up' }), 0, play('A', '3C'))); assert.deepEqual([s.order, s.turn, E.view(s, 1).allowedClaims], [[0], 1, ['2']]); no(s, 1, P);
  assert.deepEqual(E.view(ok(ok(mk(Q(), { ...L, sequence: 'up' }, { claim: '2' }), 0, play('3', '3C')), 2, C), 1).allowedClaims, ['4']); // 抓錯後也接著喊
  assert.deepEqual(E.view(settle(ok(mk(Q(), { ...L, sequence: 'adjacent' }, { claim: '4' }), 0, play('3', '3C'))), 1).allowedClaims, ['2', '4']);
  let t = settle(ok(mk(Q(), { ...L, sequence: 'up', pass: 'yes' }), 0, play('A', '3C'))); t = ok(ok(ok(t, 1, P), 2, P), 3, P); assert.deepEqual([t.turn, t.pile.length], [1, 1]); no(t, 1, P); ok(t, 1, play('2', '4D'));
});
test('last：自動翻牌、鬼牌、剩一人結束', () => {
  const f = { ...L, lastCard: 'flip' }; let s = ok(mk(Q(), f), 0, play('3', '3C')); assert.deepEqual([s.order, s.phase, s.turn, s.window], [[0], 'playing', 1, null]);
  s = ok(mk(Q(), f), 0, play('9', '3C')); assert.deepEqual([s.order, s.hands[0], s.turn], [[], ['3C'], 1]);
  s = ok(mk([['X1'], ['4D'], ['6H']], f), 0, play('K', 'X1')); assert.deepEqual(s.order, [0]);
  const r = ok(s, 1, play('4', '4D')); assert.deepEqual([r.phase, r.result.order, r.result.winner, r.result.delta], ['over', [0, 1, 2], 0, [2, 0, -2]]); assert.equal(r.result.hands[2].length, 1);
});
for (const m of [...variants, { label: '上下或同點，可跳過', rules: { ...base, sequence: 'near', pass: 'yes', lastCard: 'flip' } }, { label: '下家抓，輕罰', rules: { ...base, challenger: 'next', penalty: 'light' } }]) for (const n of [3, 4, 5, 6, 7, 8])
  test(`模擬 last ${m.label} ${n} 人 60 局`, () => { for (let i = 0; i < 60; i++) run(n, { ...m.rules, ...L }, i * 97 + n, false); });
test('last 全員 autoAct 都會結束', () => { for (const sequence of ['same', 'up', 'adjacent', 'near']) for (const pass of ['no', 'yes']) for (const lastCard of sequence === 'same' ? ['challenge', 'flip'] : ['challenge']) for (const n of [3, 5, 8]) run(n, { ...base, sequence, pass, lastCard, jokers: 'wild', ...L }, n, true); });

// ---- 湊齊四張要丟掉 ----
const deckOf = (n, seats, jokers = 'none') => { // 指定每人手牌（其餘亂補），直接驗證發牌後的檢查
  const rng = (() => { let k = 0; return () => { k++; return k % 97 / 97; }; })(); return E.create({ playerCount: n, rules: { ...base, jokers }, rng, prev: { winner: 0, scores: Array(n).fill(0) } });
};
const take = (hand, pile, rules = {}, extra = {}) => ok(ok(mk([['9C', '2C'], hand, ['TS', 'JS']], rules, { pile, ...extra }), 0, play('9', '9C')), 1, C); // 1 抓錯，收走 pile 和 9C
test('發牌就湊齊：從先出的人依序丟掉並公開', () => {
  let hit = 0;
  for (let k = 0; k < 400; k++) {
    const s = E.create({ playerCount: 2, rules: base, rng: seeded(k), prev: { winner: 1, scores: [0, 0] } }), q = s.notices.filter((e) => e.type === 'quad'); if (!q.length) continue; hit++;
    assert.equal(s.discard.length, q.length * 4); assert.deepEqual(q.map((e) => e.player), [...q.map((e) => e.player)].sort((a, b) => b - a)); // 先出的是 1
    for (const e of q) { assert.equal(E.view(s, 0).gone[e.rank], 4); assert.ok(e.cards.every((c) => rankOf(c) === e.rank)); assert.match(e.text, /^\{p\d\} 湊齊四張 (10|[A2-9JQK])，丟掉！$/); assert.ok(!E.view(s, s.turn).allowedClaims.includes(e.rank)); }
  }
  assert.ok(hit > 100, String(hit)); assert.ok(deckOf(4).hands.flat().length <= 52);
});
test('收牌湊齊：先收牌再丟，計入 discard', () => {
  const s = ok(mk([['4C', '2C'], ['7D', '7H', '5S'], ['TS']], {}, { pile: ['7C', '7S'] }), 0, play('4', '4C')), r = E.act(s, 1, C, 0);
  assert.deepEqual(r.events.map((e) => e.type), ['challenge', 'reveal', 'take', 'quad']); assert.equal(r.events[2].count, 3); assert.deepEqual([r.events[3].rank, r.events[3].player, r.events[3].text], ['7', 1, '{p1} 湊齊四張 7，丟掉！']);
  assert.deepEqual([r.state.hands[1], r.state.discard.length, r.state.gone, r.state.turn], [['5S', '4C'], 4, { 7: 4 }, 0]);
});
test('兩副牌：4 張丟 4、5 張剩 1、7 張剩 3、8 張全丟；鬼牌不能湊', () => {
  const sevens = ['7C', '7D', '7H', '7S', '7C#2', '7D#2', '7H#2', '7S#2'];
  for (const [n, left, gone] of [[4, 0, 4], [5, 1, 4], [7, 3, 4], [8, 0, 8]]) {
    const s = take(['5S'], sevens.slice(0, n), { decks: '2' }); assert.deepEqual([s.hands[1].filter((c) => c[0] === '7').length, s.gone['7'], s.discard.length], [left, gone, gone]);
    assert.equal(E.view(s, 0).allowedClaims.includes('7'), gone < 8);
  }
  assert.deepEqual(take(['5S', 'X1', 'X2'], ['7C', '7D', '7H'], { jokers: 'wild' }).gone, {});
});
test('點數丟光後不能再喊：各模式自動跳過', () => {
  const v = (rules, x) => E.view(mk(H(), rules, x), 0).allowedClaims, g = { 5: 4, 6: 4 };
  assert.deepEqual(v({ sequence: 'up' }, { claim: '4', gone: g }), ['7']); assert.deepEqual(v({ sequence: 'up' }, { gone: { A: 4 } }), ['2']); assert.deepEqual(v({ sequence: 'up' }, { claim: 'K', gone: { A: 4 } }), ['2']);
  assert.deepEqual(v({ sequence: 'adjacent' }, { claim: '4', gone: g }), ['3', '7']); assert.deepEqual(v({ sequence: 'near' }, { claim: '5', gone: g }), ['4', '7']);
  const same = v({}, { gone: g }); assert.equal(same.length, 11); assert.ok(!same.includes('5') && !same.includes('6')); no(mk(H(), {}, { gone: g }), 0, play('5', '5C'));
  assert.deepEqual(v({ decks: '2', sequence: 'up' }, { claim: '4', gone: { 5: 4 } }), ['5']); // 兩副牌還剩 4 張
  const all = Object.fromEntries([...'A23456789TJQK'].map((r) => [r, 4])); for (const sequence of ['same', 'up', 'adjacent', 'near']) for (const claim of [null, '3']) assert.ok(v({ sequence, jokers: 'wild' }, { claim, gone: all }).length); // 只剩鬼牌也喊得出來
  delete all['3']; assert.deepEqual(v({ sequence: 'adjacent' }, { claim: '3', gone: all }), ['3']);
  // 正在喊的點數被丟光：換人重新領出
  const s = ok(ok(mk([['4C', '2C'], ['7D', '7H', '5S'], ['TS']], {}, { pile: ['7C', '7S'], claim: '7' }), 0, play('7', '4C')), 1, C); assert.ok(!('7' in s.gone)); assert.deepEqual([s.turn, s.claim], [1, null]);
});
test('丟完手牌算出完：first 直接獲勝，last 排名次', () => {
  const hs = [['2D', '2C'], ['7D', '7H', '7S'], ['TS', 'JS']], x = { pile: [] }, lay = (r) => ok(ok(mk(hs, r, { ...x, hands: [['7C', '2C'], hs[1], hs[2]] }), 0, play('7', '7C')), 1, C);
  const a = lay({}); assert.deepEqual([a.phase, a.result.winner, a.result.delta], ['over', 1, [-1, 3, -2]]);
  const b = lay(L); assert.deepEqual([b.phase, b.order, b.turn, b.claim, b.hands[1]], ['playing', [1], 0, null, []]);
  // 說謊的人收牌後丟光；質疑的人先出
  const c = ok(ok(mk([['7C'], ['3D', '4D'], ['TS']], L, { pile: ['7D', '7H', '7S'] }), 0, play('9', '7C')), 2, C); assert.deepEqual([c.order, c.turn], [[0], 2]);
  // 出牌者過關、抓錯的人也丟光：出牌者名次在前，由下一位領出
  const d = ok(ok(mk([['7C'], ['7D', '7H', '7S'], ['TS'], ['8S']], L), 0, play('7', '7C')), 1, C); assert.deepEqual([d.order, d.turn, d.phase], [[0, 1], 2, 'playing']);
  const e = ok(ok(mk([['7C'], ['7D', '7H', '7S'], ['TS']], L), 0, play('7', '7C')), 1, C); assert.deepEqual([e.phase, e.result.order], ['over', [0, 1, 2]]);
  assert.equal(ok(ok(mk([['7C'], ['7D', '7H', '7S'], ['TS']]), 0, play('7', '7C')), 1, C).result.winner, 0);
});
test('發牌就丟到沒有手牌：算出完，後續不會卡住', () => {
  // 52 張的固定排列：0 號座位拿到 13 張以下的整組。4 人一副牌每人 13 張湊不成 0 張，用 8 人兩副牌也一樣，所以直接造 13 人份以外的情形：2 副牌 5 人每人 20 或 21 張
  const n = 5, full = []; for (const d of ['', '#2']) for (const r of 'A23456789TJQK') for (const u of 'CDHS') full.push(r + u + d);
  const start = 0, want = Array(104).fill(null), mine = full.filter((c) => 'A2345'.includes(c[0]) && !c.endsWith('#2')); // 1 號座位 21 張、4 號座位 20 張
  mine.forEach((c, k) => { want[k * n + 4] = c; }); const rest = full.filter((c) => !mine.includes(c)); for (let i = 0; i < 104; i++) want[i] ??= rest.shift();
  const seq = [], a = [...full]; for (let i = 103; i > 0; i--) { const j = a.indexOf(want[i]); seq.push((j + .5) / (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  const mkS = (finish) => { let k = 0; return E.create({ playerCount: n, rules: { ...base, finish }, rng: () => seq[k++], prev: { winner: start, scores: Array(n).fill(0) } }); };
  const f = mkS('first'); assert.deepEqual([f.phase, f.result.winner], ['over', 4]);
  const l = mkS('last'); assert.deepEqual([l.phase, l.order, l.turn], ['playing', [4], 0]); assert.equal(l.notices.at(-1).type, 'finish');
});
test('先出的人發牌就丟光：由下一位領出', () => {
  const s = mk(H(), L); assert.equal(E.view(s, 0).notices.length, s.notices.length); assert.equal(E.view({ ...s, gone: undefined, notices: undefined, order: undefined }, 0).order.length, 0); // 舊存檔
});
