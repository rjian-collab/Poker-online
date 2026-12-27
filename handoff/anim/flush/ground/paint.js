// 手繪風的花、葉、莖。貼圖全部在 canvas 上畫（水彩暈染、筆觸、顆粒、細色線），輪廓由貼圖決定，幾何邊緣看不到。
let seed = 1234;
const R = (a = 0, b = 1) => { seed = (seed * 48271) % 2147483647; return a + (b - a) * seed / 2147483647; };
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const smooth = t => { t = clamp(t); return t * t * (3 - 2 * t); };
const rgba = (h, a) => `rgba(${parseInt(h.slice(1, 3), 16)},${parseInt(h.slice(3, 5), 16)},${parseInt(h.slice(5, 7), 16)},${a})`;
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const blob = (g, x, y, r, col, a) => { const l = g.createRadialGradient(x, y, 0, x, y, r); l.addColorStop(0, rgba(col, a)); l.addColorStop(.7, rgba(col, a * .5)); l.addColorStop(1, rgba(col, 0)); g.fillStyle = l; g.fillRect(x - r, y - r, r * 2, r * 2); };
function grain(c, amt) {   // 水彩紙顆粒：兩層雜訊（粗的暈斑＋細的紙紋）
  const g = c.getContext('2d'), d = g.getImageData(0, 0, c.width, c.height), a = d.data, n = mk(128, 128), ng = n.getContext('2d'), nd = ng.createImageData(128, 128);
  for (let i = 0; i < nd.data.length; i += 4) { const v = R(0, 255); nd.data[i] = nd.data[i + 1] = nd.data[i + 2] = v; nd.data[i + 3] = 255; } ng.putImageData(nd, 0, 0);
  const big = mk(c.width, c.height), bg = big.getContext('2d'); bg.drawImage(n, 0, 0, c.width, c.height); const b = bg.getImageData(0, 0, c.width, c.height).data;
  for (let i = 0; i < a.length; i += 4) { const k = 1 + ((b[i] - 128) / 128) * amt + R(-amt, amt) * .6; a[i] *= k; a[i + 1] *= k; a[i + 2] *= k; }
  g.putImageData(d, 0, 0); return c;
}
/** 粗細有變化的手繪線 */
function inkLine(g, pts, col, w, a = 1) {
  g.strokeStyle = rgba(col, a); g.lineCap = 'round';
  const ph = R(0, 6);
  for (let i = 1; i < pts.length; i++) { g.lineWidth = w * (.75 + .4 * Math.sin(i * .17 + ph) + R(-.08, .08)); g.beginPath(); g.moveTo(...pts[i - 1]); g.lineTo(...pts[i]); g.stroke(); }
}

