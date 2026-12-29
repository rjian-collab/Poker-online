// 玩家檔案的端對端測試。執行：NODE_PATH=/opt/npm-tools/node_modules node test/profile-e2e.mjs [關鍵字]
// 自行啟動 PeerServer 與 vite（內含測試用 API，資料放在暫存資料夾），結束時關閉。
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');
const SHOTS = process.env.SHOTS || '/home/claude/shots7', ONLY = process.argv[2], PORT = Number(process.env.PORT) || 5700, PEER = PORT + 1, BASE = `http://127.0.0.1:${PORT}/`, Q = `peerhost=127.0.0.1&peerport=${PEER}`, DB = mkdtempSync(`${tmpdir()}/rj-db-`);
mkdirSync(SHOTS, { recursive: true });
const procs = [['peerjs', '--port', PEER, '--host', '127.0.0.1'], ['vite', '--port', PORT, '--strictPort', '--host', '127.0.0.1']].map(([bin, ...a]) => spawn(`node_modules/.bin/${bin}`, a.map(String), { stdio: 'ignore', env: { ...process.env, PROFILE_DB: DB, NO_HMR: '1' } }));
const sleep = ms => new Promise(r => setTimeout(r, ms)), failures = [], errors = [];
async function until(fn, what, ms = 15000) { const end = Date.now() + ms; let last; while (Date.now() < end) { try { last = await fn(); if (last) return last; } catch (e) { last = e.message; } await sleep(80); } throw new Error(`逾時：${what}（${last}）`); }
const T = (p, id) => p.locator(`[data-testid="${id}"]`).first(), tap = (p, id) => T(p, id).tap({ timeout: 5000 }), see = async (p, id) => await T(p, id).isVisible().catch(() => false) && await T(p, id).isEnabled().catch(() => false);
const db = () => existsSync(`${DB}/db.json`) ? JSON.parse(readFileSync(`${DB}/db.json`, 'utf8')) : { v: 0, use: { n: 0 }, games: [], players: {} }, me = p => p.evaluate(async () => { const m = await import('/src/profile.js'); return { ...m.getProfile(), code: m.recoveryCode(), sync: m.syncState() }; });
const shot = (p, n) => p.screenshot({ path: n.startsWith('../') ? `${SHOTS}/${n.slice(3)}.png` : `${SHOTS}/profile-${n}.png` });
let browser, open = [], pages = [];
async function phone(size = [390, 844], ctx) {
  const c = ctx ?? await browser.newContext({ viewport: { width: size[0], height: size[1] }, hasTouch: true, isMobile: size[0] < 700 }); if (!ctx) open.push(c); const p = await c.newPage();
  p.on('pageerror', e => errors.push(e.stack)); p.on('console', m => m.type() === 'error' && !/ERR_FAILED|Failed to load resource/.test(m.text()) && errors.push(m.text())); return p;
}
const names = ['阿明', '小美', '大華'];
async function table(n = 3) {
  pages = []; let code;
  for (let i = 0; i < n; i++) {
    const p = await phone(); pages.push(p); await p.goto(`${BASE}?${code ? `room=${code}&` : ''}${Q}`); await T(p, 'name').fill(names[i]); await tap(p, code ? 'join-room' : 'create-room');
    if (!i) code = await until(() => new URL(p.url()).searchParams.get('room'), '房號');
    for (const q of pages) await until(async () => (await q.locator('.seat').allInnerTexts()).some(t => t.includes(names[i])), `${names[i]}入座`, 25000);
  }
  return pages;
}
async function vote(id) { for (const p of pages) await until(() => see(p, `vote-card-${id}`), `出現 ${id}`, 9000); await Promise.all(pages.map(p => tap(p, `vote-card-${id}`))); }
async function play(first = true) {
  if (first) { await until(() => see(pages[0], 'start-game'), '可以開始'); await tap(pages[0], 'start-game'); await vote('bigtwo'); await vote('classic'); if (pages.length > 2) await vote('first'); }
  await until(async () => (await Promise.all(pages.map(p => p.locator('[data-testid="hand-card"]').count()))).every(Boolean), '拿到手牌');
  for (let n = 0; n < 900 && !await T(pages[0], 'result').isVisible().catch(() => false); n++) {
    for (const p of pages) if (await see(p, 'hint')) { await tap(p, 'hint').catch(() => {}); await sleep(30); await tap(p, await see(p, 'play') ? 'play' : 'pass').catch(() => {}); }
    await sleep(40);
  }
  await until(() => T(pages[0], 'result').isVisible(), '結算', 9000);
}
async function step(name, fn) {
  if (ONLY && !name.includes(ONLY)) return; const t = Date.now();
  try { await fn(); console.log(`PASS ${name} ${Date.now() - t}ms`); } catch (e) { failures.push(name); console.log(`FAIL ${name}: ${e.stack.slice(0, 700)}`); for (const [i, p] of pages.entries()) await shot(p, `fail-${i}`).catch(() => {}); }
  for (const c of open.splice(0)) await c.close(); pages = [];
}
try {
  await until(async () => (await fetch(BASE)).ok && (await fetch(`http://127.0.0.1:${PEER}/`)).ok, '本機伺服器', 60000);
  await fetch(`${BASE}api/profile?op=leaderboard`); // 先建好資料庫，之後才好數寫入次數
  browser = await chromium.launch({ executablePath: ['/opt/pw-browsers/chromium', '/usr/bin/google-chrome'].find(existsSync), args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] });
  await step('三台打完一局：戰績正確、只寫一次、重新整理還在、換裝置找回', async () => {
    const [a, b, c] = await table(); await until(async () => db().v === 1, '資料庫建立'); const before = db().use.n; await play();
    const won = await a.locator('.over h1').innerText(), list = await until(async () => { const l = await Promise.all(pages.map(me)); return l.every(x => x.saved && x.stats.games === 1) && l; }, '三台都有戰績', 20000);
    assert.equal(list.reduce((n, x) => n + x.stats.wins, 0), 1); const w = list.findIndex(x => x.stats.wins); assert.ok(won.startsWith(w ? names[w] : '你'), `${won} ${w}`); assert.equal(list[w].stats.wins, 1);
    assert.equal(db().use.n - before, 1, '一局一次寫入'); assert.equal(Object.keys(db().players).length, 3); assert.ok(list.every(x => x.achievements.first_game?.at)); for (const [i, p] of pages.entries()) await shot(p, `over-${i}`);
    for (const x of list) assert.ok(!JSON.stringify(db()).includes(x.code.replaceAll('-', '')));
    const lobby = await b.evaluate(() => JSON.stringify([...document.querySelectorAll('body *')].map(e => e.outerHTML.length)).length); assert.ok(lobby);
    await until(() => T(a, 'code-tip').isVisible(), '提示抄救援碼', 25000).then(async () => { await T(a, 'code-tip').scrollIntoViewIfNeeded(); await shot(a, 'code-tip'); await tap(a, 'code-open'); await until(() => T(a, 'rescue-code').isVisible(), '救援碼') }).catch(async e => { throw new Error(e.message + JSON.stringify(await a.evaluate(() => [localStorage['rj-diag'].slice(-900), document.getElementById('dialog').open, document.getElementById('dialog').innerText]))); }); assert.equal(await T(a, 'rescue-code').innerText(), list[0].code); await shot(a, 'rescue'); await tap(a, 'code-done');
    await c.reload(); await until(async () => (await me(c)).stats.games === 1, '重新整理還在'); assert.ok((await me(c)).rank);
    const d = await phone(); await d.goto(`${BASE}?${Q}`); assert.equal((await me(d)).stats.games, 0);
    const r = await d.evaluate(async code => { const m = await import('/src/profile.js'); return m.recover(code); }, list[1].code); assert.ok(r.ok, r.error); await d.reload(); await until(async () => (await me(d)).tag === list[1].tag, '換裝置找回'); assert.equal((await me(d)).stats.games, 1); assert.equal(await T(d, 'name').inputValue(), names[1]);
  });
  await step('雲端連不上：牌局照打，戰績先在本機，恢復後補送', async () => {
    const [a, b] = await table(2); await until(async () => (await Promise.all(pages.map(p => p.evaluate(() => JSON.parse(localStorage['rj-player']).ticket?.text)))).every(Boolean), '都有票券');
    for (const p of pages) await p.context().route('**/api/profile**', r => r.abort()); const n = db().games.length; await play();
    const l = await until(async () => { const x = await Promise.all(pages.map(me)); return x.every(y => y.stats.games === 1) && x; }, '本機有戰績', 20000); assert.ok(l.every(x => !x.saved)); assert.equal(l[0].sync.pending, 1); assert.equal(db().games.length, n); await shot(a, 'offline');
    await a.reload(); await until(async () => (await me(a)).stats.games === 1, '離線重新整理也還在');
    for (const p of pages) await p.context().unroute('**/api/profile**'); await a.evaluate(async () => (await import('/src/profile.js')).flush());
    await until(async () => { const x = await me(a); return x.saved && !x.sync.pending; }, '補送完成'); assert.equal(db().games.length, n + 1); await b.reload(); await until(async () => (await me(b)).saved, '另一位也拿到雲端版本'); assert.deepEqual((await Promise.all(pages.map(me))).map(x => x.stats.games), [1, 1]);
  });
  await step('完全沒有 API（404）也能開桌', async () => {
    const p = await phone(); await p.route('**/api/profile**', r => r.fulfill({ status: 404, contentType: 'text/html', body: '<html>' })); await p.goto(`${BASE}?${Q}`); await T(p, 'name').fill('小白'); await tap(p, 'create-room'); await until(() => T(p, 'room-code').isVisible(), '開桌');
  });
  await step('刪除我的資料：雲端與本機都清掉，換新身分', async () => {
    const [a] = await table(2); await play(); const x = await until(async () => { const y = await me(a); return y.saved && y; }, '存好'); const n = Object.keys(db().players).length;
    assert.ok((await a.evaluate(async () => (await import('/src/profile.js')).deleteMe())).ok); assert.equal(Object.keys(db().players).length, n - 1); const y = await me(a); assert.notEqual(y.code, x.code); assert.equal(y.stats.games, 0);
    const r = await a.evaluate(async c => (await import('/src/profile.js')).recover(c), x.code); assert.equal(r.ok, false);
  });
  for (const login of [false, true]) await step(`徽章自由選擇（${login ? '有登入帳號' : '沒登入'}）：換、取消、清空、重新整理、雲端回寫都照使用者的選擇`, async () => {
    const p = await phone(); pages = [p]; await p.goto(`${BASE}?${Q}`); await p.evaluate(async n => { localStorage.setItem('rj-name', JSON.stringify(n)); (await import('/src/profile.js')).setName(n); }, login ? '阿選' : '小選');
    // 單人練習一局：第一局馬上上雲端，10 分鐘內的下一局只先記在本機，跟實玩一樣
    const game = f => p.evaluate(async f => { const m = await import('/src/profile.js'), r = { v: 1, gameId: crypto.randomUUID(), game: 'bigtwo', mode: 'classic', finish: 'first', at: Date.now(), ranked: false, practice: true, players: [{ pid: 1, bot: null, win: true, delta: 1, left: 0, f }, { pid: 2, bot: 'hard', win: false, delta: -1, left: 5, f: {} }] }; m.record(r, 1); await m.submit(r, 1); }, f);
    await game({ straightflush: 1 }); await until(async () => { const x = await me(p); return x.saved && !x.sync.pending; }, '第一局上雲端', 20000);
    if (login) assert.ok((await p.evaluate(async () => (await import('/src/profile.js')).register('badgepick', 'pw-for-local-test-1'))).ok);
    await game({ fullhouse: 1, quads: 1 }); assert.equal((await me(p)).sync.pending, 1, '第二局還沒上傳');
    const openPick = async () => { await tap(p, 'my-card'); await tap(p, 'tab-look'); await tap(p, 'part-badges'); };
    const expect = async (ids, what) => {
      await sleep(150); const x = await me(p); assert.deepEqual(x.shown, ids, what);
      assert.equal(await p.locator('.opt.pin.on').count(), ids.length, `${what}（選單）`);
      for (const [i, id] of ids.entries()) assert.equal(await T(p, `badge-${id}`).locator('.num').innerText(), String(i + 1), `${what}（順序）`);
      assert.equal(await p.locator('[data-testid="profile-card"] .c3-front-slots svg').count(), ids.length, `${what}（名片）`);
    };
    const pick = id => tap(p, `badge-${id}`);
    await openPick(); const def = (await me(p)).shown, all = Object.keys((await me(p)).achievements).filter(k => (k !== 'liar5')), rest = all.filter(id => !def.includes(id));
    assert.equal(def.length, 3); assert.ok(rest.length >= 2, rest.join()); await expect(def, '預設');
    await pick(rest[0]); await expect([def[1], def[2], rest[0]], '滿 3 枚點第 4 枚：換掉最早的');
    await pick(def[1]); await expect([def[2], rest[0]], '取消一枚');
    await pick(rest[1]); await expect([def[2], rest[0], rest[1]], '再選一枚');
    for (const id of [def[2], rest[0], rest[1]]) await pick(id); await expect([], '全部清掉');
    await pick(rest[0]); await expect([rest[0]], '清掉後選一枚');
    await sleep(9500); await expect([rest[0]], '雲端同步回寫之後');
    await p.reload(); await openPick(); await expect([rest[0]], '重新整理後');
    await p.evaluate(async () => (await import('/src/profile.js')).flush(true)); await sleep(500); await expect([rest[0]], '戰績補送之後');
    await until(async () => Object.values(db().players).some(x => x.name === (login ? '阿選' : '小選') && x.badges.join() === rest[0]), '雲端存到使用者的選擇', 15000);
    await p.reload(); await openPick(); await expect([rest[0]], '補送後重新整理');
    await pick(rest[0]); await expect([], '清空'); await sleep(9500); await p.reload(); await openPick(); await expect([], '清空後保持清空');
  });
  await step('徽章：沒挑過就自動放，自己、排行榜、牌桌一致；全部拿掉會記住', async () => {
    const [a, b] = await table(2); await play();
    const x = await until(async () => { const v = await me(a); return v.saved && v.shown.length && v; }, '有戰績', 20000); assert.deepEqual(x.badges, []);
    const slots = async (p, what, n) => { await until(async () => await p.locator('[data-testid="profile-card"] .c3-front-slots svg').count() === n, `${what}徽章 ${n} 枚`); };
    for (let i = 0; i < 40 && !await T(a, 'code-tip').isVisible(); i++) { await T(a, 'celebrate').tap({ timeout: 300 }).catch(() => {}); await sleep(200); }
    await tap(a, 'go-home'); if (await see(a, 'leave-yes')) await tap(a, 'leave-yes'); await tap(a, 'my-card'); await slots(a, '自己', x.shown.length); await sleep(900); await shot(a, 'badge-own');
    await a.keyboard.press('Escape'); await tap(a, 'leaderboard'); await a.locator('.rk-list .lb-row.me').tap(); await slots(a, '排行榜', x.shown.length); await sleep(900); await shot(a, 'badge-board');
    await a.goto(`${BASE}?${Q}`); await T(a, 'name').fill('阿明'); await tap(a, 'create-room'); const room = await until(() => new URL(a.url()).searchParams.get('room'), '房號');
    await b.goto(`${BASE}?room=${room}&${Q}`); await T(b, 'name').fill('小美'); await tap(b, 'join-room'); await until(async () => (await b.locator('.seat').allInnerTexts()).some(t => t.includes('阿明')), '入座', 25000);
    await b.locator('.seat', { hasText: '阿明' }).locator('.pose').tap(); await slots(b, '牌桌', x.shown.length); await sleep(900); await shot(b, 'badge-table'); await b.keyboard.press('Escape');
    await a.getByRole('button', { name: '離開', exact: true }).first().tap(); if (await see(a, 'leave-yes')) await tap(a, 'leave-yes'); await tap(a, 'my-card'); await tap(a, 'tab-look'); await tap(a, 'part-badges'); assert.equal(await a.locator('.opt.pin.on').count(), x.shown.length, '選單標出展示中的'); await shot(a, 'badge-pick');
    for (const id of x.shown) await tap(a, `badge-${id}`);
    await until(async () => Object.values(db().players).some(p => p.name === '阿明' && p.bare), '全部拿掉存到雲端', 20000);
    await a.reload(); await tap(a, 'my-card'); await until(() => a.locator('.pf').isVisible(), '名片'); await sleep(900); assert.deepEqual((await me(a)).shown, []); await slots(a, '拿掉後', 0);
  });
  await step('介面：看別人的名片、登場、慶祝、換造型、排行榜、找回、不上排行榜、刪除', async () => {
    const [a, b] = await table(2); await b.locator('.seat', { hasText: '阿明' }).locator('.pose').tap(); await until(() => b.locator('.pf').isVisible(), '別人的名片'); await sleep(900); await shot(b, 'other-card'); assert.equal(await T(b, 'delete-me').count(), 0); assert.ok(!(await b.locator('.pf').innerText()).includes('救援')); await b.keyboard.press('Escape');
    await until(() => see(a, 'start-game'), '開始'); const intro = until(() => T(a, 'intro').isVisible(), '登場', 40000).then(async () => { await sleep(900); await shot(a, 'intro'); }); await play(); await intro;
    await until(() => T(a, 'celebrate').isVisible(), '慶祝', 15000); await sleep(700); await shot(a, 'celebrate');
    for (let i = 0; i < 40 && !await T(a, 'code-tip').isVisible(); i++) { await T(a, 'celebrate').tap({ timeout: 300 }).catch(() => {}); await sleep(200); } assert.ok(await T(a, 'result').isVisible()); await tap(a, 'go-home'); if (await see(a, 'leave-yes')) await tap(a, 'leave-yes');
    await until(() => T(a, 'my-card').isVisible(), '首頁'); await sleep(500); await shot(a, 'home-played'); await tap(a, 'leaderboard'); await until(async () => (await T(a, 'leaderboard-body').innerText()).includes('小美'), '排行榜有人'); await sleep(500); await shot(a, 'leaderboard'); await a.keyboard.press('Escape');
    const r = await a.evaluate(async () => (await import('/src/profile.js')).updateCard({ avatar: 'a5', hide: true, title: 'legend' })); assert.equal(r.avatar, 'a5'); assert.equal(r.title, 'rookie'); const code = (await me(a)).code;
    await until(() => Object.values(db().players).some(p => p.avatar === 'a5' && p.hide), '設定存到雲端', 15000);
    const d = await phone(); await d.goto(`${BASE}?${Q}`); await tap(d, 'my-card'); await until(() => d.locator('.pf').isVisible(), '自己的名片'); await d.getByText('設定', { exact: true }).first().tap(); await T(d, 'recover-input').fill(code.toLowerCase()); await shot(d, 'settings'); await tap(d, 'recover'); await until(async () => (await me(d)).avatar === 'a5', '用介面找回'); assert.ok((await me(d)).hide);
    await d.keyboard.press('Escape'); assert.equal(await T(d, 'name').inputValue(), '阿明');
  });
  await step('單人練習：離線也能打，算進個人紀錄，合併補送，不上排行榜', async () => {
    const p = await phone(); pages = [p]; await p.goto(`${BASE}?${Q}`); await T(p, 'name').fill('練習生'); await p.context().route('**/api/profile**', r => r.abort()); const ranked = db().games.length;
    await tap(p, 'practice'); await tap(p, 'pr-level-easy').catch(() => p.locator('label', { has: T(p, 'pr-level-easy') }).tap()); await p.locator('label', { has: p.locator('[data-testid="pr-bots-1"]') }).tap(); await tap(p, 'practice-start'); await play(false);
    await until(async () => (await me(p)).stats.solo.games === 1, '個人紀錄'); assert.equal((await me(p)).stats.games, 0); await until(() => T(p, 'winner-card').isVisible(), '贏家名片'); await sleep(900); await shot(p, 'practice');
    await sleep(2500); for (let i = 0; i < 20 && await T(p, 'celebrate').isVisible(); i++) { await T(p, 'celebrate').tap({ timeout: 300 }).catch(() => {}); await sleep(200); } await tap(p, 'rematch'); await play(false); await until(async () => (await me(p)).stats.solo.games === 2, '兩局'); assert.equal((await me(p)).sync.pending, 2);
    await p.context().unroute('**/api/profile**'); const n = db().use.n; await p.evaluate(async () => (await import('/src/profile.js')).flush()); await until(async () => { const x = await me(p); return x.saved && !x.sync.pending; }, '補送'); assert.equal(db().use.n - n, 1, '兩局合併成一次寫入'); assert.equal(db().games.length, ranked); assert.equal((await me(p)).stats.solo.games, 2); assert.equal((await me(p)).rank, null);
  });
  await step('帳號：註冊、換裝置登入、改密碼後舊裝置登出、登出、忘記密碼、刪除', async () => {
    const pw = 'mango-boat-77', pw2 = 'river-stone-88', put = async (p, o) => { for (const [k, v] of Object.entries(o)) await T(p, k).fill(v); }, ok = p => until(() => T(p, 'ac-done').isVisible(), '完成');
    const [a, b] = await table(2); await play(); const x = await until(async () => { const y = await me(a); return y.saved && y; }, '存好');
    const home = async p => { await p.goto('about:blank'); await p.goto(`${BASE}fonts/OFL.txt`); await p.evaluate(() => { for (const k of Object.keys(localStorage)) if (/^rj-(seat|room)-/.test(k)) localStorage.removeItem(k); sessionStorage.clear(); }); await p.goto(`${BASE}?${Q}`); await until(() => T(p, 'account').isVisible(), '首頁'); }, e = a; await home(e);
    await tap(e, 'account'); await until(() => T(e, 'ac-user').isVisible(), '註冊表單'); assert.equal(await T(e, 'ac-user').getAttribute('autocomplete'), 'username'); assert.equal(await T(e, 'ac-pw').getAttribute('autocomplete'), 'new-password'); await shot(e, '../login-register');
    await put(e, { 'ac-user': 'ming_01', 'ac-pw': '12345678' }); await tap(e, 'ac-go'); assert.match(await T(e, 'ac-msg').innerText(), /容易猜/); await put(e, { 'ac-pw': pw }); await tap(e, 'ac-go'); await ok(e); await shot(e, '../login-registered'); assert.equal(await T(e, 'ac-code').innerText(), x.code); await tap(e, 'ac-close'); assert.match(await T(e, 'account').innerText(), /ming_01/); await sleep(300); await shot(e, '../login-home');
    assert.ok(!(await e.evaluate(() => JSON.stringify(localStorage))).includes(pw), '本機沒有密碼'); assert.ok(!JSON.stringify(db()).includes(pw));
    const d = await phone(); pages.push(d); await d.goto(`${BASE}?${Q}`); await tap(d, 'account'); assert.equal(await T(d, 'ac-pw').getAttribute('autocomplete'), 'current-password'); await put(d, { 'ac-user': 'Ming_01', 'ac-pw': 'not-the-one' }); await tap(d, 'ac-go'); await until(async () => /帳號或密碼不對/.test(await T(d, 'ac-msg').innerText()), '錯誤訊息'); await shot(d, '../login-wrong');
    await put(d, { 'ac-pw': pw }); await tap(d, 'ac-go'); await ok(d); await tap(d, 'ac-close'); const y = await me(d); assert.equal(y.tag, x.tag); assert.equal(y.stats.games, 1); assert.equal(await T(d, 'name').inputValue(), names[0]); await d.reload(); await sleep(1800); assert.equal((await me(d)).stats.games, 1, '重新整理還在');
    await home(b); await tap(b, 'account'); await tap(b, 'ac-tab-in'); await put(b, { 'ac-user': 'ming_01', 'ac-pw': pw }); await tap(b, 'ac-go'); assert.match(await T(b, 'ac-msg').innerText(), /勾選/); await shot(b, '../login-swap'); assert.equal((await me(b)).name, names[1]);
    await b.keyboard.press('Escape');
    await tap(d, 'account'); await tap(d, 'ac-change'); await put(d, { 'ac-old': pw, 'ac-pw': pw2 }); await shot(d, '../login-change'); await tap(d, 'ac-go'); await ok(d); await tap(d, 'ac-close');
    await e.reload(); await until(async () => /登入／註冊/.test(await T(e, 'account').innerText()), '舊裝置登出', 8000); await shot(e, '../login-kicked'); assert.equal((await me(e)).stats.games, 0);
    await tap(d, 'my-card'); await until(() => d.locator('.pf').isVisible(), '名片'); await tap(d, 'tab-set'); await sleep(500); await shot(d, '../login-settings'); await d.keyboard.press('Escape');
    await tap(d, 'account'); await tap(d, 'ac-logout'); await shot(d, '../login-logout'); await tap(d, 'ac-out-yes'); await ok(d); await tap(d, 'ac-close'); assert.equal((await me(d)).stats.games, 0);
    await tap(d, 'account'); await tap(d, 'ac-forgot'); await put(d, { 'ac-rescue': x.code.toLowerCase(), 'ac-pw': pw }); await shot(d, '../login-forgot'); await tap(d, 'ac-go'); await ok(d); await tap(d, 'ac-close'); assert.equal((await me(d)).stats.games, 1); assert.equal((await me(d)).code, x.code);
    await d.context().route('**/api/profile**', r => r.abort()); await d.evaluate(async () => { const P = await import('/src/profile.js'); P.updateCard({ avatar: P.getProfile().avatar === 'a6' ? 'a5' : 'a6' }); /* 預設頭像看編號，可能本來就是 a6 */ }); await tap(d, 'account'); await tap(d, 'ac-logout'); await tap(d, 'ac-out-yes'); await until(async () => /還沒存到雲端/.test(await T(d, 'ac-msg').innerText()), '沒存完會提醒'); assert.equal((await me(d)).stats.games, 1); await d.context().unroute('**/api/profile**'); await d.keyboard.press('Escape');
    assert.ok((await d.evaluate(async () => (await import('/src/profile.js')).deleteMe())).ok); assert.ok(!JSON.stringify(db()).includes('ming_01')); assert.match(await T(d, 'account').innerText(), /登入／註冊/);
  });
  await step('切換帳號：加第二個、免密碼切換、照片跟著走、斷線不切、改密碼後失效、移除、登出', async () => {
    const pw = 'mango-boat-77', pw2 = 'river-stone-88', put = async (p, o) => { for (const [k, v] of Object.entries(o)) await T(p, k).fill(v); }, ok = async p => { await until(() => T(p, 'ac-done').isVisible(), '完成'); await tap(p, 'ac-close'); };
    const kept = p => p.evaluate(() => JSON.parse(localStorage['rj-accounts'] ?? '[]')), who = p => p.evaluate(async () => (await import('/src/profile.js')).account()), photo = p => p.evaluate(async () => (await import('/src/ui/photo.js')).myPhoto());
    const p = await phone([360, 640]); pages = [p]; await p.goto(`${BASE}?${Q}`); await T(p, 'name').fill('大雄'); await p.evaluate(async () => { localStorage.setItem('rj-name', JSON.stringify('大雄')); (await import('/src/profile.js')).setName('大雄'); });
    await tap(p, 'account'); await tap(p, 'ac-tab-new'); await put(p, { 'ac-user': 'nobi_01', 'ac-pw': pw }); await tap(p, 'ac-go'); await until(() => T(p, 'ac-code').isVisible(), '救援碼'); const code = await T(p, 'ac-code').innerText(); await ok(p); const first = await me(p);
    const face = await p.evaluate(async () => { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'); g.fillStyle = '#c33'; g.fillRect(0, 0, 256, 256); const x = c.toDataURL('image/webp', .8); (await import('/src/ui/photo.js')).setPhoto(x); return x; }); assert.equal(await photo(p), face);
    await tap(p, 'account'); await shot(p, '../switch-first'); await tap(p, 'ac-add'); await tap(p, 'ac-tab-new'); await put(p, { 'ac-name-new': '靜香', 'ac-user': 'nobi_01', 'ac-pw': pw }); await tap(p, 'ac-go'); await until(async () => /有人用了/.test(await T(p, 'ac-msg').innerText()), '帳號重複'); assert.equal(await who(p), 'nobi_01', '註冊失敗留在原帳號');
    await put(p, { 'ac-user': 'shizu_02' }); await shot(p, '../switch-register'); await tap(p, 'ac-go'); await ok(p); assert.equal(await who(p), 'shizu_02'); assert.equal((await me(p)).name, '靜香'); assert.equal(await T(p, 'name').inputValue(), '靜香'); assert.equal(await photo(p), null, '新帳號沒有別人的照片');
    assert.deepEqual((await kept(p)).map(a => a.account), ['nobi_01']); assert.ok(!(await p.evaluate(() => JSON.stringify(localStorage))).includes(pw), '本機沒有密碼');
    await tap(p, 'account'); await sleep(300); await shot(p, '../switch-list'); await tap(p, 'ac-to-nobi_01'); await ok(p); const back = await me(p); assert.equal(back.id, first.id); assert.equal(back.name, '大雄'); assert.equal(back.code, code, '救援碼還在'); assert.equal(await photo(p), face, '照片回來'); assert.match(await T(p, 'account').innerText(), /nobi_01/);
    await p.reload(); await sleep(1800); assert.equal(await who(p), 'nobi_01'); assert.deepEqual((await kept(p)).map(a => a.account), ['shizu_02']);
    await p.context().route('**/api/profile**', r => r.abort()); await tap(p, 'account'); await tap(p, 'ac-to-shizu_02'); await until(async () => /連不上/.test(await T(p, 'ac-msg').innerText()), '斷線提示'); assert.equal(await who(p), 'nobi_01'); assert.equal((await kept(p)).length, 1); await p.context().unroute('**/api/profile**'); await p.keyboard.press('Escape');
    await tap(p, 'practice'); await tap(p, 'practice-start'); await until(async () => await p.locator('[data-testid="hand-card"]').count() > 0, '練習開始', 20000);
    await p.evaluate(async () => (await import('/src/ui/account.js')).openAccount()); assert.ok(await T(p, 'ac-playing').isVisible(), '房間裡不能切換'); assert.equal(await T(p, 'ac-to-shizu_02').count(), 0); await p.goto('about:blank'); await p.goto(`${BASE}fonts/OFL.txt`); await p.evaluate(() => { localStorage.removeItem('rj-practice'); sessionStorage.clear(); }); await p.goto(`${BASE}?${Q}`); await until(() => T(p, 'account').isVisible(), '首頁');
    const q = await phone(); pages.push(q); await q.goto(`${BASE}?${Q}`); await tap(q, 'account'); await put(q, { 'ac-user': 'shizu_02', 'ac-pw': pw }); await tap(q, 'ac-go'); await ok(q); await tap(q, 'account'); await tap(q, 'ac-change'); await put(q, { 'ac-old': pw, 'ac-pw': pw2 }); await tap(q, 'ac-go'); await ok(q);
    await tap(p, 'account'); await tap(p, 'ac-to-shizu_02'); await until(async () => /改過密碼/.test(await T(p, 'ac-msg').innerText()), '金鑰失效提示'); assert.equal(await who(p), 'nobi_01'); assert.equal((await kept(p)).length, 0);
    await tap(p, 'ac-add'); await put(p, { 'ac-user': 'shizu_02', 'ac-pw': pw2 }); await tap(p, 'ac-go'); await ok(p); assert.equal(await who(p), 'shizu_02');
    await tap(p, 'account'); await tap(p, 'ac-drop-nobi_01'); assert.equal(await T(p, 'ac-code').innerText(), code); await shot(p, '../switch-remove'); await p.getByText('先不要', { exact: true }).tap(); await tap(p, 'ac-logout'); await tap(p, 'ac-out-yes'); await ok(p); assert.deepEqual((await kept(p)).map(a => a.account), ['nobi_01'], '登出的不會留著');
    await tap(p, 'account'); await shot(p, '../switch-guest'); await tap(p, 'ac-to-nobi_01'); await ok(p); assert.equal(await who(p), 'nobi_01'); assert.equal((await kept(p)).length, 0);
  });
  await step('跨裝置同步：兩台登入同一個帳號，改名與頭像照片互相跟上', async () => {
    const pw = 'mango-boat-77', a = await phone([390, 844]), b = await phone([1280, 800]); pages = [a, b]; const open = p => p.goto(`${BASE}?${Q}`), photo = p => p.evaluate(async () => (await import('/src/ui/photo.js')).myPhoto()), sync = p => p.evaluate(async () => (await import('/src/profile.js')).refresh());
    await open(a); await T(a, 'name').fill('舊名字'); await T(a, 'name').blur(); await tap(a, 'account'); await tap(a, 'ac-tab-new'); await T(a, 'ac-user').fill('sync_01'); await T(a, 'ac-pw').fill(pw); await tap(a, 'ac-go'); await until(() => T(a, 'ac-done').isVisible(), '註冊'); await tap(a, 'ac-close');
    await open(b); await tap(b, 'account'); await T(b, 'ac-user').fill('sync_01'); await T(b, 'ac-pw').fill(pw); await tap(b, 'ac-go'); await until(() => T(b, 'ac-done').isVisible(), '登入'); await tap(b, 'ac-close'); assert.equal(await T(b, 'name').inputValue(), '舊名字');
    await T(a, 'name').fill('新名字'); await T(a, 'name').blur(); await until(() => Object.values(db().players).some(p => p.name === '新名字'), '改名存到雲端', 15000);
    await T(b, 'name').focus(); await sync(b); await until(async () => await T(b, 'name').inputValue() === '新名字', '另一台的名字跟著換'); await b.reload(); await sleep(1800); assert.equal(await T(b, 'name').inputValue(), '新名字'); assert.equal((await me(a)).name, '新名字');
    const file = Buffer.from(await a.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 400; const g = c.getContext('2d'); g.fillStyle = '#2a7fa8'; g.fillRect(0, 0, 400, 400); g.fillStyle = '#ffd34d'; g.beginPath(); g.arc(200, 200, 120, 0, 7); g.fill(); return c.toDataURL('image/png').split(',')[1]; }), 'base64');
    await tap(a, 'my-card'); await tap(a, 'tab-look'); await T(a, 'photo-pick-file').setInputFiles({ name: 'x.png', mimeType: 'image/png', buffer: file }); await until(() => see(a, 'photo-save'), '裁切'); await tap(a, 'photo-save');
    await until(async () => /已經存到你的帳號/.test(await T(a, 'photo-note').innerText()), '照片存到雲端', 20000); await sleep(400); await shot(a, 'sync-a'); const pic = await photo(a); assert.ok(pic);
    await sync(b); await until(async () => await photo(b) === pic, '另一台拿到照片'); await tap(b, 'my-card'); await until(() => b.locator('.pf').isVisible(), '名片'); await sleep(900); await shot(b, 'sync-b'); await b.reload(); await sleep(1800); assert.equal(await photo(b), pic);
    await tap(a, 'photo-remove'); await until(() => !Object.values(db().players).find(p => p.u === 'sync_01').pic, '雲端也移除', 20000); await sync(b); await until(async () => await photo(b) === null, '另一台跟著移除');
    await a.evaluate(async x => (await import('/src/ui/photo.js')).wearPhoto(x), pic); await until(() => see(a, 'photo-cloud'), '舊照片要按了才上傳'); await sleep(9000); assert.ok(!Object.values(db().players).find(p => p.u === 'sync_01').pic, '沒按不上傳'); await shot(a, 'sync-old'); await tap(a, 'photo-cloud'); await until(() => Object.values(db().players).find(p => p.u === 'sync_01').pic, '按了才存');
  });
  await step('拖曳圖片換頭像：放對、不是圖片、沒放準、網址、別人的名片、傾斜照舊', async () => {
    const c = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 }); open.push(c); const p = await phone([1280, 800], c); pages = [p]; await p.goto(`${BASE}?${Q}`); await T(p, 'my-card').click(); await sleep(500);
    const photo = () => p.evaluate(async () => (await import('/src/ui/photo.js')).myPhoto()), text = id => T(p, id).innerText();
    // 送出拖曳事件；回傳最後一個事件有沒有被攔下（沒攔瀏覽器就會跳頁）
    const drag = (sel, types, what = 'image') => p.evaluate(async ([sel, types, what]) => {
      const c = document.createElement('canvas'); c.width = c.height = 300; const g = c.getContext('2d'); g.fillStyle = '#2a7fa8'; g.fillRect(0, 0, 300, 300); const d = new DataTransfer(), png = await new Promise(r => c.toBlob(r));
      if (what === 'url') d.setData('text/uri-list', 'https://example.com/a.png'); else { d.items.add(new File(['hi'], 'a.txt', { type: 'text/plain' })); if (what === 'image') d.items.add(new File([png], 'a.png', { type: 'image/png' })); }
      let e; for (const t of types) { e = new DragEvent(t, { bubbles: true, cancelable: true, composed: true, dataTransfer: d }); document.querySelector(sel).dispatchEvent(e); } return e.defaultPrevented;
    }, [sel, types, what]);
    const IN = ['dragenter', 'dragover'], ALL = [...IN, 'drop'], CARD = '[data-testid="profile-card"] .c3-in', ROW = '.ph-row p', hot = () => p.locator('.ph-drop').count();
    assert.match(await text('photo-hint'), /拖到這裡/); assert.ok(await drag(CARD, IN)); assert.equal(await p.locator('.pf-stage.ph-drop').count(), 1); assert.equal(await p.locator('.ph-drop').getAttribute('data-drop'), '放開就換成這張'); await sleep(300); await shot(p, 'drag-over');
    await drag(ROW, IN); assert.equal(await p.locator('.ph-row.ph-drop').count(), 1); assert.equal(await hot(), 1); await drag(ROW, ['dragleave']); assert.equal(await hot(), 0, '離開視窗就收掉');
    assert.ok(await drag('.pf-bar', ALL), '沒放準也不跳頁'); assert.equal(await T(p, 'photo-save').count(), 0);
    assert.ok(await drag(ROW, ALL, 'text')); await until(async () => /這不是照片/.test(await p.locator('.ph-row .ph-err').innerText()), '不是圖片'); await drag(ROW, ALL, 'url'); await until(async () => /先存到電腦/.test(await p.locator('.ph-row .ph-err').innerText()), '網址');
    await drag(CARD, ALL); await until(() => see(p, 'photo-save'), '名片上放開：裁切'); await drag(CARD, IN); assert.equal(await hot(), 0, '裁切時不收'); await T(p, 'photo-save').click(); await until(photo, '換好了');
    await p.evaluate(async () => (await import('/src/ui/photo.js')).setPhoto(null)); await drag(ROW, ALL); await until(() => see(p, 'photo-save'), '那一排放開：裁切'); await T(p, 'photo-save').click(); await until(photo, '換好了');
    const b = await T(p, 'profile-card').boundingBox(); await p.mouse.move(b.x + 20, b.y + 20); await p.mouse.move(b.x + 40, b.y + 40); await until(() => p.locator('[data-testid="profile-card"].live').count(), '名片照樣會傾斜');
    await p.keyboard.press('Escape'); await sleep(100); assert.equal(await drag('body', IN), false, '關掉就不監聽');
    await T(p, 'practice').click(); await T(p, 'practice-start').click(); await until(async () => await p.locator('[data-testid="hand-card"]').count() > 0, '開始', 20000);
    await p.evaluate(async () => { const { openSeat } = await import('/src/career.js'); openSeat(1); }); await until(() => T(p, 'face-card').isVisible(), '自己的頭像視窗'); await drag('.ph-face', IN); assert.equal(await hot(), 1); await drag('.ph-face', ALL); await until(() => see(p, 'photo-save'), '頭像視窗放開：裁切'); await p.getByText('取消', { exact: true }).click(); /* 發牌時 Esc 會先用來跳過動畫 */ const mine = await photo();
    await p.evaluate(async () => { const { openSeat } = await import('/src/career.js'); openSeat(2); }); await until(() => p.locator('.pf').isVisible(), '別人的名片'); assert.ok(await drag(CARD, IN)); assert.equal(await hot(), 0); assert.ok(await drag(CARD, ALL)); await sleep(400); assert.equal(await T(p, 'photo-save').isVisible(), false); assert.equal(await photo(), mine);
  });
  await step('首頁：名片、按鈕與版面', async () => {
    for (const [k, size] of [['390', [390, 844]], ['360', [360, 640]], ['1280', [1280, 800]]]) {
      const p = await phone(size); await p.goto(`${BASE}?${Q}`); await until(() => T(p, 'my-card').isVisible(), '名片'); await sleep(900); await shot(p, `home-${k}`); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '沒有水平捲動');
      const r = await T(p, 'create-room').boundingBox(); assert.ok(r.y + r.height <= size[1], `開房按鈕在第一屏（${Math.round(r.y + r.height)}）`);
    }
  });
} catch (e) { failures.push(e.message); console.log(e); } finally { await browser?.close(); procs.forEach(p => p.kill()); rmSync(DB, { recursive: true, force: true }); }
if (errors.length) console.log('主控台錯誤', [...new Set(errors)].slice(0, 6));
console.log(failures.length ? `失敗 ${failures.length}：${failures.join('；')}` : '全部通過'); process.exit(failures.length || errors.length ? 1 : 0);
