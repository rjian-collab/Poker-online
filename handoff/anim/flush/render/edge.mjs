import { launch, setup, playHand, sleep } from './play.mjs';
const b = await launch(), H = ['9H', 'TH', 'JH', 'QH', 'KH'];
const state = p => p.evaluate(() => ({ flush: document.querySelector('.flush')?.className ?? null, video: !!document.querySelector('video'), call: document.querySelector('.call strong')?.textContent ?? null, table: [...document.querySelectorAll('.felt ~ * .pc, .pc')].filter(e => !e.closest('.hand') && e.style.visibility !== 'hidden').length, hidden: [...document.querySelectorAll('.pc')].filter(e => e.style.visibility === 'hidden').length }));
const run = async (title, opt, hand, fn) => { const x = await setup(b, { name: '阿明', hand, ...opt }); await playHand(x, hand, opt.as); console.log('=', title); await fn(x); console.log('  請求', x.log.req.join(), '錯誤', x.log.errors.filter(e => !/ERR_FAILED/.test(e))); await x.c.close(); };
await run('影片被擋', { block: true }, H, async ({ p }) => { await sleep(900); console.log(await state(p)); await p.screenshot({ path: '/tmp/fx/block.png' }); await sleep(3000); console.log(await state(p)); });
await run('下載太慢 6 秒', { slow: 6000 }, H, async ({ p }) => { await sleep(1500); console.log('1.5s', await state(p)); await sleep(1700); console.log('3.2s', await state(p)); await sleep(5000); console.log('8s', await state(p)); });
await run('點一下跳過', {}, H, async ({ p }) => { await sleep(2000); console.log(await state(p)); await p.touchscreen.tap(180, 200); await sleep(150); console.log(await state(p)); });
await run('減少動態', { reduce: true }, H, async ({ p }) => { await sleep(800); console.log(await state(p)); });
{ const x = await setup(b, { hand: H }); await x.p.evaluate(() => document.documentElement.classList.add('lite')); await playHand(x, H); await sleep(900); console.log('= 省電', await state(x.p), x.log.req); await x.c.close(); }
for (const [hand, as, label] of [[['3S', '4S', '5S', '6S', 'X1'], null, '鬼牌黑桃'], [['AD', '2D', '3D', '4D', '5D'], null, '方塊 A-5'], [['TC', 'JC', 'QC', 'KC', 'AC'], null, '梅花 10-A']]) {
  await run(label, {}, hand, async ({ p }) => { await sleep(7000); console.log(await state(p), await p.evaluate(() => [document.querySelector('.fl-name')?.textContent, document.querySelector('video')?.currentSrc?.slice(0, 4), [...document.querySelectorAll('.fl-card .card')].map(c => c.getAttribute('aria-label'))])); await p.screenshot({ path: `/tmp/fx/${hand[0]}.png` }); });
}
for (const vp of [[390, 844], [1280, 800], [375, 548]]) await run('畫面 ' + vp, { vp }, H, async ({ p }) => { await sleep(7000); await p.screenshot({ path: `/tmp/fx/vp${vp[0]}.png` }); await p.reload(); });
await b.close();