/* ── 花瓣輪廓：u 由根到尖，回傳半寬（0..1）；top(v) 為瓣尖沿橫向的高度 ── */
const SHAPES = {
  sakura: { w: u => Math.pow(Math.sin(Math.min(1, u / .66) * Math.PI / 2), 1.1), top: v => .97 - .15 * Math.exp(-((v / .2) ** 2)) - .2 * v ** 4, round: .66 },
  plum:   { w: u => Math.pow(Math.sin(Math.min(1, u / .55) * Math.PI / 2), .85), top: v => .97, round: .5 },
  peony:  { w: u => Math.pow(Math.sin(Math.min(1, u / .74) * Math.PI / 2), 1.25), top: (v, s) => .93 + .045 * Math.sin(v * 9 + s) + .022 * Math.sin(v * 19 + s * 2) - .12 * v ** 4, round: .7 },
  hydra:  { w: u => Math.pow(Math.sin(Math.min(1, u / .6) * Math.PI / 2), 1.1), top: v => .98 - .05 * Math.abs(v), round: .52 },
};
function outline(kind, W, H, ph) {
  const S = SHAPES[kind], n = 60, right = [], left = [], k = S.round;
  for (let i = 0; i <= n; i++) {          // 側邊
    const u = i / n * k, w = .08 + .92 * S.w(u); right.push([W / 2 + w * W * .47, H * (1 - u * .98) - 6]); left.push([W / 2 - w * W * .47, H * (1 - u * .98) - 6]);
  }
  const top = [], tk = S.top(1, ph);
  for (let i = 0; i <= n * 2; i++) {      // 圓弧瓣尖
    const v = Math.cos(i / (n * 2) * Math.PI), q = Math.sqrt(Math.max(0, 1 - v * v)), u = k + (S.top(v, ph) - k) * (kind === 'hydra' ? Math.pow(q, 1.3) : Math.pow(q, .9));
    top.push([W / 2 + v * W * .47 * (.08 + .92 * S.w(k)), H * (1 - u * .98) - 6]);
  }
  return [...right, ...top, ...left.reverse()];
}
function petalCanvas(kind, st) {
  const W = 384, H = 448, c = mk(W, H), g = c.getContext('2d'), ph = R(0, 6), pts = outline(kind, W, H, ph);
  g.save(); g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); g.closePath(); g.clip();
  const l = g.createLinearGradient(0, H, 0, 0); st.stops.forEach(([o, col]) => l.addColorStop(o, col)); g.fillStyle = l; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 26; i++) blob(g, R(0, W), R(0, H * .9), R(36, 120), R() < .55 ? st.light : st.shade, R(.1, .28));
  blob(g, W * .5, H * 1.02, H * .5, st.core, .5 * (st.k ?? 1));
  // 一側的柔和陰影（花瓣翻折的感覺）
  const side = R() < .5 ? 0 : W, sl = g.createLinearGradient(side, 0, W - side, 0); sl.addColorStop(0, rgba(st.shade, .42)); sl.addColorStop(.55, rgba(st.shade, 0)); g.fillStyle = sl; g.fillRect(0, 0, W, H);
  for (const d of [-1, 1]) blob(g, W / 2 + d * W * .34, H * .66, W * .42, st.shade, .5);
  blob(g, W / 2, H * .34, W * .3, st.rim, .55);
  { const f = g.createLinearGradient(0, H * .72, 0, H * .3); f.addColorStop(0, rgba(st.core, .42 * (st.k ?? 1))); f.addColorStop(1, rgba(st.core, 0)); g.fillStyle = f; g.fillRect(0, 0, W, H); }
  // 瓣脈與乾筆筆觸
  for (let k = -7; k <= 7; k++) { const ex = W / 2 + k * W * .058 + R(-8, 8), ey = H * (.16 + Math.abs(k) * .028 + R(0, .1)), pts2 = []; for (let i = 0; i <= 20; i++) { const t = i / 20; pts2.push([(1 - t) * (1 - t) * W / 2 + 2 * t * (1 - t) * (W / 2 + k * 14) + t * t * ex, (1 - t) * (1 - t) * H + 2 * t * (1 - t) * H * .6 + t * t * ey]); } inkLine(g, pts2, st.vein, R(1.2, 2.4), R(.12, .28)); }
  for (let i = 0; i < 160; i++) { const x = R(0, W), y = R(0, H), dx = (x - W / 2) * .18, len = R(14, 46); g.strokeStyle = rgba(R() < .6 ? '#ffffff' : st.shade, R(.05, .17)); g.lineWidth = R(1, 5); g.lineCap = 'round'; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + dx * .3, y - len * .5, x + dx * len / 46, y - len); g.stroke(); }
  // 邊緣：內側一圈透光，再一道水彩積色
  g.filter = 'blur(9px)'; g.strokeStyle = rgba(st.rim, .75); g.lineWidth = 26; g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); g.stroke(); g.filter = 'none';
  g.restore();
  inkLine(g, pts, st.line, 4.2, .8);
  return grain(c, .02);
}
function leafCanvas(st, serr, lobes = 0) {
  const W = 256, H = 512, c = mk(W, H), g = c.getContext('2d'), n = 110, right = [], left = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n, lob = lobes && u > .42 && u < .66 ? 1 - .34 * Math.sin((u - .42) / .24 * Math.PI) : 1, w = Math.pow(Math.sin(Math.PI * Math.min(1, Math.pow(u, .82) * .985 + .005)), .9) * (1 - .12 * u) * lob;
    const tooth = serr ? serr * (Math.pow((u * 17) % 1, .6) - .5) * (u < .93 ? 1 : 0) : 0;
    right.push([W / 2 + (w * .46 + tooth * w) * W, H * (1 - u * .97) - 6]); left.push([W / 2 - (w * .46 + tooth * w) * W, H * (1 - u * .97) - 6]);
  }
  const pts = [...right, ...left.reverse()];
  g.save(); g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); g.closePath(); g.clip();
  const l = g.createLinearGradient(0, H, W, 0); l.addColorStop(0, st.dark); l.addColorStop(.6, st.mid); l.addColorStop(1, st.light); g.fillStyle = l; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 40; i++) blob(g, R(0, W), R(0, H), R(24, 90), R() < .5 ? st.light : st.dark, R(.15, .4));
  g.fillStyle = rgba(st.dark, .22); g.fillRect(0, 0, W / 2, H);
  const mid = []; for (let i = 0; i <= 30; i++) { const t = i / 30; mid.push([W / 2 + Math.sin(t * 2.4) * 6, H * (1 - t * .93)]); } inkLine(g, mid, st.vein, 4, .75);
  for (let y = H * .86; y > H * .16; y -= H * .095) for (const d of [-1, 1]) { const q = []; for (let i = 0; i <= 14; i++) { const t = i / 14; q.push([W / 2 + d * t * W * .42, y - t * H * .085 - Math.sin(t * Math.PI) * 10]); } inkLine(g, q, st.vein, 2.2, .45); }
  for (let i = 0; i < 90; i++) { const x = R(0, W), y = R(0, H); g.strokeStyle = rgba(R() < .5 ? st.light : st.dark, R(.1, .3)); g.lineWidth = R(2, 6); g.lineCap = 'round'; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (x - W / 2) * .2, y - R(14, 40)); g.stroke(); }
  g.restore();
  inkLine(g, pts, st.line, 3.4, .85);
  return grain(c, .06);
}
function barkCanvas(st) {
  const W = 256, H = 1024, c = mk(W, H), g = c.getContext('2d');
  g.fillStyle = st.base; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 150; i++) { const x = R(0, W), y = R(0, H), r = R(20, 80), col = R() < .5 ? st.light : st.dark, a = R(.18, .45); for (const dx of [-W, 0, W]) blob(g, x + dx, y, r, col, a); }
  for (let i = 0; i < 170; i++) { let x = R(0, W), y = R(0, H); const q = [[x, y]]; for (let k = 0; k < 8; k++) { x += R(-3, 3); y += R(8, 20); q.push([x, y]); } inkLine(g, q, R() < .65 ? st.dark : st.light, R(1.2, 3.6), R(.18, .5)); }
  if (st.dash) for (let i = 0; i < 70; i++) { const x = R(0, W), y = R(0, H), q = []; for (let k = 0; k <= 6; k++) q.push([x + k * 7, y + Math.sin(k) * 2]); inkLine(g, q, st.dash, R(3, 6), R(.35, .65)); }
  if (st.moss) for (let i = 0; i < 260; i++) blob(g, R(0, W), R(0, H), R(3, 11), st.moss, R(.25, .7));
  return grain(c, .08);
}

