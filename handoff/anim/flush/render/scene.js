// 桐花順 3D 預覽：window.render(秒) 會畫出那一刻；全部由時間算出，可任意跳格。
import * as THREE from 'three';
import { THEMES } from './themes.js';
import { sakura } from './sakura.js';
import { painter } from './paint.js';
import { ground, picnic } from './ground.js';
import { sakuraTree } from './tree.js';
THEMES.peach = sakura(THEMES.peach);

const q = new URLSearchParams(location.search), kind = q.get('k') || 'peach', T = THEMES[kind], DUR = 6.6;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ease = t => { t = clamp(t); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
let seed = 11; const rnd = (a = 0, b = 1) => { seed = (seed * 16807) % 2147483647; return a + (b - a) * seed / 2147483647; };
const canvas = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); return c; };
const tex = c => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };

const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('c'), antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(devicePixelRatio); renderer.localClippingEnabled = true; renderer.setSize(innerWidth, innerHeight, false);
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, .05, 120);
scene.add(new THREE.HemisphereLight(T.light.sky, T.light.ground, T.light.hemi));
const sun = new THREE.DirectionalLight(T.light.sun, T.light.dir); sun.position.set(3, 6, 4); scene.add(sun);


const bg = document.getElementById('bg'); bg.src = `./bg_${kind}.webp`; await bg.decode();
const BG = { hy: { peach: .50, peony: .64, hydra: .59, plum: .61 }[kind], s: 1.22 };
/* ───── 牌 ───── */
const faces = await new Promise(r => { const i = new Image(); i.onload = () => r(i); i.src = './faces.webp'; });
const cardTex = id => tex(canvas(256, 358, (g, w, h) => {
  const i = [...'CDHS'].flatMap(s => [...'A23456789TJQK'].map(r => r + s)).indexOf(id), cw = faces.width / 11, ch = faces.height / 5;
  g.beginPath(); g.roundRect(1, 1, w - 2, h - 2, 20); g.fillStyle = T.cardPaper; g.fill(); g.clip();
  g.drawImage(faces, (i % 11) * cw, Math.floor(i / 11) * ch, cw, ch, 0, 0, w, h);
  g.strokeStyle = '#8d7b62'; g.lineWidth = 4; g.beginPath(); g.roundRect(2, 2, w - 4, h - 4, 19); g.stroke();
}));
const ZOFF = kind === 'peach' ? .95 : .72;
const cardPos = k => V(k * .74, .012 + (k + 2) * .004, .55 + k * k * .05 + ZOFF);
const cardMeshes = [], shadowMeshes = [];
['3', '4', '5', '6', '7'].forEach((r, i) => {
  const k = i - 2, m = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.61), new THREE.MeshBasicMaterial({ map: cardTex(r + T.suit), transparent: true, alphaTest: .3, color: T.cardTint }));
  m.rotation.set(-Math.PI / 2, 0, -k * .09); m.position.copy(cardPos(k)); scene.add(m); cardMeshes.push(m);
  const sh = new THREE.Mesh(new THREE.PlaneGeometry(1.27, 1.73), new THREE.MeshBasicMaterial({ map: tex(canvas(128, 160, (g) => { g.filter = 'blur(4px)'; g.fillStyle = 'rgba(14,16,20,.62)'; g.beginPath(); g.roundRect(12, 12, 104, 136, 10); g.fill(); })), transparent: true, depthWrite: false }));
  sh.rotation.copy(m.rotation); sh.position.copy(m.position).add(V(.02, -.003, .025)); scene.add(sh); shadowMeshes.push(sh);
});

const P = painter({ THREE, scene, kind, V });
const face = (obj, dir) => obj.quaternion.setFromUnitVectors(V(0, 0, 1), dir.clone().normalize());
const onCard = (x, z) => [-2, -1, 0, 1, 2].some(k => Math.abs(x - cardPos(k).x) < .7 && Math.abs(z - cardPos(k).z) < .95) || (kind === 'peach' && Math.abs(x) < 2.2 && z > -2.4 && z < -.3);
const G = ground({ THREE, scene, kind, V, tex: P.tex, flat: onCard });
const faceFigures = kind === 'peach' ? await picnic({ THREE, scene, tex: P.tex, camera }, G) : null;

