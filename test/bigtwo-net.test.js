import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { duel, ENGINES, match, seeded } from './arena.mjs';
import { decide, warmup } from '../src/ai/index.js';
import { isReady, knows, learned, odds, prepare } from '../src/ai/bigtwo-net.js';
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
test('自學大老二：只接手練過的玩法，其他都交還原本的打法', async () => {
  await prepare(); await prepare('last'); const ranked = { ...classic, finish: 'last' };
  const used = (n, rules) => { let yes = 0, all = 0; match('bigtwo', Array(n).fill('easy'), seeded(5), { rules, see: (v) => { if (!v.hand.length) return; all++; if (run(learned(v, seeded(1), 1))) yes++; } }); return yes / all; };
  assert.equal(used(4, classic), 1); assert.equal(used(4, ranked), 1);
  for (const [n, rules] of [[2, classic], [3, classic], [3, ranked], ...bigtwo.modes.filter((m) => m.id !== 'classic').map((m) => [4, m.rules])]) assert.equal(used(n, rules), 0, JSON.stringify(rules));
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
  for (let k = 0; k < 5; k++) assert.ok(!match('bigtwo', Array(4).fill('hard'), seeded(k), { rules: classic, effort: 8 }).stuck);
});
