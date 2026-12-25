import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_BYTES, PART, PhotoDesk, CHANGES, GETS, REFILL_MS, checkPhoto, dripper, plainJpeg, split, verOf } from '../src/photos.js';
const le = (n, k) => Array.from({ length: k }, (_, i) => n >> (8 * i) & 255), txt = (s) => [...s].map((c) => c.charCodeAt(0));
const url = (kind, b) => `data:image/${kind};base64,${Buffer.from(b).toString('base64')}`;
const chunk = (id, d) => [...txt(id), ...le(d.length, 4), ...d, ...(d.length & 1 ? [0] : [])], riff = (...c) => { const b = c.flat(); return [...txt('RIFF'), ...le(b.length + 4, 4), ...txt('WEBP'), ...b]; };
const vp8 = (w, h, pad = 40, x = 7) => chunk('VP8 ', [0, 0, 0, 0x9d, 1, 0x2a, ...le(w, 2), ...le(h, 2), ...Array(pad).fill(x)]), vp8x = (flags, w = 256, h = 256) => chunk('VP8X', [flags, 0, 0, 0, ...le(w - 1, 3), ...le(h - 1, 3)]);
const seg = (m, d) => [255, m, (d.length + 2) >> 8, (d.length + 2) & 255, ...d], sof = (w, h) => seg(0xc0, [8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 17, 0]), jpg = (...s) => [255, 0xd8, ...s.flat(), 255, 0xda, 0, 2, 1, 2, 3, 255, 0xd9];
const good = (x, pad) => url('webp', riff(vp8(256, 256, pad, x)));

