// 模擬 iPhone（Playwright WebKit）測試正式站。只在 GitHub Actions 跑：OUT=目錄 node test/sim-iphone.mjs
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { classify } from '../src/engine/bigtwo.js';
const require = createRequire(import.meta.url);
const { webkit, devices } = require('playwright');
const jsQR = require('jsqr');
const BASE = process.env.BASE || 'https://poker-online-tau.vercel.app/';
const OUT = process.env.OUT || 'sim-results/local';
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = { base: BASE, device: 'iPhone 14', platform: process.platform, started: new Date().toISOString(), env: {}, cases: {} };
const save = () => writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 1));
let browser, cur, open = [];

const T = (p, id) => p.locator(`[data-testid="${id}"]`).first();
const see = async (p, id) => await T(p, id).isVisible().catch(() => false) && await T(p, id).isEnabled().catch(() => false);
const tap = (p, id) => T(p, id).tap({ timeout: 5000 });
const hand = (p) => p.locator('[data-testid="hand-card"]').evaluateAll((e) => e.map((x) => x.dataset.card));
async function until(fn, what, ms = 20000) {
  const end = Date.now() + ms; let last;
  while (Date.now() < end) { try { last = await fn(); if (last) return last; } catch (e) { last = e.message.split('\n')[0]; } await sleep(100); }
  throw new Error(`timeout: ${what} (${JSON.stringify(last)})`);
}
const check = (name, ok, detail) => { cur.checks.push({ name, ok: !!ok, ...(detail !== undefined && { detail }) }); save(); return ok; };
const note = (k, v) => { cur.notes[k] = v; save(); };
async function shot(p, name) {
  const file = `${name}.jpg`;
  await p.screenshot({ path: `${OUT}/${file}`, type: 'jpeg', quality: 70, scale: 'css', timeout: 10000 }).then(() => cur.shots.push(file), (e) => cur.errors.push(`screenshot ${name}: ${e.message.split('\n')[0]}`));
}
const overflow = (p) => p.evaluate(() => {
  const d = document.documentElement, wide = [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1 || r.left < -1); })
    .slice(0, 8).map((e) => { const r = e.getBoundingClientRect(); return `${e.tagName}.${String(e.className).slice(0, 40)} ${Math.round(r.left)}..${Math.round(r.right)}`; });
  return { inner: [innerWidth, innerHeight], scroll: [d.scrollWidth, d.scrollHeight], x: d.scrollWidth - innerWidth, outside: wide };
});
const layout = async (p, tag) => { const o = await overflow(p); check(`${tag}: no horizontal overflow`, o.x <= 0, o); };