const PAL = {
  peach: {   // 櫻
    shape: 'sakura', line: '#c26a86',
    petals: [{ stops: [[0, '#eda0b6'], [.28, '#fbd9e2'], [.7, '#fdecef'], [1, '#fff8f7']], light: '#ffffff', shade: '#eec0d2', core: '#dc7898', vein: '#d9859f', rim: '#ffffff', line: '#cc8a9e', k: .55 }, { stops: [[0, '#e892ab'], [.3, '#f9d0dc'], [.72, '#fce6ea'], [1, '#fff3f3']], light: '#fffafa', shade: '#e6b4cc', core: '#d36e90', vein: '#d27c98', rim: '#fffafa', line: '#c47f94', k: .55 }],
    bark: { base: '#7d5a57', light: '#b8968c', dark: '#4a302f', dash: '#d3b3a4' }, green: '#8d9a62', edge: '#4b2f30',
    leaf: { dark: '#66784a', mid: '#8f9e5e', light: '#c2b878', vein: '#e3dfae', line: '#56603a' }, serr: .05,
    sepal: { dark: '#8c4356', mid: '#b4647004', light: '#c98a7c', vein: '#e0b0a0', line: '#74364a' },
  },
  peony: {
    shape: 'peony',
    petals: [{ stops: [[0, '#b04a75'], [.45, '#e794b0'], [1, '#fce3e8']], light: '#fff0f3', shade: '#c8658f', core: '#8c2a58', vein: '#a8416c', rim: '#ffeef2', line: '#ad5274' }, { stops: [[0, '#a83c6a'], [.5, '#df7c9e'], [1, '#f8ced9']], light: '#fde3ea', shade: '#b84d7c', core: '#822050', vein: '#983460', rim: '#fde6ec', line: '#9c4468' }, { stops: [[0, '#b8507a'], [.4, '#eea6bc'], [1, '#fff0f0']], light: '#ffffff', shade: '#d37a9c', core: '#93305c', vein: '#b04c74', rim: '#ffffff', line: '#b55e7e' }],
    bark: { base: '#83945f', light: '#c2c48a', dark: '#4f6040' }, green: '#83945f', edge: '#3f4e31',
    leaf: { dark: '#48664c', mid: '#6f9066', light: '#a9b880', vein: '#d2dab0', line: '#3a5038' }, serr: .02, lobes: 1,
    sepal: { dark: '#4c6a44', mid: '#749058', light: '#a4b87a', vein: '#d2dab0', line: '#3e5434' },
  },
  hydra: {
    shape: 'hydra',
    petals: [['#8e9bd8', '#b5c2f0', '#e6edff', '#7a84c4'], ['#9b8ccd', '#c3b4ea', '#efe8ff', '#8875b8'], ['#77a4d2', '#a9cbec', '#e4f3ff', '#6490c0'], ['#a79ddb', '#cdc8f4', '#f5f3ff', '#8d86c4']].map(([a, b, c, d]) => ({ stops: [[0, a], [.5, b], [1, c]], light: '#f8faff', shade: a, core: d, vein: d, rim: '#f4f7ff', line: d })),
    bark: { base: '#6c8a6c', light: '#a9bf98', dark: '#3f5a4c' }, green: '#6c8a6c', edge: '#2f463c',
    leaf: { dark: '#2f5652', mid: '#4f7e70', light: '#8cac90', vein: '#c4dcc8', line: '#284440' }, serr: .07,
    sepal: { dark: '#3f665a', mid: '#628a70', light: '#94b096', vein: '#c4dcc8', line: '#304c42' },
  },
  plum: {
    shape: 'plum',
    petals: [{ stops: [[0, '#e9b0b4'], [.24, '#fbe8e2'], [.55, '#fdf6ee'], [1, '#fffcf5']], light: '#fffef8', shade: '#dccfdc', core: '#d98a96', vein: '#d3a4ac', rim: '#fffef9', line: '#a98c98', k: .42 }, { stops: [[0, '#e6a4ac'], [.28, '#f8ded9'], [.62, '#fcf1e9'], [1, '#fffaf2']], light: '#fffaf4', shade: '#d2c4da', core: '#d07c8c', vein: '#cc98a4', rim: '#fffcf6', line: '#a08494', k: .42 }],
    bark: { base: '#5b4844', light: '#9a8780', dark: '#2e2224', moss: '#8f9478' }, green: '#76805c', edge: '#2a1d20',
    leaf: { dark: '#55603e', mid: '#7d8656', light: '#aaa878', vein: '#d8d6aa', line: '#444c32' }, serr: .03,
    sepal: { dark: '#6c2f3c', mid: '#94485a', light: '#b8707a', vein: '#d8a0a4', line: '#56222e' },
  },
};
PAL.peach.sepal.mid = '#aa5c68';

