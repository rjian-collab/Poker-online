// 多裝置端對端測試。執行：NODE_PATH=$(npm root -g) node test/e2e.mjs
// 需要 playwright（全域或本機）；會自行啟動 PeerServer(9000)、MQTT broker(9001) 與 vite(5199)，結束時關閉。
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { startBroker } from './broker.mjs';
const req = createRequire(import.meta.url);
const { chromium } = req(process.env.PLAYWRIGHT || 'playwright');
const SHOTS = process.env.SHOTS || '/home/claude/shots';
mkdirSync(SHOTS, { recursive: true });
const BASE = 'http://127.0.0.1:5199/', Q = 'peerhost=127.0.0.1&peerport=9000';
const procs = [['peerjs', '--port', '9000', '--host', '127.0.0.1'], ['vite', '--port', '5199', '--strictPort', '--host', '127.0.0.1']]
  .map(([bin, ...a]) => spawn(`node_modules/.bin/${bin}`, a, { stdio: 'ignore' }));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [], failures = [];
const T = (p, id) => p.locator(`[data-testid="${id}"]`);
const see = async (p, id) => { const l = T(p, id).first(); return await l.isVisible().catch(() => false) && await l.isEnabled().catch(() => false); };
const hand = (p) => T(p, 'hand-card').evaluateAll((e) => e.map((x) => x.dataset.card));
const tap = (p, id) => T(p, id).first().click({ timeout: 3000 });
async function until(fn, what, ms = 15000) {
  const end = Date.now() + ms; let last;
  while (Date.now() < end) { try { last = await fn(); if (last) return last; } catch (e) { last = e.message; } await sleep(120); }
  throw new Error(`逾時：${what}（${last}）`);
}
let pages = [];
async function shot(name) {
  for (const [i, p] of pages.entries()) {
    await p.screenshot({ path: `${SHOTS}/${name}-${['host', 'm1', 'm2'][i]}.png` });
    const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (over > 0) failures.push(`${name} 玩家${i} 水平捲動 ${over}px`);
  }
}
async function step(name, fn) {
  const t = Date.now();
  try { await fn(); console.log(`PASS ${name} ${Date.now() - t}ms`); }
  catch (e) { failures.push(`${name}: ${e.message}`); console.log(`FAIL ${name}: ${e.stack}`); await shot('fail-' + name).catch(() => {}); throw e; }
}
async function startGame() {
  for (const p of pages) await tap(p, 'ready');
  await until(() => see(pages[0], 'start'), '房主可以開始');
  await tap(pages[0], 'start');
  await until(async () => (await Promise.all(pages.map(hand))).every((h) => h.length), '所有人拿到手牌');
}
const select = (p, card) => p.locator(`[data-testid="hand-card"][data-card="${card}"]`).click({ position: { x: 10, y: 30 }, timeout: 3000 });

