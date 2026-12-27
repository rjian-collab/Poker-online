// 地面、草叢、接觸陰影、紅毯與賞櫻人物。地面是真的 3D 平面，牌與植株都放在上面，鏡頭怎麼轉透視都一致。
let seed = 99; const R = (a = 0, b = 1) => { seed = (seed * 48271) % 2147483647; return a + (b - a) * seed / 2147483647; };
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const blob = (g, x, y, r, rgb, a) => { const l = g.createRadialGradient(x, y, 0, x, y, r); l.addColorStop(0, `rgba(${rgb},${a})`); l.addColorStop(1, `rgba(${rgb},0)`); g.fillStyle = l; g.fillRect(x - r, y - r, r * 2, r * 2); };
const stroke = (g, x, y, dx, dy, w, col) => { g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + dx * .2, y + dy * .6, x + dx, y + dy); g.stroke(); };

/** 地面畫布：u 為每單位幾像素 */
function paintGround(kind, size, span) {
  const c = mk(size, size), g = c.getContext('2d'), u = size / span, n = span * span;
  if (kind === 'peach') {
    g.fillStyle = '#a3c063'; g.fillRect(0, 0, size, size);
    for (let i = 0; i < n * 3; i++) blob(g, R(0, size), R(0, size), R(.25, 1) * u, ['196,214,116', '122,158,70', '214,222,140', '100,140,66'][i % 4], R(.3, .65));
    for (let i = 0; i < n * 150; i++) { const x = R(0, size), y = R(0, size); stroke(g, x, y, R(-.05, .05) * u, -R(.05, .16) * u, R(.008, .02) * u, ['#7f9f48', '#c9dc7e', '#8fb052', '#b4cc6a', '#66863c'][i % 5]); }
    for (let i = 0; i < n * 5; i++) { const x = R(0, size), y = R(0, size), r = R(.018, .032) * u; g.fillStyle = '#fbfbf2'; for (let k = 0; k < 5; k++) { g.beginPath(); g.ellipse(x + Math.cos(k * 1.256) * r, y + Math.sin(k * 1.256) * r, r, r * .6, k * 1.256, 0, 7); g.fill(); } g.fillStyle = '#e8c850'; g.beginPath(); g.arc(x, y, r * .5, 0, 7); g.fill(); }
    for (let i = 0; i < n * 14; i++) { g.fillStyle = ['#f9d3de', '#fde6ec', '#eeb0c4'][i % 3]; g.beginPath(); g.ellipse(R(0, size), R(0, size), R(.028, .05) * u, R(.018, .03) * u, R(0, 3.1), 0, 7); g.fill(); }
  } else if (kind === 'plum') {
    g.fillStyle = '#b4b9da'; g.fillRect(0, 0, size, size);
    for (let i = 0; i < n * 5; i++) blob(g, R(0, size), R(0, size), R(.2, .9) * u, ['226,228,246', '138,142,184', '244,240,250', '164,160,200'][i % 4], R(.35, .7));
    for (let i = 0; i < n * 60; i++) { g.fillStyle = `rgba(255,255,255,${R(.3, .9)})`; g.fillRect(R(0, size), R(0, size), R(.008, .022) * u, R(.008, .018) * u); }
    for (let i = 0; i < n * 3; i++) { const x = R(0, size), y = R(0, size); stroke(g, x, y, R(-.1, .1) * u, -R(.06, .2) * u, .012 * u, 'rgba(86,72,80,.6)'); }
  } else {   // 石板
    const dark = kind === 'hydra';
    g.fillStyle = dark ? '#455a58' : '#878a74'; g.fillRect(0, 0, size, size);
    const step = 1.15 * u, pts = [];
    for (let j = -1; j <= span / 1.15 + 1; j++) { const row = []; for (let i = -1; i <= span / 1.15 + 1; i++) row.push([(i + (j % 2) * .5 + R(-.22, .22)) * step, (j + R(-.16, .16)) * step]); pts.push(row); }
    for (let j = 0; j < pts.length - 1; j++) for (let i = 0; i < pts[j].length - 1; i++) {
      const q = [pts[j][i], pts[j][i + 1], pts[j + 1][i + 1], pts[j + 1][i]], cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
      const p = q.map(([x, y]) => [cx + (x - cx) * .965 + R(-3, 3), cy + (y - cy) * .965 + R(-3, 3)]);
      const path = () => { g.beginPath(); p.forEach((a, k) => { const b = p[(k + 1) % 4], z = p[(k + 3) % 4], near = (o, f) => [a[0] + (o[0] - a[0]) * f, a[1] + (o[1] - a[1]) * f], s = near(z, .13), e = near(b, .13); k ? g.lineTo(...s) : g.moveTo(...s); g.quadraticCurveTo(a[0], a[1], ...e); }); g.closePath(); };
      g.save(); path(); g.clip();
      g.fillStyle = (dark ? ['#5d7480', '#6b818e', '#536a76', '#748995'] : ['#aeb2a6', '#bfc0b2', '#9ea496', '#b6b8ae'])[(i * 3 + j * 5 + 40) % 4]; g.fillRect(0, 0, size, size);
      for (let k = 0; k < 9; k++) blob(g, cx + R(-.6, .6) * u, cy + R(-.6, .6) * u, R(.12, .5) * u, k % 2 ? (dark ? '166,196,212' : '226,224,206') : (dark ? '34,54,62' : '104,112,92'), R(.3, .6));
      for (let k = 0; k < 110; k++) { g.fillStyle = `rgba(${R() > .5 ? '255,255,255' : '20,30,30'},${R(.08, .28)})`; g.fillRect(cx + R(-.55, .55) * u, cy + R(-.55, .55) * u, R(.008, .03) * u, R(.008, .02) * u); }
      g.restore(); path(); g.strokeStyle = dark ? 'rgba(20,34,38,.55)' : 'rgba(70,72,60,.45)'; g.lineWidth = .022 * u; g.stroke();
    }
    for (let i = 0; i < n * 2.2; i++) { const x = R(0, size), y = R(0, size); for (let k = 0; k < 26; k++) blob(g, x + R(-.25, .25) * u, y + R(-.14, .14) * u, R(.015, .055) * u, dark ? ['86,128,86', '58,98,72'][k % 2] : ['110,140,72', '146,164,96'][k % 2], .85); }
    if (!dark) for (let i = 0; i < n * 4; i++) { g.fillStyle = ['#e9a3bb', '#f6cdd8', '#d67898'][i % 3]; g.beginPath(); g.ellipse(R(0, size), R(0, size), R(.03, .06) * u, R(.02, .035) * u, R(0, 3.1), 0, 7); g.fill(); }
  }
  return c;
}
function fade(c, a, b) {
  const g = c.getContext('2d'), s = c.width; g.globalCompositeOperation = 'destination-in';
  const l = g.createRadialGradient(s / 2, s / 2, s * a, s / 2, s / 2, s * b); l.addColorStop(0, '#000'); l.addColorStop(.5, 'rgba(0,0,0,.75)'); l.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = l; g.fillRect(0, 0, s, s); g.globalCompositeOperation = 'source-over'; return c;
}

