// 一條龍專屬動畫：水、火、風、土四條龍，看 2 的花色選一條（dragon-look.js）；清龍固定是霧裡的白金龍。
// 影片（public/dragon/*.mp4，平板和電腦用 *-wide.mp4：龍一樣大，背景延伸到整個寬度）上半是已乘透明度的顏色、下半是透明度，用 WebGL 合成透明畫面，牌桌一直看得到；iPhone 也能播。
// 「一條龍！」「清龍！」在影片裡；上面那行「OOO使用了」是網頁的字，跟著影片的時間走。
// 打出一條龍時才下載；下載太慢、播不動、解不開、沒有 WebGL，一律回報失敗，改用一般出牌字幕。點一下跳過。
import './dragon.css';
import { h } from './dom.js';
import { W, FPS, CENTER, CLEAN, WIDE, fit, pickArt, pose } from './dragon-look.js';
const WAIT = 2500, WAIT_WIDE = 4000, START = 1500, STALL = 1500, ROOM = { water: 420, fire: 430, wind: 390, earth: 420, mist: 400 }, SHEER = '39px "Mist Mincho","Mist Extra"'; // 白金龍的名字用細字型，打出清龍時才下載

const loaded = new Map(); // 檔名 → Promise<網址>；下載完留著，下次直接用
function load(name) {
  if (!loaded.has(name)) {
    const p = fetch(`/dragon/${name}.mp4`).then(r => { if (!r.ok) throw new Error(r.status); return r.blob(); }).then(b => URL.createObjectURL(new Blob([b], { type: 'video/mp4' })));
    p.catch(() => loaded.delete(name)); // 失敗的下次重抓
    loaded.set(name, p);
  }
  return loaded.get(name);
}

// ---- 透明影片 ----
const VERT = 'attribute vec2 p;varying vec2 a,b,c;void main(){c=vec2(p.x,1.-p.y);a=vec2(c.x,c.y*.5);b=vec2(c.x,.5+c.y*.5);gl_Position=vec4(p*2.-1.,0,1);}';
const FRAG = `precision highp float;varying vec2 a,b,c;uniform sampler2D v;uniform vec3 e;
void main(){float m=clamp((texture2D(v,b).r-.03)/.94,0.,1.);vec3 f=smoothstep(vec3(0),max(e,1e-4),vec3(min(c.x,1.-c.x),c.y,1.-c.y));
gl_FragColor=vec4(min(texture2D(v,a).rgb,m),m)*f.x*f.y*f.z;}`;
/** 畫布和影片一格一點對齊、不內插，上下兩半的接縫不會互相滲色。 */
function painter(canvas) {
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false }); if (!gl) throw new Error('沒有 WebGL');
  const free = () => gl.getExtension('WEBGL_lose_context')?.loseContext(), prog = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s); }
  gl.linkProgram(prog); if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { free(); throw new Error('著色器編譯失敗'); }
  gl.useProgram(prog); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  const p = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(p); gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const [k, v] of [['MIN_FILTER', 'NEAREST'], ['MAG_FILTER', 'NEAREST'], ['WRAP_S', 'CLAMP_TO_EDGE'], ['WRAP_T', 'CLAMP_TO_EDGE']]) gl.texParameteri(gl.TEXTURE_2D, gl[`TEXTURE_${k}`], gl[v]);
  const e = gl.getUniformLocation(prog, 'e'); let first = true;
  return {
    free, edge: f => gl.uniform3f(e, f.side, f.up, f.down),
    draw(video) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      if (first) { first = false; const x = gl.getError(); if (x) throw new Error(`影片畫不出來 ${x}`); }
    },
  };
}