/* ───── 植株：從牌所在的地面長出來 ───── */
let stems = [], blooms = [], leaves = [], tree = null, F, rootPos, treeShade, trunkShade;
const addBloom = b => { const g = P.flower(b.R, b.bud); g.position.copy(b.at); face(g, V(...b.dir)); g.rotateZ(b.roll ?? rnd(0, 6)); scene.add(g); blooms.push({ ...b, g }); };
if (kind === 'peach') {
  F = V(.12, 3.02, 1.95);
  tree = await sakuraTree({ THREE, scene, V, P, camera, hero: F });
  rootPos = V(0, 0, 0);
  addBloom({ at: F.clone(), R: .52, dir: [.05, .12, 1], t0: 2.85, len: 1.9, roll: .3 });
  [[-.5, .2, -.12, .34], [.52, .1, -.18, .33], [-.14, .56, -.3, .31], [.34, .46, -.2, .27], [-.42, -.3, -.08, .28], [.3, -.4, -.02, .26]].forEach(([x, y, z, rr], i) =>
    addBloom({ at: F.clone().add(V(x, y, z)), R: rr, dir: [x * .9, y * .7 + .1, .8], t0: 2.55 + i * .3, len: 1.0 }));
  [[-.62, .42, -.2], [.66, -.18, -.25], [.06, .78, -.35]].forEach(([x, y, z], i) => addBloom({ at: F.clone().add(V(x, y, z)), R: .14, bud: true, dir: [x, y, .6], t0: 2.4 + i * .2 }));
  trunkShade = G.shadow(0, .05, 2.0, 1.7, .55); treeShade = G.shadow(.2, -.1, 6.5, 4.6, .34, -8, -.001);
} else {
  const plant = T.plant({ V, cardPos: k => cardPos(k).sub(V(0, 0, ZOFF)) });   // 根在牌的上緣，不蓋住點數
  for (const s of plant.stems) s.pts = s.pts.map(p => p.y < .15 ? p : p.clone().setY(p.y + (T.lift ?? 1) * ease(p.y / .9)));
  // 時間拉長：主莖 .5–2.8 秒長高，主花在鏡頭到了之後才綻放
  for (const s of plant.stems) { s.t0 = .15 + s.t0 * 1.05; s.dur *= 1.22; }
  plant.blooms.forEach((b, i) => { if (i) b.t0 = 2.35 + (b.t0 - 1.4) * 1.6; else { b.t0 = 2.85; b.len = 1.95; } });
  plant.stems.forEach((s, i) => {   // 分枝等母枝長到接點才冒出來
    const a = s.pts[0]; if (a.y < .2) return;
    for (const q of plant.stems.slice(0, i)) {
      const c = new THREE.CatmullRomCurve3(q.pts); let best = 9, at = 0;
      for (let k = 0; k <= 80; k++) { const d = c.getPointAt(k / 80).distanceTo(a); if (d < best) { best = d; at = k / 80; } }
      if (best > .09) continue;
      let x = 0; while (x < 1 && ease(x) < at) x += .02;
      const t0 = q.t0 + q.dur * x + .02;
      if (t0 > s.t0) { const d = t0 - s.t0; s.dur = Math.max(.3, s.dur - d * .6); s.t0 = t0; }
      break;
    }
  });
  stems = plant.stems.map((s, i) => ({ ...s, keep: !s.color && !plant.blooms.some(b => b.stem === i && (b.s ?? 1) === 1), obj: P.stem(s.pts, s.r0, s.r1, !!s.color) }));
  for (const b of plant.blooms) addBloom({ ...b, at: (b.at || stems[b.stem].obj.curve.getPointAt(b.s ?? 1)).clone() });
  const leafAt = (p, tan, L, t0, low) => {
    const g = new THREE.Group(), m = P.leaf(L, L * Math.max(.42, T.leafRatio * 1.25));
    const side = low ? V(rnd(-1, 1), rnd(.2, .7), rnd(-1, .05)).normalize() : V(rnd(-1, 1), rnd(-.25, .7), rnd(-1, 1));
    if (!low) side.addScaledVector(tan, -side.dot(tan)).normalize().addScaledVector(tan, .5).normalize();
    g.quaternion.setFromUnitVectors(V(0, 1, 0), side); m.rotation.y = rnd(-1.2, 1.2); g.add(m); g.position.copy(p); scene.add(g); leaves.push({ g, t0 });
  };
  for (const l of plant.leaves) { if (l.s < .05) continue; const c = stems[l.stem].obj.curve; for (let i = 0; i < (l.n || 1); i++) leafAt(c.getPointAt(l.s), c.getTangentAt(l.s), l.L * 1.08 * rnd(.85, 1.15), stems[l.stem].t0 + stems[l.stem].dur * l.s * .9 + i * .1); }
  // 根部：矮葉叢（牡丹、繡球）、老根（梅）、接觸陰影
  stems.forEach((s, i) => {
    const a = s.pts[0]; if (a.y > .2) return;
    const base = V(a.x, 0, a.z);
    G.shadow(a.x, a.z + .04, .75, .55, .7, -4, .05);
    if (kind !== 'plum') for (let k = 0; k < 9; k++) leafAt(base.clone().add(V(rnd(-.15, .15), rnd(.05, kind === 'hydra' ? .75 : .6), rnd(-.3, -.05))), null, rnd(.42, .68), s.t0 + k * .07 + .1, true);
    for (let k = 0; k < (kind === 'plum' ? 5 : 3); k++) { const q = k * (kind === 'plum' ? 1.26 : 2.1) + i, r = rnd(.22, .42); stems.push({ t0: s.t0 - .1, dur: .6, keep: false, obj: P.stem([base.clone().add(V(0, .16, 0)), base.clone().add(V(Math.cos(q) * r * .4, .05, Math.sin(q) * r * .4)), base.clone().add(V(Math.cos(q) * r * .75, .025, Math.sin(q) * r * .75)), base.clone().add(V(Math.cos(q) * r, 0, Math.sin(q) * r))], s.r0 * .62, .006, !!s.color, true) }); }
  });
  if (kind === 'plum') stems.slice(0, plant.stems.length).forEach((s, i) => {   // 枝上再開滿小花與花苞
    if (s.r0 < .05) return;
    [.56, .72, .86].forEach((u, j) => { const p = s.obj.curve.getPointAt(u), side = (i + j) % 2 ? 1 : -1; addBloom({ at: p.clone().add(V(side * .09, .02, .1)), R: j === 1 ? .23 : .18, bud: j === 2 && i % 2 === 0, dir: [side * .6, .3, .9], t0: Math.max(s.t0 + s.dur * u, 2.3) + rnd(0, .9) }); });
  });
  F = blooms[0].at; rootPos = stems[plant.main].obj.curve.getPointAt(0);
}
const mainCurve = tree ? tree.trunkCurve : stems[0].obj.curve;

