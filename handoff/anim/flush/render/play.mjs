// 用單人練習實際打出同花順。node play.mjs [選項 JSON]
import { createRequire } from 'node:module';
const { chromium } = createRequire('/opt/npm-tools/node_modules/x.js')('playwright');
export const BASE = 'http://127.0.0.1:5391/';
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const launch = () => chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
export async function setup(browser, { name = '阿明', hand, as, vp = [360, 640], video, reduce, block, slow, only, bot }) {
  const c = await browser.newContext({ viewport: { width: vp[0], height: vp[1] }, hasTouch: true, isMobile: vp[0] < 700, deviceScaleFactor: 1, reducedMotion: reduce ? 'reduce' : 'no-preference', ...(video && { recordVideo: { dir: video, size: { width: vp[0], height: vp[1] } } }) });
  const p = await c.newPage(), log = { errors: [], req: [], t0: Date.now() };
  p.on('pageerror', e => log.errors.push(e.message)); p.on('console', m => m.type() === 'error' && log.errors.push(m.text())); p.on('request', r => r.url().includes('/flush/') && log.req.push(r.url().split('/flush/')[1]));
  if (block) await p.route('**/flush/*', r => r.abort());
  if (slow) await p.route('**/flush/*', async r => { await sleep(slow); await r.continue().catch(() => {}); });
  const T = id => p.locator(`[data-testid="${id}"]`).first();
  await p.goto(`${BASE}?botpace=1`); await T('name').fill(name); await T('practice').tap(); await T('pr-bots-3').tap(); await T('practice-start').tap();
  await p.waitForFunction(() => document.querySelectorAll('[data-testid="hand-card"]').length === 13);
  await sleep(600);
  await p.evaluate(([hand, only, bot]) => {
    const d = JSON.parse(localStorage.getItem('rj-practice')), s = d.state, me = d.seats.findIndex((_, i) => s.hands[i].length && d.members.find(m => m.pid === d.seats[i] && !m.bot));
    const all = s.hands.flat().filter(x => !hand.includes(x));
    s.hands = s.hands.map((h, i) => { const n = i === me ? (only ? 0 : 13 - hand.length) : h.length; const got = all.splice(0, n); return i === me ? [...hand, ...got] : got; });
    s.turn = me; s.table = null; s.mustInclude = null; s.passed = s.passed.map(() => false); s.pending = []; s.notices = [];
    if (bot) { const j = (me + 1) % s.hands.length; s.hands[j] = bot; s.turn = j; }
    localStorage.setItem('rj-practice', JSON.stringify(d)); location.reload();
  }, [hand, only, bot]);
  await sleep(500);
  await p.waitForFunction(h => h.every(id => document.querySelector(`[data-testid="hand-card"][data-card="${id}"]`)), hand);
  await sleep(1500);
  return { c, p, T, log };
}
export async function playHand({ p, T }, hand, as) {
  for (const id of hand) { const c = p.locator(`[data-testid="hand-card"][data-card="${id}"]`); try { await c.tap({ position: { x: 8, y: 30 }, timeout: 3000 }); } catch { await c.tap({ position: { x: 22, y: 30 }, timeout: 3000 }); } }
  await sleep(300); await T('play').tap();
  if (as) await as(p);
}