// ---- 「OOO使用了」：同一行字疊幾層，由後到前。這裡只有圖層樣式，名字另外用 textContent 放進去 ----
const BOX = 'filterUnits="userSpaceOnUse" x="-320" y="-100" width="640" height="200"';
const T = (o = '') => `<text y="17.5" ${o}></text>`, blur = (id, s) => `<filter id="dg-${id}" ${BOX}><feGaussianBlur stdDeviation="${s}"/></filter>`;
const rough = n => `<filter id="dg-rough" ${BOX}><feTurbulence type="fractalNoise" baseFrequency=".11" numOctaves="2" seed="4"/><feDisplacementMap in="SourceGraphic" scale="${n}" xChannelSelector="R" yChannelSelector="G"/></filter>`; // 毛邊
const line = (color, out, o = '') => T(`fill="${color}" stroke="${color}" stroke-width="${out * 2}" ${o}`); // 往外擴 out
const shade = (color, a, out, s) => `<defs>${blur('sh', s)}<linearGradient id="dg-fade" gradientUnits="userSpaceOnUse" x1="0" y1="26" x2="0" y2="46"><stop stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient><mask id="dg-cut" maskUnits="userSpaceOnUse" x="-320" y="-100" width="640" height="200"><rect x="-320" y="-100" width="640" height="200" fill="url(#dg-fade)"/></mask></defs><g mask="url(#dg-cut)" opacity="${a}"><g filter="url(#dg-sh)">${line(color, out)}</g></g>`; // 下緣淡掉，不蓋暗影片裡的第二行
const grad = (stops, y1, y2, o = '') => `<linearGradient id="dg-face" gradientUnits="userSpaceOnUse" x1="0" y1="${y1}" x2="0" y2="${y2}" ${o}>${stops.map(([at, c]) => `<stop offset="${at}" stop-color="${c}"/>`).join('')}</linearGradient>`;
const THREADS = [[-13, -300, -60, 1.6], [-5, -240, 10, 1], [4, -320, -20, 1.4], [11, -260, 40, 1], [16, -300, -90, 1.8], [-9, 60, 250, 1], [7, 40, 270, 1.4]]; // 風：[高度, 起, 迄, 粗細]
const LAYERS = {
  water: () => shade('#0e1624', .72, 12, 7) + `<defs>${blur('rim', .9)}${grad([[0, '#0e1624'], [.45, '#132641'], [.75, '#173054'], [1, '#2e567d']], -19.6, 25)}${rough(6)}</defs><g filter="url(#dg-rough)"><g filter="url(#dg-rim)">${line('#173054', 8)}${line('#f6f4ec', 5.3)}</g>${T('fill="url(#dg-face)"')}</g>`,
  fire: () => shade('#0d0000', .9, 19.6, 10.7) + `<defs>${blur('hot', 2.5)}${rough(4)}</defs><g filter="url(#dg-hot)" opacity=".4">${line('#c70a00', 2.5, 'transform="translate(0,-3)"')}</g><g filter="url(#dg-rough)">${line('#0a0000', 3.6)}${T('fill="#fffaf3" stroke="#f5451c" stroke-width=".9"')}</g>`,
  wind: () => shade('#03121f', .6, 16, 9) + `<defs>${blur('soft', 2)}<linearGradient id="dg-thread"><stop stop-color="#d1f7ff" stop-opacity="0"/><stop offset=".7" stop-color="#d1f7ff" stop-opacity=".75"/><stop offset="1" stop-color="#d1f7ff" stop-opacity="0"/></linearGradient>${grad([[0, '#ffffff'], [.25, '#f6ffff'], [.25, '#7fa9b8'], [.28, '#7fa9b8'], [.28, '#f6ffff'], [.7, '#d3f5ff'], [.7, '#7fa9b8'], [.73, '#7fa9b8'], [.73, '#c4f1ff'], [1, '#ffffff']], -16.5, 16.5, 'spreadMethod="repeat"')}</defs>${THREADS.map(([y, a, b, w]) => `<rect x="${a}" y="${y}" width="${b - a}" height="${w}" fill="url(#dg-thread)"/>`).join('')}<g filter="url(#dg-soft)" opacity=".35">${line('#05243d', 4.4)}</g>${line('#05243d', 1.5)}${T('fill="url(#dg-face)"')}`,
  // 月光：細字、淡藍微光、右下一絲金邊
  mist: () => shade('#080818', .85, 16, 9) + `<defs>${blur('aura', 6)}${blur('halo', 2)}${blur('ink', 1.2)}${grad([[0, '#ffffff'], [.45, '#edf6ff'], [.72, '#fff6db'], [1, '#ffe09e']], -20, 20)}</defs><g filter="url(#dg-ink)" opacity=".86">${line('#0d0f2b', 2)}</g><g filter="url(#dg-aura)" opacity=".7">${line('#8cb8ff', 1.2)}</g><g filter="url(#dg-halo)" opacity=".6">${line('#cce6ff', .5)}</g>${T('fill="#edb352" transform="translate(.9,1.1)"')}${T('fill="url(#dg-face)"')}`,
  // 岩石：疊出厚度，再用濾鏡加斑駁、左上亮邊、右下暗邊
  earth: () => shade('#080504', .88, 19.6, 10.7) + [11, 9, 7, 5, 3, 1].map(d => line('#0d0906', 2.7, `transform="translate(${.445 * d},${.89 * d})"`)).join('') + line('#0d0906', 2.7)
    + ['#1c1612', '#211a15', '#261e19', '#2b231c', '#30261f', '#352b23', '#3a2e26', '#3e3229', '#43362c', '#473a30', '#4c3d33'].map((c, i) => T(`fill="${c}" transform="translate(${(.445 * (11 - i)).toFixed(2)},${(.89 * (11 - i)).toFixed(2)})"`)).join('')
    + `<defs><filter id="dg-rock" ${BOX} color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency=".13" numOctaves="4" seed="7"/><feColorMatrix values="2.4 0 0 0 -.45 2.4 0 0 0 -.47 2.4 0 0 0 -.5 0 0 0 0 1" result="n"/><feBlend in="SourceGraphic" in2="n" mode="multiply"/><feComposite in2="SourceAlpha" operator="in" result="face"/>
<feOffset in="SourceAlpha" dx="1.8" dy="1.8" result="a"/><feFlood flood-color="#f2ede0" flood-opacity=".9"/><feComposite in2="SourceAlpha" operator="in"/><feComposite in2="a" operator="out" result="lit"/><feOffset in="SourceAlpha" dx="-2" dy="-2" result="b"/><feFlood flood-color="#3d3026" flood-opacity=".85"/><feComposite in2="SourceAlpha" operator="in"/><feComposite in2="b" operator="out" result="dark"/><feMerge><feMergeNode in="face"/><feMergeNode in="dark"/><feMergeNode in="lit"/></feMerge></filter></defs>${line('#120d09', .9)}<g filter="url(#dg-rock)">${T('fill="#d6ccba"')}</g>`,
};
function caption(kind, text) {
  const el = h('div', { class: `dg-name ${kind}`, style: `top:${CENTER[kind]}px`, 'aria-hidden': 'true' });
  el.innerHTML = `<svg viewBox="-320 -100 640 200" text-anchor="middle" stroke-linejoin="round">${LAYERS[kind]()}</svg>`;
  const all = [...el.querySelectorAll('text')]; all.forEach(e => { e.textContent = text; });
  return { el, size: () => { el.firstChild.style.transform = `scale(${Math.min(1, ROOM[kind] / (all[0].getComputedTextLength() || 1)).toFixed(4)})`; } }; // 名字長就連描邊一起縮小，整行一定放得下
}

