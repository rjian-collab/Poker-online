import { launch, setup, playHand, sleep } from './play.mjs';
const b = await launch(), hand = ['9H', 'TH', 'JH', 'QH', 'KH'];
const x = await setup(b, { name: '陳小花', hand });
await playHand(x, hand);
const t0 = Date.now();
for (const at of [700, 1400, 2500, 4500, 6800, 7600, 8300, 8800, 10000]) { await sleep(Math.max(0, at - (Date.now() - t0))); await x.p.screenshot({ path: `/tmp/fx/s${at}.png` }); console.log(at, await x.p.evaluate(() => { const v = document.querySelector('.fl-video'); return [document.querySelector('.flush')?.className, v && +v.currentTime.toFixed(2), v?.error?.code, document.querySelector('.call')?.textContent]; })); }
console.log(x.log.errors, x.log.req);
await b.close();
