import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { duel, ENGINES, match, seeded } from './arena.mjs';
import { decide } from '../src/ai/index.js';
import { forward, learned, observe, replay } from '../src/ai/bluff-net.js';
const { bluff } = ENGINES, classic = bluff.modes.find((m) => m.id === 'classic').rules;
// 由訓練程式（Python）匯出的局面、輸入與輸出
const CASES = JSON.parse(readFileSync(new URL('./bluff-net.json', import.meta.url)));
const TWO = JSON.parse(readFileSync(new URL('./bluff-net-2p.json', import.meta.url)));
const odds = (l) => { const top = Math.max(...l), e = [...l].map((x) => Math.exp(x - top)), s = e.reduce((a, b) => a + b); return e.map((x) => x / s); };

test('自學 AI：輸入和輸出都和訓練時的 Python 一樣', () => {
  for (const c of [...CASES, ...TWO]) {
    const o = observe(c, replay(c.log, c.laid, c.me, c.phase !== 2, c.counts.length), c), p = odds(forward(o)), q = odds(c.logits);
    o.forEach((x, i) => assert.ok(Math.abs(x - c.obs[i]) < 1e-4, `第 ${i} 個輸入 ${x} 應為 ${c.obs[i]}`)); p.forEach((x, i) => assert.ok(Math.abs(x - q[i]) < 2e-3, `動作 ${i} 機率 ${x} 應為 ${q[i]}`));
  }
});
test('自學 AI：只接手練過的玩法，其他都交還原本的打法', () => {
  const used = (n, rules) => { let yes = 0, all = 0; match('bluff', Array(n).fill('hard'), seeded(5), { rules, effort: 1, see: (v) => { all++; if (learned(v, seeded(1))) yes++; } }); return yes / all; };
  assert.equal(used(4, { ...classic, finish: 'first' }), 1); assert.equal(used(2, classic), 1);
  for (const [n, rules] of [[3, classic], [5, classic], [4, { ...classic, finish: 'last' }], ...bluff.modes.filter((m) => m.id !== 'classic').map((m) => [4, m.rules])]) assert.equal(used(n, rules), 0, JSON.stringify(rules));
});
test('自學 AI：沒有流水帳（舊存檔）也能照原本的打法出牌', () => {
  const s = bluff.create({ playerCount: 4, rules: classic, rng: seeded(2) }), v = bluff.view(s, s.turn); assert.equal(learned(v, seeded(1)), null); assert.ok(bluff.act(s, s.turn, decide(v, 'hard', seeded(1)), 0).ok);
});
test('自學 AI：4 人經典吹牛，困難明顯贏普通', () => {
  const r = duel('bluff', 'hard', 'normal', 4, 300, 7, { rules: classic }); assert.ok(r.rate > 58, JSON.stringify(r));
});
test('自學 AI：兩人經典吹牛，困難明顯贏普通', () => {
  const r = duel('bluff', 'hard', 'normal', 2, 300, 7, { rules: classic }); assert.ok(r.rate > 58, JSON.stringify(r));
});
