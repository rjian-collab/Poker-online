// 多裝置端對端測試。執行：NODE_PATH=/opt/npm-tools/node_modules node test/e2e.mjs [vote|game|last|quit|ai|photo|life|relay|taunt]
// 需要 playwright；會自行啟動 PeerServer、MQTT broker 與 vite（埠號見 PORT），結束時關閉。
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { startBroker } from './broker.mjs';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');
const SHOTS = process.env.SHOTS || '/home/claude/shots5', ONLY = process.argv[2], PORT = Number(process.env.PORT) || 5301;
mkdirSync(SHOTS, { recursive: true });
const BASE = `http://127.0.0.1:${PORT}/`, PEER = PORT + 1, MQ = PORT + 2, DIRECT = `peerhost=127.0.0.1&peerport=${PEER}`, RELAY = `relay=ws://127.0.0.1:${MQ}&forcerelay=1`;
const procs = [['peerjs', '--port', PEER, '--host', '127.0.0.1'], ['vite', '--port', PORT, '--strictPort', '--host', '127.0.0.1']]
  .map(([bin, ...a]) => spawn(`node_modules/.bin/${bin}`, a.map(String), { stdio: 'ignore' }));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [], failures = [], open = [];
const T = (p, id) => p.locator(`[data-testid="${id}"]`).first();
const see = async (p, id) => await T(p, id).isVisible().catch(() => false) && await T(p, id).isEnabled().catch(() => false);
const hand = (p) => p.locator('[data-testid="hand-card"]').evaluateAll((e) => e.map((x) => x.dataset.card));
const tap = (p, id) => T(p, id).tap({ timeout: 4000 });
async function until(fn, what, ms = 15000) {
  const end = Date.now() + ms; let last;
  while (Date.now() < end) { try { last = await fn(); if (last) return last; } catch (e) { last = e.message; } await sleep(60); }
  throw new Error(`逾時：${what}（${last}）`);
}
let browser, pages = [];
async function shot(name) {
  for (const [i, p] of pages.entries()) {
    await p.screenshot({ path: `${SHOTS}/${name}-${i}.png` });
    const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (over > 0) failures.push(`${name} 玩家${i} 水平捲動 ${over}px`);
  }
}
async function step(kind, name, fn) {
  if (ONLY && ONLY !== kind) return;
  const t = Date.now(), n = errors.length;
  try { await fn(); console.log(`PASS ${name} ${Date.now() - t}ms${errors.length > n ? `（主控台錯誤 ${errors.length - n}）` : ''}`); }
  catch (e) { failures.push(`${name}: ${e.message.split('\n')[0]}`); console.log(`FAIL ${name}: ${e.message.slice(0, 900)} ${e.stack.match(/e2e\.mjs:\d+/g)?.slice(0, 3)}`); await shot('fail-' + name).catch(() => {}); }
  for (const c of open.splice(0)) await c.close(); pages = [];
}
async function phone(vp = [390, 844], mute) {
  const c = await browser.newContext({ viewport: { width: vp[0], height: vp[1] }, hasTouch: true, isMobile: vp[0] < 700 }); open.push(c);
  return watch(await c.newPage(), mute);
}
function watch(p, mute) {
  p.on('console', (m) => m.type() === 'error' && !(mute && /ERR_CONNECTION_REFUSED/.test(m.text() + m.location().url)) && errors.push(m.text()));
  p.on('pageerror', (e) => errors.push(e.stack)); return p;
}
async function enter(p, name, code, q = DIRECT) {
  if (code) { await p.goto(`${BASE}?room=${code}&${q}`); await T(p, 'name').fill(name); await tap(p, 'join-room'); return p; }
  await p.goto(`${BASE}?${q}`); await T(p, 'name').fill(name); await tap(p, 'create-room');
  return until(() => new URL(p.url()).searchParams.get('room'), '網址出現房號');
}
const names = ['阿明', '小美', '大華', '志豪', '雅婷'];
const inRoom = (p, name) => until(async () => (await p.locator('.seat').allInnerTexts()).some((t) => t.includes(name)), `看到${name}入座`, 25000);
async function table(n, q = DIRECT, sizes = []) {
  pages = []; let code;
  for (let i = 0; i < n; i++) { const p = await phone(sizes[i]); pages.push(p); const r = await enter(p, names[i], code, q); if (!i) code = r; else await inRoom(p, names[0]); }
  for (const p of pages) for (const x of names.slice(0, n)) await inRoom(p, x);
  pages.code = code; return pages;
}
const cards = (p) => p.locator('[data-testid^="vote-card-"]');
const votes = async (p, id) => Number((await T(p, `vote-card-${id}`).getAttribute('aria-label')).match(/(\d+) 票/)[1]);
const tallied = (id, n) => until(async () => { const r = await Promise.all(pages.map((p) => votes(p, id))); return r.every((x) => x === n) || Promise.reject(new Error(r.join())); }, `${id} 有 ${n} 票`, 4000);
const round = (id) => until(async () => (await Promise.all(pages.map((p) => T(p, `vote-card-${id}`).isVisible()))).every(Boolean), `出現 ${id}`, 9000);
// 手動觸控：按下、停一下、放開；mid 是按住途中做的事
async function press(p, id, ms, mid) {
  const c = await p.context().newCDPSession(p), r = await T(p, id).boundingBox(), x = r.x + r.width / 2, y = r.y + r.height / 2;
  await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await mid?.(); await sleep(ms); await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
// Page.setWebLifecycleState 在無頭模式不會真的凍結，所以用除錯器卡住主執行緒
async function freeze(p, ms) { const c = await p.context().newCDPSession(p); await c.send('Debugger.enable'); await c.send('Debugger.pause'); p.evaluate(() => 0).catch(() => {}); await sleep(ms); await c.send('Debugger.resume'); await c.detach(); }
// 大老二的補牌要本人按「領牌」
const claimAll = () => until(async () => { for (const p of pages) if (await see(p, 'take')) await tap(p, 'take').catch(() => {}); return !(await Promise.all(pages.map((p) => T(p, 'refill').count()))).some(Boolean); }, '領完補牌', 25000);
async function startGame(game, mode, name, finish = 'first', claim = true) {
  await until(() => see(pages[0], name ? 'revote' : 'start-game'), '房主可以開始'); await tap(pages[0], name ? 'revote' : 'start-game');
  if (game) { await round(game); await Promise.all(pages.map((p) => tap(p, `vote-card-${game}`))); }
  await round(mode); await Promise.all(pages.map((p) => tap(p, `vote-card-${mode}`)));
  if (pages.length > 2 || await T(pages[0], 'bot').count()) { await round(finish); await Promise.all(pages.map((p) => tap(p, `vote-card-${finish}`))); }
  await until(async () => (await Promise.all(pages.map(hand))).every((h) => h.length), '所有人拿到手牌');
  await Promise.all(pages.map(async (p) => { await T(p, 'intro').waitFor({ timeout: 1500 }).catch(() => {}); if (await see(p, 'intro')) await tap(p, 'intro').catch(() => {}); })); // 跳過登場
  if (claim) await claimAll();
}
async function finish(list, max = 600) {
  for (let n = 0; n < max && !await see(list[0], 'rematch'); n++) {
    for (const p of list) if (await see(p, 'take')) await tap(p, 'take').catch(() => {});
    for (const p of list) if (await see(p, 'hint')) {
      await tap(p, 'hint').catch(() => {}); await sleep(30);
      if (await see(p, 'play')) await tap(p, 'play').catch(() => {}); else await tap(p, 'pass').catch(() => {});
    }
    await sleep(30);
  }
  await until(() => see(list[0], 'rematch'), '結算', 8000);
}
// 手牌是扇形：最邊邊斜著的那張，左上角那一點可能落在隔壁牌上，點不到就往右挪
const select = async (p, card) => { const c = p.locator(`[data-testid="hand-card"][data-card="${card}"]`); try { await c.tap({ position: { x: 8, y: 30 }, timeout: 4000 }); } catch { await c.tap({ position: { x: 22, y: 30 }, timeout: 4000 }); } };

const exe = ['/opt/pw-browsers/chromium', '/usr/bin/google-chrome'].find(existsSync);
let mq;
try {
  await until(async () => (await fetch(BASE)).ok && (await fetch(`http://127.0.0.1:${PEER}/`)).ok, '本機伺服器', 60000);
  mq = await startBroker(MQ);
  browser = await chromium.launch({ executablePath: exe, args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] });

  for (const [line, q] of [['直連', DIRECT], ['備援', RELAY]]) {
    await step('vote', `${line}：交錯投票、改票，三台票數一致`, async () => {
      const [a, b, c] = await table(3, q); await shot(`lobby-${line}`); await tap(a, 'start-game'); await round('bluff');
      await tap(b, 'vote-card-bluff'); await tallied('bluff', 1); await tap(a, 'vote-card-bluff'); await tap(b, 'vote-card-bigtwo'); await tallied('bigtwo', 1); await tallied('bluff', 1);
      await tap(c, 'vote-card-bigtwo'); await round('twopair'); assert.equal(await cards(a).count(), 6);
      await Promise.all([a, b, c].map((p) => tap(p, 'vote-card-twopair'))); await tallied('twopair', 3);
      await round('last'); assert.equal(await cards(a).count(), 2); assert.match(await a.locator('.vt h1').innerText(), /有人出完後呢/); await Promise.all([a, b, c].map((p) => tap(p, 'vote-card-last')));
      await until(async () => (await Promise.all(pages.map(hand))).every((h) => h.length), '自動發牌'); await claimAll();
      await until(async () => (await Promise.all(pages.map(hand))).flat().length === 52, '領完補牌，共 52 張');
    });
    await step('vote', `${line}：按住 250ms，途中別人投票，點擊不遺失`, async () => {
      const [a, b] = await table(2, q); await tap(a, 'start-game'); await round('bluff');
      await press(b, 'vote-card-bluff', 150, () => tap(a, 'vote-card-bigtwo')); await tallied('bluff', 1); await tallied('bigtwo', 1);
    });
  }
  await step('vote', '平手隨機：兩台結果相同', async () => {
    const [a, b] = await table(2); await tap(a, 'start-game'); await round('bluff'); await tap(a, 'vote-card-bigtwo'); await tap(b, 'vote-card-bluff');
    const win = (p) => until(async () => (await p.locator('.vt-card.win').getAttribute('data-testid', { timeout: 300 })), '揭曉', 7000);
    const [x, y] = await Promise.all([win(a), win(b)]); assert.equal(x, y); await until(async () => /抽到/.test(await b.locator('.vt-say').innerText()), '說明是抽的', 2500);
  });
  await step('vote', '沒投算廢票，座位上看得到', async () => {
    const [a, b] = await table(2); await tap(a, 'start-game'); await round('bluff'); await tap(b, 'vote-card-bluff');
    await until(async () => /廢票/.test(await b.locator('.seat', { hasText: '阿明' }).innerText()), '房主座位標廢票', 13000); await round('sequence');
    assert.equal(await b.locator('.seat', { hasText: '廢票' }).count(), 0);
  });
  await step('vote', '訪客投票中重新整理，回來還能投', async () => {
    const [a, b] = await table(2, RELAY); await tap(a, 'start-game'); await round('bluff'); await b.reload(); await until(() => T(b, 'vote-card-bluff').isVisible(), '回到投票', 12000);
    const id = 'bluff'; await tap(b, `vote-card-${id}`); await tallied(id, 1);
  });
  await step('vote', '房主投票中重新整理，票與倒數接續', async () => {
    const [a, b] = await table(2, RELAY); await tap(a, 'start-game'); await round('bluff'); await tap(a, 'vote-card-bluff'); await tallied('bluff', 1); await a.reload();
    await until(() => T(a, 'vote-card-bluff').isVisible(), '房主回到投票', 12000); await tap(b, 'vote-card-bluff'); await until(async () => await votes(a, 'bluff') === 2, '兩票都在', 20000); await round('sequence');
  });
  await step('vote', '房主畫面凍結 7 秒，期間訪客的票不會作廢', async () => {
    const [a, b] = await table(2); await tap(a, 'start-game'); await round('bluff'); const f = freeze(a, 7000); f.catch(() => {}); await sleep(400); await tap(b, 'vote-card-bluff');
    await until(async () => await votes(b, 'bluff') === 1, '訪客立刻看到自己的票', 1000); await f; await until(async () => await votes(a, 'bluff') === 1, '房主收到', 4000);
  });
  await step('vote', '訪客凍結 20 秒斷線，重連後能投', async () => {
    const [a, b] = await table(2); await freeze(b, 20000); await until(async () => !await b.locator('.status').count() && !await a.locator('.seat.off').count(), '接回', 30000);
    await tap(a, 'start-game'); await round('bluff'); await tap(b, 'vote-card-bluff'); await tallied('bluff', 1);
  });
  await step('vote', '複製分頁：變成另一位玩家，兩邊都能投；複製房主分頁也一樣', async () => {
    const [a, b] = await table(2);
    for (const [i, src] of [b, a].entries()) {
      const [d] = await Promise.all([src.context().waitForEvent('page'), src.evaluate(() => { window.open(location.href); })]); watch(d);
      await until(() => T(d, 'join-room').isVisible(), '複製的分頁回到進房畫面'); await T(d, 'name').fill(names[2 + i]); await tap(d, 'join-room'); await inRoom(d, names[0]); pages.push(d);
    }
    for (const p of pages) await inRoom(p, names[3]);
    for (const p of pages) assert.equal(await p.locator('.status').count(), 0);
    await tap(a, 'start-game'); await round('bluff'); for (const p of pages) { await p.bringToFront(); await tap(p, 'vote-card-bluff'); } await round('sequence');
  });
  await step('vote', '沒入座的連線送任何訊息，房主都會請它重新進房', async () => {
    const [a] = await table(1); const p = await phone(); await p.goto(`${BASE}?${DIRECT}`);
    const got = await p.evaluate(async ([code, port]) => {
      const { Peer } = await import('/@id/peerjs'); const me = new Peer({ host: '127.0.0.1', port, path: '/', secure: false }); await new Promise((r) => me.on('open', r));
      const c = me.connect('rjpoker-v1-' + code, { reliable: true }); await new Promise((r) => c.on('open', r));
      const next = () => new Promise((r) => c.once('data', (x) => r(JSON.parse(x).t))); const out = [];
      for (const m of [{ t: 'vote', value: 'bluff', n: 1 }, { t: 'act' }]) { const w = next(); c.send(JSON.stringify(m)); out.push(await w); } me.destroy(); return out;
    }, [pages.code, PEER]);
    assert.deepEqual(got, ['rejoin', 'rejoin']); assert.ok(await a.isVisible('body'));
  });
  for (const [name, size] of [['390x844', [390, 844]], ['360x640', [360, 640]], ['1280x800', [1280, 800]]]) await step('vote', `投票畫面不用捲動 ${name}`, async () => {
    const ps = await table(4, DIRECT, [size, size, [390, 844], [390, 844]]); const pic = (n) => ps[1].screenshot({ path: `${SHOTS}/vote-${name}-${n}.png` });
    const fits = async () => { // 每張卡都在畫面內，而且不被別的東西蓋住
      const bad = await ps[1].evaluate(() => [...document.querySelectorAll('.vt-card')].filter((e) => { const r = e.getBoundingClientRect(); if (r.top < 0 || r.left < 0 || r.right > innerWidth || r.bottom > innerHeight || r.height < 60) return true;
        return [[.5, .12], [.5, .9], [.08, .5], [.92, .5]].some(([x, y]) => !e.contains(document.elementFromPoint(r.left + r.width * x, r.top + r.height * y))); }).map((e) => e.dataset.testid)); assert.deepEqual(bad, []);
    };
    await pic('0-lobby'); await tap(ps[0], 'start-game'); await round('bigtwo'); await sleep(900); await pic('1-game'); await fits();
    for (const p of ps) await tap(p, 'vote-card-bigtwo'); await round('mini'); await sleep(700);
    await Promise.all([tap(ps[1], 'vote-card-mini'), tap(ps[2], 'vote-card-mini'), tap(ps[3], 'vote-card-joker')]); await sleep(550); await pic('2-mode'); await fits();
    await tap(ps[0], 'vote-card-joker'); await sleep(1650); await pic('3-draw'); await sleep(1000); await pic('4-win');
    await round('last'); await sleep(1900); await pic('5-finish'); await fits(); for (const p of ps) await tap(p, 'vote-card-last'); await until(async () => (await hand(ps[1])).length > 0, '發牌'); await sleep(700); await pic('6-deal');
  });

  await step('vote', '6 人只能玩吹牛：跳過選遊戲並說明，小手機與減少動態也放得下', async () => {
    names.push('家豪'); const ps = await table(6, DIRECT, [[360, 640]]); await ps[0].emulateMedia({ reducedMotion: 'reduce' }); await shot('six-lobby'); await tap(ps[0], 'start-game'); await round('sequence');
    assert.equal(await cards(ps[0]).count(), 3); assert.match(await ps[0].locator('.vt-say').innerText(), /現在 6 人，只能玩吹牛/); await tap(ps[0], 'vote-card-joker'); await shot('six-vote');
    const low = await cards(ps[0]).evaluateAll((e) => Math.max(...e.map((x) => x.getBoundingClientRect().bottom))); assert.ok(low <= 640); await until(async () => /joker/.test(await ps[0].locator('.win').getAttribute('data-testid', { timeout: 300 })), '直接揭曉', 14000);
  });

  await step('game', '大老二完整一局；中途進房的人重新投票就能投', async () => {
    const [h, a, b] = await table(3); await startGame('bigtwo', 'fancy'); await sleep(4500); await shot('bigtwo');
    const hs = await Promise.all(pages.map(hand)); assert.equal(new Set(hs.flat()).size, 52); assert.deepEqual(hs.map((x) => x.length).sort(), [17, 17, 18]);
    const late = await phone(); await enter(late, names[3], pages.code); await until(async () => /打完就換你/.test(await late.innerText('body')), '晚到的人看到說明');
    await finish([h, a, b]); await sleep(2500); await shot('result'); await until(async () => /這局打完了/.test(await late.innerText('body')), '結算時的說明');
    pages.push(late); await startGame('bigtwo', 'classic', 'revote'); assert.deepEqual((await Promise.all(pages.map(hand))).map((x) => x.length), [13, 13, 13, 13]);
  });
  await step('game', '結束後回等候室邀人，新朋友加入再開局；玩家可回首頁', async () => {
    const [h, a, b] = await table(3); await startGame('bigtwo', 'classic'); await finish([h, a, b]); await sleep(2500); await shot('result3');
    assert.ok(await see(a, 'invite') && await see(a, 'go-home') && !await see(a, 'to-lobby'));
    await tap(b, 'go-home'); await tap(b, 'leave-yes'); await until(() => see(b, 'create-room'), '玩家回到首頁');
    await tap(h, 'to-lobby'); await until(async () => await see(h, 'start-game') && await see(a, 'members'), '兩台都回到等候室'); await shot('back-lobby');
    const late = await phone(); await enter(late, names[4], pages.code); await until(async () => /3 人/.test(await h.innerText('[data-testid=members]')), '新朋友進房');
    pages.splice(0, pages.length, h, a, late); await startGame('bigtwo', 'classic'); assert.equal((await Promise.all(pages.map(hand))).flat().length, 52);
  });
  // 吹牛：有真牌就照實出最多張的那一點，沒有就硬喊（吹牛不能跳過）
  const bluffOnce = async (list) => {
    for (const p of list) if (await see(p, 'trust')) await tap(p, 'trust').catch(() => {});
    for (const p of list) if (await p.locator('[data-testid^="claim-"]').count()) {
      const claims = await p.locator('[data-testid^="claim-"]').evaluateAll((e) => e.map((x) => x.dataset.testid.slice(6))), had = await hand(p), best = claims.map((r) => [r, had.filter((c) => c[0] === r)]).sort((x, y) => y[1].length - x[1].length)[0];
      if (!best) continue; if (await p.locator('[data-testid=pass]').count()) throw new Error('吹牛不該有跳過按鈕');
      for (const c of best[1].length ? best[1].slice(0, 4) : had.slice(0, 1)) await select(p, c).catch(() => {});
      await tap(p, `claim-${best[0]}`).catch(() => {}); if (await see(p, 'play')) await tap(p, 'play').catch(() => {});
    }
  };
  const over = async (list, once, max = 700) => { for (let n = 0; n < max && !await see(list[0], 'rematch'); n++) { await once(list); await sleep(30); } await until(() => see(list[0], 'rematch'), '結算', 10000); };
  const two = async (list) => { for (const p of list) if (await see(p, 'take')) await tap(p, 'take').catch(() => {}); for (const p of list) if (await see(p, 'hint')) { await tap(p, 'hint').catch(() => {}); await sleep(30); if (await see(p, 'play')) await tap(p, 'play').catch(() => {}); else await tap(p, 'pass').catch(() => {}); await sleep(120); if (!(await hand(p)).length) return; } };
  for (const [game, name, once] of [['bigtwo', '大老二', two], ['bluff', '吹牛', bluffOnce]]) await step('last', `${name}打到剩一人：名次、出完的人旁觀、依名次結算`, async () => {
    await table(3); await startGame(game, 'classic', '', 'last'); let medal = 0, self = 0;
    const count = async () => (await Promise.all(pages.map((p) => T(p, 'watching').count()))).filter(Boolean).length;
    await over(pages, async (l) => {
      await once(l);
      // 有人剛出完就停手等畫面跟上，免得字幕被下一手蓋掉
      if (game === 'bigtwo' && !self && (await Promise.all(l.map(hand))).some((h) => !h.length)) await until(count, '出完的人旁觀', 5000);
      if (!self && await count()) { self = 1; await until(async () => (await Promise.all(l.map((p) => T(p, 'medal').innerText({ timeout: 200 })))).every((t) => /第 1 名！/.test(t)), '第 1 名字幕', 5000); medal++; await sleep(150); await Promise.all(l.map((x, i) => x.screenshot({ path: `${SHOTS}/${game}-first-${i}.png` }))); await sleep(2200); for (const p of l) if (await T(p, 'watching').count()) { assert.match(await T(p, 'watching').innerText(), /你是第 1 名，看他們打完/); assert.equal((await hand(p)).length, 0); assert.ok(!await see(p, 'play') && !await see(p, 'challenge')); } assert.ok(await pages[0].locator('.seat [data-testid=rank]').count()); await shot(`${game}-out`); }
    });
    assert.ok(medal && self); await sleep(2500); await shot(`${game}-rank`); const cells = (p) => p.locator('.over tbody tr').evaluateAll((e) => e.map((x) => [...x.children].map((y) => y.innerText).join('|')));
    const rows = await until(async () => { const r = await cells(pages[0]); return r.length === 3 && r; }, '結算表'); assert.deepEqual(rows.map((x) => [x.split('|')[0], x.split('|')[2]]), [['1', '+2'], ['2', '0'], ['3', '-2']]);
    await tap(pages[0], 'rematch'); await until(async () => (await Promise.all(pages.map(hand))).every((h) => h.length > 1), '再來一局'); await tap(pages[1], 'rules'); assert.match(await T(pages[1], 'rule-finish').innerText(), /打到剩一人，依名次計分/);
  });
  await step('last', '吹牛湊齊四張：收牌後丟掉、公開顯示、不能再喊', async () => {
    const [h] = await table(3); await startGame('bluff', 'classic'); await sleep(3500);
    // 改房主存檔做出指定牌面，再重新載入
    await h.evaluate((code) => {
      const k = `rj-room-${code}`, d = JSON.parse(localStorage.getItem(k)), s = d.state, t = s.turn, o = (t + 1) % 3, all = [...s.hands.flat(), ...s.discard].filter((c) => c[0] !== '7'), size = all.length; s.discard = []; s.gone = {}; s.notices = [];
      s.hands = [[], [], []]; const kinds = 'A23456789TJQK'; all.sort((x, y) => kinds.indexOf(x[0]) - kinds.indexOf(y[0])); for (let i = 0; i < size; i++) s.hands[i % 3].push(all[i]); s.hands[t].push('7S'); s.hands[o].push('7C', '7D', '7H'); localStorage.setItem(k, JSON.stringify(d)); location.reload();
    }, pages.code);
    const p = await until(async () => { for (const x of pages) if ((await hand(x)).includes('7S') && await T(x, 'claim-7').count() && !await x.locator('.status').count()) return x; }, '輪到有 7S 的人', 45000), o = await until(async () => { for (const x of pages) { const c = await hand(x); if (c.length === 19 && c.filter((k) => k[0] === '7').length === 3) return x; } }, '三張 7'); // 16＋3 張：等到換好的牌真的送到，不能讀到舊手牌
    const n = (await hand(o)).length; await select(p, '7S'); await tap(p, 'claim-7'); await tap(p, 'play'); await until(() => see(o, 'challenge'), '質疑窗'); await tap(o, 'challenge');
    await until(async () => (await p.locator('[data-testid=callout]').allInnerTexts()).some((t) => /湊齊四張.*7，丟掉！/.test(t)), '丟牌字幕', 6000); await sleep(260); await shot('quad');
    assert.equal((await hand(o)).length, n - 3); for (const x of pages) assert.match(await T(x, 'gone').innerText(), /已丟掉：7/); await until(async () => await p.locator('[data-testid^="claim-"]').count() === 12, '可以喊的少一種'); assert.equal(await T(p, 'claim-7').count(), 0);
  });
  await step('quit', '退出這局不退房：代打到完、下一局自動入座；退出後可回來', async () => {
    const [h, a, b] = await table(3); await startGame('bigtwo', 'classic'); await sleep(4500); const leave = (p) => p.locator('.bar button', { hasText: '離開' }).tap();
    await leave(a); assert.ok(!await see(a, 'end-game')); await shot('quit-dialog'); await tap(a, 'quit-game'); await until(() => see(a, 'resume-game'), '旁觀畫面'); await sleep(400); assert.equal((await hand(a)).length, 0); assert.ok(!await see(a, 'play')); await until(() => T(h, 'proxy').isVisible(), '座位顯示代打'); await shot('quit-watch');
    await a.reload(); await until(() => see(a, 'resume-game'), '重新整理後仍是旁觀', 30000); await tap(a, 'resume-game'); await until(async () => (await hand(a)).length > 0 && await see(a, 'sort'), '拿回手牌'); await until(async () => !await T(h, 'proxy').count(), '代打牌子消失');
    await leave(a); await tap(a, 'quit-game'); await until(() => see(a, 'resume-game'), '再退出一次'); await over([h, b], two); await sleep(2000); assert.ok(await T(a, 'result').isVisible()); await tap(h, 'rematch'); await until(async () => (await hand(a)).length === 17 || (await hand(a)).length === 18, '下一局自動入座');
  });
  await step('quit', '房主結束這局回等候室邀人再開；全員退出就作廢；投票中取消', async () => {
    const [h, a] = await table(2); await startGame('bluff', 'classic'); const leave = (p) => p.locator('.bar button', { hasText: '離開' }).tap();
    await leave(h); await shot('host-dialog'); await tap(h, 'end-game'); await until(async () => /房主結束了這局/.test(await a.innerText('.lb-hint')) && await see(h, 'start-game'), '回等候室');
    const late = await phone(); await enter(late, names[4], pages.code); await inRoom(h, names[4]); pages.push(late); await startGame('bluff', 'classic'); await sleep(500);
    for (const p of pages) { await leave(p); await tap(p, 'quit-game'); } await until(async () => /作廢/.test(await late.innerText('.lb-hint')), '全員退出回等候室'); await tap(h, 'start-game'); await round('bluff'); await leave(h); await tap(h, 'cancel-vote'); await until(async () => /取消了投票/.test(await a.innerText('.lb-hint')), '取消投票');
  });
  const FAST = `${DIRECT}&botpace=0.05`, tags = (p) => p.locator('[data-testid=bot]').count(), quick = (p) => p.emulateMedia({ reducedMotion: 'reduce' });
  await step('ai', '單人練習：不連網，大老二與吹牛各打完一局；重新整理接回、換玩法', async () => {
    const p = await phone(); pages = [p]; const out = []; p.on('request', (r) => { const u = r.url(); if (!u.startsWith(BASE) && !/^(data|blob):/.test(u)) out.push(u); }); p.on('websocket', (w) => { if (!w.url().includes(`:${PORT}`)) out.push(w.url()); });
    await p.goto(`${BASE}?botpace=0.05`); await T(p, 'name').fill(names[0]); await tap(p, 'practice'); await tap(p, 'pr-bots-3'); await shot('practice'); await tap(p, 'practice-start'); await until(async () => (await hand(p)).length === 13, '發 13 張'); assert.equal(await tags(p), 3); await sleep(2600); await shot('practice-table'); await quick(p);
    const before = await hand(p); await p.reload(); await until(async () => (await hand(p)).length > 0 && (await hand(p)).every((c) => before.includes(c)), '重新整理後接回'); await finish([p]); await until(() => T(p, 'result').isVisible(), '結算'); await shot('practice-over'); assert.ok(!await see(p, 'to-lobby') && !await see(p, 'invite'));
    await tap(p, 'practice-change'); await tap(p, 'pr-game-bluff'); await tap(p, 'pr-level-hard'); await tap(p, 'pr-bots-2'); await tap(p, 'practice-start'); await until(async () => await p.locator('.seat').count() === 3 && (await hand(p)).length > 9, '換成吹牛'); await over([p], bluffOnce); await shot('practice-bluff-over'); await tap(p, 'rematch'); await until(async () => (await hand(p)).length > 9, '再來一局');
    await p.locator('.bar button', { hasText: '離開' }).tap(); await tap(p, 'leave-yes'); await until(() => see(p, 'practice'), '回首頁'); await tap(p, 'practice'); await until(() => see(p, 'practice-resume'), '可以接著打'); assert.deepEqual(out, []);
  });
  await step('ai', '清龍：影片解不開時退回一般字幕，只出現一次，結算照常', async () => {
    const p = await phone([360, 640]), got = []; pages = [p]; await p.route('**/dragon/*.mp4', (r) => { got.push(r.request().url()); return r.fulfill({ contentType: 'video/mp4', body: 'x' }); });
    await p.addInitScript(() => { window.said = []; new MutationObserver((l) => l.forEach((m) => m.addedNodes.forEach((n) => { if (n.matches?.('.call:not(.under):not(.medal)')) window.said.push(n.innerText); }))).observe(document, { childList: true, subtree: true }); });
    await p.goto(BASE); await T(p, 'name').fill(names[0]); await tap(p, 'practice'); await tap(p, 'pr-bots-3'); await tap(p, 'practice-start'); await until(async () => (await hand(p)).length === 13, '發 13 張'); await sleep(400);
    await p.evaluate(() => { // 把自己的牌換成一條龍，輪到自己
      const d = JSON.parse(localStorage.getItem('rj-practice')), s = d.state, me = d.seats.findIndex((x) => !d.members.find((m) => m.pid === x).bot), mine = [...'3456789TJQKA2'].map((r) => `${r}S`), rest = s.hands.flat().filter((c) => !mine.includes(c));
      s.hands = s.hands.map((x, i) => i === me ? mine : rest.splice(0, 13)); Object.assign(s, { turn: me, table: null, mustInclude: null, pending: [], notices: [] }); s.passed = s.passed.map(() => false); localStorage.setItem('rj-practice', JSON.stringify(d)); location.reload();
    });
    await until(async () => (await hand(p)).filter((c) => c[1] === 'S').length === 13, '手上是一條龍'); await until(() => see(p, 'hint'), '輪到自己'); await tap(p, 'hint'); await tap(p, 'play');
    await until(() => see(p, 'result'), '結算', 15000); assert.deepEqual(await p.evaluate(() => window.said.map((x) => x.replace(/\s+/g, ''))), ['你使用了清龍！']); assert.equal(got.length, 1); assert.match(got[0], /mist/); assert.equal(await p.locator('.dragon').count(), 0);
  });
  await step('ai', '2 真人＋2 電腦：加入、調難度、投票不等電腦、打完再來一局', async () => {
    const [h, a] = await table(2, FAST); for (const l of ['normal', 'hard', 'easy']) { await tap(h, 'add-bot'); if (l === 'normal') await shot('ai-pick'); await tap(h, `bot-${l}`); } await until(async () => await tags(a) === 3, '玩家也看得到電腦'); assert.equal(await T(a, 'add-bot').count(), 0); await shot('ai-lobby');
    await tap(h, 'members'); const rows = h.locator('.members li'); await rows.nth(2).locator('.lv').tap(); await until(async () => /困難/.test(await a.locator('.seat [data-testid=bot]').first().innerText()), '難度改了'); const row = rows.nth(4).locator('button').last(); await row.tap(); await row.tap(); await until(async () => await tags(a) === 2, '移除一個'); await shot('ai-members'); await h.locator('#dialog button', { hasText: '關閉' }).tap();
    await startGame('bigtwo', 'classic', '', 'last'); await sleep(3000); await shot('ai-table'); assert.equal(await h.locator('.seat').count(), 4); for (const p of pages) await quick(p); await over([h, a], two); await until(() => T(a, 'result').isVisible(), '玩家也看到結算'); await tap(h, 'rematch'); await until(async () => (await hand(a)).length > 5, '再來一局');
  });
  await step('ai', '真人取代電腦：牌局中進房，下一局坐進電腦的位子', async () => {
    const [h, a] = await table(2, FAST); for (const l of ['easy', 'easy']) { await tap(h, 'add-bot'); await tap(h, `bot-${l}`); } await until(async () => await tags(a) === 2, '兩個電腦'); await startGame('bigtwo', 'classic'); for (const p of pages) await quick(p);
    const late = await phone(); await enter(late, names[4], pages.code, FAST); await until(async () => /打完就換你/.test(await late.innerText('body')), '晚到的人先等'); await finish([h, a]); await tap(h, 'rematch'); await until(async () => (await hand(late)).length === 13, '新朋友入座'); assert.equal(await tags(h), 1); assert.equal(await h.locator('.seat').count(), 4); pages.push(late); await shot('ai-replaced');
  });
  for (const [line, q] of [['直連', DIRECT], ['備援', RELAY]]) await step('photo', `${line}：上傳頭像，另兩台看得到；重新整理後還在；隱藏與移除`, async () => {
    const [h, a, b] = await table(3, q), pid = Number(await a.locator('.seat.me').getAttribute('data-pid')), src = (p, who = pid) => p.locator(`.seat .avatar[data-face="${who}"] .photo`).getAttribute('src', { timeout: 200 }).catch(() => null), pic = (p, n) => p.screenshot({ path: `${SHOTS}/photo-${line}-${n}.png` });
    // 測試圖：左上紅、右上綠、下半藍，中間一張臉；JPEG 前面塞一段假的 EXIF 位置資訊
    const file = async (w, H, tint) => { const s = await a.evaluate(([w, H, tint]) => { const c = document.createElement('canvas'); c.width = w; c.height = H; const g = c.getContext('2d'); g.fillStyle = tint; g.fillRect(0, 0, w, H); g.fillStyle = '#ffe0bd'; g.beginPath(); g.arc(w / 2, H / 2, H * .3, 0, 7); g.fill(); g.fillStyle = '#222'; for (const d of [-1, 1]) { g.beginPath(); g.arc(w / 2 + d * H * .1, H * .45, H * .03, 0, 7); g.fill(); } for (let i = 0; i < 3000; i++) { g.fillStyle = `hsl(${i % 360} 80% 60%)`; g.fillRect((i * 97) % w, (i * 61) % (H * .18), 6, 6); } return c.toDataURL('image/jpeg', .9).split(',')[1]; }, [w, H, tint]); const x = Buffer.from(s, 'base64'), e = Buffer.from('Exif\0\0GPS 24.75N 121.75E'), l = Buffer.alloc(2); l.writeUInt16BE(e.length + 2); return { name: 'me.jpg', mimeType: 'image/jpeg', buffer: Buffer.concat([x.subarray(0, 2), Buffer.from([0xff, 0xe1]), l, e, x.subarray(2)]) }; };
    await a.locator('.seat.me .pose').tap(); await until(() => see(a, 'photo-pick'), '頭像選單'); await T(a, 'photo-pick-file').setInputFiles({ name: 'IMG_1.HEIC', mimeType: 'image/heic', buffer: Buffer.from('not a picture') }); await until(async () => /HEIC/.test(await a.locator('.ph-err').innerText()), 'HEIC 的說明'); await pic(a, 'menu');
    await T(a, 'photo-pick-file').setInputFiles({ name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('broken') }); await until(async () => /打不開/.test(await a.locator('.ph-err').innerText()), '壞檔的說明');
    await T(a, 'photo-pick-file').setInputFiles(await file(1600, 1200, '#2b7de9')); await until(() => see(a, 'photo-save'), '裁切畫面'); const r = await T(a, 'photo-crop').boundingBox(); await a.mouse.move(r.x + 140, r.y + 140); await a.mouse.down(); await a.mouse.move(r.x + 110, r.y + 130, { steps: 4 }); await a.mouse.up(); await T(a, 'photo-zoom').fill('1.4'); await sleep(150); await pic(a, 'crop'); await tap(a, 'photo-save');
    const mine = await until(() => src(a), '自己看到'); assert.match(mine, /^data:image\/(webp|jpeg);base64,/); const bytes = Buffer.from(mine.split(',')[1], 'base64'); assert.ok(bytes.length <= 18432, `${bytes.length} 位元組`); assert.ok(!bytes.includes('Exif') && !bytes.includes('GPS'));
    for (const p of [h, b]) await until(async () => await src(p) === mine, '另外兩台看到同一張'); assert.equal(await h.evaluate(() => [...document.querySelectorAll('.photo')].every((i) => i.complete && i.naturalWidth === 256)), true); await shot(`photo-${line}-lobby`);
    await b.reload(); await until(async () => await src(b) === mine, '看的人重新整理後補得到', 30000); await a.reload(); await until(async () => await src(a) === mine, '自己重新整理後還在', 30000);
    await h.reload(); await until(async () => await src(h) === mine, '房主重新整理後補得到', 45000); await until(async () => !await b.locator('.status').count() && await src(b) === mine, '玩家那邊沒有掉', 30000);
    const late = await phone(); await enter(late, names[3], pages.code, q); await inRoom(late, names[1]); await until(async () => await src(late) === mine, '新進房的人拿得到'); await late.locator('.bar button', { hasText: '離開' }).tap(); await tap(late, 'leave-yes'); await sleep(300);
    // 隱藏只影響自己
    await b.locator(`.seat[data-pid="${pid}"] .pose`).tap(); await until(() => see(b, 'photo-hide'), '隱藏按鈕'); await pic(b, 'other'); await tap(b, 'photo-hide'); await until(async () => await src(b) === null, '改回小人'); assert.equal(await src(h), mine);
    await b.locator(`.seat[data-pid="${pid}"] .pose`).tap(); await tap(b, 'photo-hide'); await until(async () => await src(b) === mine, '再顯示'); await until(async () => await h.locator('.seat').count() === 3, '晚到的人離開', 15000);
    // 投票、牌桌、結算都換成照片
    if (line === '直連') {
      await tap(h, 'start-game'); await round('bluff'); await tap(a, 'vote-card-bigtwo'); await until(() => h.locator('.vt-token .photo').count(), '籌碼上是照片'); await sleep(600); await pic(h, 'vote'); await tap(h, 'vote-card-bigtwo'); await tap(b, 'vote-card-bigtwo'); await round('classic'); for (const p of pages) await tap(p, 'vote-card-classic'); await round('first'); for (const p of pages) await tap(p, 'vote-card-first');
      await until(async () => (await Promise.all(pages.map(hand))).every((x) => x.length), '發牌'); await claimAll(); await sleep(6500); for (let k = 0; k < 40 && !await h.locator('.call .photo').count(); k++) { for (const p of pages) if (await see(p, 'hint')) { await tap(p, 'hint').catch(() => {}); await (await see(p, 'play') ? tap(p, 'play') : tap(p, 'pass')).catch(() => {}); await until(() => h.locator('.call .photo').count(), '字幕', 500).catch(() => {}); if (await h.locator('.call .photo').count()) break; } }
      assert.ok(await h.locator('.call .photo').count(), '字幕上有照片'); await sleep(150); await pic(h, 'callout'); await finish(pages); await sleep(2500); assert.equal(await h.locator('.over tbody .photo').count(), 1); await shot('photo-result');
    }
    // 結算面板蓋著座位：從「換造型」移除
    if (line === '備援') { await a.locator('.seat.me .pose').tap(); await tap(a, 'photo-remove'); } else { await a.evaluate(() => document.querySelector('.seat.me .pose').click()); await tap(a, 'face-card'); await until(() => see(a, 'tab-look'), '名片'); await tap(a, 'tab-look'); const off = a.locator('.ph-row [data-testid=photo-remove]'); await until(() => off.isVisible(), '頭像區'); await sleep(500); await pic(a, 'look'); await off.tap(); await until(async () => !await a.locator('.ph-row .photo').count(), '頭像區變回小人'); }
    for (const p of pages) await until(async () => !await p.locator('.photo').count(), '大家都看到小人'); await a.reload(); await until(async () => await a.locator('.seat').count() === 3, '接回', 30000); assert.equal(await a.locator('.photo').count(), 0);
  });
  await step('game', '補牌：蓋在桌中央，只有持有者能領；重新整理後正確；領到的標「新」', async () => {
    await table(3); await startGame('bigtwo', 'classic', '', 'first', false);
    const i = await until(async () => { const r = (await Promise.all(pages.map((p) => see(p, 'take')))).flatMap((x, k) => x ? [k] : []); return r.length === 1 && { k: r[0] }; }, '只有一人有領牌鈕').then((x) => x.k);
    const me = pages[i], others = pages.filter((p) => p !== me);
    await until(async () => (await Promise.all(pages.map((p) => T(p, 'refill').isVisible()))).every(Boolean), '發牌動畫播完、補牌蓋在桌上', 12000);
    for (const p of pages) { assert.equal((await hand(p)).length, 17); assert.ok(await T(p, 'refill').isVisible()); assert.ok(!await see(p, 'play') && !await see(p, 'hint')); }
    for (const p of others) assert.match(await p.locator('body').innerText(), /等.+領牌…/);
    await shot('refill'); const had = await hand(me);
    await me.reload(); await until(async () => await see(me, 'take') && (await hand(me)).length === 17, '重新整理後仍可領', 12000);
    await tap(me, 'take'); await until(async () => (await hand(me)).length === 18 && await me.locator('.new-tag').count() === 1 && await see(me, 'hint'), '領到並先出', 8000);
    for (const p of others) { await until(async () => !await T(p, 'refill').count(), '桌上的補牌收走'); assert.equal((await hand(p)).length, 17); assert.equal(await p.locator('.new-tag').count(), 0); }
    const got = (await hand(me)).filter((c) => !had.includes(c)); assert.equal(got.length, 1); assert.equal(await me.locator('.pc.new [data-card], .pc.new[data-card]').first().getAttribute('data-card'), got[0]);
    await sleep(900); await shot('refill-got'); await me.reload(); await until(async () => (await hand(me)).length === 18 && await me.locator('.new-tag').count() === 1, '重新整理後仍標新', 30000);
  });
  await step('game', '再來一局、代打', async () => {
    const [h, a] = await table(2); await startGame('bigtwo', 'classic'); await finish([h, a]); await tap(h, 'rematch');
    await until(async () => (await Promise.all(pages.map(hand))).flat().length === 52, '重新發牌 52 張');
    if (await until(async () => await see(h, 'hint') ? 'h' : await see(a, 'hint') ? 'a' : 0, '輪到某人', 20000) === 'h') { await tap(h, 'hint'); await tap(h, 'play'); }
    await until(() => see(h, 'nudge'), '30 秒後出現代打按鈕', 40000); await tap(h, 'nudge'); await until(() => see(h, 'hint'), '代打後輪到房主', 8000);
  });
  await step('game', '吹牛、重新整理', async () => {
    const [h, a, b] = await table(3); await startGame('bluff', 'classic');
    const turn = () => until(async () => { for (const x of pages) if (await x.locator('[data-testid^="claim-"]').count()) return x; }, '輪到某人', 25000);
    const lay = async (lie) => {
      const p = await turn(), had = await hand(p), claim = await p.locator('[data-testid^="claim-"]').first().getAttribute('data-testid'), c = had.find((x) => (x[0] !== claim.slice(6)) === lie) ?? had[0];
      if (!await p.locator('[data-testid="hand-card"][aria-pressed="true"]').count()) await select(p, c); await p.locator(`[data-testid="${claim}"]`).tap().catch(() => {}); await tap(p, 'play');
      const others = pages.filter((x) => x !== p); for (const x of others) await until(() => see(x, 'challenge'), '質疑窗'); return { p, n: had.length, others };
    };
    let r = await lay(true); await shot('bluff'); await tap(r.others[0], 'challenge'); await until(async () => /在吹牛/.test(await r.p.innerText('.head')), '說謊被抓');
    r = await lay(true); for (const x of r.others) await tap(x, 'trust'); await until(async () => !await see(r.others[0], 'challenge'), '窗關閉');
    const all = async () => JSON.stringify((await Promise.all(pages.map(hand))).map((x) => x.sort()));
    for (const [who, p] of [['玩家', a], ['房主', h]]) { const before = await all(); await p.reload(); await until(async () => await all() === before && !await b.locator('.status').count(), `${who}重新整理後手牌還原`, 45000); }
    r = await lay(false); for (const x of r.others) await tap(x, 'trust'); await until(async () => (await hand(r.p)).length === r.n - 1, '還原後能繼續出牌');
  });
  await step('life', '按返回留在牌桌並詢問；選離開才回首頁；下拉不會重新整理', async () => {
    const [h, a] = await table(2); for (const p of pages) for (const sel of ['html', 'body']) assert.match(await p.locator(sel).evaluate((e) => getComputedStyle(e).overscrollBehaviorY), /none|contain/, `${sel} 沒有關掉下拉重新整理`);
    for (const n of [1, 2]) { await a.goBack({ waitUntil: 'commit', timeout: 2000 }).catch(() => {}); await until(() => T(a, 'stay').isVisible(), `第 ${n} 次返回有詢問`); await tap(a, 'stay'); await inRoom(a, names[0]); }
    await a.goBack({ waitUntil: 'commit', timeout: 2000 }).catch(() => {}); await tap(a, 'leave-yes'); await until(() => T(a, 'create-room').isVisible(), '回首頁'); await until(async () => await h.locator('.seat').count() === 1, '房主看到人離開');
  });
  await step('life', '房主移出、房主結束：玩家回首頁，重新整理也不會再接回', async () => {
    const [h, a, b] = await table(3); await tap(h, 'members'); const row = h.locator('.members li', { hasText: names[1] }).locator('button', { hasText: '移出' }); await row.tap(); await row.tap();
    await until(() => T(a, 'create-room').isVisible(), '被移出的人回首頁'); await a.reload(); await until(() => T(a, 'create-room').isVisible(), '重新整理後仍在首頁'); assert.equal(await b.locator('.home').count(), 0);
    await h.locator('#dialog button', { hasText: '關閉' }).tap(); await h.locator('.bar button', { hasText: '離開' }).tap(); await tap(h, 'leave-yes'); await until(() => T(b, 'create-room').isVisible(), '房主結束後回首頁');
  });
  await step('life', '前景當掉後重開：自動省電模式、提示一次、接回座位；診斷資料沒有隱私', async () => {
    const [, a] = await table(2); await startGame('bigtwo', 'classic'); const before = await hand(a), url = a.url(), c = a.context(); await sleep(2200);
    const beat = await a.evaluate(() => localStorage.getItem('rj-beat')); await a.close(); const b = watch(await c.newPage()); await b.addInitScript((x) => { if (!sessionStorage.x) { sessionStorage.x = 1; localStorage.setItem('rj-beat', x); } }, beat); await b.goto(url); pages[1] = b;
    assert.ok(await b.evaluate(() => document.documentElement.classList.contains('lite'))); await until(async () => /改用省電模式/.test(await b.locator('#toast').innerText()), '提示', 6000);
    await until(async () => JSON.stringify((await hand(b)).sort()) === JSON.stringify([...before].sort()), '手牌還在'); await sleep(2500); await b.reload(); await sleep(4000); assert.ok(await b.evaluate(() => document.documentElement.classList.contains('lite'))); assert.equal(await b.evaluate(() => (localStorage.getItem('rj-diag').match(/偵測到當掉/g)).length), 1);
    await c.grantPermissions(['clipboard-read', 'clipboard-write']); await tap(b, 'copy-diag'); const text = await until(() => b.evaluate(() => navigator.clipboard.readText()), '剪貼簿'); assert.match(text, /偵測到當掉/); assert.match(text, /瀏覽器：/);
    for (const x of [pages.code, names[0], names[1], ...await b.evaluate(() => Object.values(localStorage).concat(Object.values(sessionStorage)).join().match(/[0-9a-f]{32}/g))]) assert.ok(!text.includes(x), '診斷資料含隱私');
  });
  await step('life', '省電模式開關', async () => {
    const [a] = await table(1); const on = () => a.evaluate(() => document.documentElement.classList.contains('lite')); assert.equal(await on(), false); await tap(a, 'lite'); assert.equal(await on(), true); assert.match(await T(a, 'lite').innerText(), /開/);
    await a.reload(); assert.equal(await on(), true); await until(() => T(a, 'lite').isVisible(), '接回'); await tap(a, 'lite'); assert.equal(await on(), false); await a.reload(); assert.equal(await on(), false);
  });
  // 嗆聲：兩個遊戲、直連與備援都要看得到氣泡
  const bubbleText = (p) => p.locator('[data-testid="taunt-bubble"]').allInnerTexts().then((t) => t.join('|'));
  for (const [line, q, game, mode] of [['直連', DIRECT, 'bigtwo', 'classic'], ['備援', RELAY, 'bluff', 'classic']]) {
    await step('taunt', `${line}：嗆聲兩邊看得到、限一則、自打字不當 HTML、靜音`, async () => {
      const [h, a] = await table(2, q, [[390, 844], [360, 640]]); await startGame(game, mode);
      await tap(a, 'taunt'); await shot(`taunt-panel-${line}`); await tap(a, 'taunt-down');
      for (const p of pages) await until(async () => /👎/.test(await bubbleText(p)), '倒讚氣泡', 3000);
      await shot(`taunt-down-${line}`);
      await until(async () => /下回合再嗆/.test(await T(a, 'taunt').innerText()), '按鈕變灰'); await tap(a, 'taunt'); assert.ok(!await see(a, 'taunt-lol')); await tap(a, 'taunt');
      await tap(h, 'taunt'); await T(h, 'taunt-text').fill('<b>慢</b>'); await tap(h, 'taunt-send');
      for (const p of pages) await until(async () => (await bubbleText(p)).includes('<b>慢</b>'), '自打字原樣顯示', 3000);
      assert.equal(await a.locator('[data-testid="taunt-bubble"] b').count(), 0); await shot(`taunt-text-${line}`);
      await until(async () => !await a.locator('[data-testid="taunt-bubble"]').count(), '幾秒後消失', 7000);
    });
  }
  await step('taunt', '靜音後看不到別人的氣泡，重新整理仍記得', async () => {
    const [h, a] = await table(2); await startGame('bigtwo', 'classic');
    await tap(a, 'taunt'); await tap(a, 'taunt-mute'); await tap(a, 'taunt'); await tap(h, 'taunt'); await tap(h, 'taunt-mercy');
    await until(async () => /手下留情啦/.test(await bubbleText(h)), '自己看得到', 3000); await sleep(500); assert.equal(await a.locator('[data-testid="taunt-bubble"]').count(), 0);
    await a.reload(); await until(() => see(a, 'taunt'), '接回牌桌', 15000); await tap(a, 'taunt'); assert.equal(await T(a, 'taunt-mute').getAttribute('aria-checked'), 'true');
  });
  // 直連不通：玩家的牽線服務指向沒人聽的埠，靠自動備援進房
  await step('relay', '直連不通，自動走備援', async () => {
    const h = await phone([1280, 800]), a = await phone([360, 740], true); pages = [h, a];
    const code = await enter(h, names[0], null, RELAY); await enter(a, names[1], code, `relay=ws://127.0.0.1:${MQ}&peerhost=127.0.0.1&peerport=${PORT + 9}`);
    for (const p of pages) { await inRoom(p, names[1]); assert.match(await T(p, 'net').innerText(), /備援線路.*資料已加密，經公開伺服器轉送/); }
    await startGame('bigtwo', 'classic'); await finish(pages, 12).catch(() => {}); const all = async () => JSON.stringify((await Promise.all(pages.map(hand))).map((x) => x.sort())), before = await all();
    await a.reload(); await until(async () => await all() === before && !await a.locator('.status').count(), '備援：重新整理後接回', 45000);
  });
} catch (e) { failures.push(e.stack); }
finally { await browser?.close(); mq?.close(); procs.forEach((p) => p.kill()); }
console.log('console errors:', errors); console.log('failures:', failures);
process.exit(failures.length || errors.length ? 1 : 0);