/** kind：哪條龍。onEnd(ok)：只呼叫一次；ok=false 表示沒播成，呼叫端要改用一般字幕。回傳提早收掉用的函式。 */
export function dragon(layer, { kind, who, text, delay = 0, onStart, onEnd }) {
  let root = null, video = null, art = null, done = false, raf = 0, frame = 0, watch = 0, place = null;
  const timers = [], later = (fn, ms) => { const id = setTimeout(fn, ms); timers.push(id); return id; };
  function stop(ok = true) {
    if (done) return; done = true;
    timers.forEach(clearTimeout); clearInterval(watch); cancelAnimationFrame(raf); if (frame) video?.cancelVideoFrameCallback?.(frame);
    removeEventListener('keydown', skip); removeEventListener('resize', place);
    if (video) { video.pause(); video.removeAttribute('src'); video.load(); } // 釋放解碼器
    root?.remove(); art?.free();
    onEnd?.(ok);
  }
  const skip = () => stop(true), fail = () => stop(false);
  const shape = pickArt(layer.clientWidth || innerWidth, layer.clientHeight || innerHeight); // 開演時決定，中途改變視窗大小只重新擺位置
  const file = load(kind + shape.file); file.catch(() => {}); // 牌還在飛就先開始下載
  const type = kind === CLEAN ? document.fonts?.load(SHEER, `${who}使用了`).catch(() => {}) : null; // 下載不到就用系統字型
  later(async () => {
    const canvas = h('canvas', { width: shape.w, height: shape.h, style: `left:${(W - shape.w) / 2}px;width:${shape.w}px;height:${shape.h}px`, 'aria-hidden': 'true' });
    canvas.addEventListener('webglcontextlost', fail);
    try { art = painter(canvas); } catch (e) { console.warn(e); return fail(); }
    const late = later(fail, shape === WIDE ? WAIT_WIDE : WAIT);
    let url; try { url = await file; } catch { return fail(); }
    clearTimeout(late); if (!done) try { play(url, canvas); } catch (e) { console.warn(e); fail(); }
  }, delay);

  function play(url, canvas) {
    video = h('video', { class: 'dg-video' }); video.muted = video.defaultMuted = true; video.playsInline = true; video.preload = 'auto';
    video.setAttribute('muted', ''); video.setAttribute('playsinline', ''); video.setAttribute('webkit-playsinline', ''); video.setAttribute('aria-hidden', 'true');
    const name = caption(kind, `${who}使用了`), stage = h('div', { class: 'dg-stage' }, canvas, name.el);
    root = h('div', { class: 'dragon', tid: 'callout', onclick: skip }, video, stage, h('span', { class: 'sr' }, `${who}使用了 ${text}！`));
    let seen = 0, drawn = -1;
    const paint = t => { // 畫這一格，字擺到同一格的位置
      const n = Math.floor(t * FPS + 1e-3); if (done || n <= drawn || video.readyState < 2) return;
      try { art.draw(video); } catch (e) { console.warn(e); return fail(); }
      const p = pose(kind, t); name.el.style.opacity = p.opacity; name.el.style.transform = p.transform; name.el.style.filter = p.blur ? `blur(${p.blur}px)` : '';
      if (drawn < 0) { clearTimeout(late); root.classList.add('on'); onStart?.(); } // 第一格真的畫出來才亮出來
      drawn = n;
    };
    // 有 requestVideoFrameCallback 就跟著實際那一格；沒有、或瀏覽器對看不見的影片不回報，就每次重畫時看播到哪
    const next = () => { frame = video.requestVideoFrameCallback?.((_, m) => { seen = performance.now(); paint(m.mediaTime); if (!done) next(); }) ?? 0; };
    const loop = () => { if (!video.paused && performance.now() - seen > 200) paint(video.currentTime); if (!done) raf = requestAnimationFrame(loop); };
    place = () => { const f = fit(root.clientWidth || innerWidth, root.clientHeight || innerHeight, shape); stage.style.transform = `translate(${f.left}px,${f.top}px) scale(${f.k})`; art.edge(f); };
    video.addEventListener('error', fail);
    video.addEventListener('playing', () => {
      seen = performance.now(); loop();
      let last = -1, at = performance.now();
      watch = setInterval(() => { const t = video.currentTime; if (t !== last) { last = t; at = performance.now(); } else if (!video.ended && performance.now() - at > STALL) stop(drawn >= 0); }, 250); // 播到一半卡住：直接回到牌桌
    }, { once: true });
    video.addEventListener('ended', skip, { once: true }); // 最後一格是空的，播完就收
    const late = later(fail, START);
    layer.append(root); addEventListener('keydown', skip); addEventListener('resize', place);
    name.size(); type?.then(name.size); place(); next();
    video.src = url; video.play()?.catch(fail); // iPhone 低耗電模式會拒絕自動播放
  }
  return stop;
}
