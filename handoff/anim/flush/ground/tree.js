// 櫻花樹：嫩芽從地面抽高、變粗、分枝（所有枝梢都收成尖端，沒有截斷面）；
// 樹冠是分散的幾團花，有前後層次；花簇直接用背景原畫裁下的手繪櫻花。
let seed = 4321; const R = (a = 0, b = 1) => { seed = (seed * 48271) % 2147483647; return a + (b - a) * seed / 2147483647; };
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ease = t => { t = clamp(t); return t * t * (3 - 2 * t); };
const stroke = (g, pts, col, w) => { g.strokeStyle = col; g.lineCap = 'round'; for (let i = 1; i < pts.length; i++) { g.lineWidth = w * Math.sin(Math.PI * (i - .5) / (pts.length - 1)) + .6; g.beginPath(); g.moveTo(...pts[i - 1]); g.lineTo(...pts[i]); g.stroke(); } };

function barkCanvas() {   // 手繪樹皮：直向裂紋、深淺色塊、少量橫皮孔
  const W = 512, H = 1024, c = mk(W, H), g = c.getContext('2d');
  g.fillStyle = '#76564f'; g.fillRect(0, 0, W, H);
  const wrap = f => { for (const dx of [-W, 0, W]) for (const dy of [-H, 0, H]) { g.save(); g.translate(dx, dy); f(); g.restore(); } };
  for (let i = 0; i < 130; i++) { const x = R(0, W), y = R(0, H), rx = R(14, 55), ry = R(40, 130), col = ['#8d6a60', '#62453f', '#9c7b6e', '#533a37', '#80605c'][i % 5]; wrap(() => { g.globalAlpha = .55; g.fillStyle = col; g.beginPath(); g.ellipse(x, y, rx, ry, R(-.12, .12), 0, 7); g.fill(); g.globalAlpha = 1; }); }
  for (let i = 0; i < 90; i++) { let x = R(0, W), y = R(0, H); const q = [[x, y]]; for (let k = 0; k < 9; k++) { x += R(-12, 12); y += R(14, 30); q.push([x, y]); } const w = R(3, 11); wrap(() => { stroke(g, q, '#3b2827', w); stroke(g, q.map(([a, b]) => [a + w * .9, b]), 'rgba(190,156,140,.7)', w * .45); }); }
  for (let i = 0; i < 55; i++) { const x = R(0, W), y = R(0, H), l = R(16, 46), q = [0, 1, 2, 3].map(k => [x + k * l / 3, y + Math.sin(k) * 2]); wrap(() => stroke(g, q, 'rgba(200,170,152,.75)', R(3, 6))); }
  return c;
}
/** 樹冠的底色塊：花瓣形筆觸疊出的不規則色塊（不是圓球、不是小點） */
function massCanvas() {
  const c = mk(512, 512), g = c.getContext('2d');
  const dab = (x, y, r, col) => { g.save(); g.translate(x, y); g.rotate(R(0, 6.28)); g.fillStyle = col; g.beginPath(); g.moveTo(-r, 0); g.bezierCurveTo(-r * .5, -r * .85, r * .7, -r * .7, r, -r * .1); g.lineTo(r * .78, 0); g.lineTo(r, r * .14); g.bezierCurveTo(r * .6, r * .75, -r * .5, r * .8, -r, 0); g.fill(); g.restore(); };
  const lobes = Array.from({ length: 6 }, () => [256 + R(-120, 120), 256 + R(-80, 80), R(55, 105)]);
  for (const [cols, n, dy, spread, rr] of [[['#cf9db4', '#d8a9bd'], 34, 22, 1.05, [20, 40]], [['#e8bfce', '#efcbd8'], 30, 0, .92, [18, 34]], [['#f7dfe6', '#fbeaef'], 14, -26, .7, [12, 26]]])
    for (const [x, y, r] of lobes) for (let i = 0; i < n; i++) { const a = R(0, 6.28), d = Math.sqrt(R()) * r * spread; dab(x + Math.cos(a) * d, y + Math.sin(a) * d * .8 + dy, R(...rr), cols[i % 2]); }
  return c;
}

