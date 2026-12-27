// 每種花的造型、畫風貼圖、背景。全部用程式畫。
const grad = (g, x0, y0, x1, y1, stops) => { const l = g.createLinearGradient(x0, y0, x1, y1); stops.forEach(([o, c]) => l.addColorStop(o, c)); return l; };
let s = 5; const R = (a = 0, b = 1) => { s = (s * 48271) % 2147483647; return a + (b - a) * s / 2147483647; };

/* ── 共用：絹、紙、遠山、雲氣 ── */
const silk = (canvas, base, dark, w = 1024, h = 512) => canvas(w, h, g => {
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 3) { g.fillStyle = `rgba(${dark},${R(.02, .09)})`; g.fillRect(0, y, w, 1); }
  for (let x = 0; x < w; x += 3) { g.fillStyle = `rgba(${dark},${R(.02, .06)})`; g.fillRect(x, 0, 1, h); }
  for (let i = 0; i < 40; i++) { const x = R(0, w), y = R(0, h), r = R(40, 150), l = g.createRadialGradient(x, y, 0, x, y, r); l.addColorStop(0, `rgba(${dark},.07)`); l.addColorStop(1, `rgba(${dark},0)`); g.fillStyle = l; g.fillRect(x - r, y - r, r * 2, r * 2); }
});
/** 一圈遠山：環繞場景的圓筒，鏡頭繞花時會有視差 */
function ridgeRing({ THREE, scene, canvas, tex }, radius, height, y, top, bottom, line, peaks) {
  const c = canvas(2048, 512, (g, w, h) => {
    const pts = []; for (let x = 0; x <= w; x += 8) { const a = x / w * Math.PI * 2; let v = 0; peaks.forEach(([f, amp, ph]) => v += Math.pow(Math.abs(Math.sin(a * f + ph)), 1.6) * amp); pts.push([x, h * (.92 - v)]); }
    g.beginPath(); g.moveTo(0, h); pts.forEach(p => g.lineTo(...p)); g.lineTo(w, h); g.closePath();
    g.fillStyle = grad(g, 0, h * .15, 0, h * .95, [[0, top], [1, bottom]]); g.fill();
    if (line) { g.strokeStyle = line; g.lineWidth = 2; g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); g.stroke(); for (let k = 1; k < 4; k++) { g.globalAlpha = .35; g.beginPath(); pts.forEach((p, i) => { const q = [p[0] + 20 * k, p[1] + 26 * k + Math.sin(i * .5 + k) * 6]; i ? g.lineTo(...q) : g.moveTo(...q); }); g.stroke(); } g.globalAlpha = 1; }
  });
  const m = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 64, 1, true), new THREE.MeshBasicMaterial({ map: tex(c), transparent: true, side: THREE.BackSide, depthWrite: false }));
  m.position.y = y; scene.add(m); return m;
}
const cloudTex = (canvas, fill, line) => canvas(768, 256, g => {
  for (let k = 0; k < 5; k++) {
    const x0 = R(40, 260), y = 70 + k * 30, len = R(260, 420);
    g.filter = 'blur(12px)'; g.strokeStyle = fill; g.lineWidth = 34; g.lineCap = 'round'; g.beginPath(); g.moveTo(x0, y + 8); g.lineTo(x0 + len, y + 8); g.stroke(); g.filter = 'none';
    if (!line) continue;
    g.strokeStyle = line; g.lineWidth = 2; g.beginPath(); for (let i = 0; i <= 40; i++) { const x = x0 + len * i / 40, yy = y + Math.sin(i / 40 * 5 + k) * 9; i ? g.lineTo(x, yy) : g.moveTo(x, yy); }
    const ex = x0 + len, ey = y + Math.sin(5 + k) * 9, r = R(15, 26); for (let i = 0; i < 34; i++) { const th = Math.PI / 2 - i / 33 * 4.6, q = r * (1 - i / 33 * .68); g.lineTo(ex + Math.cos(th) * q, ey - r + Math.sin(th) * q); } g.stroke();
  }
});
function billboards({ THREE, scene }, map, list) {
  return list.map(([x, y, z, w, h, o]) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map, transparent: true, opacity: o, depthWrite: false })); m.position.set(x, y, z); scene.add(m); return m; });
}
/** 桌面：花的畫風底 → 鏡頭收回時淡成牌桌 */
function table({ THREE, scene, canvas, tex }, styleCanvas, felt) {
  const disc = (map, y, op) => { const m = new THREE.Mesh(new THREE.CircleGeometry(9, 64), new THREE.MeshBasicMaterial({ map, transparent: true, opacity: op, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.position.y = y; m.renderOrder = -1; scene.add(m); return m; };
  const soft = src => tex(canvas(1024, 1024, g => { g.drawImage(src, 0, 0, 1024, 1024); g.globalCompositeOperation = 'destination-in'; const l = g.createRadialGradient(512, 512, 150, 512, 512, 510); l.addColorStop(0, '#000'); l.addColorStop(.55, '#000c'); l.addColorStop(1, '#0000'); g.fillStyle = l; g.fillRect(0, 0, 1024, 1024); }));
  disc(soft(styleCanvas), -.03, 1);
  return disc(soft(canvas(512, 512, g => { const l = g.createRadialGradient(256, 256, 0, 256, 256, 256); l.addColorStop(0, felt[0]); l.addColorStop(1, felt[1]); g.fillStyle = l; g.fillRect(0, 0, 512, 512); for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(${R() > .5 ? '255,255,255' : '0,0,0'},.05)`; g.fillRect(R(0, 512), R(0, 512), 1.5, 1.5); } })), -.02, 0);
}

/* ── 桃花：工筆絹本、青綠遠山、流雲 ── */
const peach = {
  suit: 'S', cardPaper: '#f6eedc', cardTint: '#f3ead6', sepal: '#8c4a48', shoot: '#8aa05a', text: '#d9d2bc',
  light: { sky: '#fff6e6', ground: '#b89c74', hemi: 1.0, sun: '#fff0d8', dir: 1.3, self: .42 },
  petalShape: u => Math.pow(Math.sin(Math.PI * Math.min(1, Math.pow(u, .9) * .97 + .015)), .72) * (1 - .1 * u),
  layers: [{ n: 5, off: 0, len: 1, wid: .82, cup: .16, curl: .16, z: 0, closed: 1.42, open: .26 }],
  petalTextures: canvas => [['#b84a70', '#eba9b4', '#fbe6e4'], ['#aa4068', '#e598aa', '#f8dbdc']].map(([a, b, c]) => canvas(256, 256, (g, w, h) => {
    g.fillStyle = grad(g, 0, h, 0, 0, [[0, a], [.42, b], [1, c]]); g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(150,48,82,.38)'; g.lineWidth = 1.6;
    for (let k = -3; k <= 3; k++) { g.beginPath(); g.moveTo(128, h); g.quadraticCurveTo(128 + k * 16, h * .62, 128 + k * 33, h * (.2 + Math.abs(k) * .06)); g.stroke(); }
    g.strokeStyle = 'rgba(112,46,56,.85)'; g.lineWidth = 7; g.strokeRect(1, 1, w - 2, h + 20);
  })),
  petalMat: {},
  stamens({ THREE, heart, R: r, rnd, V, flat }) {
    const fil = flat('#a4435a'), ant = flat('#d9a63a');
    for (let i = 0; i < 16; i++) {
      const a = i / 16 * Math.PI * 2 + rnd(-.2, .2), d = rnd(.18, .5) * r, h = rnd(.3, .56) * r;
      const c = new THREE.QuadraticBezierCurve3(V(0, 0, 0), V(Math.cos(a) * d * .3, Math.sin(a) * d * .3, h * .8), V(Math.cos(a) * d, Math.sin(a) * d, h));
      heart.add(new THREE.Mesh(new THREE.TubeGeometry(c, 6, r * .008, 3), fil));
      const s = new THREE.Mesh(new THREE.SphereGeometry(r * .032, 6, 5), ant); s.position.copy(c.getPoint(1)); heart.add(s);
    }
    const eye = new THREE.Mesh(new THREE.SphereGeometry(r * .09, 10, 8), flat('#93a05c')); heart.add(eye);
  },
  leafRatio: .24, leafShape: u => Math.pow(Math.sin(Math.PI * Math.min(1, Math.pow(u, .8) * .98 + .01)), 1) * (1 - .2 * u), leafMat: {},
  leafTexture: canvas => canvas(128, 256, (g, w, h) => {
    g.fillStyle = grad(g, 0, h, 0, 0, [[0, '#4c6a48'], [1, '#97a86c']]); g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(214,206,150,.8)'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(64, h); g.lineTo(64, 14); g.stroke(); g.lineWidth = 1.2;
    for (let y = 220; y > 40; y -= 28) for (const d of [-1, 1]) { g.beginPath(); g.moveTo(64, y); g.quadraticCurveTo(64 + d * 26, y - 14, 64 + d * 52, y - 34); g.stroke(); }
    g.strokeStyle = 'rgba(46,56,36,.85)'; g.lineWidth = 5; g.strokeRect(1, 1, w - 2, h + 20);
  }),
  barkRepeat: 5,
  barkTexture: canvas => canvas(64, 128, (g, w, h) => {
    g.fillStyle = '#765446'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 70; i++) { g.strokeStyle = R() > .45 ? 'rgba(48,30,24,.4)' : 'rgba(198,166,132,.28)'; g.lineWidth = R(1, 3); const x = R(0, w), y = R(0, h); g.beginPath(); g.moveTo(x, y); g.lineTo(x + R(8, 26), y + R(-2, 2)); g.stroke(); }
  }),
  falls: 16,
  plant({ V, cardPos }) {
    const c = k => cardPos(k).clone().add(V(.14, .01, -.42)), at = (k, dx, dz) => c(k).add(V(dx, 0, dz));
    const stems = [
      { t0: .35, dur: 1.75, r0: .07, r1: .022, pts: [at(0, 0, 0), V(-.12, .9, .25), V(.3, 1.75, .15), V(-.05, 2.55, .12), V(.18, 3.25, .3)] },
      { t0: 1.05, dur: .95, r0: .045, r1: .015, pts: [V(-.11, .95, .24), V(-.6, 1.5, .2), V(-1.05, 1.85, .45), V(-1.3, 2.4, .25)] },
      { t0: 1.4, dur: .9, r0: .042, r1: .014, pts: [V(.28, 1.7, .16), V(.85, 2.05, -.05), V(1.15, 2.6, -.3), V(1.5, 2.85, -.15)] },
      { t0: 1.75, dur: .8, r0: .034, r1: .012, pts: [V(-.03, 2.5, .13), V(-.45, 2.9, -.35), V(-.75, 3.35, -.55)] },
      { t0: .8, dur: .9, r0: .05, r1: .016, pts: [at(1, 0, 0), V(1.0, .7, .1), V(1.45, 1.1, .3), V(1.55, 1.6, .65)] },
      { t0: .9, dur: .9, r0: .046, r1: .015, pts: [at(-1, 0, 0), V(-.75, .65, .1), V(-1.45, .9, .5), V(-1.55, 1.35, .55)] },
    ];
    const blooms = [
      { stem: 0, R: .64, dir: [.35, .25, .9], t0: 1.9, len: .95 },
      { stem: 1, R: .46, dir: [-.45, .35, .8], t0: 1.85 }, { stem: 2, R: .5, dir: [.6, .45, .55], t0: 2.15 }, { stem: 3, R: .4, dir: [-.5, .55, -.6], t0: 2.4 },
      { stem: 4, R: .42, dir: [.45, .55, .7], t0: 1.65 }, { stem: 5, R: .4, dir: [-.5, .6, .6], t0: 1.75 },
      { stem: 0, s: .7, R: .34, dir: [-.8, .25, .45], t0: 1.9 }, { stem: 1, s: .55, R: .3, dir: [.1, .8, .6], t0: 1.75 }, { stem: 2, s: .6, R: .3, dir: [.2, .3, -.9], t0: 2.2 },
      { stem: 0, s: .86, R: .15, bud: true, dir: [.9, .3, .2], t0: 1.7 }, { stem: 3, s: .6, R: .13, bud: true, dir: [.4, .8, .2], t0: 2.1 }, { stem: 2, s: .85, R: .15, bud: true, dir: [-.1, 1, .2], t0: 2.0 }, { stem: 4, s: .6, R: .14, bud: true, dir: [-.6, .7, .3], t0: 1.4 }, { stem: 5, s: .65, R: .13, bud: true, dir: [.3, 1, .1], t0: 1.5 },
    ];
    const leaves = [[0, .01, 2], [4, .01, 2], [5, .01, 2], [0, .28, 2], [0, .5, 2], [0, .78, 2], [0, .93, 3], [1, .6, 2], [1, .95, 2], [2, .7, 2], [2, .95, 2], [3, .9, 2], [4, .5, 2], [4, .9, 2], [5, .55, 2], [5, .9, 2]].map(([stem, s, n]) => ({ stem, s, n, L: .42 }));
    return { main: 0, stems, blooms, leaves };
  },
  accent: '#ffd9de',
  background(ctx) {   // 半透明流雲
    const { canvas, tex } = ctx;
    const cl = tex(cloudTex(canvas, 'rgba(255,248,230,.85)', 'rgba(210,184,130,.8)'));
    const clouds = billboards(ctx, cl, [[-4.5, 1.4, -7, 9, 3, .42], [5.5, 4.8, -9, 9, 3, .34], [-9, 4.5, -1, 8, 2.7, .34], [9, 2.2, 0, 8, 2.7, .34], [-7, 3, 7, 8, 2.7, .25], [2, 7, -8, 8, 2.7, .25]]);
    return (t, camera) => clouds.forEach((m, i) => { m.lookAt(camera.position.x, m.position.y, camera.position.z); m.scale.x = 1 + .03 * Math.sin(t * .6 + i); });
  },
};

import { more } from './themes2.js';
export const THEMES = { peach, ...more({ silk, ridgeRing, cloudTex, billboards, table, grad, R, peach }) };