export function ground({ THREE, scene, kind, V, tex, flat }) {   // flat：[x,z] 是否在牌上
  const plane = (map, w, d, y, order, o = {}) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, ...o })); m.rotation.x = -Math.PI / 2; m.position.y = y; m.renderOrder = order; scene.add(m); return m; };
  const [fa, fb] = { peach: [.23, .5], plum: [.15, .38] }[kind] || [.13, .34];   // 石板、雪地收小一點，露出後面的原畫
  plane(tex(fade(paintGround(kind, 2048, 24), fa, fb)), 24, 24, -.015, -10);
  seed = 7; plane(tex(fade(paintGround(kind, 1536, 8), .28, .5)), 8, 8, -.008, -9);

  const softC = (rgb, a, mid = .5) => tex((() => { const c = mk(128, 128), g = c.getContext('2d'), l = g.createRadialGradient(64, 64, 0, 64, 64, 64); l.addColorStop(0, `rgba(${rgb},${a})`); l.addColorStop(mid, `rgba(${rgb},${a * .7})`); l.addColorStop(1, `rgba(${rgb},0)`); g.fillStyle = l; g.fillRect(0, 0, 128, 128); return c; })());
  const shadow = (x, z, w, d, a = .5, order = -7, y = .002) => { const m = plane(softC(kind === 'plum' ? '40,40,84' : '18,30,20', a), w, d, y, order); m.position.x = x; m.position.z = z; return m; };

  /* 草叢／苔叢／枯草：貼在地上的立體小物，給地面厚度和視差 */
  const tuftTex = cols => { const c = mk(256, 160), g = c.getContext('2d'); for (let i = 0; i < 46; i++) { const x = 128 + R(-64, 64), h = R(50, 145); stroke(g, x, 160, (x - 128) * R(.5, 1.1) + R(-14, 14), -h, R(3, 8), cols[i % cols.length]); } return tex(c); };
  const tuft = tuftTex({ peach: ['#7d9e46', '#a6c35c', '#c3d878', '#678a3a'], peony: ['#6f8a52', '#8ba366', '#56723f'], hydra: ['#4d7a62', '#6e9a7c', '#3a624e'], plum: ['#7a6a70', '#a898a0', '#d8d8ee', '#5c4c58'] }[kind]);
  const geo = new THREE.PlaneGeometry(1, .625); geo.translate(0, .3125, 0);
  const count = { peach: 420, peony: 70, hydra: 90, plum: 60 }[kind];
  const inst = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ map: tuft, alphaTest: .45, side: THREE.DoubleSide }), count * 2), d = new THREE.Object3D();
  let n = 0;
  for (let tries = 0; n < count * 2 && tries < 9000; tries++) {
    const r = Math.sqrt(R()) * 6.5, a = R(0, 6.283), x = Math.cos(a) * r, z = Math.sin(a) * r + .5;
    if (flat(x, z)) continue;
    const s = R(.14, .34) * (kind === 'peach' ? 1 : .85), yaw = R(0, 3.14);
    for (let k = 0; k < 2; k++) { d.position.set(x, 0, z); d.rotation.set(0, yaw + k * 1.57, 0); d.scale.setScalar(s); d.updateMatrix(); inst.setMatrixAt(n++, d.matrix); }
  }
  inst.count = n; scene.add(inst);
  return { plane, shadow, softC };
}

