import test from 'node:test';
import assert from 'node:assert/strict';
import { SPREAD, wideFit } from '../src/ui/seat-fit.js';

test('回報的寬矮視窗（1205×535，4 人）改坐左右兩側，頭像維持大尺寸', () => {
  assert.deepEqual(wideFit(3, 1205, 194, true), { sw: 116, sh: 112, kind: 'flank' });
});
test('一般高度的電腦視窗維持圍著桌子坐', () => {
  for (const H of [350, 430, 580]) for (const k of [1, 2, 3, 4, 5]) assert.deepEqual(wideFit(k, 1280, H, true), { sw: 116, sh: 112, kind: 'ring' });
});
test('圍著坐時，側邊、自己與上排的高度加起來放得下', () => {
  for (let k = 1; k <= 11; k++) for (let H = 60; H < 700; H++) for (const playing of [true, false]) {
    const { sh, kind } = wideFit(k, 1205, H, playing), [l, t] = SPREAD[k]; if (kind !== 'ring') continue;
    assert.ok(H >= 8 + sh, `${k} 人 ${H}`);
    if (l === 1) assert.ok(H - 4 - sh >= 8 + sh, `${k} 人 ${H}`); // 自己的上緣在左側那位的下緣之下
    if (l > 1) assert.ok(H >= (t ? 8 + sh : 0) + l * sh, `${k} 人 ${H}`);
  }
});
