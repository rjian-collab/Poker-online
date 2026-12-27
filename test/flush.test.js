import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { fit, useWide, VW, VH } from '../src/ui/flush-fit.js';
const file = f => new URL(`../public/flush/${f}`, import.meta.url), old = (w, h) => Math.min(w / 360, h / 640, 1.5);

test('同花順：手機（直放、橫放）和窄視窗一律用直式小檔，大小和以前一樣', () => {
  for (const [w, h] of [[390, 844], [360, 640], [320, 568], [430, 932], [412, 660], [844, 390], [932, 430]]) {
    assert.equal(useWide(w, h), false, `${w}×${h}`);
    const k = old(w, h); assert.deepEqual(fit(w, h, false), { k, left: (w - 360 * k) / 2, top: (h - 640 * k) / 2, gap: 0 });
  }
  assert.equal(useWide(390, 800, 1920, 1080), false); // 電腦上把視窗縮成手機寬
});
test('同花順：電腦和平板用寬版，影片蓋滿上下，牌的大小不變', () => {
  for (const [w, h] of [[1920, 1080], [1920, 940], [1536, 730], [1366, 768], [1280, 800], [1280, 720], [1024, 768], [768, 1024], [2560, 1080], [2560, 1440], [3840, 2160], [1024, 1366]]) {
    assert.ok(useWide(w, h), `${w}×${h}`);
    const f = fit(w, h, true);
    assert.ok(VH * f.k >= h - 1e-6 && 360 * f.k <= w && 640 * f.k <= h, `${w}×${h}`);
    if (h <= 1080) assert.equal(f.k, old(w, h)); // 1080 以下：和直式版同一個倍率
    assert.ok(Math.abs(f.left * 2 + 360 * f.k - w) < 1e-6 && Math.abs(f.top * 2 + 640 * f.k - h) < 1e-6); // 置中
    assert.equal(f.gap, Math.max(0, w - VW * f.k)); if (w / h <= 2) assert.ok(f.gap < 1e-6, `${w}×${h} 兩側有空隙`);
  }
});
test('同花順：每個花色都有直式和寬版影片，可以邊下載邊播，寬版不超過 4.2 MB', () => {
  for (const s of 'SHDC') for (const v of ['', '-wide']) {
    const b = readFileSync(file(`${s}${v}.mp4`)), moov = b.indexOf('moov'); assert.ok(moov > 0 && moov < b.indexOf('mdat'), s + v);
    assert.ok(statSync(file(`${s}${v}.mp4`)).size < (v ? 4.2e6 : 1.5e6), s + v);
    if (v) assert.ok(b.subarray(0, moov + 2000).includes(Buffer.from([0x08, 0x70, 0x04, 0x38])), '寬版要是 2160×1080');
  }
});
