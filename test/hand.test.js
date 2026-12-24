import test from 'node:test';
import assert from 'node:assert/strict';
import { fan, insertIndex, moveItem, mergeOrder, arrange, sortSteps } from '../src/ui/hand.js';
import { makeDeck, shuffle } from '../src/engine/cards.js';
const rngOf = (s) => () => (s = (s * 16807) % 2147483647) / 2147483647;

test('扇形座標：各種寬度與張數都放得下，角標露得出來', () => {
  for (const [W, cw] of [[352, 56], [382, 60], [1040, 84]]) for (let n = 1; n <= 52; n++) {
    const g = fan(n, W, { cw, arc: W > 700 ? 12 : 10 });
    assert.equal(g.slots.length, n);
    for (const s of g.slots) {
      const t = Math.abs(s.r) * Math.PI / 180, half = cw / 2 * Math.cos(t) + cw * .7 * Math.sin(t);
      assert.ok(Math.abs(s.x) + half <= W / 2 + cw * .12, `${W}/${n} 超出 ${Math.abs(s.x) + half}`);
    }
    if (n > 1) assert.ok(g.step >= (n <= 27 ? 23 : 18), `${W}/${n} 間距只有 ${g.step}`);
    assert.ok(g.rows <= 4);
  }
});
test('扇形左右對稱、中間最高、向外旋轉', () => {
  const { slots } = fan(13, 382, { cw: 60 });
  assert.ok(Math.abs(slots[6].x) < 1e-6 && slots[6].r === 0);
  assert.ok(slots[0].r < 0 && slots[12].r > 0 && slots[0].y > slots[6].y);
  assert.ok(Math.abs(slots[0].x + slots[12].x) < 1e-6);
});
test('收合只有一排而且比較矮', () => { const a = fan(27, 352, { cw: 56 }), b = fan(27, 352, { cw: 56, open: false }); assert.equal(b.rows, 1); assert.ok(b.height < a.height); });
test('插入位置：指在哪一格就是哪一格，超出邊界取頭尾，分排取最近的一排', () => {
  for (const n of [5, 13, 27]) { const { slots } = fan(n, 352, { cw: 56 }); slots.forEach((s, i) => assert.equal(insertIndex(slots, s.x + 3, s.y + 5), i)); }
  const { slots } = fan(13, 352, { cw: 56 });
  assert.equal(insertIndex(slots, -999, 0), 0); assert.equal(insertIndex(slots, 999, 0), 12);
  const g = fan(27, 352, { cw: 56 }).slots; assert.equal(g[insertIndex(g, -999, 999)].row, 2);
});
test('moveItem 與 mergeOrder', () => {
  assert.deepEqual(moveItem([1, 2, 3, 4], 0, 2), [2, 3, 1, 4]); assert.deepEqual(moveItem([1, 2, 3, 4], 3, 0), [4, 1, 2, 3]);
  assert.deepEqual(mergeOrder(['9C', '3C', 'KD'], ['3C', 'KD', '4S']), ['3C', 'KD', '4S']);
});
test('理牌：三種排法都不多不少，牌型會湊在一起', () => {
  const hand = ['5H', '3C', 'KS', '6H', '3D', '7H', 'KD', '8H', 'KC', '9H', 'X1', '2S', '4C'];
  for (const by of ['rank', 'suit', 'combo']) for (const g of ['bigtwo', 'bluff']) assert.deepEqual([...arrange(hand, g, by)].sort(), [...hand].sort());
  assert.deepEqual(arrange(hand, 'bigtwo', 'combo'), ['5H', '6H', '7H', '8H', '9H', 'KC', 'KD', 'KS', '3C', '3D', '4C', '2S', 'X1']);
  assert.equal(arrange(hand, 'bigtwo')[0], '3C'); assert.equal(arrange(hand, 'bluff')[0], '2S');
});
test('sortSteps：逐張插入後剛好到目標，已排好的不動', () => {
  for (let k = 1; k < 200; k++) {
    const rng = rngOf(k), cur = shuffle(makeDeck({ jokers: 2 }), rng).slice(0, 1 + k % 27), target = shuffle(cur, rng), steps = sortSteps(cur, target);
    assert.deepEqual(steps.at(-1)?.order ?? cur, target); assert.ok(steps.length < Math.max(1, cur.length));
  }
  assert.equal(sortSteps(['a', 'b', 'c'], ['a', 'b', 'c']).length, 0); assert.equal(sortSteps(['b', 'c', 'a'], ['a', 'b', 'c']).length, 1);
});