// 飄落花瓣與地上落瓣
const sources = blooms.filter(x => !x.bud).map(b => b.g.position).concat(tree ? tree.clumps.filter((_, i) => i % 7 === 0).map(c => c.p) : []);
const falls = Array.from({ length: tree ? 70 : T.falls }, (_, i) => {
  const m = P.fall(i); scene.add(m); if (tree) m.scale.setScalar(.75);
  return { m, from: sources[i % sources.length].clone().add(V(rnd(-.4, .4), rnd(-.1, .3), rnd(-.4, .4))), t0: rnd(3.2, 5.6), ph: rnd(0, 6), v: rnd(.5, .95), dx: rnd(-.35, .35), dz: rnd(-.25, .45) };
});

/* ───── 鏡頭：貼地的牌 → 沿莖／樹幹往上 → 花緣 → 繞花 → 拉遠。每個參數用單調三次插值，不會跳也不會衝過頭 ───── */
const orbitD = tree ? 2.25 : 2.3 * (T.dist || 1);
const top = mainCurve.getPointAt(1);
const at = k => mainCurve.getPointAt(k);
// [秒, 看的點, 方位角, 俯角, 距離, 看點在畫面的高度]
const KEYS = [
  [0.0, V(rootPos.x, .1, .75 + ZOFF * .7), 20, 27, 3.7, .60],
  [0.7, V(rootPos.x, .35, .55 + ZOFF * .5), 8, 19, 3.5, .60],
  [1.7, at(tree ? .66 : .55), -16, 6, tree ? 4.3 : 3.3, .46],
  [2.5, tree ? V(0, 2.75, .6) : at(.92), tree ? 14 : -8, -1, tree ? 4.4 : 3.2, .48],
  [3.1, F, 50, 0, orbitD, .50],
  [4.1, F, 0, 9, orbitD * .93, .50],
  [5.0, F, -48, 14, orbitD * 1.12, .50],
  [6.15, tree ? V(0, 3.0, 0) : V(0, 3.0, .4), 0, 5, tree ? 10.4 : 9.9, tree ? .398 : .408],
];
if (!tree) { KEYS[7][1] = V(0, 3.15, .4); }
function pchip(ts, ys, t) {
  const n = ts.length; if (t <= ts[0]) return ys[0]; if (t >= ts[n - 1]) return ys[n - 1];
  const h = i => ts[i + 1] - ts[i], d = i => (ys[i + 1] - ys[i]) / h(i);
  const m = i => { if (i === 0 || i === n - 1) return 0; const a = d(i - 1), b = d(i); if (a * b <= 0) return 0; const w1 = 2 * h(i) + h(i - 1), w2 = h(i) + 2 * h(i - 1); return (w1 + w2) / (w1 / a + w2 / b); };
  let i = 0; while (t > ts[i + 1]) i++;
  const u = (t - ts[i]) / h(i), u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * ys[i] + (u3 - 2 * u2 + u) * h(i) * m(i) + (-2 * u3 + 3 * u2) * ys[i + 1] + (u3 - u2) * h(i) * m(i + 1);
}
if (tree) { KEYS[0] = [0.0, V(0, .12, .7), 16, 22, 3.2, .56]; KEYS[1] = [0.7, V(0, .45, .5), 6, 17, 3.3, .56]; }
const TS = KEYS.map(k => k[0]), ch = f => { const ys = KEYS.map(f); return t => pchip(TS, ys, t); };
const [lx, ly, lz, az, el, dist, cy] = [ch(k => k[1].x), ch(k => k[1].y), ch(k => k[1].z), ch(k => k[2]), ch(k => k[3]), ch(k => k[4]), ch(k => k[5])];

