import test from 'node:test';
import assert from 'node:assert/strict';
import { ENGINES, duel, match, seeded } from './arena.mjs';
import { decide, think, LEVELS } from '../src/ai/index.js';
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
// 完整的強度數據用 node test/arena.mjs 400 量；這裡只確認順序沒有顛倒
test('強度：普通贏簡單，困難贏普通', () => {
  for (const [a, b, g, n, games, effort] of [['normal', 'easy', 'bigtwo', 2, 200], ['normal', 'easy', 'bigtwo', 4, 200], ['normal', 'easy', 'bluff', 2, 120], ['normal', 'easy', 'bluff', 4, 90], ['hard', 'normal', 'bigtwo', 2, 40, 12], ['hard', 'normal', 'bigtwo', 4, 120, 12], ['hard', 'normal', 'bluff', 2, 40, 6], ['hard', 'normal', 'bluff', 4, 20, 4]]) {
    const r = duel(g, a, b, n, games, 11, { effort }); assert.ok(r.rate > 52, JSON.stringify(r));
  }
});
