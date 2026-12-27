import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CLEAN, DRAGONS, PHONE, WIDE, dragonTime, fit, pickArt, pickDragon, pose } from '../src/ui/dragon-look.js';
import { existsSync, readFileSync } from 'node:fs';
import { SHOW_MS, THINK_MS } from '../src/room.js';
const R = [...'3456789TJQKA2'], hand = f => R.map((r, i) => r + 'CDHS'[f(i) & 3]);

test('一條龍選龍：和牌的順序無關、每次都一樣，也不會改動傳入的牌', () => {
  for (let n = 0; n < 200; n++) {
    const a = hand(i => n * 7 + i * i * (n + 1) >> 1), copy = [...a], want = pickDragon(a);
    assert.ok(DRAGONS.includes(want)); assert.equal(pickDragon([...a].reverse()), want); assert.equal(pickDragon([...a.slice(5), ...a.slice(0, 5)]), want); assert.deepEqual(a, copy);
  }
  assert.ok(DRAGONS.includes(pickDragon(['X1', ...hand(() => 0).slice(1)]))); // 有鬼牌
});
test('一條龍選龍：四條大致平均', () => {
  const n = Object.fromEntries(DRAGONS.map(d => [d, 0])); let s = 1;
  for (let k = 0; k < 8000; k++) n[pickDragon(hand(() => (s = Math.imul(s, 1103515245) + 12345 | 0) >>> 16))]++;
  for (const d of DRAGONS) assert.ok(n[d] > 1800 && n[d] < 2200, `${d} ${n[d]}`);
  const suited = new Set('CDHS'.split('').map(x => pickDragon(R.map(r => r + x)))); assert.ok(suited.size > 1);
});
test('一條龍畫面：龍頭到叫牌字都看得到，填不滿的邊一定淡出', () => {
  for (const [w, h] of [[360, 640], [390, 844], [430, 932], [360, 800], [320, 568], [768, 1024], [1024, 768], [1280, 800], [1920, 1080], [844, 390], [300, 900]]) {
    const f = fit(w, h), at = `${w}x${h}`;
    assert.ok(f.top + 30 * f.k >= 0 && f.top + 852 * f.k <= h, `${at} 上下`); // 角尖到「一條龍！」下緣
    assert.ok(f.left + 20 * f.k >= 0 && f.left + 460 * f.k <= w, `${at} 左右`);
    assert.equal(f.side > 0, f.left > .5, at); assert.equal(f.up > 0, f.top > .5, at); assert.ok(f.top + 1040 * f.k >= h - .5, `${at} 下緣貼齊`);
  }
  assert.equal(fit(360, 640).side, 0); // 小手機鋪滿寬度，沒有左右邊
});
test('一條龍選檔：手機一定用小檔，平板和電腦用寬版', () => {
  for (const [w, h] of [[360, 640], [390, 844], [430, 932], [320, 568], [412, 700], [844, 390], [932, 430], [740, 360]]) assert.equal(pickArt(w, h), PHONE, `${w}x${h}`);
  for (const [w, h] of [[768, 1024], [820, 1180], [1024, 768], [1280, 800], [1366, 650], [1920, 1080], [2560, 1080], [3440, 1440]]) assert.equal(pickArt(w, h), WIDE, `${w}x${h}`);
  assert.equal(pickArt(600, 1300), PHONE); // 夠窄長、手機版就鋪滿的視窗，不必下載大檔
});
test('一條龍寬版：龍和字的大小位置與手機版相同，16:9 以內沒有邊，更寬才在兩端淡出', () => {
  for (const [w, h] of [[768, 1024], [1024, 768], [1280, 800], [1920, 1080], [2560, 1080], [3440, 1440], [390, 844], [844, 390]]) {
    const a = fit(w, h), b = fit(w, h, WIDE), at = `${w}x${h}`; for (const x of ['k', 'left', 'top', 'up']) assert.equal(a[x], b[x], `${at} ${x}`);
    assert.equal(b.side > 0, WIDE.w * b.k < w - 1, at); assert.equal(b.down > 0, b.top + WIDE.h * b.k < h - .5, at); assert.equal(a.down, 0, at);
    if (w / h < 1.8 && w > 500) assert.equal(b.side + b.up + b.down, 0, at);
  }
  assert.ok(fit(2560, 1080, WIDE).side > 0); assert.ok(fit(390, 844, WIDE).down > 0); // 播到一半把視窗縮窄：下緣淡掉，不會切一刀
});
test('一條龍影片：每條龍兩種尺寸都在，大小和程式說的一樣', () => {
  for (const k of [...DRAGONS, CLEAN]) for (const a of [PHONE, WIDE]) {
    const f = new URL(`../public/dragon/${k}${a.file}.mp4`, import.meta.url); assert.ok(existsSync(f), `${k}${a.file}`);
    const b = readFileSync(f), at = b.indexOf('avc1', b.indexOf('stsd')); assert.deepEqual([b.readUInt16BE(at + 28), b.readUInt16BE(at + 30)], [a.w, a.h * 2], `${k}${a.file}`);
    assert.ok(b.length < 5.3e6, `${k}${a.file} ${b.length}`);
  }
});
test('一條龍的名字：出場前後看不見，中間停在定位；同一格影片同一個位置', () => {
  for (const k of [...DRAGONS, CLEAN]) {
    for (const t of [0, 2.6, 4.75, 5.15]) assert.equal(pose(k, t).opacity, 0, `${k} ${t}`);
    const p = pose(k, 3.6); assert.equal(p.opacity, 1); assert.equal(p.blur, 0); assert.match(p.transform, /^translate\(0\.0px,-?0\.0px\) scale\(1\.000\)/);
    assert.deepEqual(pose(k, 2.81), pose(k, 2.84));
  }
  assert.match(pose('earth', 2.8).transform, /,-684\./);
});
test('電腦等一條龍演完才出手', () => assert.ok(SHOW_MS.dragon + THINK_MS[0] >= 300 + dragonTime));