const call = document.getElementById('call'), who = document.getElementById('who'), hand = document.getElementById('hand');
hand.style.color = T.accent;
window.DUR = DUR;
window.render = t => {
  const l = V(lx(t), ly(t), lz(t)), a = az(t) * Math.PI / 180, e = el(t) * Math.PI / 180, r = dist(t);
  camera.position.set(l.x + Math.sin(a) * Math.cos(e) * r, Math.max(.35, l.y + Math.sin(e) * r), l.z + Math.cos(a) * Math.cos(e) * r); camera.lookAt(l);
  camera.setViewOffset(innerWidth, innerHeight, 0, (.5 - cy(t)) * innerHeight, innerWidth, innerHeight);
  camera.updateMatrixWorld();

  if (tree) { tree.update(t); trunkShade.scale.setScalar(.12 + .88 * tree.girth(t)); treeShade.material.opacity = ease((t - 2.4) / 2); }
  for (const s of stems) s.obj.grow(ease((t - s.t0) / s.dur), s.keep);
  for (const b of blooms) {
    const k = ease((t - b.t0 + (b.len > 1.5 ? .5 : 0)) / .3), o = b.bud ? 0 : clamp((t - b.t0 - .15) / (b.len || 1));
    const far = tree ? ease((t - 5.15) / .9) : 0;
    b.g.position.copy(b.at); if (tree) { b.g.position.lerp(F, far * .65); b.g.position.z -= .55 * far; }
    b.g.visible = k > 0; b.g.scale.setScalar(Math.max(.001, k * (b.bud ? 1 : lerp(.62, 1, ease(o))) * (1 - .68 * far))); b.g.userData.open(o);
  }
  for (const q of leaves) { const k = ease((t - q.t0) / .55); q.g.visible = k > 0; q.g.scale.setScalar(Math.max(.001, k)); }
  for (const f of falls) {
    const u = t - f.t0; f.m.visible = u > 0;
    if (u > 0) { const y = f.from.y - f.v * u - .12 * u * u; f.m.position.set(f.from.x + f.dx * u + Math.sin(f.ph + u * 2.2) * .18, Math.max(.03, y), f.from.z + f.dz * u + Math.cos(f.ph + u * 1.7) * .14); if (y > .03) f.m.rotation.set(f.ph + u * 1.9, f.ph * 2 + u * 1.3, u * .8); else f.m.rotation.set(-1.45, 0, f.ph); }
  }
  faceFigures?.();

  // 背景原畫：地平線對齊 3D 相機的地平線，左右跟著方位角平移
  const fwd = V(-Math.sin(a), 0, -Math.cos(a)), far = camera.position.clone().addScaledVector(fwd, 500).project(camera), hs = (1 - far.y) / 2 * 100;
  const S = BG.s * 100, tyv = clamp(hs - BG.hy * S, 100 - S, 0), tx = Math.tanh(a) * (S - 100) / 2 / Math.tanh(1.1);
  bg.style.transform = `translate(${clamp(tx, -(S - 100) / 2, (S - 100) / 2)}vw, ${tyv}vh)`;
  const blur = 2.2 * ease((t - 2.4) / .8) * (1 - ease((t - 5.0) / .8));
  bg.style.filter = blur > .05 ? `blur(${blur.toFixed(2)}px)` : 'none';
  [[who, -1, 5.75], [hand, 1, 5.85]].forEach(([elx, d, t0]) => { const k = ease((t - t0) / .4); elx.style.opacity = k; elx.style.transform = `translateX(${(1 - k) * d * 60}vw)`; });
  renderer.render(scene, camera);
};
const pct = p => { const q = p.clone().project(camera); return [Math.round((q.x + 1) * 50), Math.round((1 - q.y) * 50)]; };
window.layout = () => ({ blooms: (tree ? tree.clumps.filter((_, i) => i % 6 === 0).map(c => ({ at: c.p, R: c.s * .5 })) : blooms.filter(b => !b.bud).map(b => ({ at: b.g.position, R: b.R }))).map(b => { const c = pct(b.at), e = pct(b.at.clone().add(V(0, b.R, 0))); return [c[0], c[1], c[1] - e[1]]; }), cards: [-2, 0, 2].map(k => [pct(cardPos(k).clone().add(V(0, 0, -.7)))[1], pct(cardPos(k).clone().add(V(0, 0, .7)))[1]]), call: [call.offsetTop / innerHeight * 100 | 0, (call.offsetTop + call.offsetHeight) / innerHeight * 100 | 0] });
// 四角順序：左上、右上、右下、左下（畫面像素）
window.quads = () => cardMeshes.map(m => { m.updateMatrixWorld(); return [[-.575, .805], [.575, .805], [.575, -.805], [-.575, -.805]].map(([x, y]) => { const q = V(x, y, 0).applyMatrix4(m.matrixWorld).project(camera); return [(q.x + 1) / 2 * innerWidth, (1 - q.y) / 2 * innerHeight]; }); });
window.sceneOnly = () => { [...cardMeshes, ...shadowMeshes].forEach(m => m.visible = false); call.style.visibility = 'hidden'; window.render(DUR); };
window.stats = () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles });
window.render(0); window.ready = true;

