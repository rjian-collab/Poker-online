// node web-capture.mjs 花名 fps ：影片用的畫格（無牌無字）＋牌四角軌跡
import { createRequire } from 'node:module';
import http from 'node:http';
import { readFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
const { chromium } = createRequire('/opt/npm-tools/node_modules/x.js')('playwright');
const here = new URL('.', import.meta.url).pathname, [kind, fps = 24] = process.argv.slice(2);
const types = { html: 'text/html', js: 'text/javascript', webp: 'image/webp' };
const srv = http.createServer((q, r) => { try { const p = decodeURIComponent(q.url.split('?')[0]).slice(1) || 'index.html'; if (p.includes('..')) throw 0; const b = readFileSync(here + p); r.setHeader('content-type', types[p.split('.').pop()] || 'application/octet-stream'); r.end(b); } catch { r.statusCode = 404; r.end(); } });
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 1.5 }); p.on('pageerror', e => console.log('ERR', e.message));
await p.goto(`http://127.0.0.1:${srv.address().port}/index.html?k=${kind}`); await p.waitForFunction(() => window.ready, null, { timeout: 120000 });
await p.evaluate(() => window.web());
const d = `${here}frames/${kind}`; rmSync(d, { recursive: true, force: true }); mkdirSync(d, { recursive: true });
const n = Math.round(await p.evaluate(() => window.DUR) * fps) + 1, out = [], t0 = Date.now();
for (let i = 0; i < n; i++) { out.push(await p.evaluate(t => { window.render(t); return window.track(); }, i / fps)); await p.screenshot({ path: `${d}/${String(i).padStart(3, '0')}.png` }); }
writeFileSync(`${d}.json`, JSON.stringify({ fps: +fps, frames: out }));
console.log(kind, n, '格', (Date.now() - t0) / n | 0, 'ms/格');
await b.close(); srv.close();