export function painter({ THREE, scene, kind, V }) {
  const P = PAL[kind];
  const tex = c => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  const mat = (map, self = .62, o = {}) => new THREE.MeshLambertMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: self * .72, color: new THREE.Color(1, 1, 1).multiplyScalar(.6), side: THREE.DoubleSide, alphaTest: .5, ...o });
  const petalMats = [];
  P.petals.forEach(st => { for (let i = 0; i < 3; i++) petalMats.push(mat(tex(petalCanvas(P.shape, st)))); });
  const leafMat = mat(tex(leafCanvas(P.leaf, P.serr, P.lobes)), .62), sepalMat = mat(tex(leafCanvas(P.sepal, 0)), .62);
  const barkT = tex(barkCanvas(P.bark)); barkT.wrapS = barkT.wrapT = THREE.RepeatWrapping;
  const barkMat = mat(barkT, .5, { alphaTest: 0, side: THREE.FrontSide });
  const greenT = tex(barkCanvas({ base: P.green, light: '#d6d8a4', dark: '#56663a' })); greenT.wrapS = greenT.wrapT = THREE.RepeatWrapping;
  const greenMat = mat(greenT, .65, { alphaTest: 0, side: THREE.FrontSide });
  const edgeMat = new THREE.MeshBasicMaterial({ color: P.edge, side: THREE.BackSide });

  /** 曲面薄片：u 沿長度、v 橫向；輪廓交給貼圖的透明度 */
  function sheet(L, Wd, cup, curl, wave = 0, nu = 22, nv = 16) {
    const pos = [], uv = [], idx = [], ph = R(0, 6), tw = R(-.06, .06);
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
      const u = i / nu, v = j / nv * 2 - 1;
      pos.push(v * Wd / 2, u * L, L * (curl * u * u + cup * v * v * (.3 + .7 * Math.sin(Math.PI * Math.min(1, u * .8))) + wave * Math.sin(v * 7 + ph) * u * u + tw * v * u));
      uv.push(j / nv, u);
    }
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = i * (nv + 1) + j, b = a + nv + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
  }
  const softTex = (stops) => { const c = mk(128, 128), g = c.getContext('2d'), l = g.createRadialGradient(64, 64, 0, 64, 64, 64); stops.forEach(([o, col, a]) => l.addColorStop(o, rgba(col, a))); g.fillStyle = l; g.fillRect(0, 0, 128, 128); return tex(c); };
  const disc = (map, size, z) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false })); m.position.z = z; m.renderOrder = 2; return m; };

  const coreTex = softTex(kind === 'plum' ? [[0, '#b9667a', .85], [.35, '#e8a2a8', .55], [1, '#f4c8c4', 0]] : kind === 'peach' ? [[0, '#b84a70', .9], [.35, '#e07c9c', .55], [1, '#f4b4c4', 0]] : [[0, '#e0a640', .75], [.4, '#c65a82', .4], [1, '#c65a82', 0]]);
  const antherCols = { peach: ['#e9bd58', '#d99a48'], plum: ['#e8b850', '#d8923e', '#b5626a'], peony: ['#f4cc62', '#e6a640'], hydra: ['#ece4c8'] }[kind].map(c => new THREE.MeshBasicMaterial({ color: c }));
  const filMat = new THREE.MeshBasicMaterial({ color: { peach: '#d67f9a', plum: '#b9737f', peony: '#dca850', hydra: '#cfd8f6' }[kind] });
  function stamens(heart, r, n, lo, hi, h0, h1) {
    const ball = new THREE.SphereGeometry(r * .022, 12, 8);
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2 + R(-.3, .3), d = R(lo, hi) * r, h = R(h0, h1) * r, bend = R(-.12, .12);
      const c = new THREE.CubicBezierCurve3(V(0, 0, 0), V(Math.cos(a + bend) * d * .2, Math.sin(a + bend) * d * .2, h * .6), V(Math.cos(a - bend) * d * .7, Math.sin(a - bend) * d * .7, h * 1.05), V(Math.cos(a) * d, Math.sin(a) * d, h));
      heart.add(new THREE.Mesh(new THREE.TubeGeometry(c, 14, r * .0065, 6), filMat));
      const s = new THREE.Mesh(ball, antherCols[i % antherCols.length]); s.position.copy(c.v3); s.scale.set(R(.7, 1.25), R(.7, 1.25), R(.8, 1.4)); heart.add(s);
    }
  }
  const LAYERS = {
    peach: [{ n: 5, off: 0, len: 1.02, wid: 1.02, cup: .17, curl: .12, z: 0, closed: 1.42, open: .26, m: 0 }],
    plum: [{ n: 5, off: 0, len: .9, wid: 1.08, cup: .24, curl: .16, z: 0, closed: 1.45, open: .3, m: 0 }],
    peony: [{ n: 7, off: 0, len: 1.04, wid: 1.02, cup: .2, curl: .1, z: -.02, closed: 1.45, open: .12, m: 0 }, { n: 8, off: .4, len: .9, wid: .86, cup: .22, curl: .12, z: .02, closed: 1.48, open: .4, m: 1 }, { n: 8, off: .1, len: .74, wid: .72, cup: .26, curl: .12, z: .06, closed: 1.5, open: .7, m: 0 }, { n: 7, off: .55, len: .57, wid: .58, cup: .3, curl: .1, z: .09, closed: 1.52, open: .98, m: 2 }, { n: 6, off: .2, len: .42, wid: .46, cup: .34, curl: .06, z: .11, closed: 1.55, open: 1.2, m: 1 }],
  };
  function flower(Rr, bud = false) {
    const g = new THREE.Group(); let setOpen;
    if (kind === 'hydra') {
      const cells = [], big = Rr > .5, n = big ? 74 : 40, geo = [0, 1, 2].map(() => sheet(Rr * .24, Rr * .24, .26, .2, 0, 8, 8));
      const add = (i, count, rad, m0, scale) => {
        const y = 1 - (i + .5) / count * 1.5, q = Math.sqrt(Math.max(0, 1 - y * y)), a = i * 2.39996 + m0, dir = V(Math.cos(a) * q, Math.sin(a) * q, y).normalize();
        const cell = new THREE.Group(); cell.position.copy(dir).multiplyScalar(Rr * rad * R(.9, 1.1)); cell.quaternion.setFromUnitVectors(V(0, 0, 1), dir); cell.rotateZ(R(0, 1.6));
        const m = petalMats[(Math.floor((dir.x + 1.3 * dir.y + 3) * 1.7) % 4) * 3 + i % 3];   // 顏色成片漸變，不是雜點
        for (let k = 0; k < 4; k++) { const s = new THREE.Group(); s.rotation.z = k * Math.PI / 2 + R(-.12, .12); const p = new THREE.Mesh(geo[(i + k) % 3], m); p.rotation.x = R(.08, .34); p.position.z = k * Rr * .002; s.add(p); cell.add(s); }
        const dot = new THREE.Mesh(new THREE.SphereGeometry(Rr * .015, 10, 8), antherCols[0]); dot.position.z = Rr * .045; cell.add(dot);
        g.add(cell); cells.push({ cell, size: R(.86, 1.12) * scale, d: (1 - y) * .3 + R(0, .08), home: cell.position.clone() });
      };
      for (let i = 0; i < n; i++) add(i, n, .68, 0, 1);
      for (let i = 0; i < n * .5; i++) add(i, Math.ceil(n * .5), .47, 1.3, 1.1);   // 內層補滿空隙
      setOpen = o => cells.forEach(c => { const k = clamp((o - c.d * .7) / .45); c.cell.scale.setScalar(Math.max(.001, c.size * (.32 + .68 * smooth(k)))); c.cell.position.copy(c.home).multiplyScalar(.6 + .4 * k); });
    } else {
      const pivots = [];
      LAYERS[kind].forEach((ly, li) => {
        for (let i = 0; i < ly.n; i++) {
          const spin = new THREE.Group(); spin.rotation.z = i / ly.n * Math.PI * 2 + ly.off + R(-.1, .1); spin.position.z = ly.z * Rr + i * Rr * .004;
          const piv = new THREE.Group(), m = new THREE.Mesh(sheet(Rr * ly.len * R(.94, 1.06), Rr * ly.wid * R(.95, 1.06), ly.cup, ly.curl, kind === 'peony' ? .035 : .008), petalMats[(ly.m * 3 + (i % 3)) % petalMats.length]);
          piv.add(m); spin.add(piv); g.add(spin); pivots.push({ piv, ly, j: R(-.09, .09), d: li * .09 + i * .014 });
        }
      });
      const heart = new THREE.Group(); g.add(heart);
      heart.add(disc(coreTex, Rr * (kind === 'peony' ? .45 : .62), Rr * .07));
      if (kind === 'plum') stamens(heart, Rr, 26, .1, .56, .3, .62);
      else if (kind === 'peach') stamens(heart, Rr, 20, .1, .42, .24, .46);
      else stamens(heart, Rr, 34, .04, .26, .28, .5);
      pivots.forEach((p, i) => p.d = i / pivots.length * .6);   // 一瓣接一瓣
      setOpen = o => { for (const p of pivots) { const k = smooth((o - p.d) / .4); p.piv.rotation.x = p.ly.closed + (p.ly.open + p.j - p.ly.closed) * k; p.piv.scale.setScalar(.72 + .28 * k); } heart.scale.setScalar(Math.max(.001, smooth((o - .35) / .65))); };
    }
    for (let i = 0; i < 5; i++) { const spin = new THREE.Group(); spin.rotation.z = i / 5 * Math.PI * 2 + .6; const s = new THREE.Mesh(sheet(Rr * .46, Rr * .2, .12, -.2, 0, 8, 6), sepalMat); s.rotation.x = bud ? 1.0 : .1; s.position.z = -.1 * Rr; spin.add(s); g.add(spin); }
    const hip = new THREE.Mesh(new THREE.SphereGeometry(Rr * .1, 20, 14), greenMat); hip.position.z = -Rr * .08; hip.scale.z = 1.3; g.add(hip);
    g.userData.open = setOpen; setOpen(bud ? 0 : 1); return g;
  }

  /** 嫩芽：三片合抱的花苞加兩片小葉，長在生長中的莖頂 */
  function sprout() {
    const g = new THREE.Group();   // 本地 +Y 朝生長方向
    for (let i = 0; i < 3; i++) { const spin = new THREE.Group(); spin.rotation.y = i * 2.1; const p = new THREE.Mesh(sheet(1, .72, .5, .1, 0, 10, 8), petalMats[i]); p.rotation.x = .28; p.position.y = .25; const q = new THREE.Group(); q.add(p); p.rotation.x = .2; p.position.z = -.14; spin.add(q); g.add(spin); }
    for (let i = 0; i < 4; i++) { const spin = new THREE.Group(); spin.rotation.y = i * 1.57 + .4; const s = new THREE.Mesh(sheet(i % 2 && kind !== 'plum' ? 1.25 : .7, i % 2 && kind !== 'plum' ? .55 : .36, .25, .12, 0, 10, 6), i % 2 && kind !== 'plum' ? leafMat : sepalMat); s.rotation.x = i % 2 ? .55 : .22; s.position.z = .1; spin.add(s); g.add(spin); }
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(.2, 20, 14), greenMat); bulb.position.y = .16; bulb.scale.y = 1.5; g.add(bulb);
    return g;
  }

  const tube = (seg, sides) => {
    const g = new THREE.BufferGeometry(), n = (seg + 1) * (sides + 1), idx = [];
    for (let i = 0; i < seg; i++) for (let j = 0; j < sides; j++) { const a = i * (sides + 1) + j, b = a + sides + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    for (const [k, s] of [['position', 3], ['normal', 3], ['uv', 2]]) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(n * s), s)); g.setIndex(idx); return g;
  };
  function stem(points, r0, r1, thin, noTip) {
    const curve = new THREE.CatmullRomCurve3(points), seg = 96, sides = 18, fr = curve.computeFrenetFrames(seg, false), len = curve.getLength();
    const a = tube(seg, sides), b = tube(seg, sides), m = new THREE.Mesh(a, thin ? greenMat : barkMat), e = new THREE.Mesh(b, edgeMat), tip = sprout();
    m.frustumCulled = e.frustumCulled = false;
    const cap = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), noTip && !thin ? barkMat : greenMat); scene.add(m, e, tip, cap);   // 圓頭收尾，不露出切口
    const ph = R(0, 6), fat = thin ? 1 : 1.12;
    function grow(k, keep) {
      m.visible = e.visible = cap.visible = k > .002; tip.visible = !noTip && k > .002 && (k < .995 || keep);   // 末端沒有花的枝，保留葉芽收尾 
      for (let i = 0; i <= seg; i++) {
        const t = i / seg * k, p = curve.getPointAt(t), x = t * seg, i0 = Math.min(seg - 1, Math.floor(x)), f = x - i0;
        const N = fr.normals[i0].clone().lerp(fr.normals[i0 + 1], f).normalize(), B = fr.binormals[i0].clone().lerp(fr.binormals[i0 + 1], f).normalize();
        const taper = k < .999 ? .3 + .7 * smooth((k - t) * len / .9) : 1;
        const r = (r1 + (r0 - r1) * Math.pow(1 - t, 1.5)) * fat * (noTip && !thin ? .38 + .62 * smooth(k) : 1) * (1 + .35 * Math.pow(Math.max(0, 1 - t * len / .25), 2)) * (1 + (noTip ? .3 : 1) * (.07 * Math.sin(t * len * 9 + ph) + .04 * Math.sin(t * len * 23 + ph * 2))) * taper;
        for (let j = 0; j <= sides; j++) {
          const q = j / sides * Math.PI * 2, nx = N.x * Math.cos(q) + B.x * Math.sin(q), ny = N.y * Math.cos(q) + B.y * Math.sin(q), nz = N.z * Math.cos(q) + B.z * Math.sin(q), v = i * (sides + 1) + j;
          a.attributes.position.setXYZ(v, p.x + nx * r, p.y + ny * r, p.z + nz * r); a.attributes.normal.setXYZ(v, nx, ny, nz); a.attributes.uv.setXY(v, j / sides, t * len * .7);
          const o = r + Math.min(.007, r * .2) + .0015; b.attributes.position.setXYZ(v, p.x + nx * o, p.y + ny * o, p.z + nz * o);
        }
      }
      { const r = (r1 + (r0 - r1) * Math.pow(1 - k, 1.5)) * fat * (noTip && !thin ? .38 + .62 * smooth(k) : 1) * (k < .999 ? .3 : 1); cap.position.copy(curve.getPointAt(k)); cap.scale.setScalar(r * 1.04); }
      for (const g of [a, b]) g.attributes.position.needsUpdate = true; a.attributes.normal.needsUpdate = a.attributes.uv.needsUpdate = true;
      if (tip.visible) { const d = curve.getTangentAt(k), r = (r1 + (r0 - r1) * Math.pow(1 - k, 1.5)) * fat * .3; tip.position.copy(curve.getPointAt(k)).addScaledVector(d, -r); tip.quaternion.setFromUnitVectors(V(0, 1, 0), d); tip.scale.setScalar((thin ? .06 : .1 + r0 * 1.5) * smooth(k / .15) * (1 - .35 * smooth((k - .85) / .15))); }
    }
    return { curve, grow };
  }
  const leaf = (L, W) => new THREE.Mesh(sheet(L, W, .2, R(.1, .34), .03, 18, 10), leafMat);
  const fall = i => new THREE.Mesh(sheet(.16, .14, .28, .22, 0, 8, 8), petalMats[i % petalMats.length]);
  return { flower, stem, leaf, fall, tex, barkMat };
}