// ── 網頁版：影片不含牌與字；另外匯出每格牌的四角（360×640 座標）與沒被植株擋住的比例 ──
window.web = () => { call.style.display = 'none'; shadowMeshes.forEach(m => m.visible = false); };
const gl = renderer.getContext();
const count = () => { const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, px = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); let n = 0; for (let i = 0; i < px.length; i += 4) if (px[i] > 250 && px[i + 1] < 5 && px[i + 2] > 250 && px[i + 3] > 250) n++; return n; };
window.track = () => {
  const saved = cardMeshes.map(m => m.material), pure = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0, 1), side: THREE.DoubleSide, toneMapped: false });
  // 四角要全部在鏡頭前面才算得出透視
  const front = m => [[-.575, .805], [.575, .805], [.575, -.805], [-.575, -.805]].every(([x, y]) => V(x, y, 0).applyMatrix4(m.matrixWorld).applyMatrix4(camera.matrixWorldInverse).z < -.12);
  const quads = window.quads(), seen = [];
  const others = scene.children.filter(o => !cardMeshes.includes(o) && o.visible);
  for (const m of cardMeshes) {
    cardMeshes.forEach(c => c.visible = c === m); m.material = pure;
    renderer.render(scene, camera); const shown = count();
    others.forEach(o => o.visible = false); renderer.render(scene, camera); const all = count(); others.forEach(o => o.visible = true);
    seen.push(all ? Math.round(shown / all * 100) / 100 : 0);
  }
  cardMeshes.forEach((c, i) => { c.material = saved[i]; c.visible = false; }); renderer.render(scene, camera);
  return { q: quads.map((q, i) => front(cardMeshes[i]) ? q.flat().map(v => Math.round(v * 10) / 10) : 0), seen };
};