const exe = ['/opt/pw-browsers/chromium', '/usr/bin/google-chrome'].find(existsSync);
let browser, mq;
try {
  await until(async () => (await fetch(BASE)).ok && (await fetch('http://127.0.0.1:9000/')).ok, '本機伺服器');
  browser = await chromium.launch({ executablePath: exe, args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] });
  for (const [i, vp] of [[1280, 800], [390, 844], [390, 844]].entries()) {
    const c = await browser.newContext({ viewport: { width: vp[0], height: vp[1] }, hasTouch: i > 0, isMobile: i > 0 });
    const p = await c.newPage();
    p.on('console', (m) => m.type() === 'error' && errors.push(`P${i} ${m.text()}`));
    p.on('pageerror', (e) => errors.push(`P${i} ${e.message}`));
    pages.push(p);
  }
  const [h, a, b] = pages;
  await step('join', async () => {
    await h.goto(`${BASE}?${Q}`);
    await shot('0-home');
    await T(h, 'name').fill('房主阿明'); await tap(h, 'create-room');
    const code = await until(() => new URL(h.url()).searchParams.get('room'), '網址出現房號');
    for (const [i, p] of [a, b].entries()) {
      await p.goto(i ? `${BASE}?room=${code}&${Q}` : `${BASE}?${Q}`);
      await T(p, 'name').fill(['小美', '大華'][i]);
      if (!i) await T(p, 'join-code').fill(code);
      await tap(p, 'join-room');
    }
    for (const p of pages) await until(async () => { const t = await p.locator('body').innerText(); return ['房主阿明', '小美', '大華'].every((n) => t.includes(n)); }, '三人都出現在名單');
  });
  await step('vote', async () => {
    await tap(h, 'vote-game-bigtwo'); await tap(a, 'vote-game-bigtwo'); await tap(b, 'vote-game-bluff');
    await until(() => T(b, 'vote-triple-yes').count(), '大老二領先後顯示其規則');
    await tap(h, 'vote-triple-no'); await tap(a, 'vote-triple-yes'); await tap(b, 'vote-triple-yes');
    // 三台裝置的選項文字（含票數）一致且兩個選項票數不同
    const txt = (p, v) => T(p, `vote-triple-${v}`).first().textContent();
    await until(async () => {
      const r = await Promise.all(pages.map(async (p) => [(await txt(p, 'no')).match(/(\d+)\s*票/)?.[1], (await txt(p, 'yes')).match(/(\d+)\s*票/)?.[1]].join()));
      return r.every((x) => x === '1,2') || Promise.reject(new Error(JSON.stringify(r)));
    }, '票數 1:2 同步');
    await shot('1-vote');
  });
  await step('bigtwo', async () => {
    await startGame(); await shot('2-bigtwo');
    const hs = await Promise.all(pages.map(hand));
    assert.equal(new Set(hs.flat()).size, 52, '三人共 52 張不重複');
    for (let n = 0; n < 300; n++) {
      if (await see(h, 'rematch')) break;
      for (const p of pages) {
        if (await see(p, 'hint')) { await tap(p, 'hint').catch(() => {}); await sleep(40); }
        if (await see(p, 'play')) await tap(p, 'play').catch(() => {});
        else if (await see(p, 'pass')) await tap(p, 'pass').catch(() => {});
      }
      if (n === 6) await shot('3-bigtwo-mid');
      await sleep(60);
    }
    await until(() => see(h, 'rematch'), '大老二結算', 5000);
    await sleep(500); await shot('4-result');
  });
  await step('rematch', async () => {
    await tap(h, 'rematch');
    await until(async () => (await Promise.all(pages.map(hand))).flat().length === 52, '再來一局重新發牌');
    let who;
    for (let n = 0; n < 10 && !who; n++) { // 讓回合落到非房主
      if (await see(h, 'hint')) { await tap(h, 'hint'); await tap(h, await see(h, 'play') ? 'play' : 'pass'); await sleep(200); } else who = true;
    }
    await until(() => see(h, 'nudge'), '30 秒後出現代打按鈕', 36000);
    await shot('4b-nudge');
    const turn = () => T(h, 'nudge').textContent().catch(() => '');
    const old = await turn(); await tap(h, 'nudge');
    await until(async () => !await see(h, 'nudge') && (await see(h, 'hint') || await turn() !== old), '代打後換下一位');
    for (let n = 0; n < 300 && !await see(h, 'revote'); n++) for (const p of pages) {
      if (await see(p, 'hint')) { await tap(p, 'hint').catch(() => {}); await sleep(30); }
      if (await see(p, 'play')) await tap(p, 'play').catch(() => {}); else if (await see(p, 'pass')) await tap(p, 'pass').catch(() => {});
    }
  });
  await step('bluff', async () => {
    await tap(h, 'revote');
    for (const p of pages) await until(() => see(p, 'vote-game-bluff'), '回到投票');
    for (const p of pages) await tap(p, 'vote-game-bluff');
    await until(() => T(h, 'vote-sequence-same').count(), '吹牛規則');
    await startGame(); await shot('5-bluff');
    let caught = 0, trusted = 0;
    for (let n = 0; n < 8; n++) {
      const p = await until(async () => { for (const x of pages) if (await T(x, 'play').count() && await T(x, 'claim-A').count() + await T(x, 'claim-K').count() + await x.locator('[data-testid^="claim-"]').count() > 0) return x; }, '輪到某人', 20000);
      const cards = await hand(p), claims = await p.locator('[data-testid^="claim-"]:not([disabled])').evaluateAll((e) => e.map((x) => x.dataset.testid.slice(6)));
      const claim = claims[0], lie = cards.find((c) => c[0] !== claim);
      await select(p, lie);
      await p.locator(`[data-testid="claim-${claim}"]`).click({ timeout: 3000 }).catch(() => {});
      await tap(p, 'play');
      const others = pages.filter((x) => x !== p);
      await until(() => see(others[0], 'challenge'), '質疑窗');
      if (n === 1) await shot('6-window');
      if (n % 2) {
        await tap(others[0], 'challenge'); caught++;
        await until(async () => (await hand(p)).length > cards.length - 1, '說謊者收牌');
        await sleep(300); if (n === 1) await shot('7-reveal');
      } else { for (const x of others) await tap(x, 'trust'); trusted++; await until(async () => !await see(others[0], 'challenge'), '窗關閉'); }
    }
    console.log(`  抓到 ${caught}、相信 ${trusted}`);
  });
  await step('reload', async () => {
    for (const [who, p] of [['玩家', a], ['房主', h]]) {
      const before = await Promise.all(pages.map(hand));
      await p.reload();
      await until(async () => JSON.stringify((await Promise.all(pages.map(hand))).map((x) => x.sort())) === JSON.stringify(before.map((x) => x.sort())), `${who}重新整理後手牌還原`, 40000);
    }
    await sleep(500); await shot('8-reloaded');
    // 還原後真的再打一手，確認連線與狀態都活著（不是只剩舊畫面）
    const p = await until(async () => { for (const x of pages) if (await x.locator('[data-testid^="claim-"]').count()) return x; }, '還原後輪到某人', 20000);
    const cards = await hand(p), others = pages.filter((x) => x !== p);
    await until(async () => {
      if (await see(others[0], 'challenge')) return true;
      if (!await p.locator('[data-testid="hand-card"][aria-pressed="true"]').count()) await select(p, cards[0]);
      await p.locator('[data-testid^="claim-"]').first().click({ timeout: 1000 });
      if (await see(p, 'play')) await tap(p, 'play');
      await sleep(300); return false;
    }, '還原後可出牌', 30000);
    for (const x of others) await until(() => see(x, 'trust'), '其他人看到質疑窗');
    for (const x of others) await tap(x, 'trust');
    await until(async () => (await hand(p)).length === cards.length - 1, '還原後手牌減一');
  });
  // 直連不通：房主停用直連，玩家的牽線服務指向沒人聽的埠，靠自動備援進房
  await step('relay', async () => {
    mq = await startBroker(9001);
    const ctx = await Promise.all(pages.map(p => p.context())); for (const c of ctx) await c.close();
    pages = [];
    for (const [i, vp] of [[1280, 800], [360, 740]].entries()) {
      const c = await browser.newContext({ viewport: { width: vp[0], height: vp[1] }, hasTouch: i > 0, isMobile: i > 0 }), p = await c.newPage();
      p.on('console', (m) => { if (m.type() === 'error' && !(i && /ERR_CONNECTION_REFUSED/.test(m.text() + m.location().url))) errors.push(`R${i} ${m.text()}`); if (/備援|直連/.test(m.text())) console.log(`  R${i} ${m.text()}`); });
      p.on('pageerror', (e) => errors.push(`R${i} ${e.message}`));
      pages.push(p);
    }
    const [h, a] = pages, R = 'relay=ws://127.0.0.1:9001';
    await h.goto(`${BASE}?${R}&forcerelay=1`);
    await T(h, 'name').fill('房主'); await tap(h, 'create-room');
    const code = await until(() => new URL(h.url()).searchParams.get('room'), '備援：房號');
    await a.goto(`${BASE}?room=${code}&${R}&peerhost=127.0.0.1&peerport=9009`);
    await T(a, 'name').fill('玩家'); await tap(a, 'join-room');
    for (const p of pages) await until(async () => /2 人在房裡/.test(await p.locator('body').innerText()), '備援：兩人都在名單', 20000);
    for (const p of pages) assert.match(await T(p, 'net').innerText(), /備援線路.*資料已加密，經公開伺服器轉送/);
    await shot('9-relay-lobby');
    for (const p of pages) await tap(p, 'vote-game-bigtwo');
    await until(() => T(a, 'vote-triple-yes').count(), '備援：規則'); await tap(a, 'vote-triple-yes');
    await until(async () => /1\s*票/.test(await T(h, 'vote-triple-yes').textContent()), '備援：票數同步');
    await startGame();
    const total = async () => (await Promise.all(pages.map(hand))).flat().length;
    const plays = async (n) => {
      for (let done = 0, t = 0; done < n && t < 60 && !await see(h, 'rematch'); t++) for (const p of pages) {
        if (!await see(p, 'hint')) continue;
        await tap(p, 'hint').catch(() => {}); await sleep(40);
        await tap(p, await see(p, 'play') ? 'play' : 'pass').catch(() => {}); done++;
        await until(async () => !await see(p, 'hint') || await see(p, 'play') === false, '備援：動作送達', 8000);
        await sleep(120);
      }
    };
    const start = await total(); await plays(4); assert.ok(await total() < start, '備援：手牌有減少');
    await shot('10-relay-table');
    for (const [who, p] of [['玩家', a], ['房主', h]]) {
      const before = JSON.stringify((await Promise.all(pages.map(hand))).map((x) => x.sort()));
      await p.reload();
      await until(async () => JSON.stringify((await Promise.all(pages.map(hand))).map((x) => x.sort())) === before && await T(a, 'net').count() && !await a.locator('.status').count(), `備援：${who}重新整理後接回`, 40000);
      const n = await total(); await until(async () => { await plays(1); return await total() < n; }, `備援：${who}接回後能出牌`, 30000);
    }
  });
} catch (e) { if (!failures.length) failures.push(e.stack); }
finally { await browser?.close(); mq?.close(); procs.forEach((p) => p.kill()); }
console.log('console errors:', errors); console.log('failures:', failures);
process.exit(failures.length || errors.length ? 1 : 0);
