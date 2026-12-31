import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { duel, ENGINES, match, seeded } from './arena.mjs';
import { decide, warmup } from '../src/ai/index.js';
import { isReady, knows, learned, odds, options, prepare } from '../src/ai/bigtwo-net.js';
import { reading } from '../src/engine/bigtwo.js';
const { bigtwo } = ENGINES, classic = bigtwo.modes.find((m) => m.id === 'classic').rules;
// 由訓練程式（Python）匯出的局面、合法動作和機率
const CASES = JSON.parse(readFileSync(new URL('./bigtwo-net.json', import.meta.url)));
const O = '3456789TJQKA2', S = 'CDHS', bits = (l) => { const m = new Uint8Array(13); for (const c of l) { const i = typeof c === 'number' ? c : O.indexOf(c[0]) * 4 + S.indexOf(c[1]); m[i >> 2] |= 1 << (i & 3); } return m; };
const run = (g) => { let r; do r = g.next(); while (!r.done); return r.value; };

test('自學大老二：還沒下載好就先用原本的困難；下載一次就好', async () => {
  const s = bigtwo.create({ playerCount: 4, rules: classic, rng: seeded(2) }), v = { ...bigtwo.view(s, s.turn), memory: { played: [], passes: [], by: [[], [], [], []], shy: [[13, 13], [13, 13], [13, 13], [13, 13]] } };
  assert.ok(!isReady() && knows(v)); assert.equal(run(learned(v, seeded(1), 8)), undefined); assert.ok(bigtwo.act(s, s.turn, decide(v, 'hard', seeded(1), 5), 0).ok);
  assert.equal(warmup(v, 'normal'), null); assert.ok(warmup(v, 'hard') instanceof Promise); await prepare();
  assert.ok(isReady()); assert.equal(warmup(v, 'hard'), null); const a = run(learned(v, seeded(1), 8)); assert.ok(a.cards.includes('3C') && bigtwo.act(s, s.turn, a, 0).ok);
});
test('自學大老二：合法動作和機率都和訓練時的 Python 一樣', async () => {
  await prepare(); await prepare('last');
  for (const c of CASES) {
    const hand = [0, 1, 2, 3].map((i) => bits(i === c.me ? c.hand : []));
    const got = odds({ hand, played: c.played.map(bits), left: c.counts, shy: c.shy.flat(), passed: c.passed, kind: c.tb[0], key: c.tb[1], owner: c.tb[2], turn: c.me, first: c.first }, c.last ? 'last' : 'first');
    assert.deepEqual(got.map((x) => x[0]), c.ix); got.forEach((x, i) => assert.ok(Math.abs(x[1] - c.p[i]) < 0.05, `${c.hand} 動作 ${x[0]} 機率 ${x[1]} 應為 ${c.p[i]}`)); // 權重縮成 8 位元，容許小誤差
  }
});
// 其他玩法共用的網路。cfg：兩對、小順、不准順子、鬼牌、打到剩一人、人數
const ALL = JSON.parse(readFileSync(new URL('./bigtwo-net-all.json', import.meta.url))), jokers = (l) => l.filter((c) => c[0] === 'X').length, pad = (l, x) => [...l, ...Array(4 - l.length).fill(x)];
test('自學大老二：其他玩法和 2～3 人，合法動作和機率也和 Python 一樣', async () => {
  await prepare('all'); await prepare('joker'); assert.ok(ALL.length > 50);
  for (const c of ALL) {
    const [two, mini, noRun, wild, last, n] = c.cfg, by = pad(c.played, []), real = (l) => bits(l.filter((x) => x[0] !== 'X'));
    const got = odds({ hand: by.map((_, i) => real(i === c.me ? c.hand : [])), joke: by.map((_, i) => (i === c.me ? jokers(c.hand) : 0)), played: by.map(real), jout: by.map(jokers), left: pad(c.counts, 0), shy: pad(c.shy, [13, 13]).flat(), passed: pad(c.passed, false), kind: c.tb[0], key: c.tb[1], owner: c.tb[2], turn: c.me, first: c.first, two, mini, noRun, wild, last, n, rare: true }, wild ? 'joker' : 'all');
    assert.deepEqual(got.map((x) => x[0]), c.ix, JSON.stringify(c)); got.forEach((x, i) => assert.ok(Math.abs(x[1] - c.p[i]) < 0.05, `${c.cfg} ${c.hand} 動作 ${x[0]} 機率 ${x[1]} 應為 ${c.p[i]}`));
  }
});
const TYPES = { 1: 'single', 2: 'pair', 3: 'straight', 4: 'fullhouse', 5: 'quads', 6: 'straightflush', 7: 'ministraight', 8: 'twopair' };
test('自學大老二：每個動作換成真的出牌（含鬼牌代替的牌），引擎都認得，牌型和大小也一樣', () => {
  let n = 0, wild = 0;
  for (const m of bigtwo.modes) for (const [k, finish] of [[2, 'first'], [3, 'last'], [4, 'first']]) match('bigtwo', Array(k).fill('easy'), seeded(k), { rules: { ...m.rules, finish }, see: (v) => {
    if (v.phase !== 'playing' || v.refill.length || !v.hand.length || v.table?.combo.type === 'dragon') return;
    for (const x of options(v)) { if (!x.a || x.kind === 9) continue; const c = reading(v, x.action.cards, x.action.as); assert.ok(c && c.type === TYPES[x.kind] && c.key === x.key, JSON.stringify([v.hand, v.table, x, c])); n++; if (x.action.as) wild++; }
  } });
  assert.ok(n > 1000 && wild > 50, `${n} ${wild}`);
});
test('自學大老二：只接手練過的玩法，其他都交還原本的打法', async () => {
  await prepare(); await prepare('last'); await prepare('all'); await prepare('joker'); const ranked = { ...classic, finish: 'last' };
  const used = (n, rules) => { let yes = 0, all = 0; match('bigtwo', Array(n).fill('easy'), seeded(5), { rules, see: (v) => { if (!v.hand.length || v.refill.length || v.table?.combo.type === 'dragon') return; all++; if (run(learned(v, seeded(1), 1))) yes++; } }); return yes / all; };
  assert.equal(used(4, classic), 1); assert.equal(used(4, ranked), 1);
  for (const m of bigtwo.modes) for (const n of [2, 3, 4]) for (const finish of ['first', 'last']) assert.equal(used(n, { ...m.rules, finish }), 1, `${m.id} ${n} ${finish}`);
  for (const rules of [{ ...classic, flush: 'rank' }, { ...classic, triple: 'yes' }, { ...classic, scoring: 'hk' }]) assert.equal(used(4, rules), 0, JSON.stringify(rules));
});
test('自學大老二：桌上是一條龍時不接手；時間到就交出目前最好的', async () => {
  await prepare(); const s = bigtwo.create({ playerCount: 4, rules: classic, rng: seeded(4) }), memory = { played: [], passes: [], by: [[], [], [], []], shy: [[13, 13], [13, 13], [13, 13], [13, 13]] };
  const dragon = '3D 4C 5H 6S 7C 8D 9H TS JC QD KH AS 2C'.split(' '); Object.assign(s, { hands: [['3S', '4S'], ['2S', '2H'], ['9C'], ['KD']], turn: 0, mustInclude: null, table: { player: 1, cards: dragon, combo: {} } });
  assert.equal(run(learned({ ...bigtwo.view(s, 0), memory }, seeded(1), 8)), undefined);
  s.table = null; assert.equal(run(learned({ ...bigtwo.view(s, 0), memory }, seeded(1), 8, () => true)).type, 'play');
});
test('自學大老二：困難贏普通（原本的困難），四家都是困難也打得完', async () => {
  await prepare(); const r = duel('bigtwo', 'hard', 'normal', 4, 160, 7, { rules: classic, effort: 16 }); assert.ok(r.rate > 48, JSON.stringify(r));
  await prepare('last'); for (let k = 0; k < 3; k++) assert.ok(!match('bigtwo', Array(4).fill('hard'), seeded(k), { rules: { ...classic, finish: 'last' }, effort: 8 }).stuck);
  await prepare('all'); await prepare('joker'); for (const m of bigtwo.modes) for (const n of [2, 3]) assert.ok(!match('bigtwo', Array(n).fill('hard'), seeded(n), { rules: { ...m.rules, finish: 'last' }, effort: 4 }).stuck);
  for (let k = 0; k < 5; k++) assert.ok(!match('bigtwo', Array(4).fill('hard'), seeded(k), { rules: classic, effort: 8 }).stuck);
});
