// 另外五種花：繡球（月下）、梅（水墨）、牡丹（工筆）、海棠（月下燈影）、山茶（水墨）
export function more({ silk, ridgeRing, billboards, table, grad, R, peach, cloudTex }) {
  const bell = (p, q = 1) => u => Math.pow(Math.sin(Math.PI * Math.min(1, Math.pow(u, q) * .96 + .02)), p);
  const petalTex = (canvas, [a, b, c], o = {}) => canvas(256, 256, (g, w, h) => {
    g.fillStyle = grad(g, 0, h, 0, 0, [[0, a], [.45, b], [1, c]]); g.fillRect(0, 0, w, h);
    if (o.wash) for (let i = 0; i < 30; i++) { const x = R(0, w), y = R(0, h), r = R(14, 60), l = g.createRadialGradient(x, y, 0, x, y, r), col = R() > .5 ? o.wash : '255,252,244'; l.addColorStop(0, `rgba(${col},.28)`); l.addColorStop(1, `rgba(${col},0)`); g.fillStyle = l; g.fillRect(x - r, y - r, r * 2, r * 2); }
    if (o.vein) { g.strokeStyle = o.vein; g.lineWidth = 1.5; for (let k = -4; k <= 4; k++) { g.beginPath(); g.moveTo(128, h); g.quadraticCurveTo(128 + k * 16, h * .6, 128 + k * 30, h * (.12 + Math.abs(k) * .05)); g.stroke(); } }
    if (o.edge) { g.strokeStyle = o.edge; g.lineWidth = o.lw || 7; g.strokeRect(1, 1, w - 2, h - 2); }
  });
  const leafTex = (canvas, [a, b], vein, edge) => canvas(128, 256, (g, w, h) => {
    g.fillStyle = grad(g, 0, h, 0, 0, [[0, a], [1, b]]); g.fillRect(0, 0, w, h);
    g.strokeStyle = vein; g.lineWidth = 3; g.beginPath(); g.moveTo(64, h); g.lineTo(64, 12); g.stroke(); g.lineWidth = 1.4;
    for (let y = 226; y > 40; y -= 30) for (const d of [-1, 1]) { g.beginPath(); g.moveTo(64, y); g.quadraticCurveTo(64 + d * 24, y - 16, 64 + d * 54, y - 36); g.stroke(); }
    if (edge) { g.strokeStyle = edge; g.lineWidth = 5; g.strokeRect(1, 1, w - 2, h + 20); }
  });
  const bark = (base, dark, light, n = 60) => canvas => canvas(64, 128, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < n; i++) { g.strokeStyle = R() > .45 ? dark : light; g.lineWidth = R(1, 4); const x = R(0, w), y = R(0, h); g.beginPath(); g.moveTo(x, y); g.lineTo(x + R(6, 24), y + R(-3, 3)); g.stroke(); }
  });
  const stamen = (n, lo, hi, h0, h1, fil, ant, thick = .008, dot = .032) => ({ THREE, heart, R: r, rnd, V, flat }) => {
    const f = flat(fil), a_ = flat(ant);
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2 + rnd(-.25, .25), d = rnd(lo, hi) * r, h = rnd(h0, h1) * r;
      const c = new THREE.QuadraticBezierCurve3(V(0, 0, 0), V(Math.cos(a) * d * .5, Math.sin(a) * d * .5, h * .7), V(Math.cos(a) * d, Math.sin(a) * d, h));
      heart.add(new THREE.Mesh(new THREE.TubeGeometry(c, 5, r * thick, 3), f));
      const s = new THREE.Mesh(new THREE.SphereGeometry(r * dot, 6, 5), a_); s.position.copy(c.getPoint(1)); heart.add(s);
    }
  };

  /* ── 背景零件 ── */
  const dome = ({ THREE, scene }, map) => scene.add(new THREE.Mesh(new THREE.SphereGeometry(45, 32, 20), new THREE.MeshBasicMaterial({ map, side: THREE.BackSide })));
  const soft = (canvas, rgb, inner = 0) => canvas(256, 256, g => { const l = g.createRadialGradient(128, 128, 128 * inner, 128, 128, 128); l.addColorStop(0, `rgba(${rgb},1)`); l.addColorStop(1, `rgba(${rgb},0)`); g.fillStyle = l; g.fillRect(0, 0, 256, 256); });
  const facing = (list, camera) => list.forEach(m => m.lookAt(camera.position.x, m.position.y, camera.position.z));
  function particles({ THREE, scene }, map, n, size, spread, seedy) {
    const list = Array.from({ length: n }, () => { const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, opacity: R(.35, .8) })); scene.add(m); return { m, x: R(-spread, spread), y: R(0, 8), z: R(-spread, spread), ph: R(0, 6) }; });
    return (t, camera, vy) => list.forEach(p => { const y = ((p.y + vy * t) % 8 + 8) % 8; p.m.position.set(p.x + Math.sin(p.ph + t) * .2, y, p.z + Math.cos(p.ph + t * .7) * .2); p.m.quaternion.copy(camera.quaternion); });
  }
  const night = (ctx, top, mid, low, opts) => {
    const { THREE, scene, canvas, tex } = ctx;
    dome(ctx, tex(canvas(1024, 512, (g, w, h) => { g.fillStyle = grad(g, 0, 0, 0, h, [[0, top], [.5, mid], [.72, low], [1, top]]); g.fillRect(0, 0, w, h); for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(226,236,255,${R(.15, .7)})`; g.fillRect(R(0, w), R(0, h * .55), 1.3, 1.3); } })));
    ridgeRing(ctx, 28, 12, 1.5, opts.far, 'rgba(16,24,48,0)', 'rgba(150,176,226,.3)', [[3, .24, 1], [8, .1, 2], [15, .04, 0]]);
    const mist = tex(cloudTex(canvas, opts.mist, null));
    const clouds = billboards(ctx, mist, [[-4, .7, -8, 14, 4, .5], [7, 1.4, -6, 12, 3.4, .42], [-9, 2.2, 2, 12, 3.4, .42], [9, .9, 6, 12, 3.4, .36], [1, 4.8, -13, 14, 4, .3], [-3, .4, 9, 13, 3, .3]]);
    const felt = table(ctx, canvas(1024, 1024, (g, w, h) => { g.fillStyle = opts.water; g.fillRect(0, 0, w, h); g.strokeStyle = 'rgba(176,200,246,.16)'; for (let r = 40; r < 520; r += 17) { g.lineWidth = R(1, 3); g.beginPath(); g.ellipse(512 + R(-8, 8), 512 + R(-8, 8), r, r, 0, R(0, 6), R(3, 12)); g.stroke(); } }), ['#2b6655', '#123b31']);
    return { clouds, felt };
  };
  const paper = (ctx, tone, ink) => {
    const { canvas, tex } = ctx;
    dome(ctx, tex(canvas(2048, 1024, (g, w, h) => { g.fillStyle = tone; g.fillRect(0, 0, w, h); for (let i = 0; i < 90; i++) { const x = R(0, w), y = R(0, h), r = R(30, 180), l = g.createRadialGradient(x, y, 0, x, y, r); l.addColorStop(0, `rgba(${ink},.05)`); l.addColorStop(1, `rgba(${ink},0)`); g.fillStyle = l; g.fillRect(x - r, y - r, r * 2, r * 2); } for (let i = 0; i < 2600; i++) { g.strokeStyle = `rgba(${ink},${R(.05, .16)})`; const x = R(0, w), y = R(0, h); g.beginPath(); g.moveTo(x, y); g.lineTo(x + R(-9, 9), y + R(-9, 9)); g.stroke(); } })));
    return table(ctx, canvas(512, 512, g => { g.fillStyle = tone; g.fillRect(0, 0, 512, 512); }), ['#2b6655', '#123b31']);
  };
  const fadeIn = (m, t) => { m.material.opacity = Math.max(0, Math.min(1, (t - 3.95) / .9)) * .96; };

  /* ── 枝條配置：一律從牌的上半部右側冒出 ── */
  const origin = (V, cardPos) => k => cardPos(k).clone().add(V(.14, .02, -.42));
  const layout = ({ V, cardPos }, { sway = 0, heads, r = .07, leafs = [], L = .4, tip = .3 }) => {
    const o = origin(V, cardPos), stems = [], blooms = [], leaves = [];
    heads.forEach(([card, end, Rr, dir, t0, extra = {}], i) => {
      const a = o(card), e = V(...end), j = i % 2 ? 1 : -1;
      const pts = [a, a.clone().lerp(e, .33).add(V(-j * sway, .12, j * sway * .5)), a.clone().lerp(e, .68).add(V(j * sway, .1, -j * sway * .4)), e];
      stems.push({ t0: i ? Math.max(.4, t0 - 1.0) : .35, dur: i ? .95 : 1.75, r0: i ? r * .7 : r, r1: r * tip, pts });
      blooms.push({ stem: i, R: Rr, dir, t0, ...extra });
      for (const [s, n, len = 1] of leafs) leaves.push({ stem: i, s, n, L: L * len });
    });
    return { main: 0, stems, blooms, leaves };
  };

  /* ── 繡球：藍紫花球，月下 ── */
  const hydra = {
    ...peach, suit: 'D', label: '繡球', cardPaper: '#e6ebf6', cardTint: '#dfe6f6', sepal: '#4f7f86', shoot: '#86c0c0', text: '#d8e2f6', dist: 1.2,
    light: { sky: '#cfe0ff', ground: '#283058', hemi: 1.25, sun: '#dce6ff', dir: 1.0, self: .38 },
    petalShape: bell(.6, 1.15), petalTextures: canvas => [['#7f8fd0', '#aab6ee', '#dfe8ff'], ['#8a7cc2', '#bcaae8', '#e8ddff'], ['#5f95c6', '#9cc6ea', '#dcf2ff'], ['#9a8fd4', '#c6c0f2', '#f0eeff']].map(c => petalTex(canvas, c, { vein: 'rgba(90,100,170,.35)', edge: 'rgba(236,244,255,.75)', lw: 5 })),
    petalMat: {}, leafRatio: .7, leafShape: (u, v) => Math.pow(Math.sin(Math.PI * Math.min(1, Math.pow(u, .85) * .97 + .01)), .9) * (1 + (Math.abs(v) > .9 ? .08 * Math.sin(u * 46) : 0)), leafMat: {},
    leafTexture: canvas => leafTex(canvas, ['#2c5a64', '#5c9296'], 'rgba(186,220,232,.6)', 'rgba(206,232,246,.55)'),
    barkRepeat: 3, barkTexture: bark('#4a7a80', 'rgba(20,48,62,.4)', 'rgba(170,214,220,.3)', 30),
    flower({ THREE, R: r, bud, rnd, V, blade, petalMats, flat }) {
      const g = new THREE.Group(), cells = [], n = r > .5 ? 58 : 30;
      // 一朵小花的四片花瓣共用同一個幾何
      const geos = [0, 1].map(() => blade(r * .2, r * .22, this.petalShape, .3, .28, 5, 4));
      for (let i = 0; i < n; i++) {
        const y = 1 - (i + .5) / n * 1.45, q = Math.sqrt(Math.max(0, 1 - y * y)), a = i * 2.39996, dir = V(Math.cos(a) * q, Math.sin(a) * q, y).normalize();
        const cell = new THREE.Group(); cell.position.copy(dir).multiplyScalar(r * rnd(.62, .74)); cell.quaternion.setFromUnitVectors(V(0, 0, 1), dir); cell.rotateZ(rnd(0, 1.6));
        const m = petalMats[i % petalMats.length], size = rnd(.85, 1.12);
        for (let k = 0; k < 4; k++) { const s = new THREE.Group(); s.rotation.z = k * Math.PI / 2; const p = new THREE.Mesh(geos[i % 2], m); p.rotation.x = .2; s.add(p); cell.add(s); }
        const dot = new THREE.Mesh(new THREE.SphereGeometry(r * .028, 6, 5), flat('#e8eeff')); dot.position.z = r * .05; cell.add(dot);
        g.add(cell); cells.push({ cell, size, d: (1 - y) * .3 + rnd(0, .08), home: cell.position.clone() });
      }
      g.userData.open = o => cells.forEach(c => { const k = Math.max(0, Math.min(1, (o - c.d * .7) / .45)); c.cell.scale.setScalar(c.size * (.32 + .68 * k)); c.cell.position.copy(c.home).multiplyScalar(.6 + .4 * k); });
      g.userData.open(bud ? 0 : 1); return g;
    },
    falls: 18,
    plant: c => layout(c, { sway: .16, r: .075, L: .75, leafs: [[.01, 2, .4], [.52, 1], [.82, 2, 1.05]], heads: [
      [0, [.15, 3.0, .25], .72, [.25, .5, .85], 1.85, { len: 1.1 }], [-1, [-1.2, 2.05, .35], .55, [-.35, .55, .75], 1.9], [1, [1.3, 2.35, .1], .56, [.4, .6, .7], 2.1], [2, [1.45, 1.1, .6], .36, [.4, .7, .6], 1.75], [-2, [-1.55, .95, .55], .33, [-.4, .7, .6], 1.7]] }),
    accent: '#dfe8ff',
    background(ctx) {   // 淡月、薄霧、螢光點
      const { canvas, tex } = ctx;
      const moon = billboards(ctx, tex(canvas(256, 256, g => { const l = g.createRadialGradient(128, 128, 56, 128, 128, 128); l.addColorStop(0, 'rgba(214,228,255,.55)'); l.addColorStop(1, 'rgba(214,228,255,0)'); g.fillStyle = l; g.fillRect(0, 0, 256, 256); g.fillStyle = '#e4ecfc'; g.beginPath(); g.arc(128, 128, 58, 0, 7); g.fill(); })), [[-6, 8, -17, 8, 8, .6]]);
      const mist = billboards(ctx, tex(cloudTex(canvas, 'rgba(176,196,255,.8)', null)), [[-4, .9, -6, 12, 3.6, .4], [6, 2.2, -7, 11, 3.2, .3], [-8, 3, 2, 10, 3, .28], [8, 1.2, 5, 10, 3, .24]]);
      const motes = particles(ctx, tex(soft(canvas, '214,232,255', .1)), 60, .08, 5);
      return (t, camera) => { facing(mist, camera); facing(moon, camera); motes(t, camera, .18); };
    },
  };

  /* ── 梅：圓瓣、曲折墨枝、不帶葉；宣紙、淡墨遠山、落雪 ── */
  const plum = {
    ...peach, suit: 'C', label: '梅花', cardPaper: '#f7f4ea', cardTint: '#f4f1e8', sepal: '#4a2026', shoot: '#3a2e2a', text: '#dcd8cc',
    light: { sky: '#ffffff', ground: '#b9b4a6', hemi: 1.0, sun: '#ffffff', dir: 1.0, self: .5 },
    petalShape: u => u < .5 ? .28 + .72 * Math.sin(Math.PI * u) : Math.sqrt(Math.max(.0004, 1 - ((u - .5) / .5) ** 2)),
    layers: [{ n: 5, off: 0, len: .9, wid: .94, cup: .22, curl: .14, z: 0, closed: 1.45, open: .3 }],
    petalTextures: canvas => [['#b9c4aa', '#f4f3ea', '#fffefa'], ['#aebda4', '#eeeee4', '#fdfcf6']].map(c => petalTex(canvas, c, { wash: '150,164,140', edge: 'rgba(40,34,32,.88)', lw: 9 })),
    petalMat: {}, stamens: stamen(17, .2, .62, .34, .62, '#3a2c28', '#1e1614', .009, .04),
    leafRatio: .4, leafShape: bell(1), leafTexture: canvas => leafTex(canvas, ['#4a2a2c', '#7a4a48'], 'rgba(20,10,10,.6)'),
    barkRepeat: 4, barkTexture: bark('#2c2624', 'rgba(6,4,4,.8)', 'rgba(150,142,130,.4)', 90),
    falls: 14,
    plant(c) {
      const p = layout(c, { sway: .34, r: .095, tip: .2, leafs: [], heads: [
        [0, [.1, 3.1, .3], .6, [.3, .25, .9], 1.9, { len: .95 }], [-1, [-1.25, 2.3, .3], .46, [-.4, .3, .85], 1.9], [1, [1.3, 2.55, -.1], .46, [.5, .4, .65], 2.15], [2, [1.55, 1.25, .65], .38, [.45, .55, .7], 1.7], [-2, [-1.55, 1.15, .6], .34, [-.5, .6, .6], 1.8]] });
      const { V } = c;
      p.stems.slice(0, 3).forEach((st, i) => { // 分岔短枝與花苞
        for (const [s, dx, dy] of [[1, .5, .35], [2, -.42, .3]]) {
          const a = st.pts[s], e = a.clone().add(V(dx * (i % 2 ? -1 : 1), dy, i === 2 ? -.3 : .15)), n = p.stems.length;
          p.stems.push({ t0: 1.0 + i * .2 + s * .1, dur: .6, r0: .032, r1: .008, pts: [a, a.clone().lerp(e, .45).add(V(0, .14, 0)), a.clone().lerp(e, .7).add(V(.04, -.02, 0)), e] });
          p.blooms.push({ stem: n, R: .13, bud: true, dir: [dx, 1, .3], t0: 1.6 + i * .2 }, { stem: n, s: .55, R: s === 1 ? .28 : .11, bud: s === 2, dir: [-dx, .5, .8], t0: 1.7 + i * .2 });
        }
      });
      return p;
    },
    accent: '#f4f2ea',
    background(ctx) {   // 宣紙白霧、墨暈、落雪
      const { canvas, tex } = ctx;
      const blot = rgb => tex(canvas(512, 512, g => { for (let i = 0; i < 26; i++) { const x = 256 + R(-110, 110), y = 256 + R(-90, 90), r = R(40, 130), l = g.createRadialGradient(x, y, r * .2, x, y, r); l.addColorStop(0, `rgba(${rgb},.2)`); l.addColorStop(.86, `rgba(${rgb},.12)`); l.addColorStop(1, `rgba(${rgb},0)`); g.fillStyle = l; g.fillRect(x - r, y - r, r * 2, r * 2); } }));
      const pale = billboards(ctx, blot('232,230,218'), [[0, 3.6, -3.5, 8, 7, .3]]);
      const ink = billboards(ctx, blot('20,22,26'), [[-4.5, 5.5, -6, 6, 6, .55], [5, 2.5, -5, 5, 5, .45], [-6, 2, 3, 5, 5, .35]]);
      const snow = particles(ctx, tex(soft(canvas, '255,255,255', .35)), 130, .07, 6);
      return (t, camera) => { facing(pale, camera); facing(ink, camera); snow(t, camera, -.55); };
    },
  };

  /* ── 牡丹：層層皺瓣、三裂葉；工筆庭園、月洞門與太湖石 ── */
  const peony = {
    ...peach, suit: 'H', label: '牡丹', cardPaper: '#f6eedc', cardTint: '#f3ead6', sepal: '#5c7a4a', shoot: '#8aa05a', text: '#d9d2bc', dist: 1.3,
    light: { sky: '#fff4ee', ground: '#9aa590', hemi: 1.0, sun: '#fff0e0', dir: 1.35, self: .4 },
    tipDip: (u, v) => u > .7 ? (.09 * Math.sin(v * 8.5) ** 2 + .03 * Math.sin(v * 21) ** 2) * ((u - .7) / .3) : 0,
    petalShape: u => Math.pow(Math.sin(Math.min(1, u / .82) * Math.PI / 2), 1.2) * (u > .88 ? 1 - (u - .88) * 2.2 : 1) + .05,
    layers: [{ n: 8, off: 0, len: 1, wid: .92, cup: .2, curl: .12, z: 0, closed: 1.45, open: .2 }, { n: 8, off: .4, len: .82, wid: .8, cup: .24, curl: .12, z: .04, closed: 1.5, open: .55 }, { n: 7, off: .1, len: .64, wid: .66, cup: .28, curl: .1, z: .08, closed: 1.52, open: .88 }, { n: 6, off: .55, len: .46, wid: .5, cup: .3, curl: .06, z: .1, closed: 1.55, open: 1.15 }],
    petalTextures: canvas => [['#8a2452', '#d0648c', '#f8d4de'], ['#7c1e4a', '#c4507c', '#f2c2d0'], ['#96305e', '#da789c', '#fce4ea']].map(c => petalTex(canvas, c, { vein: 'rgba(110,26,58,.3)', edge: 'rgba(116,34,62,.6)', lw: 5 })),
    petalMat: {}, stamens: stamen(30, .05, .28, .3, .52, '#c9963a', '#f0c25a', .007, .022),
    leafRatio: .42, leafShape: u => Math.pow(Math.sin(Math.PI * Math.min(1, Math.pow(u, .8) * .97 + .01)), .9) * (u > .55 && u < .68 ? .7 : 1), leafMat: {},
    leafTexture: canvas => leafTex(canvas, ['#3e5e48', '#86a072'], 'rgba(206,204,158,.75)', 'rgba(36,54,38,.8)'),
    barkRepeat: 3, barkTexture: bark('#6c7c4e', 'rgba(52,54,28,.45)', 'rgba(180,184,130,.35)', 30),
    falls: 12,
    plant: c => layout(c, { sway: .14, r: .085, L: .62, tip: .5, leafs: [[.01, 2, .5], [.45, 3, 1.1], [.74, 3, 1]], heads: [
      [0, [.1, 2.7, .35], .92, [.2, .55, .8], 1.85, { len: 1.15 }], [-1, [-1.35, 1.8, .4], .56, [-.35, .65, .7], 1.9], [1, [1.4, 2.1, .0], .5, [.45, .6, .65], 2.1], [2, [1.45, .95, .65], .26, [.3, .9, .4], 1.7, { bud: true }], [-2, [-1.5, .9, .6], .24, [-.3, .9, .4], 1.75, { bud: true }]] }),
    accent: '#ffd2e0',
    background(ctx) {   // 淡金月洞門圈、金粉、輕雲
      const { canvas, tex } = ctx;
      const ring = billboards(ctx, tex(canvas(512, 512, g => { for (const [r, w, a] of [[232, 10, .8], [214, 2, .6]]) { g.strokeStyle = `rgba(232,208,150,${a})`; g.lineWidth = w; g.beginPath(); g.arc(256, 256, r, 0, 7); g.stroke(); } const l = g.createRadialGradient(256, 256, 60, 256, 256, 230); l.addColorStop(0, 'rgba(255,240,206,.28)'); l.addColorStop(1, 'rgba(255,240,206,0)'); g.fillStyle = l; g.beginPath(); g.arc(256, 256, 230, 0, 7); g.fill(); })), [[0, 4, -5, 9, 9, .6]]);
      const clouds = billboards(ctx, tex(cloudTex(canvas, 'rgba(255,236,214,.7)', 'rgba(232,208,150,.8)')), [[-6, 2, -6, 8, 2.7, .3], [7, 5, -6, 8, 2.7, .28], [-8, 3, 3, 8, 2.7, .22]]);
      const gold = particles(ctx, tex(soft(canvas, '255,222,150', .2)), 70, .055, 5);
      return (t, camera) => { facing(ring, camera); facing(clouds, camera); gold(t, camera, -.2); };
    },
  };

  /* ── 海棠：垂絲成簇、胭脂色花苞；夜色、紙燈籠 ── */
  const haitang = {
    ...peach, suit: 'H', label: '海棠', cardPaper: '#f0e8ee', cardTint: '#eee4ec', sepal: '#8a2c52', shoot: '#b06a86', text: '#e6d8e6', dist: .95,
    light: { sky: '#e8dcff', ground: '#50305a', hemi: 1.1, sun: '#ffd8c4', dir: 1.15, self: .42 },
    petalShape: u => u < .55 ? .2 + .8 * Math.sin(u / .55 * Math.PI / 2) : Math.sqrt(Math.max(.0004, 1 - ((u - .55) / .45) ** 2)),
    layers: [{ n: 5, off: 0, len: .92, wid: .8, cup: .3, curl: .22, z: 0, closed: 1.45, open: .5 }],
    petalTextures: canvas => [['#b4447c', '#eea0c2', '#ffeaf2'], ['#a83a72', '#e68cb4', '#fcdcea']].map(c => petalTex(canvas, c, { vein: 'rgba(150,40,96,.25)', edge: 'rgba(255,236,246,.75)', lw: 5 })),
    petalMat: {}, stamens: stamen(10, .15, .45, .35, .6, '#ffe8f2', '#f6cf70', .012, .05),
    leafRatio: .46, leafShape: bell(.95, .85), leafMat: {}, leafTexture: canvas => leafTex(canvas, ['#35606a', '#7aa694'], 'rgba(206,234,220,.55)', 'rgba(190,226,226,.4)'),
    barkRepeat: 4, barkTexture: bark('#6a4466', 'rgba(36,16,44,.55)', 'rgba(210,170,210,.35)'),
    falls: 22,
    plant({ V, cardPos }) {
      const o = origin(V, cardPos), stems = [], blooms = [], leaves = [];
      const trunk = (card, node, t0, dur, r) => { const a = o(card), e = V(...node); stems.push({ t0, dur, r0: r, r1: r * .5, pts: [a, a.clone().lerp(e, .35).add(V(-.12, .15, .05)), a.clone().lerp(e, .7).add(V(.14, .12, -.05)), e] }); return stems.length - 1; };
      const hang = (n, to, rr, t0, bud, w = .016) => { const a = stems[n].pts[3], e = V(...to), up = a.clone().lerp(e, .45); up.y = Math.max(a.y, e.y) + .28; stems.push({ t0: stems[n].t0 + stems[n].dur - .1, dur: .45, r0: w, r1: w * .65, pts: [a, up, a.clone().lerp(e, .85).add(V(0, .16, 0)), e] }); blooms.push({ stem: stems.length - 1, R: rr, bud, dir: [(e.x - a.x) * .8, -.15, .8], t0 }); };
      const m = trunk(0, [.05, 3.2, .1], .35, 1.7, .07), l = trunk(-1, [-.95, 2.35, .2], .8, .9, .045), r = trunk(1, [1.0, 2.5, -.05], .9, .9, .045);
      hang(m, [.3, 2.65, .75], .42, 1.9, false, .02);
      [[-.45, 2.6, .55, .34], [.75, 2.95, .35, .32], [-.3, 3.15, .6, .3], [.35, 3.4, .2, .28], [-.6, 3.05, -.2, .28]].forEach(([x, y, z, rr], i) => hang(m, [x, y, z], rr, 2.0 + i * .09, false));
      [[-1.45, 1.75, .55, .32], [-.95, 1.6, .75, .3], [-1.6, 2.25, .25, .28]].forEach(([x, y, z, rr], i) => hang(l, [x, y, z], rr, 1.85 + i * .1, false));
      [[1.5, 1.95, .35, .32], [.95, 1.75, .7, .3], [1.65, 2.55, -.1, .28]].forEach(([x, y, z, rr], i) => hang(r, [x, y, z], rr, 2.05 + i * .1, false));
      [[m, [0, 2.5, .5]], [m, [.6, 2.4, .2]], [l, [-1.2, 1.45, .4]], [l, [-.55, 1.85, .5]], [r, [1.3, 1.55, .2]], [r, [.6, 2.0, .45]]].forEach(([n, to], i) => hang(n, to, .15, 1.75 + i * .08, true, .012));
      for (const n of [m, l, r]) for (const [s, k] of [[.01, 2], [.45, 2], [.75, 2], [.97, 4]]) leaves.push({ stem: n, s, n: k, L: .34 });
      return { main: m, stems, blooms, leaves };
    },
    accent: '#ffd9ea',
    background(ctx) {   // 紙燈籠、胭脂薄霧、暖光點
      const { canvas, tex } = ctx;
      const lamp = tex(canvas(256, 384, g => { const l = g.createRadialGradient(128, 200, 20, 128, 200, 128); l.addColorStop(0, 'rgba(255,206,150,.55)'); l.addColorStop(1, 'rgba(255,206,150,0)'); g.fillStyle = l; g.fillRect(0, 60, 256, 290); g.strokeStyle = '#2a1828'; g.lineWidth = 3; g.beginPath(); g.moveTo(128, 0); g.lineTo(128, 140); g.stroke(); g.fillStyle = '#f0c296'; g.beginPath(); g.ellipse(128, 200, 46, 60, 0, 0, 7); g.fill(); g.strokeStyle = 'rgba(160,80,60,.55)'; for (let k = -2; k <= 2; k++) { g.beginPath(); g.ellipse(128, 200, Math.abs(k) * 18 + 4, 60, 0, 0, 7); g.stroke(); } g.fillStyle = '#4a2a34'; g.fillRect(102, 134, 52, 10); g.fillRect(102, 256, 52, 10); }));
      const lamps = billboards(ctx, lamp, [[-4.6, 5.2, -8, 2.6, 3.9, .95], [5.4, 4.2, -9, 2.2, 3.3, .85], [-9, 4, 1, 2.4, 3.6, .8], [8, 5.5, 4, 2.4, 3.6, .8], [1.5, 6.5, -15, 2.4, 3.6, .7]]);
      const mist = billboards(ctx, tex(cloudTex(canvas, 'rgba(240,180,216,.8)', null)), [[-4, 1.4, -6, 12, 3.6, .28], [6, 4, -8, 11, 3.2, .22], [-8, 3, 3, 10, 3, .2]]);
      const motes = particles(ctx, tex(soft(canvas, '255,214,190', .1)), 46, .07, 5);
      return (t, camera) => { facing(mist, camera); facing(lamps, camera); motes(t, camera, .12); };
    },
  };

  /* ── 山茶：厚圓紅瓣、一束黃花絲、油亮深葉；水墨雨竹 ── */
  const camellia = {
    ...peach, suit: 'H', label: '山茶', cardPaper: '#f7f4ea', cardTint: '#f4f1e8', sepal: '#33402c', shoot: '#46603a', text: '#dcd8cc', dist: 1.1,
    light: { sky: '#ffffff', ground: '#8a8c80', hemi: .95, sun: '#ffffff', dir: 1.25, self: .38 },
    tipDip: (u, v) => u > .8 ? .1 * Math.exp(-((v / .16) ** 2)) * ((u - .8) / .2) : 0,
    petalShape: u => u < .58 ? .3 + .7 * Math.sin(u / .58 * Math.PI / 2) : Math.sqrt(Math.max(.0004, 1 - ((u - .58) / .42) ** 2)),
    layers: [{ n: 5, off: 0, len: 1, wid: 1.14, cup: .3, curl: .14, z: 0, closed: 1.45, open: .42 }, { n: 5, off: .63, len: .8, wid: .9, cup: .34, curl: .08, z: .05, closed: 1.5, open: .82 }],
    petalTextures: canvas => [['#5c0814', '#9c1a26', '#c4484a'], ['#520612', '#8c121e', '#b63a40']].map(c => petalTex(canvas, c, { wash: '60,0,8', vein: 'rgba(56,0,8,.28)', edge: 'rgba(60,4,12,.55)', lw: 5 })),
    petalMat: {}, stamens({ THREE, heart, R: r, rnd, V, flat }) {
      const f = flat('#f4e6bc'), a_ = flat('#e0a82c');
      for (let i = 0; i < 46; i++) { const a = rnd(0, 6.28), d = Math.sqrt(rnd(0, 1)) * r * .2, h = r * rnd(.45, .68); const c = new THREE.LineCurve3(V(Math.cos(a) * d * .6, Math.sin(a) * d * .6, 0), V(Math.cos(a) * d * 1.25, Math.sin(a) * d * 1.25, h)); heart.add(new THREE.Mesh(new THREE.TubeGeometry(c, 1, r * .016, 3), f)); const s = new THREE.Mesh(new THREE.SphereGeometry(r * .03, 5, 4), a_); s.position.copy(c.v2); heart.add(s); }
    },
    leafRatio: .58, leafShape: bell(.95, .9), leafMat: {}, leafTexture: canvas => leafTex(canvas, ['#16261e', '#4a6650'], 'rgba(190,204,170,.55)', 'rgba(8,14,10,.85)'),
    barkRepeat: 4, barkTexture: bark('#4a3c34', 'rgba(16,10,8,.6)', 'rgba(170,154,136,.35)'),
    falls: 9,
    plant: c => layout(c, { sway: .2, r: .085, L: .66, tip: .42, leafs: [[.01, 2, .45], [.4, 2], [.66, 2, 1.1], [.9, 3, .95]], heads: [
      [0, [.15, 2.9, .3], .68, [.3, .4, .88], 1.9, { len: 1.05 }], [-1, [-1.25, 2.1, .35], .52, [-.4, .5, .76], 1.9], [1, [1.35, 2.35, .0], .5, [.5, .5, .65], 2.15], [2, [1.5, 1.1, .65], .24, [.3, .9, .4], 1.7, { bud: true }], [-2, [-1.55, 1.05, .6], .22, [-.3, .9, .4], 1.75, { bud: true }]] }),
    accent: '#ffded6',
    background(ctx) {   // 雨絲、淡墨竹影、白霧
      const { canvas, tex } = ctx;
      const mist = billboards(ctx, tex(cloudTex(canvas, 'rgba(226,234,224,.8)', null)), [[0, 2, -5, 12, 3.6, .3], [-6, 4.5, -6, 9, 3, .24]]);
      const bamboo = tex(canvas(512, 1024, (g, w, h) => {
        for (const [x0, lean, wd] of [[140, 40, 22], [300, -20, 16], [400, 50, 10]]) { g.strokeStyle = 'rgba(30,38,32,.75)'; g.lineCap = 'butt'; for (let k = 0; k < 7; k++) { g.lineWidth = wd * (1 - k * .06); g.beginPath(); g.moveTo(x0 + lean * k / 7, h - k * 150); g.lineTo(x0 + lean * (k + .92) / 7, h - (k + .93) * 150); g.stroke(); } }
        for (let i = 0; i < 70; i++) { const x = R(60, 470), y = R(30, 620), a = R(.5, 2.4), L = R(50, 110); g.fillStyle = `rgba(28,36,30,${R(.3, .8)})`; g.beginPath(); g.moveTo(x, y); const ex = x + Math.cos(a) * L, ey = y + Math.sin(a) * L; g.quadraticCurveTo((x + ex) / 2 + 12, (y + ey) / 2 - 10, ex, ey); g.quadraticCurveTo((x + ex) / 2 - 8, (y + ey) / 2 + 9, x, y); g.fill(); }
      }));
      const stalks = billboards(ctx, bamboo, [[-4.8, 4, -6.5, 4.5, 9, .34], [5.6, 4, -8, 4.5, 9, .26], [-9, 4, 2.5, 4, 8, .24], [8.5, 3.6, 3, 4, 8, .28]]);
      const drop = tex(canvas(32, 128, g => { g.strokeStyle = 'rgba(214,230,240,.8)'; g.lineWidth = 2; g.beginPath(); g.moveTo(18, 4); g.lineTo(12, 124); g.stroke(); }));
      const rain = particles(ctx, drop, 120, .34, 6);
      return (t, camera) => { facing(mist, camera); facing(stalks, camera); rain(t, camera, -3.4); };
    },
  };

  return { hydra, plum, peony, haitang, camellia };
}
