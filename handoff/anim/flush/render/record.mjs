// 兩人房：房主實際打出同花順，錄下另一位玩家的手機畫面（360×640）
import { BASE, launch, playHand, sleep } from './play.mjs';
import { writeFileSync } from 'node:fs';
const Q = 'peerhost=127.0.0.1&peerport=5392', clips = [];
const b = await launch();
async function clip(n, hostName, guestName, hand) {
  const errors = [], mk = async (o) => { const c = await b.newContext({ viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true, ...o }); const p = await c.newPage(); p.on('pageerror', e => errors.push(e.message)); return { c, p, T: id => p.locator(`[data-testid="${id}"]`).first() }; };
  const host = await mk({ reducedMotion: 'reduce' });
  await host.p.goto(`${BASE}?${Q}`); await host.T('name').fill(hostName); await host.T('create-room').tap();
  await host.p.waitForFunction(() => new URL(location.href).searchParams.get('room'));
  const code = new URL(host.p.url()).searchParams.get('room'), t0 = Date.now();
  const guest = await mk({ recordVideo: { dir: `/tmp/fx/rec${n}`, size: { width: 360, height: 640 } } }), born = Date.now();
  await guest.p.goto(`${BASE}?room=${code}&${Q}`); await guest.T('name').fill(guestName); await guest.T('join-room').tap();
  await host.p.waitForFunction(n => [...document.querySelectorAll('.seat')].some(s => s.textContent.includes(n)), guestName, { timeout: 25000 });
  await host.T('start-game').tap();
  for (const id of ['bluff', 'x']) { if (id === 'x') break; }
  for (const card of ['bigtwo', 'classic']) { for (const x of [host, guest]) { await x.T(`vote-card-${card}`).waitFor({ timeout: 20000 }); await x.T(`vote-card-${card}`).tap(); } }
  for (const x of [host, guest]) await x.p.waitForFunction(() => document.querySelectorAll('[data-testid="hand-card"]').length > 0, null, { timeout: 20000 });
  await sleep(6000);
  await host.p.evaluate(([code, hand]) => {
    const k = `rj-room-${code}`, d = JSON.parse(localStorage.getItem(k)), s = d.state, me = d.seats.indexOf(d.members[0].pid);
    const all = s.hands.flat().filter(x => !hand.includes(x));
    s.hands = s.hands.map((h, i) => { const n = i === me ? h.length - hand.length : h.length; const got = all.splice(0, n); return i === me ? [...hand, ...got] : got; });
    s.turn = me; s.table = null; s.mustInclude = null; s.passed = s.passed.map(() => false); s.pending = []; s.notices = [];
    localStorage.setItem(k, JSON.stringify(d)); location.reload();
  }, [code, hand]);
  await host.p.waitForFunction(h => h.every(id => document.querySelector(`[data-testid="hand-card"][data-card="${id}"]`)), hand, { timeout: 40000 });
  await guest.p.waitForFunction(() => !document.querySelector('.status'), null, { timeout: 40000 });
  await sleep(3000);
  const start = (Date.now() - born) / 1000;
  await playHand(host, hand);
  await guest.p.locator('.flush.on').waitFor({ timeout: 8000 });
  await sleep(1500); await guest.p.screenshot({ path: `/tmp/fx/rec${n}-a.png` });
  await sleep(11000);
  const video = guest.p.video(); await guest.c.close(); await host.c.close();
  clips.push({ file: await video.path(), start, errors });
}
await clip(1, '王小胖', '阿明', ['9H', 'TH', 'JH', 'QH', 'KH']);
await clip(2, '林阿美', '阿明', ['3S', '4S', '5S', '6S', '7S']);
writeFileSync('/tmp/fx/clips.json', JSON.stringify(clips)); console.log(clips);
await b.close();
