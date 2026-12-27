// 鐵支動畫：手機不多加任何東西，寬螢幕才鋪背景；跳過後什麼都不留。用最小的假 DOM，不需要瀏覽器。
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

registerHooks({ load: (url, ctx, next) => /\.(css|webp)$/.test(url) ? { format: 'module', source: 'export default ""', shortCircuit: true } : next(url, ctx) });
class Node {
  constructor(tag) { this.tag = tag; this.kids = []; this.style = {}; this.dataset = {}; this.attrs = {}; this.classList = { contains: () => false, add() {}, toggle() {} }; }
  setAttribute(k, v) { this.attrs[k] = v; if (k === 'class') this.className = v; }
  append(...n) { for (const x of n) { this.kids.push(x); if (x instanceof Node) x.parent = this; } }
  appendChild(n) { this.append(n); return n; }
  addEventListener() {}
  remove() { this.parent.kids = this.parent.kids.filter(x => x !== this); }
  get children() { return this.kids.filter(x => x instanceof Node); }
  get all() { return this.children.flatMap(x => [x, ...x.all]); }
  animate(frames, o) { moves.push([frames, o]); return {}; }
}
let moves = [];
const keys = new Set();
Object.assign(globalThis, {
  Node, Image: class {}, addEventListener: (_, f) => keys.add(f), removeEventListener: (_, f) => keys.delete(f), matchMedia: () => ({ matches: false }),
  document: { createElement: t => new Node(t), createElementNS: (_, t) => new Node(t), createTextNode: t => t, documentElement: new Node('html'), addEventListener() {}, getAnimations: () => [] },
});
const { forge, isWide } = await import('../src/ui/forge.js');
const tick = () => new Promise(r => setTimeout(r, 5));
const play = async (w, h) => {
  moves = []; Object.assign(globalThis, { innerWidth: w, innerHeight: h });
  const layer = new Node('div'), stop = forge(layer, { who: '玩家一號', text: '7 鐵支', ids: ['7C', '7D', '7H', '7S', 'KD'] });
  await tick(); return { layer, stop, has: c => layer.all.some(n => String(n.className).split(' ').includes(c)) };
};

test('手機尺寸不算寬螢幕，平板、電腦、橫放才算', () => {
  for (const [w, h] of [[390, 844], [390, 664], [360, 560], [412, 700], [320, 568], [430, 932]]) assert.equal(isWide(w, h), false, `${w}x${h}`);
  for (const [w, h] of [[768, 1024], [1280, 800], [1920, 1080], [2560, 1080], [844, 390]]) assert.equal(isWide(w, h), true, `${w}x${h}`);
});
test('寬螢幕多一層背景，墊在舞台後面；手機沒有', async () => {
  const phone = await play(390, 844), wide = await play(1920, 1080);
  assert.equal(phone.has('fg-room'), false); assert.equal(wide.has('fg-room'), true);
  assert.deepEqual(wide.layer.children[0].children.map(n => n.className), ['fg-dim', 'fg-room', 'fg-stage']);
  phone.stop(); wide.stop();
});
test('所有動畫只動 transform／opacity，而且都在 2.7 秒內結束', async () => {
  const x = await play(2560, 1080);
  for (const [frames, o] of moves) { for (const f of frames) for (const k of Object.keys(f)) assert.ok(['transform', 'opacity', 'offset'].includes(k), k); assert.ok(o.delay + o.duration <= 2700, `${o.delay}+${o.duration}`); }
  x.stop();
});
test('跳過後不留元素、不留按鍵監聽', async () => {
  const x = await play(1920, 1080); assert.equal(keys.size, 1);
  x.stop(); assert.equal(x.layer.kids.length, 0); assert.equal(keys.size, 0);
});