const spy = () => {
  window.__v = []; const log = (o) => window.__v.push({ t: Math.round(performance.now()), ...o });
  for (const ev of ['loadedmetadata', 'canplay', 'playing', 'waiting', 'stalled', 'ended', 'error'])
    document.addEventListener(ev, (e) => { const v = e.target; if (v?.tagName === 'VIDEO') log({ ev, ct: +v.currentTime.toFixed(2), err: v.error?.code, size: `${v.videoWidth}x${v.videoHeight}` }); }, true);
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () { log({ ev: 'play()' }); const r = play.call(this); r?.then(() => log({ ev: 'play-ok' }), (e) => log({ ev: 'play-rejected', msg: `${e.name}: ${e.message}` })); return r; };
  new MutationObserver((list) => { for (const m of list) {
    for (const n of m.addedNodes) if (n.nodeType === 1 && n.dataset.testid === 'callout') log({ ev: 'callout-added', cls: n.className, text: n.textContent.slice(0, 60) });
    for (const n of m.removedNodes) if (n.nodeType === 1 && n.dataset.testid === 'callout') log({ ev: 'callout-removed', cls: n.className });
  } }).observe(document, { childList: true, subtree: true });
};
async function phone(tag, device = 'iPhone 14') {
  const c = await browser.newContext({ ...devices[device], locale: 'zh-TW' }); open.push(c);
  // 不寫入正式站的玩家資料與排行榜
  await c.route('**/api/profile**', (r) => r.request().method() === 'GET' ? r.continue() : r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":false}' }));
  await c.addInitScript(spy);
  const p = await c.newPage(); const me = cur;
  p.on('console', (m) => m.type() === 'error' && me.console.push(`[${tag}] ${m.text().slice(0, 300)} ${m.location().url || ''}`));
  p.on('pageerror', (e) => me.console.push(`[${tag}] pageerror ${String(e.stack || e).slice(0, 400)}`));
  p.on('response', (r) => { if (r.status() >= 400) me.network.push(`[${tag}] ${r.status()} ${r.url().replace(BASE, '/')}`); if (r.url().includes('/flush/')) me.network.push(`[${tag}] ${r.status()} ${r.url().replace(BASE, '/')} ${r.headers()['content-type']}`); });
  p.on('requestfailed', (r) => me.network.push(`[${tag}] failed ${r.url().replace(BASE, '/').slice(0, 120)} ${r.failure()?.errorText}`));
  return p;
}
async function run(id, fn) {
  if (process.env.ONLY && !process.env.ONLY.split(',').includes(id)) return;
  cur = results.cases[id] = { status: 'running', checks: [], notes: {}, shots: [], console: [], network: [], errors: [] };
  const t = Date.now();
  try { await fn(); cur.status = cur.checks.every((c) => c.ok) ? 'pass' : 'fail'; }
  catch (e) {
    cur.status = 'error'; cur.errors.push(String(e.stack || e).slice(0, 900));
    let i = 0; for (const c of open) for (const p of c.pages()) { await shot(p, `${id}-error-${i++}`); cur.errors.push(`page${i - 1}: ${(await p.innerText('body').catch(() => '')).replace(/\s+/g, ' ').slice(0, 400)}`); }
  }
  cur.ms = Date.now() - t; save(); console.log(id, cur.status, JSON.stringify(cur.checks.filter((c) => !c.ok)).slice(0, 600), cur.errors[0]?.slice(0, 300) || '');
  for (const c of open.splice(0)) await c.close().catch(() => {});
}

// ---- 房間 ----
async function create(p, name) {
  await p.goto(BASE); await T(p, 'name').fill(name); await tap(p, 'create-room');
  return until(() => new URL(p.url()).searchParams.get('room'), 'room code in URL');
}
const inRoom = (p, name) => until(async () => (await p.locator('.seat').allInnerTexts()).some((t) => t.includes(name)), `${name} seated`, 45000);
const skipIntro = async (p) => { await T(p, 'intro').waitFor({ timeout: 4000 }).catch(() => {}); if (await see(p, 'intro')) await tap(p, 'intro').catch(() => {}); };
const netLine = (p) => T(p, 'net').innerText({ timeout: 2000 }).catch(() => null);

// ---- 出牌 ----
const pressed = (p) => p.locator('[data-testid="hand-card"][aria-pressed="true"]').evaluateAll((e) => e.map((x) => x.dataset.card));
async function toggle(p, card, stat) {
  const c = p.locator(`[data-testid="hand-card"][data-card="${card}"]`), was = await c.getAttribute('aria-pressed');
  for (const position of [{ x: 8, y: 30 }, { x: 14, y: 14 }]) {
    stat.taps++; await c.tap({ position, timeout: 2500 }).catch(() => {}); await sleep(120);
    if (await c.getAttribute('aria-pressed') !== was) return;
    stat.missed++;
    for (const other of await pressed(p)) if (!stat.keep.includes(other) && other !== card) await p.locator(`[data-testid="hand-card"][data-card="${other}"]`).dispatchEvent('click');
  }
  stat.forced++; await c.dispatchEvent('click'); await sleep(100);
}
const clearSel = async (p) => { for (const c of await pressed(p)) await p.locator(`[data-testid="hand-card"][data-card="${c}"]`).dispatchEvent('click'); };
const RULES = { twoPair: 'yes', miniStraight: 'yes' };
function* five(a, from = 0, pick = []) { if (pick.length === 5) { yield pick; return; } for (let i = from; i <= a.length - 5 + pick.length; i++) yield* five(a, i + 1, [...pick, a[i]]); }
function findSF(h) {
  for (const s of 'SHDC') { const same = h.filter((c) => c[1] === s && c[0] !== 'X'); if (same.length >= 5) for (const x of five(same)) if (classify([...x], RULES)?.type === 'straightflush') return [...x]; }
  return null;
}
function findQuads(h) {
  for (const r of 'A3456789TJQK') { const same = h.filter((c) => c[0] === r); if (same.length === 4) { const other = h.find((c) => c[0] !== r && c[0] !== 'X' && c[0] !== '2'); return [...same, other]; } }
  return null;
}
async function startPractice(p, first) {
  if (first) { await p.goto(BASE); await T(p, 'name').fill('測試甲'); await tap(p, 'practice'); }
  else { await p.locator('.bar button', { hasText: '換玩法' }).tap(); }
  await T(p, 'practice-form').waitFor();
  for (const id of ['pr-game-bigtwo', 'pr-mode-joker', 'pr-level-easy', 'pr-bots-1']) await p.locator(`[data-testid="${id}"]`).locator('xpath=..').tap();
  await tap(p, 'practice-start'); await skipIntro(p);
  await until(async () => (await hand(p)).length === 27, '27 cards');
  await sleep(1500);
  await until(async () => (await see(p, 'sort')) && await p.locator('.hand.wait').count() === 0, 'deal finished');
  await sleep(2500);
}
async function newDealWith(p, find, label) {
  for (let deal = 1; deal <= 10; deal++) {
    await startPractice(p, deal === 1);
    const cards = find(await hand(p));
    if (cards) { note(`${label}: deals tried`, deal); return cards; }
  }
  throw new Error(`no ${label} in 10 deals`);
}
/** 輪到自己時打出 cards；打不出就先出單張或不出。回傳點擊統計。 */
async function playCombo(p, cards, stat, beforePlay) {
  for (let turn = 0; turn < 30; turn++) {
    await until(async () => await see(p, 'hint') || await see(p, 'rematch'), 'my turn', 30000);
    if (await see(p, 'rematch')) throw new Error('game ended before the combo could be played');
    await clearSel(p); stat.keep = cards;
    for (const c of cards) await toggle(p, c, stat);
    const sel = await pressed(p);
    if (sel.length === cards.length && cards.every((c) => sel.includes(c)) && await see(p, 'play')) {
      await beforePlay?.();
      await tap(p, 'play'); return;
    }
    cur.notes.blockedTurns = [...(cur.notes.blockedTurns || []), await p.locator('.play-dock').innerText().catch(() => '')].slice(-4);
    await clearSel(p);
    if (await see(p, 'pass')) await tap(p, 'pass');
    else { // 一定要先出：出一張不屬於目標牌型的單張（第一手要梅花 3）
      const h = await hand(p), single = h.includes('3C') && !cards.includes('3C') ? '3C' : h.find((c) => !cards.includes(c) && c[0] !== 'X');
      await toggle(p, single, stat);
      if (await see(p, 'play')) await tap(p, 'play'); else { await clearSel(p); await tap(p, 'hint'); await sleep(200); await tap(p, 'play'); }
    }
    await sleep(600);
  }
  throw new Error('could not play combo in 30 turns');
}
/** 出牌後追蹤動畫直到結束，沿路截圖。 */
async function watchFx(p, id, shotsAt) {
  const t0 = Date.now(), samples = []; let seen = false, endedAt = 0, outroShot = false;
  const todo = [...shotsAt];
  while (Date.now() - t0 < 16000) {
    const s = await p.evaluate(() => {
      const f = document.querySelector('.flush'), q = document.querySelector('.forge'), v = f?.querySelector('video');
      const box = (e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)]; };
      const any = document.querySelector('[data-testid=callout]');
      return { flush: !!f, on: !!f?.classList.contains('on'), forge: !!q, caption: !!any && !f && !q, text: any?.textContent.slice(0, 60), ct: v ? +v.currentTime.toFixed(2) : null, ended: v?.ended, ready: v?.readyState,
        cards: f ? [...f.querySelectorAll('.fl-card')].map((c) => getComputedStyle(c).visibility === 'visible' ? box(c) : null) : null, name: f?.querySelector('.fl-name strong') ? box(f.querySelector('.fl-name strong')) : null, vw: [innerWidth, innerHeight] };
    });
    const ms = Date.now() - t0;
    const any = s.flush || s.forge || s.caption; seen ||= any;
    if (samples.length < 60) samples.push({ ms, ...s });
    if (s.ended && !endedAt) endedAt = Date.now();
    if (todo.length) {
      const [key, at] = todo[0];
      if (key === 'ct' ? s.on && s.ct >= at : ms >= at) { todo.shift(); const before = s.ct; await shot(p, `${id}-${key}${at}`); samples.push({ shot: `${key}${at}`, ctBefore: before }); continue; }
    }
    if (endedAt && !outroShot && Date.now() - endedAt > 1150) { outroShot = true; await shot(p, `${id}-outro`); }
    if (seen && !any) break;
    await sleep(120);
  }
  await sleep(600); await shot(p, `${id}-after`);
  return { samples, events: await p.evaluate(() => window.__v) };
}
const sample = (s) => s.filter((x, i) => !x.shot && (i % 4 === 0));

