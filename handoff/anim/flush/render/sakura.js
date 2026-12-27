// 黑桃：染井吉野風的櫻花。辨識重點：瓣尖缺口、淡粉白、長花梗成簇、紅褐枝帶橫紋（梅是圓瓣、無梗、墨枝）
export function sakura(base) {
  let s = 77; const R = (a = 0, b = 1) => { s = (s * 48271) % 2147483647; return a + (b - a) * s / 2147483647; };
  const petal = (canvas, [a, b, c]) => canvas(256, 256, (g, w, h) => {
    const l = g.createLinearGradient(0, h, 0, 0); l.addColorStop(0, a); l.addColorStop(.35, b); l.addColorStop(1, c); g.fillStyle = l; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(206,104,136,.26)'; g.lineWidth = 1.5;
    for (let k = -3; k <= 3; k++) { g.beginPath(); g.moveTo(128, h); g.quadraticCurveTo(128 + k * 18, h * .6, 128 + k * 32, h * .22); g.stroke(); }
    g.strokeStyle = 'rgba(214,128,158,.7)'; g.lineWidth = 5; g.strokeRect(1, 1, w - 2, h - 2);
  });
  return {
    ...base, cardPaper: '#f8eef0', cardTint: '#f4eaec', sepal: '#9a4a56', shoot: '#9a8a5a', accent: '#ffe0e8', dist: 1.08,
    light: { sky: '#fff8fa', ground: '#c2a4ac', hemi: 1.05, sun: '#fff4f0', dir: 1.1, self: .48 },
    petalShape: u => u < .6 ? .16 + .84 * Math.sin(u / .6 * Math.PI / 2) : Math.sqrt(Math.max(.0004, 1 - ((u - .6) / .44) ** 2)),
    tipDip: (u, v) => u > .66 ? (.21 * Math.exp(-((v / .26) ** 2)) + .05 * v ** 4) * ((u - .66) / .34) : 0,
    layers: [{ n: 5, off: 0, len: 1, wid: .88, cup: .2, curl: .12, z: 0, closed: 1.45, open: .27 }],
    petalTextures: canvas => [['#e0819f', '#fbdbe4', '#fff6f8'], ['#d97898', '#f8ced9', '#fdeef1']].map(c => petal(canvas, c)),
    stamens({ THREE, heart, R: r, rnd, V, flat }) {
      const f = flat('#c9647e'), a = flat('#e8b84a');
      for (let i = 0; i < 13; i++) {
        const t = i / 13 * Math.PI * 2 + rnd(-.3, .3), d = rnd(.14, .42) * r, h = rnd(.26, .46) * r;
        const c = new THREE.QuadraticBezierCurve3(V(0, 0, 0), V(Math.cos(t) * d * .4, Math.sin(t) * d * .4, h * .7), V(Math.cos(t) * d, Math.sin(t) * d, h));
        heart.add(new THREE.Mesh(new THREE.TubeGeometry(c, 5, r * .008, 3), f));
        const m = new THREE.Mesh(new THREE.SphereGeometry(r * .028, 6, 5), a); m.position.copy(c.getPoint(1)); heart.add(m);
      }
      heart.add(new THREE.Mesh(new THREE.SphereGeometry(r * .085, 10, 8), flat('#c4607a')));
    },
    leafRatio: .42, leafShape: u => Math.pow(Math.sin(Math.PI * Math.min(1, Math.pow(u, .75) * .98 + .01)), 1) * (1 - .15 * u), leafMat: {},
    leafTexture: canvas => canvas(128, 256, (g, w, h) => {
      const l = g.createLinearGradient(0, h, 0, 0); l.addColorStop(0, '#6e7c4c'); l.addColorStop(1, '#a8865e'); g.fillStyle = l; g.fillRect(0, 0, w, h);
      g.strokeStyle = 'rgba(232,220,180,.7)'; g.lineWidth = 2; g.beginPath(); g.moveTo(64, h); g.lineTo(64, 12); g.stroke();
      for (let y = 220; y > 40; y -= 28) for (const d of [-1, 1]) { g.beginPath(); g.moveTo(64, y); g.quadraticCurveTo(64 + d * 26, y - 14, 64 + d * 52, y - 34); g.stroke(); }
    }),
    barkRepeat: 5,
    barkTexture: canvas => canvas(64, 128, (g, w, h) => {
      g.fillStyle = '#6a4844'; g.fillRect(0, 0, w, h);
      for (let y = 4; y < h; y += R(6, 13)) { g.fillStyle = R() > .5 ? 'rgba(206,170,156,.55)' : 'rgba(44,24,24,.5)'; for (let k = 0; k < 4; k++) g.fillRect(R(0, w), y + R(-2, 2), R(6, 16), R(1.2, 2.6)); }
    }),
    falls: 22,
    plant({ V, cardPos }) {
      const o = k => cardPos(k).clone().add(V(.14, .02, -.42)), stems = [], blooms = [], leaves = [];
      const trunk = (card, node, t0, dur, r, bend = 1) => { const a = o(card), e = V(...node); stems.push({ t0, dur, r0: r, r1: r * .45, pts: [a, a.clone().lerp(e, .35).add(V(-.14 * bend, .14, .05)), a.clone().lerp(e, .7).add(V(.12 * bend, .08, -.05)), e] }); return stems.length - 1; };
      // 一簇：同一個節點抽出幾根細長花梗
      const pedicel = (n, at, to, rr, t0, bud) => {
        const c = stems[n], a = at === 1 ? c.pts[3] : c.pts[at], e = a.clone().add(V(...to)), up = a.clone().lerp(e, .5).add(V(0, .12, 0));
        stems.push({ t0: c.t0 + c.dur * (at === 1 ? 1 : at / 3) - .01, dur: .4, r0: .013, r1: .01, color: '#94925c', pts: [a, a.clone().lerp(up, .6), up, e] });
        const d = e.clone().sub(a).normalize(); blooms.push({ stem: stems.length - 1, R: rr, bud, dir: [d.x * .8, d.y * .35 + .12, d.z * .5 + .75], t0 });
      };
      const m = trunk(0, [.02, 2.85, .1], .35, 1.7, .075), l = trunk(-1, [-1.0, 2.15, .15], .75, .95, .048, -1), r = trunk(1, [1.05, 2.4, -.1], .85, .95, .048);
      const q = trunk(2, [1.3, .95, .55], .9, .8, .03), p = trunk(-2, [-1.35, .9, .55], .95, .8, .03, -1);
      pedicel(m, 1, [.12, .28, .5], .56, 1.85);   // 主角
      [[-.66, .28, .2, .4], [.68, .06, .22, .39], [-.22, .72, -.05, .36], [.48, .58, .1, .34], [-.52, -.36, .35, .33], [.38, -.46, .45, .32]].forEach(([x, y, z, rr], i) => pedicel(m, 1, [x, y, z], rr, 2.0 + i * .08));
      [[-.5, .2, .35, .37], [-.12, .55, .25, .33], [.18, .1, .55, .32], [-.5, -.3, .3, .3], [.05, -.42, .4, .27]].forEach(([x, y, z, rr], i) => pedicel(l, 1, [x, y, z], rr, 1.85 + i * .08));
      [[.5, .25, .3, .37], [.08, .55, .2, .33], [-.15, .08, .55, .32], [.48, -.28, .3, .29], [-.05, -.44, .4, .27]].forEach(([x, y, z, rr], i) => pedicel(r, 1, [x, y, z], rr, 2.05 + i * .08));
      [[m, 2, [-.45, .15, .4], .28], [m, 2, [.45, .05, .35], .27], [q, 1, [.25, .2, .3], .25], [q, 1, [-.2, .28, .25], .22], [p, 1, [-.25, .2, .3], .25], [p, 1, [.22, .26, .25], .22]].forEach(([n, at, to, rr], i) => pedicel(n, at, to, rr, 1.65 + i * .07));
      [[m, 1, [-.3, .5, .2]], [m, 1, [.2, .85, 0]], [l, 1, [-.6, .08, .1]], [r, 1, [.55, .55, -.1]], [r, 1, [.7, -.05, .1]], [l, 2, [-.25, .35, .25]]].forEach(([n, at, to], i) => pedicel(n, at, to, .13, 1.7 + i * .08, true));
      for (const n of [l, r, q, p]) leaves.push({ stem: n, s: .97, n: 2, L: .24 }, { stem: n, s: .02, n: 1, L: .24 });
      leaves.push({ stem: m, s: .55, n: 2, L: .26 });
      return { main: m, stems, blooms, leaves };
    },
  };
}