export async function sakuraTree({ THREE, scene, V, P, camera, hero }) {
  const L = V(.45, .75, .5).normalize();
  const barkT = P.tex(barkCanvas()); barkT.wrapS = barkT.wrapT = THREE.RepeatWrapping;
  const soil = [new THREE.Plane(V(0, 1, 0), -.004)];
  const barkMat = new THREE.MeshBasicMaterial({ map: barkT, vertexColors: true, clippingPlanes: soil });
  const lineMat = new THREE.MeshBasicMaterial({ color: '#3c2628', side: THREE.BackSide, clippingPlanes: soil });
  // 樹幹高度與粗細隨時間：先抽高（細幼苗），再變粗
  const lenK = t => .033 + .967 * ease((t - .1) / 2.5);
  const girth = t => .09 + .91 * ease((t - .75) / 2.3);
  const limbs = [];
  function limb(pts, prof, t0, dur, o = {}) {
    const curve = new THREE.CatmullRomCurve3(pts), len = curve.getLength(), seg = o.seg || 48, sides = o.sides || 9, fr = curve.computeFrenetFrames(seg, false);
    const make = () => { const g = new THREE.BufferGeometry(), n = (seg + 1) * (sides + 1), idx = [];
      for (let i = 0; i < seg; i++) for (let j = 0; j < sides; j++) { const a = i * (sides + 1) + j, b = a + sides + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
      for (const [k, s] of [['position', 3], ['uv', 2], ['color', 3]]) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(n * s), s)); g.setIndex(idx); return g; };
    const a = make(), b = make(), m = new THREE.Mesh(a, barkMat), e = new THREE.Mesh(b, lineMat); m.frustumCulled = e.frustumCulled = false; scene.add(m, e);
    const radius = s => { let i = 1; while (i < prof.length - 1 && s > prof[i][0]) i++; const [s0, r0] = prof[i - 1], [s1, r1] = prof[i]; return r0 + (r1 - r0) * clamp((s - s0) / (s1 - s0)); };
    const ph = R(0, 6), col = new THREE.Color();
    const grow = t => {
      const k = o.k ? o.k(t) : ease((t - t0) / dur), G = girth(t);
      m.visible = e.visible = k > .004; if (!m.visible) return;
      const taper = (o.tip || .5) * (.35 + .65 * G);
      for (let i = 0; i <= seg; i++) {
        const s = i / seg * k, p = curve.getPointAt(s), x = s * seg, i0 = Math.min(seg - 1, Math.floor(x)), f = x - i0;
        const N = fr.normals[i0].clone().lerp(fr.normals[i0 + 1], f).normalize(), B = fr.binormals[i0].clone().lerp(fr.binormals[i0 + 1], f).normalize();
        const point = i === seg ? 0 : Math.pow(clamp((k - s) * len / taper), .75);   // 枝梢永遠是尖的
        const r = radius(s) * G * point * (o.both ? clamp(s * len / .16) : 1);
        for (let j = 0; j <= sides; j++) {
          const q = j / sides * Math.PI * 2, nx = N.x * Math.cos(q) + B.x * Math.sin(q), ny = N.y * Math.cos(q) + B.y * Math.sin(q), nz = N.z * Math.cos(q) + B.z * Math.sin(q), v = i * (sides + 1) + j;
          const ridge = 1 + (o.ridge || 0) * (.11 * Math.sin(q * 5 + s * len * 2.6 + ph) + .07 * Math.sin(q * 3 - s * len * 5.3));
          const rr = r * ridge;
          a.attributes.position.setXYZ(v, p.x + nx * rr, p.y + ny * rr, p.z + nz * rr);
          const lit = nx * L.x + ny * L.y + nz * L.z, tone = lit > .45 ? 1.28 : lit > -.1 ? .98 : .68, young = 1 - clamp((G - .09) / .5);   // 幼苗偏黃綠
          col.setRGB(tone * (1 - .12 * young), tone * (1 + .55 * young), tone * (1 - .2 * young));
          a.attributes.color.setXYZ(v, col.r, col.g, col.b);
          a.attributes.uv.setXY(v, j / sides * (o.wrap || 1), s * len * .45);
          const ol = rr + (rr > .001 ? Math.min(.012, rr * .22) + .002 : 0);
          b.attributes.position.setXYZ(v, p.x + nx * ol, p.y + ny * ol, p.z + nz * ol);
        }
      }
      a.attributes.position.needsUpdate = a.attributes.uv.needsUpdate = a.attributes.color.needsUpdate = b.attributes.position.needsUpdate = true;
    };
    const l = { curve, len, grow, radius, t0, dur, k: o.k || (t => ease((t - t0) / dur)) }; limbs.push(l); return l;
  }

  /* ── 樹幹（一路彎上樹梢，不在分岔處截斷） ── */
  const trunk = limb([V(0, -.1, 0), V(-.17, .45, .05), V(.08, .95, -.02), V(.2, 1.5, .03), V(-.04, 2.05, -.05), V(-.2, 2.7, -.02), V(-.02, 3.5, -.2), V(-.22, 4.25, -.2), V(.02, 4.95, -.15)],
    [[0, .52], [.04, .38], [.12, .29], [.38, .225], [.55, .165], [.75, .085], [1, .02]], 0, 0, { k: lenK, seg: 120, sides: 20, wrap: 2, ridge: 1, tip: .9 });
  const camPath = new THREE.CatmullRomCurve3([V(0, -.05, 0), V(-.16, .8, .03), V(.13, 1.65, -.04), V(-.02, 2.5, 0)]);
  const reach = s => { let t = 0; while (t < 4 && lenK(t) < s) t += .02; return t; };
  const bend = (a, b, k) => [a, a.clone().lerp(b, .3).add(V(R(-k, k), R(0, k * 1.4), R(-k, k))), a.clone().lerp(b, .65).add(V(R(-k, k), R(-k * .4, k), R(-k, k))), b];
  const branch = (from, s, to, r, k = .2, dur = 1.0, delay = 0) => { const t0 = Math.max(from === trunk ? reach(s) : from.t0 + from.dur * (s * .8 + .1), 0) + delay; return limb(bend(from.curve.getPointAt(s), to, k), [[0, r], [.45, r * .6], [1, .012]], t0, dur, { seg: 40, sides: 10, ridge: .6, tip: .4 }); };
  // 根：從樹幹底部斜插進土裡
  for (let i = 0; i < 6; i++) { const a = i / 6 * 6.28 + .5, r = R(.55, .8); limb([V(0, .22, 0), V(Math.cos(a) * .27, .035, Math.sin(a) * .27), V(Math.cos(a) * r * .65, -.005, Math.sin(a) * r * .65), V(Math.cos(a) * r * .9, -.07, Math.sin(a) * r * .9)], [[0, .17], [.5, .1], [1, .02]], 1.0 + i * .06, .9, { seg: 24, sides: 8, ridge: .5, tip: .35, both: true }); }
  const s0 = [.34, .42, .5, .58, .66];
  const main = [branch(trunk, .36, V(-1.85, 3.3, .1), .15, .24), branch(trunk, .45, V(1.8, 3.35, -.15), .145, .24), branch(trunk, .57, V(-1.15, 4.5, -.55), .11), branch(trunk, .66, V(1.05, 4.6, .05), .1),
    branch(trunk, .5, V(.35, 3.9, -1.25), .085), branch(trunk, .4, V(-.95, 3.5, .9), .08, .16), branch(trunk, .6, V(1.15, 3.95, .72), .07, .14)];

  /* ── 花團：大小、前後、明暗各不同，中間留空隙讓枝條透出 ── */
  const MASS = [   // [中心, 半徑 x,y, 明暗 0暗–1亮, 掛在哪根枝]
    [V(-1.85, 3.4, .15), .72, .5, .72, 0], [V(1.85, 3.45, -.1), .68, .52, .66, 1], [V(-1.12, 4.55, -.5), .72, .55, .7, 2], [V(1.08, 4.65, .05), .68, .5, .92, 3],
    [V(.02, 5.05, -.2), .62, .46, 1, -1], [V(.45, 3.95, -1.3), .9, .66, .2, 4], [V(-.75, 4.0, -1.1), .72, .55, .28, 2], [V(1.3, 3.0, -.8), .55, .4, .25, 1],
    [V(-1.0, 3.45, .9), .55, .4, .95, 5], [V(1.18, 3.95, .75), .55, .42, 1, 6], [V(-.2, 4.35, .35), .55, .4, .85, -1], [V(-2.35, 2.95, .25), .34, .28, .8, 0], [V(2.3, 2.9, .05), .34, .28, .7, 1]];
  const load = i => new Promise(r => { const im = new Image(); im.onload = () => r(im); im.src = `./sk${i}.png`; });
  const imgs = await Promise.all(Array.from({ length: 10 }, (_, i) => load(i)));
  const texs = imgs.map(im => { const t = new THREE.Texture(im); t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; t.anisotropy = 4; return t; }).concat([0, 1, 2].map(() => P.tex(massCanvas())));
  const sprites = [];
  const inHero = p => (p.z > .72 && p.distanceTo(hero) < 1.55) || p.z > 1.5;
  const put = (v, p, w, t0, light, roll, flip) => { const im = v < 10 ? imgs[v] : { width: 1, height: 1 }; if (inHero(p)) t0 = 5.05 + R(0, .5); sprites.push({ v, p, w, h: w * im.height / im.width, t0, light, roll, flip, ph: R(0, 6) }); };
  MASS.forEach(([c, rx, ry, light, bi], mi) => {
    const from = bi < 0 ? trunk : main[bi], born = bi < 0 ? reach(.82) : from.t0 + .3;
    // 穿過花團的細枝
    for (let j = 0; j < 4; j++) { const a = j * 1.7 + mi, to = c.clone().add(V(Math.cos(a) * rx * .95, Math.sin(a) * ry * .85, R(.05, .4))); const s = bi < 0 ? R(.82, .93) : R(.6, .9); branch(from, s, to, .034, .1, .6, .05); }
    for (let j = 0; j < 4; j++) { const p = c.clone().add(V(R(-.45, .45) * rx, R(-.35, .45) * ry, -.3 + R(-.2, .1))); put(10 + (mi + j) % 3, p, rx * R(1.25, 1.65), born + R(.25, .8), light * .9 + (p.y - c.y) * .25, R(-.5, .5), R() < .5 ? -1 : 1); }
    const n = Math.round(rx * ry * 40);
    for (let j = 0; j < n; j++) {
      const a = R(0, 6.28), d = Math.pow(R(), .6), x = Math.cos(a) * d * rx * 1.05, y = Math.sin(a) * d * ry * 1.05;
      const p = c.clone().add(V(x, y, (1 - d * d) * .3 + R(-.18, .14)));
      put([0, 3, 4, 8, 9, 0, 3, 4, 7][Math.floor(R(0, 9))], p, R(.42, .82) * (.75 + rx * .35), born + R(0, 1.2), light + (y / ry) * .26 + R(-.1, .1), R(-.7, .7), R() < .5 ? -1 : 1);
    }
    // 邊緣垂出來的小花枝
    for (let j = 0; j < 4; j++) { const a = R(0, 6.28), p = c.clone().add(V(Math.cos(a) * rx * 1.12, Math.sin(a) * ry * 1.1, R(-.1, .25))); put([1, 2, 5, 6, 7][Math.floor(R(0, 5))], p, R(.36, .55), born + R(.4, 1.3), light + .1, Math.cos(a) * -.4 + R(-.3, .3), Math.cos(a) < 0 ? 1 : -1); }
  });
  // 主花周圍：拉遠時才長出來，接上樹冠
  for (let j = 0; j < 16; j++) put([0, 3, 4, 9][j % 4], V(R(-.55, .75), R(2.75, 3.5), R(.75, 1.15)), R(.4, .68), 5.1, R(.7, 1), R(-.6, .6), R() < .5 ? -1 : 1);

  const geo = new THREE.PlaneGeometry(1, 1), groups = texs.map((map, v) => {
    const list = sprites.filter(s => s.v === v), m = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ map, alphaTest: v < 10 ? .42 : .5, side: THREE.DoubleSide }), list.length || 1);
    m.count = list.length; m.frustumCulled = false;
    list.forEach((s, i) => { const l = clamp(s.light, 0, 1.1); m.setColorAt(i, new THREE.Color().setRGB(.83 + .18 * l, .74 + .27 * l, .84 + .17 * l, THREE.SRGBColorSpace)); });
    scene.add(m); return { m, list };
  });

  /* ── 嫩葉：幼苗頂端兩三片，長成大樹後收掉 ── */
  const shoots = [];
  for (let i = 0; i < 3; i++) shoots.push({ tip: true, i, m: P.leaf(.34, .17) });
  for (let i = 0; i < 7; i++) shoots.push({ tip: false, i, s: .05 + i * .055, m: P.leaf(.3, .15) });
  for (const l of shoots) { const g = new THREE.Group(); g.add(l.m); l.g = g; scene.add(g); }
  const gc = mk(256, 160); { const g = gc.getContext('2d'); for (let i = 0; i < 60; i++) { const x = 128 + R(-80, 80), h = R(50, 140); stroke(g, [[x, 160], [x + (x - 128) * .2 + R(-8, 8), 160 - h * .55], [x + (x - 128) * .6 + R(-16, 16), 160 - h]], ['#7d9e46', '#a6c35c', '#c3d878', '#678a3a'][i % 4], R(5, 11)); } }
  const gg = new THREE.PlaneGeometry(1, .625); gg.translate(0, .3125, 0);
  const tufts = new THREE.InstancedMesh(gg, new THREE.MeshBasicMaterial({ map: P.tex(gc), alphaTest: .45, side: THREE.DoubleSide }), 46); tufts.frustumCulled = false; scene.add(tufts);
  const tuftAt = Array.from({ length: 46 }, (_, i) => ({ a: i * 2.39996, d: R(.75, 1.5), s: R(.16, .3), yaw: R(0, 3.14) }));
  const buds = [];
  for (const b of main) for (let i = 0; i < 3; i++) { const m = P.leaf(.2, .1), g = new THREE.Group(); g.add(m); scene.add(g); buds.push({ b, i, g, m }); }
  // 樹冠邊緣飄著的花瓣、樹下的落瓣
  const pc = mk(64, 64); { const g = pc.getContext('2d'); g.fillStyle = '#f9dce5'; g.strokeStyle = '#d99ab2'; g.lineWidth = 2; g.beginPath(); g.moveTo(32, 60); g.bezierCurveTo(4, 44, 6, 12, 24, 4); g.lineTo(32, 13); g.lineTo(40, 4); g.bezierCurveTo(58, 12, 60, 44, 32, 60); g.fill(); g.stroke(); }
  const petals = [];
  for (let i = 0; i < 110; i++) { const [c, rx, ry] = MASS[i % MASS.length], a = R(0, 6.28), d = R(1.05, 1.55); petals.push({ p: c.clone().add(V(Math.cos(a) * rx * d, Math.sin(a) * ry * d - R(0, .35), R(-.3, .5))), t0: 3.0 + R(0, 1.8), s: R(.06, .11), ph: R(0, 6) }); }
  for (let i = 0; i < 170; i++) { const a = R(0, 6.28), d = Math.sqrt(R()) * 2.3; petals.push({ p: V(Math.cos(a) * d, .014, Math.sin(a) * d * .75), t0: 3.4 + R(0, 2.2), s: R(.06, .1), ph: R(0, 6), ground: true }); }
  const pm = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ map: P.tex(pc), alphaTest: .5, side: THREE.DoubleSide }), petals.length); pm.frustumCulled = false; scene.add(pm);

  const d = new THREE.Object3D(), q = new THREE.Quaternion(), Z = V(0, 0, 1), Y = V(0, 1, 0);
  function update(t) {
    for (const l of limbs) l.grow(t);
    for (const { m, list } of groups) {
      list.forEach((s, i) => { const a = ease((t - s.t0) / .7); d.position.copy(s.p); d.position.y += (1 - a) * -.08; d.quaternion.copy(camera.quaternion).multiply(q.setFromAxisAngle(Z, s.roll + Math.sin(t * 1.3 + s.ph) * .025)); d.scale.set(Math.max(.001, s.w * a) * s.flip, Math.max(.001, s.h * a), 1); d.updateMatrix(); m.setMatrixAt(i, d.matrix); });
      m.instanceMatrix.needsUpdate = true;
    }
    const k = lenK(t), fadeY = 1 - ease((t - 1.65) / .6);
    for (const l of shoots) {
      let s = l.tip ? k : l.s; const show = fadeY * (l.tip ? 1 : ease((k - l.s) * 9));
      l.g.visible = show > .01; if (!l.g.visible) continue;
      const p = trunk.curve.getPointAt(s), tan = trunk.curve.getTangentAt(s), ang = l.i * (l.tip ? 2.1 : 2.4) + .4;
      const dir = V(Math.cos(ang), l.tip ? .9 - l.i * .25 : .45, Math.sin(ang) * .7).normalize();
      if (l.tip) p.addScaledVector(tan, -.03);
      l.g.position.copy(p); l.g.quaternion.setFromUnitVectors(Y, dir); l.m.rotation.y = -ang + 1.2; l.g.scale.setScalar(Math.max(.001, show * (l.tip ? .75 + .5 * ease(t / .9) : 1)));
    }
    tuftAt.forEach((g, i) => { const G = girth(t), r = (.04 + .43 * G) * g.d, sc = g.s * (.3 + .7 * G) * ease((t - .05) / .5); d.position.set(Math.cos(g.a) * r, 0, Math.sin(g.a) * r); d.rotation.set(0, g.yaw, 0); d.scale.setScalar(Math.max(.001, sc)); d.updateMatrix(); tufts.setMatrixAt(i, d.matrix); });
    tufts.instanceMatrix.needsUpdate = true;
    for (const l of buds) {
      const k = l.b.k(t), show = ease(k * 6) * (1 - ease((t - l.b.t0 - .7) / .5)); l.g.visible = show > .01; if (!l.g.visible) continue;
      const p = l.b.curve.getPointAt(k), tan = l.b.curve.getTangentAt(k), ang = l.i * 2.1;
      l.g.position.copy(p).addScaledVector(tan, -.04); l.g.quaternion.setFromUnitVectors(Y, V(Math.cos(ang) * .8, .5, Math.sin(ang) * .6).addScaledVector(tan, .7).normalize()); l.m.rotation.y = -ang + 1.2; l.g.scale.setScalar(Math.max(.001, show));
    }
    petals.forEach((p, i) => { const a = ease((t - p.t0) / .4); d.position.copy(p.p); if (p.ground) d.rotation.set(-Math.PI / 2, 0, p.ph); else { const u = Math.max(0, t - p.t0); d.position.x += Math.sin(p.ph + u * 1.4) * .12; d.position.y -= u * .08; d.rotation.set(p.ph + u * .9, p.ph * 2 + u * .7, p.ph + u * .5); } d.scale.setScalar(Math.max(.001, p.s * a)); d.updateMatrix(); pm.setMatrixAt(i, d.matrix); });
    pm.instanceMatrix.needsUpdate = true;
  }
  const clumps = sprites.filter(s => s.v < 10).map(s => ({ p: s.p, s: s.w, t0: s.t0 }));
  return { update, clumps, girth, trunkCurve: camPath };
}
