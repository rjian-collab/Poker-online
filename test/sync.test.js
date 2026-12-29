// 兩台裝置登入同一個帳號：直接跑兩份 src/profile.js，雲端用真的 API 邏輯（記憶體儲存）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApi, memoryStore } from '../api/_profile.js';

const store = memoryStore(), api = createApi({ store, limits: { rate: 100 } }); let on = null, down = false, ops = [], bodies = [], hook = null;
globalThis.localStorage = { getItem: k => on.box.get(k) ?? null, setItem: (k, v) => on.box.set(k, String(v)), removeItem: k => on.box.delete(k) };
globalThis.fetch = async (url, { body }) => { const op = JSON.parse(body).op; ops.push(op); bodies.push(JSON.parse(body)); if (down) throw new Error('斷線'); const r = await api(new Request('http://x.test/api/profile', { method: 'POST', headers: { 'content-type': 'application/json' }, body })); await hook?.(op); return r; };
const idle = async () => { for (let i = 0; i < 60; i++) await new Promise(setImmediate); };
let serial = 0, T = null;
async function device() {
  const d = { box: new Map(), photo: null }; on = d; d.P = await import(`../src/profile.js?${++serial}`); d.P.photoBox({ get: () => d.photo, set: x => { d.photo = x; } });
  d.name = async n => { on = d; d.box.set('rj-name', JSON.stringify(n)); d.P.setName(n); await idle(); }; // main.js 會先寫 rj-name
  d.pick = async x => { on = d; d.photo = x; d.P.photoPicked(); await idle(); };
  d.go = async f => { on = d; const r = await f?.(d.P); await idle(); return r; }; d.pass = async ms => { on = d; T.tick(ms); await idle(); }; d.wake = async () => { await d.pass(31e3); await d.go(P => P.wake()); };
  d.S = () => JSON.parse(d.box.get('rj-player')); return d;
}
const pic = x => { const le = (n, k) => Array.from({ length: k }, (_, i) => n >> (8 * i) & 255), d = [0, 0, 0, 0x9d, 1, 0x2a, 0, 1, 0, 1, ...Array(40).fill(x)], b = [...Buffer.from('WEBPVP8 '), ...le(d.length, 4), ...d]; return `data:image/webp;base64,${Buffer.from([...Buffer.from('RIFF'), ...le(b.length, 4), ...b]).toString('base64')}`; };
const PW = 'mango-boat-77', shots = () => [...store.files.keys()].filter(k => k.startsWith('photo/')).length, cloud = u => Object.values(JSON.parse(store.files.get('db.json')).players).find(p => p.u === u);
/** 兩台都登入 user，名字是「舊名」 */
async function pair(t, user) {
  t.mock.timers.reset(); t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() }); T = t.mock.timers; down = false; hook = null; const a = await device(); await a.name('舊名'); assert.ok((await a.go(P => P.register(user, PW))).ok); await a.pass(9000);
  const b = await device(); assert.ok((await b.go(P => P.login(user, PW))).ok); assert.equal(b.P.getProfile().name, '舊名'); return [a, b];
}
test('改名：不用打牌就上雲端，另一台換過來，而且不會當成改名再送回去', async t => {
  const [a, b] = await pair(t, 'name_01'); await a.name('新名'); await a.pass(9000); assert.equal(cloud('name_01').name, '新名'); assert.deepEqual(a.S().card, {});
  await b.wake(); assert.equal(b.P.getProfile().name, '新名'); assert.equal(JSON.parse(b.box.get('rj-name')), '新名'); assert.deepEqual(b.S().card, {});
  ops = []; await b.name('新名'); await b.pass(9000); assert.ok(!ops.includes('save')); ops = []; await b.go(P => P.wake()); await b.go(P => P.wake()); assert.ok(ops.filter(x => x === 'get').length <= 1, '30 秒內不重複');
});
test('改名：這台還沒存的名字不會被雲端的蓋掉，斷線恢復後補存', async t => {
  const [a, b] = await pair(t, 'name_02'); await a.name('甲改'); await a.pass(9000); down = true; await b.name('乙改'); await b.pass(9000); down = false; assert.equal(cloud('name_02').name, '甲改');
  await b.wake(); assert.equal(b.P.getProfile().name, '乙改'); assert.equal(cloud('name_02').name, '乙改'); await a.wake(); assert.equal(a.P.getProfile().name, '乙改');
});
test('照片：親手選的會上傳，另一台換上；移除也同步；同步來的不會再上傳', async t => {
  const [a, b] = await pair(t, 'photo_01'), n = shots(); await a.pick(pic(1)); assert.equal(a.P.photoState(), 'wait'); await a.pass(1600); assert.equal(a.P.photoState(), 'saved'); assert.equal(shots(), n + 1);
  ops = []; await b.wake(); assert.equal(b.photo, pic(1)); assert.equal(b.P.photoState(), 'saved'); await b.wake(); assert.ok(!ops.includes('photo-set')); assert.equal(ops.filter(x => x === 'photo-get').length, 1, '只下載一次');
  await b.pick(null); await b.pass(1600); assert.equal(shots(), n); await a.wake(); assert.equal(a.photo, null); assert.equal(a.P.photoState(), 'none');
});
test('照片：以前就在這台的圖絕不自動上傳，按了才存；雲端已有圖時以雲端為準', async t => {
  const [a, b] = await pair(t, 'photo_02'), n = shots(); a.photo = pic(5); b.photo = pic(6); ops = []; await a.wake(); await a.pass(60e3); await a.wake(); assert.ok(!ops.includes('photo-set')); assert.equal(a.photo, pic(5)); assert.equal(a.P.photoState(), 'local');
  assert.ok((await a.go(P => P.savePhoto())).ok); assert.equal(shots(), n + 1); assert.equal(a.P.photoState(), 'saved'); await b.wake(); assert.equal(b.photo, pic(5));
  const c = await device(); await c.pick(pic(7)); assert.equal(c.P.photoState(), 'guest'); await c.name('訪客'); ops = []; await c.go(P => P.register('photo_03', PW)); await c.pass(60e3); assert.ok(!ops.includes('photo-set'), '沒登入時選的，註冊後也不自動傳'); assert.equal(c.P.photoState(), 'local');
});
test('照片：斷線時先留著，之後補存；存的時候又換圖，最後是新的那張', async t => {
  const [a, b] = await pair(t, 'photo_04'); down = true; await a.pick(pic(1)); await a.pass(1600); assert.equal(a.P.photoState(), 'wait'); down = false; await a.pass(31e3); assert.equal(a.P.photoState(), 'saved');
  hook = async op => { if (op === 'photo-set') { hook = null; a.photo = pic(3); a.P.photoPicked(); } }; await a.pick(pic(2)); await a.pass(1600); assert.equal(a.P.photoState(), 'wait'); await a.pass(1600); assert.equal(a.P.photoState(), 'saved'); await b.wake(); assert.equal(b.photo, pic(3));
});
test('照片：下載途中換了圖，不會被蓋掉', async t => {
  const [a, b] = await pair(t, 'photo_05'); await a.pick(pic(1)); await a.pass(1600); hook = async op => { if (op === 'photo-get') { hook = null; b.photo = pic(9); b.P.photoPicked(); } }; await b.wake(); assert.equal(b.photo, pic(9)); await b.pass(1600); await a.wake(); assert.equal(a.photo, pic(9));
});
test('照片：切換帳號各自跟著走，還沒存的也記得；登出不留下已經在雲端的圖', async t => {
  const [a] = await pair(t, 'photo_06'); await a.pick(pic(1)); await a.pass(1600); const first = a.S().id; assert.ok((await a.go(P => P.registerAnother('photo_07', PW, '第二個'))).ok); assert.equal(a.photo, null); assert.equal(a.P.photoState(), 'none');
  await a.pick(pic(2)); const second = a.S().id; assert.ok((await a.go(P => P.switchAccount(first))).ok); assert.equal(a.photo, pic(1)); assert.equal(a.P.photoState(), 'saved'); assert.equal(cloud('photo_07').pic, undefined);
  assert.ok((await a.go(P => P.switchAccount(second))).ok); await a.pass(1600); assert.equal(a.photo, pic(2)); assert.equal(a.P.photoState(), 'saved'); assert.ok(cloud('photo_07').pic); assert.notEqual(cloud('photo_06').pic.v, cloud('photo_07').pic.v);
  assert.ok((await a.go(P => P.logout())).ok); assert.equal(a.photo, null); assert.equal(a.P.photoState(), 'guest');
});
test('照片：只在這台或還沒存好的圖，登出、被遠端登出後不留給下一個人；登出前會先存、存不了會先說', async t => {
  const [a, b] = await pair(t, 'photo_08'); a.photo = pic(1); assert.equal(a.P.photoState(), 'local'); assert.ok((await a.go(P => P.logout())).ok); assert.equal(a.photo, null); assert.equal(cloud('photo_08').pic, undefined, '沒按就不上傳');
  assert.ok((await a.go(P => P.login('photo_08', PW))).ok); await a.pick(pic(2)); assert.ok((await a.go(P => P.logout())).ok); assert.equal(a.photo, null); assert.ok(cloud('photo_08').pic, '登出前先存好');
  assert.ok((await a.go(P => P.login('photo_08', PW))).ok); assert.equal(a.photo, pic(2)); down = true; await a.pick(pic(3)); const r = await a.go(P => P.logout()); assert.deepEqual([r.ok, r.photo, a.photo], [false, true, pic(3)]); assert.ok((await a.go(P => P.logout(true))).ok); assert.equal(a.photo, null); down = false;
  b.photo = pic(4); const c = await device(); assert.ok((await c.go(P => P.login('photo_08', PW))).ok); assert.ok((await c.go(P => P.changePassword(PW, 'river-stone-88'))).ok); await b.wake(); assert.equal(b.P.account(), null); assert.equal(b.photo, null, '被遠端登出');
});
test('照片：用救援碼換到別人的戰績，不會帶著原帳號的圖；沒登入選的圖登入後還在', async t => {
  const [a] = await pair(t, 'photo_09'), [c] = await pair(t, 'photo_10'), code = c.P.recoveryCode; on = c; const text = code(); a.photo = pic(1); assert.ok((await a.go(P => P.recover(text))).ok); assert.equal(a.photo, null);
  const g = await device(); g.photo = pic(6); assert.ok((await g.go(P => P.login('photo_09', PW))).ok); assert.equal(g.photo, pic(6)); assert.equal(g.P.photoState(), 'local');
});
test('切換帳號：請雲端重讀，不拿舊快取', async t => {
  const [a] = await pair(t, 'fresh_01'), first = a.S().id; assert.ok((await a.go(P => P.registerAnother('fresh_02', PW, '第二個'))).ok); bodies = []; assert.ok((await a.go(P => P.switchAccount(first))).ok); assert.equal(bodies.find(x => x.op === 'get' && x.id === first).fresh, true);
});