test('頭像檢查：只收 256×256 的單張 WebP、JPEG', () => {
  assert.ok(checkPhoto(good())); assert.ok(checkPhoto(url('jpeg', jpg(seg(0xe0, txt('JFIF')), sof(256, 256))))); assert.ok(checkPhoto(url('webp', riff(vp8x(0x30), chunk('ICCP', [1, 2, 3]), vp8(256, 256)))));
  assert.ok(checkPhoto(url('webp', riff(chunk('VP8L', [0x2f, ...le(255 | 255 << 14, 4), 1, 2])))));
  for (const bad of [null, 7, {}, '', 'x', good().replace('data:', 'javascript:'), good().replace('webp', 'svg+xml'), good().replace('webp', 'png'), `${good()}"onerror="x`, ` ${good()}`, good().replace(';base64', ''), `${good()}\n`,
    url('jpeg', riff(vp8(256, 256))), url('webp', jpg(sof(256, 256))), url('webp', riff(vp8(4000, 4000))), url('webp', riff(vp8(256, 255))), url('jpeg', jpg(sof(8000, 8000))), url('jpeg', jpg()), url('jpeg', jpg(sof(256, 256), sof(9000, 9000))),
    url('webp', riff(vp8x(0, 9000, 9000), vp8(256, 256))), url('webp', riff(vp8x(2), vp8(256, 256))), url('webp', riff(vp8(256, 256), vp8(256, 256))), url('webp', riff(chunk('ANMF', [1, 2]), vp8(256, 256))), url('webp', riff(vp8(256, 256)).slice(0, 30))]) assert.equal(checkPhoto(bad), false, String(bad).slice(0, 60));
});
test('頭像檢查：太大不收；帶 EXIF、XMP、註解的不收，清掉之後才收', () => {
  assert.equal(checkPhoto(good(1, MAX_BYTES)), false); assert.ok(checkPhoto(good(1, MAX_BYTES - 60)));
  assert.equal(checkPhoto(url('webp', riff(vp8x(8), vp8(256, 256), chunk('EXIF', txt('GPS'))))), false); assert.equal(checkPhoto(url('webp', riff(vp8(256, 256), chunk('XMP ', txt('GPS'))))), false);
  const b = Uint8Array.from(jpg(seg(0xe0, txt('JFIF')), seg(0xe1, txt('Exif GPS 24.7N')), seg(0xfe, txt('hi')), sof(256, 256))); assert.equal(checkPhoto(url('jpeg', b)), false);
  const c = plainJpeg(b); assert.ok(checkPhoto(url('jpeg', c))); assert.ok(!Buffer.from(c).includes('GPS')); assert.deepEqual([...c.slice(-9)], [...b.slice(-9)]);
});
function room() { let t = 0; const here = new Set([1, 2, 3]), log = { n: 0 }, d = new PhotoDesk({ has: (p) => here.has(p), changed: () => log.n++, now: () => t }), out = []; return { d, here, log, out, reply: (m) => out.push(...m), pass: (ms) => { t += ms; }, up(pid, s) { for (const p of split(s)) { assert.ok(JSON.stringify(p).length < 8000); d.handle(pid, p, this.reply); } } }; }
test('分段上傳：順序不對、缺段、太長都不算；同一張不重複通知', () => {
  const r = room(), big = good(3, 11000), p = split(big); assert.ok(p.length === 3 && split(good(3, MAX_BYTES - 60)).length <= 6 && p.every((x) => x.d.length <= PART));
  r.up(2, big); assert.deepEqual(r.d.list(), { 2: verOf(big) }); r.up(2, big); assert.equal(r.log.n, 1);
  r.d.handle(3, p[1], r.reply); r.d.handle(3, p[2], r.reply); r.d.handle(3, p[0], r.reply); r.d.handle(3, p[2], r.reply); r.d.handle(3, p[1], r.reply); assert.equal(r.d.all.has(3), false);
  for (const x of [{ i: -1 }, { n: 999 }, { n: 0 }, { d: 'x'.repeat(PART + 1) }, { d: 5 }, { v: {} }, { i: 1.5 }]) assert.equal(r.d.handle(3, { ...p[0], ...x }, r.reply), true); assert.equal(r.d.all.has(3), false); assert.equal(r.d.parts.get(3).got, null);
  r.up(3, 'data:text/html;base64,AAAA'); assert.equal(r.out.at(-1).t, 'photo-no'); assert.equal(r.out.at(-1).wait, 0); assert.equal(r.d.handle(3, { t: 'act' }, r.reply), false);
});
test('換圖太頻繁會請他等；移除不受限；離開房間的人清掉', () => {
  const r = room(); for (let i = 0; i < CHANGES; i++) r.up(2, good(i)); assert.equal(r.log.n, CHANGES); r.up(2, good(99)); const no = r.out.at(-1); assert.equal(no.t, 'photo-no'); assert.ok(no.wait > 0 && no.wait <= REFILL_MS); assert.equal(r.d.list()[2], verOf(good(CHANGES - 1)));
  r.up(3, good(50)); assert.ok(r.d.list()[3]); r.pass(no.wait); r.up(2, good(99)); assert.equal(r.d.list()[2], verOf(good(99))); r.d.handle(2, { t: 'photo-off' }, r.reply); assert.equal(r.d.list()[2], undefined); r.here.delete(3); assert.deepEqual(r.d.list(), {}); assert.equal(r.d.spent.has(3), false);
});
test('拿圖：只給房裡的人的圖，次數有限；內容和版本一致', () => {
  const r = room(); r.up(2, good(5)); for (const pid of ['__proto__', 9, null, 1.5]) r.d.handle(1, { t: 'photo-get', pid }, r.reply); assert.equal(r.out.length, 0);
  for (let i = 0; i < GETS + 20; i++) r.d.handle(1, { t: 'photo-get', pid: 2 }, r.reply); assert.equal(r.out.length, GETS); assert.deepEqual([r.out[0].pid, verOf(r.out[0].d)], [2, r.out[0].v]);
});
test('慢慢送：一段一段隔開，可以中途換掉', () => {
  const sent = [], q = [], d = dripper((m) => sent.push(m.i), (f) => q.push(f)); d.add([{ i: 0, v: 'a' }, { i: 1, v: 'a' }]); assert.deepEqual(sent, [0]); assert.ok(d.has('a')); d.clear(); d.add([{ i: 5, v: 'b' }, { i: 6, v: 'b' }]); assert.ok(!d.has('a')); while (q.length) q.shift()(); assert.deepEqual(sent, [0, 5, 6]); d.add([{ i: 7 }]); assert.equal(sent.at(-1), 7);
});
