// 把 tools/art 的圖稿輸出成 src/ui/img 的點陣圖：牌面、頭像、絨布與木紋。
// 用法：node tools/sprites.mjs（需要 playwright 與 Python 的 Pillow；路徑可用 PLAYWRIGHT、CHROMIUM 環境變數指定）
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { cell, CSS } from './art/cards.js';
import { AVATARS } from './art/avatars.js';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || '/opt/npm-tools/node_modules/playwright');
const file = p => new URL(p, import.meta.url), OUT = '../src/ui/img/';
const CARDS = [...[...'CDHS'].flatMap(s => [...'A23456789TJQK'].map(r => r + s)), 'X1', 'X2', 'back'], W = 200, H = 280;
const b = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium' }), p = await b.newPage({ viewport: { width: W * 11, height: H * 5 } });
const uri = (path, type) => `data:${type};base64,${readFileSync(file(path)).toString('base64')}`;
mkdirSync(file(OUT), { recursive: true });
// white：把白底換成透明（顏色疊回淺色底時不變），選取變黃就不必用混色
async function save(name, shot, q, { white } = {}) {
  const url = await p.evaluate(async ([src, q, white]) => {
    const i = new Image(); i.src = src; await i.decode();
    const c = document.createElement('canvas'); [c.width, c.height] = [i.width, i.height];
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(i, 0, 0, c.width, c.height);
    if (white) {
      const d = x.getImageData(0, 0, c.width, c.height), a = d.data;
      for (let k = 0, n = 0; k < a.length; k += 4, n++) {
        if (n % c.width >= c.width - white[0] && Math.floor(n / c.width) >= c.height - white[1]) continue; // 牌背保持不透明
        const lo = Math.min(a[k], a[k + 1], a[k + 2]), al = 255 - lo; if (!al) { a[k + 3] = 0; continue; }
        for (let j = 0; j < 3; j++) a[k + j] = (a[k + j] - lo) * 255 / al; a[k + 3] = al;
      }
      x.putImageData(d, 0, 0);
    }
    return c.toDataURL(white ? 'image/png' : 'image/webp', q);
  }, [`data:image/png;base64,${shot.toString('base64')}`, q, white]);
  let buf = Buffer.from(url.split(',')[1], 'base64');
  // 透明度用 60 就夠，檔案小三分之一；瀏覽器的編碼器不能調，改用 Pillow
  if (white) buf = execFileSync('python3', ['-c', 'import sys,io;from PIL import Image;o=io.BytesIO();Image.open(io.BytesIO(sys.stdin.buffer.read())).save(o,"webp",quality=80,alpha_quality=60,method=6);sys.stdout.buffer.write(o.getvalue())'], { input: buf, maxBuffer: 1e8 });
  writeFileSync(file(OUT + name), buf); console.log(name, buf.length);
}
const page = async (html, opt) => { await p.setContent(html); await p.evaluate(() => Promise.all([...document.images].map(i => i.decode()))); return p.screenshot(opt); };
await save('faces.webp', await page(`<style>body{margin:0;background:#fff;display:grid;grid-template-columns:repeat(11,${W}px)}.c{position:relative;width:${W}px;height:${H}px;overflow:hidden}${CSS}</style>${CARDS.map(id => cell(id, x => uri(`art/court/${x}.webp`, 'image/webp'))).join('')}`), .9, { white: [W, H] });
const A = 200;
await p.setViewportSize({ width: A * AVATARS.length, height: A });
await save('avatars.webp', await page(`<style>body{margin:0;display:flex}.a{position:relative;overflow:hidden;width:${A}px;height:${A}px;flex:none}svg{position:absolute;left:0;bottom:6%;width:100%;height:100%;overflow:visible}</style>${AVATARS.map(a => `<div class="a" style="background:radial-gradient(circle at 50% 28%,#ffffff66,transparent 62%),${a.bg}"><svg viewBox="0 0 100 100">${a.art}</svg></div>`).join('')}`), .9);
// 名片用的大張小人：同一份圖稿直接畫大，不是放大點陣圖
const F = 640; mkdirSync(file(`${OUT}face/`), { recursive: true }); await p.setViewportSize({ width: F, height: F });
for (const a of AVATARS) await save(`face/${a.id}.webp`, await page(`<style>body{margin:0}.a{position:relative;overflow:hidden;width:${F}px;height:${F}px}svg{position:absolute;left:0;bottom:6%;width:100%;height:100%;overflow:visible}</style><div class="a" style="background:radial-gradient(circle at 50% 28%,#ffffff66,transparent 62%),${a.bg}"><svg viewBox="0 0 100 100">${a.art}</svg></div>`), .88);
// 雜訊只有透明度在變，平鋪無縫
const noise = (w, h, f, m, seed) => `<body style="margin:0"><svg width="${w}" height="${h}" style="display:block"><filter id="n" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="${f}" numOctaves="2" seed="${seed}" stitchTiles="stitch"/><feColorMatrix values="${m}"/></filter><rect width="${w}" height="${h}" filter="url(#n)"/></svg>`;
await p.setViewportSize({ width: 128, height: 128 });
await save('nap.webp', await page(noise(128, 128, '.55', '0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 .25 -.05', 1), { omitBackground: true }), .6);
await p.setViewportSize({ width: 256, height: 128 });
await save('grain.webp', await page(noise(256, 128, '.012 .16', '0 0 0 0 .1 0 0 0 0 .04 0 0 0 0 .01 0 0 0 1.5 -.5', 4), { omitBackground: true }), .7);
await b.close();