/** 紅毯（平鋪在地上）＋兩位背對鏡頭賞櫻的和服成年人（直接用原畫裁下來） */
export async function picnic({ THREE, scene, tex, camera }, G) {
  const load = src => new Promise(r => { const i = new Image(); i.onload = () => r(i); i.src = src; });
  const c = mk(1024, 512), g = c.getContext('2d');
  g.fillStyle = '#a8353c'; g.fillRect(0, 0, 1024, 512);
  for (let i = 0; i < 200; i++) blob(g, R(0, 1024), R(0, 512), R(20, 90), i % 2 ? '206,80,78' : '110,24,40', R(.15, .4));
  g.strokeStyle = '#7c2030'; g.lineWidth = 16; g.strokeRect(8, 8, 1008, 496); g.strokeStyle = 'rgba(232,180,150,.5)'; g.lineWidth = 3; g.strokeRect(34, 34, 956, 444);
  const Z = -1.45;
  G.shadow(0, Z + .15, 4.6, 2.2, .35);
  const rug = G.plane(tex(c), 3.7, 1.45, .006, -6); rug.position.z = Z + .1;
  const items = [];
  for (const [name, x, z, h] of [['fig_a', -1.12, Z, 1.5], ['fig_b', 1.14, Z - .02, 1.4], ['fig_c', .62, Z + .5, .34]]) {
    const im = await load(`./${name}.png`), w = h * im.width / im.height, geo = new THREE.PlaneGeometry(w, h); geo.translate(0, h / 2, 0);
    const t = new THREE.Texture(im); t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true;
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: t, alphaTest: .4 })); m.position.set(x, .01, z); scene.add(m); items.push(m);
    G.shadow(x, z + .03, w * 1.1, w * .5, .55, -5, .012);
  }
  return () => items.forEach(m => m.rotation.y = Math.atan2(camera.position.x - m.position.x, camera.position.z - m.position.z));
}