browser = await webkit.launch();
results.env.webkit = browser.version();
try {
  await run('1-home', async () => {
    for (const device of ['iPhone 14', 'iPhone SE']) {
      const tag = device.replace(/ /g, ''), p = await phone(tag, device);
      const t = Date.now(); const res = await p.goto(BASE, { waitUntil: 'load' }); note(`${tag} load ms`, Date.now() - t);
      check(`${tag}: HTTP 200`, res.status() === 200); await T(p, 'create-room').waitFor(); await sleep(1500);
      await shot(p, `1-home-${tag}`); await layout(p, tag);
      await p.screenshot({ path: `${OUT}/1-home-${tag}-full.jpg`, type: 'jpeg', quality: 70, scale: 'css', fullPage: true }); cur.shots.push(`1-home-${tag}-full.jpg`);
      note(`${tag} controls`, await p.evaluate(() => [...document.querySelectorAll('button,input,a')].filter((e) => e.getBoundingClientRect().width).map((e) => { const r = e.getBoundingClientRect(); return `${e.dataset.testid || e.textContent.trim().slice(0, 10)} ${Math.round(r.width)}x${Math.round(r.height)} font=${getComputedStyle(e).fontSize} top=${Math.round(r.top)}`; })));
      if (tag === 'iPhone14') {
        results.env.media = await p.evaluate(() => { const v = document.createElement('video'); return { mp4: v.canPlayType('video/mp4'), h264main: v.canPlayType('video/mp4; codecs="avc1.4d401f"'), rvfc: 'requestVideoFrameCallback' in v, ua: navigator.userAgent, html: document.documentElement.className, reducedMotion: matchMedia('(prefers-reduced-motion:reduce)').matches, cores: navigator.hardwareConcurrency }; });
        await tap(p, 'practice'); await sleep(800); await shot(p, '1-practice-dialog'); await layout(p, 'practice dialog');
      }
    }
    check('no console errors', !cur.console.length, cur.console.slice(0, 5));
  });

  await run('2-3-room', async () => {
    const a = await phone('host'), code = await create(a, '測試甲');
    check('room code shown', (await T(a, 'room-code').innerText()).trim() === code);
    await a.locator('.lb-qr canvas').waitFor(); await sleep(1500); await shot(a, '2-lobby-host'); await layout(a, 'host lobby');
    check('room code shown on table', await a.locator('.lb-code').isVisible(), code);
    const img = await a.locator('.lb-qr canvas').evaluate((c) => ({ w: c.width, h: c.height, d: Array.from(c.getContext('2d').getImageData(0, 0, c.width, c.height).data), css: Math.round(c.getBoundingClientRect().width) }));
    const qr = jsQR(new Uint8ClampedArray(img.d), img.w, img.h);
    check('QR decodes to ?room= link', qr && new URL(qr.data).searchParams.get('room') === code, { data: qr?.data?.replace(code, '<code>'), cssWidth: img.css });
    const b = await phone('guest'); await b.goto(BASE); await T(b, 'name').fill('測試乙'); await T(b, 'join-code').fill(code.toLowerCase());
    await shot(b, '3-guest-typed');
    const t = Date.now(); await tap(b, 'join-room');
    await inRoom(b, '測試甲'); await inRoom(a, '測試乙'); note('join ms', Date.now() - t);
    check('both see each other', true); await sleep(2000);
    await shot(a, '3-host-both'); await shot(b, '3-guest-both'); await layout(a, 'host after join'); await layout(b, 'guest after join');
    note('net host', await netLine(a)); note('net guest', await netLine(b));
  });

  await run('4-link-game', async () => {
    const a = await phone('host'), code = await create(a, '測試甲');
    const b = await phone('guest'); await b.goto(`${BASE}?room=${code}`); await T(b, 'name').fill('測試乙'); await shot(b, '4-guest-link'); await layout(b, 'link landing'); await tap(b, 'join-room');
    await inRoom(b, '測試甲'); await inRoom(a, '測試乙'); check('guest joined via link', true);
    await until(() => see(a, 'start-game'), 'host can start', 45000); await tap(a, 'start-game');
    const both = async (id) => { await until(async () => await T(a, id).isVisible() && await T(b, id).isVisible(), id); await sleep(900); };
    await both('vote-card-bigtwo'); await shot(a, '4-vote-game'); await layout(a, 'vote'); await tap(a, 'vote-card-bigtwo'); await tap(b, 'vote-card-bigtwo');
    await both('vote-card-classic'); await shot(b, '4-vote-mode'); await layout(b, 'vote mode'); await tap(a, 'vote-card-classic'); await tap(b, 'vote-card-classic');
    await until(async () => (await hand(a)).length && (await hand(b)).length, 'both dealt', 30000);
    await Promise.all([skipIntro(a), skipIntro(b)]); await sleep(5000);
    await shot(a, '4-table-host'); await shot(b, '4-table-guest'); await layout(a, 'table host'); await layout(b, 'table guest');
    const ha = await hand(a), hb = await hand(b); check('26/26, no overlap', ha.length === 26 && hb.length === 26 && new Set([...ha, ...hb]).size === 52, [ha.length, hb.length]);
    const turns = [];
    for (let n = 0; n < 6; n++) {
      const p = await until(async () => await see(a, 'hint') ? a : await see(b, 'hint') ? b : null, 'someone to move', 25000), o = p === a ? b : a, who = p === a ? 'host' : 'guest';
      const before = (await hand(p)).length, seatOf = () => o.locator('.seat:not(.me) .left span').first().innerText();
      await tap(p, 'hint'); await sleep(300);
      let action = 'pass'; if (await see(p, 'play')) { action = 'play'; await tap(p, 'play'); } else await tap(p, 'pass');
      const t = Date.now();
      try {
        if (action === 'play') await until(async () => (await hand(p)).length < before, 'own hand shrinks', 8000);
        const left = (await hand(p)).length;
        await until(async () => Number(await seatOf()) === left, 'other side count matches', 10000);
        await until(() => see(o, 'hint'), 'turn passes to other side', 10000);
        turns.push({ who, action, left, ms: Date.now() - t });
      } catch (e) { turns.push({ who, action, error: e.message }); break; }
      if (n === 1) { await sleep(900); await shot(a, '4-sync-host'); await shot(b, '4-sync-guest'); }
    }
    check('6 actions stay in sync', turns.length === 6 && !turns.some((x) => x.error), turns);
    await sleep(2500); await shot(a, '4-end-host'); await shot(b, '4-end-guest');
    note('table text host', (await a.locator('.felt-info').innerText()).replace(/\s+/g, ' ')); note('table text guest', (await b.locator('.felt-info').innerText()).replace(/\s+/g, ' '));
    note('net host', await netLine(a)); note('net guest', await netLine(b));
    await a.locator('.bar button', { hasText: 'QR' }).tap(); await sleep(1000); await shot(a, '4-qr-dialog'); await layout(a, 'QR dialog');
  });

  for (const [id, block] of [['5-flush', false], ['5b-flush-again', false], ['6-flush-blocked', true]]) await run(id, async () => {
    const p = await phone(id); if (block) await p.context().route('**/flush/**', (r) => r.abort());
    const cards = await newDealWith(p, findSF, 'straight flush'); note('cards', cards);
    await tap(p, 'sort'); await sleep(2500);
    check('sorted by suit', /牌型/.test(await T(p, 'sort').getAttribute('aria-label')), await hand(p)); await shot(p, `${id}-hand-sorted`); await layout(p, 'table with 27 cards');
    const stat = { taps: 0, missed: 0, forced: 0 };
    await playCombo(p, cards, stat, async () => { await shot(p, `${id}-selected`); await p.evaluate(() => { window.__v.length = 0; }); });
    note('card tap stats', stat);
    // 第二次只量時間、不在播放中截圖，避免截圖本身影響播放
    const r = await watchFx(p, id, id === '5-flush' ? [['ms', 250], ['ct', 1], ['ct', 3], ['ct', 6.2]] : block ? [['ms', 500], ['ms', 1300]] : []);
    note('events', r.events); note('samples', sample(r.samples));
    const played = r.events.some((e) => e.ev === 'playing'), ended = r.events.some((e) => e.ev === 'ended'), cap = r.events.find((e) => e.ev === 'callout-added' && !/flush/.test(e.cls));
    note('video played', played); note('video ended', ended); note('plain caption', cap?.text || null);
    if (block) {
      check('video did not play', !played);
      check('plain caption fallback shown', cap, cap);
      const added = r.events.find((e) => e.ev === 'callout-added'); if (added && cap) note('fallback delay ms', cap.t - added.t);
    } else {
      check('flower video played', played); check('video reached end', ended);
      const on = r.samples.filter((s) => s.on && s.cards);
      const vis = on.filter((s) => s.ct > 1 && !s.ended);
      check('five cards visible during video', vis.length && vis.some((s) => s.cards.filter(Boolean).length === 5), vis.slice(-3));
      const late = on.filter((s) => s.ct >= 5.9 && !s.ended).at(-1);
      check('cards and title inside viewport at end of video', late && [...late.cards, late.name].every((b) => b && b[0] >= -1 && b[2] <= late.vw[0] + 1 && b[1] >= -1 && b[3] <= late.vw[1] + 1), late);
    }
    await sleep(1500); check('table recovers (no leftover overlay)', await p.locator('.flush').count() === 0 && !(await hand(p)).some((c) => cards.includes(c)));
    await shot(p, `${id}-later`);
  });

  await run('7-quads', async () => {
    const p = await phone('quads'); const cards = await newDealWith(p, findQuads, 'quads'); note('cards', cards);
    const stat = { taps: 0, missed: 0, forced: 0 };
    await playCombo(p, cards, stat, async () => { await p.evaluate(() => { window.__v.length = 0; }); }); note('card tap stats', stat);
    const r = await watchFx(p, '7', [['ms', 1000], ['ms', 1900], ['ms', 2400]]);
    note('events', r.events); check('quads forge animation appeared', r.events.some((e) => e.ev === 'callout-added' && /forge/.test(e.cls)));
  });

  await run('8-small-phone', async () => {
    const p = await phone('se', 'iPhone SE'); const cards = await newDealWith(p, findSF, 'straight flush'); note('cards', cards);
    await shot(p, '8-se-hand'); await layout(p, 'SE table with 27 cards');
    const stat = { taps: 0, missed: 0, forced: 0 };
    await playCombo(p, cards, stat, async () => { await shot(p, '8-se-selected'); await p.evaluate(() => { window.__v.length = 0; }); }); note('card tap stats', stat);
    const r = await watchFx(p, '8-se', [['ct', 6.2]]);
    check('flower video played on SE', r.events.some((e) => e.ev === 'playing'), r.events);
  });
} finally { await browser.close(); results.finished = new Date().toISOString(); save(); }
