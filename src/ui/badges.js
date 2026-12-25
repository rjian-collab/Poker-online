// 成就徽章：單色扁平線條。稀有度越高外形越精緻：圓、六角、盾、花邊、桂冠加星、皇冠光芒緞帶。
// achievementBadge(id, { locked, size }) 回傳 SVGElement；尺寸也可以交給 CSS。
import { achievement } from '../achievements.js';
export const RARE = [null, '#5f6b6b', '#1f7a4d', '#2a62c9', '#6d3fbf', '#9c6408', '#b3263c'];
const ART = {
  first_game: 'M7 20V9a5 5 0 0 1 10 0v11M5 20h14M9 13h6',
  first_win: 'M6 21V4M6 4h12l-3 4 3 4H6',
  first_full: 'M9 4h6M10 4v3c-2 1-3 2-3 4 0 1 1 2 2 2-2 1-4 2-4 4s3 4 7 4 7-2 7-4-2-3-4-4c1 0 2-1 2-2 0-2-1-3-3-4V4',
  straight10: 'M4 20h4v-5H4zM10 20h4v-9h-4zM16 20h4V7h-4zM4 10l7-6M11 4H7M11 4v4',
  quads1: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  quads_single: 'M4 15l10-9 4 4-9 10M9 20a3 3 0 1 1-5-3M17 4l3-1M19 9l3 0',
  sflush1: 'M12 12c-4-2-3-8 0-8s4 6 0 8c2-4 8-3 8 0s-6 4-8 0c4 2 3 8 0 8s-4-6 0-8c-2 4-8 3-8 0s6-4 8 0',
  sf_quads: 'M4 7l5 4 3-6 3 6 5-4-2 11H6zM6 21h12',
  last_full: 'M3 8h6M2 12h5M4 16h5M15 6h3M16 6v2c-4 2-5 4-3 5-3 2-3 6 3 6s6-4 3-6c2-1 1-3-3-5',
  one_left: 'M7 4h10v16H7zM12 9l2 3-2 3-2-3z',
  snatch: 'M13 3L5 14h6l-1 7 8-11h-6z',
  no_pass: 'M4 5h16v11H11l-4 4v-4H4zM4 20L20 4',
  comeback26: 'M19 20v-8a7 7 0 0 0-14 0v4M2 13l3 4 3-4',
  crush: 'M14 3l7 7-4 4-7-7zM12 9l-9 9 3 3 9-9M14 21h7',
  catch1: 'M6 17a6 6 0 0 1 12 0M4 17h16v3H4zM12 4v3M5 7l2 2M19 7l-2 2',
  catch50: 'M10 4a6 6 0 1 0 0 12 6 6 0 0 0 0-12M14.5 14.5L20 20',
  liar5: 'M4 5h16v6c0 6-4 9-8 9s-8-3-8-9zM8 10h3M13 10h3M9 15h6',
  honest_win: 'M12 8c3 0 5 0 5-2s-2-3-5-3-5 1-5 3 2 2 5 2M12 21c-8-5-9-10-5-11 3 0 5 1 5 3 0-2 2-3 5-3 4 1 3 6-5 11',
  bait10: 'M4 4h16v13h-7l-5 4v-4H4zM8 11l3 3 5-6',
  quad_drop: 'M5 7h14M10 4h4M7 7l1 13h8l1-13M10 11v5M14 11v5',
  big_take: 'M5 9h14l-1 11H6zM9 9V7a3 3 0 0 1 6 0v2M9 14c2 2 4 2 6 0',
  take_win: 'M3 20l6-9 4 5 3-4 5 8zM12 10V3M9 6l3-3 3 3',
  last_lie: 'M4 4l5 4h6l5-4-1 9c0 4-4 6-7 8-3-2-7-4-7-8zM8 12l3 1M16 12l-3 1',
  streak3: 'M12 3c1 4 6 5 6 11a6 6 0 0 1-12 0c0-3 2-4 2-7 2 1 3 2 3 4 1-2 2-4 1-8',
  streak7: 'M12 3c1 4 7 5 7 11a7 7 0 0 1-14 0c0-3 1-5 3-7 0 3 1 3 2 4 0-3 3-4 2-8M9 16h6l-3 4',
  hard_win: 'M3 5h18v11H3zM8 20h8M12 16v4M8 8l3 3M11 8l-3 3M13 8l3 3M16 8l-3 3',
  games100: 'M5 9h11v7a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4zM16 11h2a2.5 2.5 0 0 1 0 5h-2M8 3v3M12 3v3',
  legend: 'M3 8l5 4 4-7 4 7 5-4-2 10H5zM5 21h14',
};
export const hasArt = id => id in ART;
// ---- 外形 ----
const pt = (r, deg, cy = 32) => [32 + r * Math.sin(deg * Math.PI / 180), cy - r * Math.cos(deg * Math.PI / 180)].map(n => +n.toFixed(2));
const hex = r => `M${Array.from({ length: 6 }, (_, i) => pt(r, i * 60).join(' ')).join('L')}Z`;
const scallop = (n, r) => `M${pt(r, 0).join(' ')}${Array.from({ length: n }, (_, i) => `A6.6 6.6 0 0 1 ${pt(r, (i + 1) * 360 / n).join(' ')}`).join('')}Z`;
const SHIELD = 'M32 4L55 12V31C55 46 45 55 32 61C19 55 9 46 9 31V12Z';
const leaf = (deg, turn) => { const [x, y] = pt(26.5, deg); return `<path d="M0 -5Q3 0 0 5Q-3 0 0 -5Z" transform="translate(${x} ${y}) rotate(${deg + turn})"/>`; };
const line = (d, w, col, fill = 'none', more = '') => `<path d="${d}" fill="${fill}" stroke="${col}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round" ${more}/>`;
const ring = (r, w, col, fill = 'none', cy = 32, more = '') => `<circle cx="32" cy="${cy}" r="${r}" fill="${fill}" stroke="${col}" stroke-width="${w}" ${more}/>`;
const dot = ([x, y], r, col) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${col}"/>`;
// 每一級：畫外框，回傳圖案的中心高度與放大倍率。k：c 主色、gold 金色、bg 底色、tint(色) 淡色填底
const SHAPES = [
  k => ({ art: ring(23, 1.8, k.c, k.bg) }),
  k => ({ art: line(hex(29), 1.9, k.c, k.bg) + line(hex(24), .9, k.c) }),
  k => ({ cy: 29, s: 1.15, art: line(SHIELD, 2, k.c, k.bg) + line(SHIELD, 1, k.c, 'none', 'transform="translate(32 32) scale(.83) translate(-32 -32)"') + line('M32 48.5l2.5 3-2.5 3-2.5-3z', .8, k.c, k.c) }),
  k => ({ s: 1.05, art: line(scallop(12, 26), 1.8, k.c, k.bg) + ring(22.5, 1, k.c) + ring(18, 1.4, k.c, k.tint('#efe9f8')) + Array.from({ length: 12 }, (_, i) => dot(pt(20.2, i * 30 + 15), 1.15, k.c)).join('') }),
  k => {
    const side = m => [222, 246, 270, 294, 318].map(d => leaf(m > 0 ? d : 360 - d, m * 28)).join('');
    return { s: .98, art: `<g fill="${k.tint('#f6ecd4')}" stroke="${k.gold}" stroke-width="1.3" stroke-linejoin="round">${side(1)}${side(-1)}</g>` + line(`M${pt(26.5, 210).join(' ')}A26.5 26.5 0 0 1 ${pt(26.5, 325).join(' ')}M${pt(26.5, 150).join(' ')}A26.5 26.5 0 0 0 ${pt(26.5, 35).join(' ')}`, .9, k.gold)
      + ring(20, 1.9, k.c, k.bg) + ring(16.5, .9, k.gold) + line('M32 1.5l2 4.6 5 .5-3.8 3.3 1.1 4.9-4.3-2.6-4.3 2.6 1.1-4.9-3.8-3.3 5-.5z', 1.1, k.gold, k.tint('#f6ecd4')) + line('M26 55.5q6 4 12 0M32 52v8', 1.2, k.gold) };
  },
  k => {
    const rays = Array.from({ length: 19 }, (_, i) => i + 3).map(i => `M${pt(23, i * 15, 35).join(' ')}L${pt(i % 2 ? 26 : 30, i * 15, 35).join(' ')}`).join('');
    return { cy: 35, s: 1, art: line('M22 50L16 62l6-2 3 4 5-10zM42 50l6 12-6-2-3 4-5-10z', 1.3, k.c, k.tint('#f7e3e3')) + line(rays, 1.5, k.gold) + ring(21.5, 2, k.c, k.bg, 35) + ring(18.8, .8, k.gold, 'none', 35) + ring(16.4, .8, k.c, k.tint('#fbf1da'), 35, 'stroke-dasharray=".1 2.6" stroke-linecap="round"')
      + line('M20 16L18 4l8 6 6-9 6 9 8-6-2 12q-12-4-24 0z', 1.5, k.gold, k.tint('#f6ecd4')) + [[[18, 3.5], k.c], [[32, 1.8], k.c], [[46, 3.5], k.c]].map(([p, c]) => dot(p, 1.7, c)).join('') };
  },
];
export function achievementBadge(id, { locked, size } = {}) {
  const a = achievement(id), r = a?.rarity || 1, c = locked ? '#8d8a82' : RARE[r], bg = locked ? '#e7e4dc' : '#fbfaf6', t = document.createElement('template');
  const { art, cy = 32, s = 1.2 } = SHAPES[r - 1]({ c, bg, gold: locked ? c : '#b4872c', tint: x => (locked ? '#dcd9d0' : x) });
  t.innerHTML = `<svg class="ach-badge r${r}${locked ? ' locked' : ''}" viewBox="0 0 64 65" role="img" aria-label="${a?.name ?? ''}${locked ? '（未解鎖）' : ''}"${size ? ` width="${size}" height="${size}"` : ''}>${art}<path d="${ART[id] || ART.first_game}" transform="translate(${+(32 - 12 * s).toFixed(2)} ${+(cy - 12 * s).toFixed(2)}) scale(${s})" fill="none" stroke="${c}" stroke-width="${(1.9 / s).toFixed(2)}" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  return t.content.firstChild;
}
