// node capture.mjs 花名 寬 高 fps [只算這幾個秒數...]
import { createRequire } from 'node:module';
import http from 'node:http';
import { readFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
const { chromium } = createRequire('/opt/npm-tools/node_modules/x.js')('playwright');
const here = new URL('.', import.meta.url).pathname, [kind = 'peach', W = 360, H = 640, fps = 12, ...at] = process.argv.slice(2);
const types = { html: 'text/html', js: 'text/javascript', webp: 'image/webp', jpg: 'image/jpeg' };
const srv = http.createServer((q, r) => { try { const p = decodeURIComponent(q.url.split('?')[0]).slice(1) || 'index.html'; if (p.includes('..')) throw 0; const b = readFileSync(here + p); r.setHeader('content-type', types[p.split('.').pop()] || 'application/octet-stream'); r.end(b); } catch { r.statusCode = 404; r.end(); } });
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: +W, height: +H }, deviceScaleFactor: 2 }); p.on('pageerror', e => console.log('ERR', e.message)); p.on('console', m => m.type() === 'error' && console.log(m.text()));
const t0 = Date.now();
await p.goto(`http://127.0.0.1:${srv.address().port}/index.html?k=${kind}`); await p.waitForFunction(() => window.ready, null, { timeout: 120000 });
console.log('載入', (Date.now() - t0) / 1000);
const d = `${here}frames/${kind}${at.length ? '-test' : ''}`; rmSync(d, { recursive: true, force: true }); mkdirSync(d, { recursive: true });
const dur = await p.evaluate(() => window.DUR);
const times = at.length ? at.map(Number) : Array.from({ length: Math.round(dur * fps) + 1 }, (_, i) => i / fps);
const t1 = Date.now();
for (const [i, t] of times.entries()) { await p.evaluate(t => window.render(t), t); await p.screenshot({ path: `${d}/${String(i).padStart(3, '0')}.png` }); }
console.log(JSON.stringify(await p.evaluate(() => (window.render(window.DUR), window.layout()))));
console.log(kind, times.length, '格', ((Date.now() - t1) / times.length | 0), 'ms/格', JSON.stringify(await p.evaluate(() => window.stats())));
if (!at.length) {   // 轉場素材：收尾那一刻的牌四角、花的位置、只剩花與背景的圖、只有字的圖
  const info = await p.evaluate(() => { window.render(window.DUR); return { quads: window.quads(), layout: window.layout() }; });
  await p.evaluate(() => window.sceneOnly()); await p.screenshot({ path: `${d}-scene.png` });
  writeFileSync(`${d}.json`, JSON.stringify(info));
  await p.evaluate(() => { document.getElementById('bg').style.display = 'none'; document.getElementById('c').style.display = 'none'; document.getElementById('call').style.visibility = 'visible'; document.body.style.background = 'transparent'; });
  await p.screenshot({ path: `${d}-text.png`, omitBackground: true });
}
await b.close(); srv.close();
