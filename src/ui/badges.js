// 成就圖示：淡色圓底加單色線條，稀有度只差顏色。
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
export function achievementBadge(id, { locked, size } = {}) {
  const a = achievement(id), r = a?.rarity || 1, c = locked ? '#8d8a82' : RARE[r], t = document.createElement('template');
  t.innerHTML = `<svg class="ach-badge r${r}${locked ? ' locked' : ''}" viewBox="0 0 40 40" role="img" aria-label="${a?.name ?? ''}${locked ? '（未解鎖）' : ''}"${size ? ` width="${size}" height="${size}"` : ''}><circle cx="20" cy="20" r="19.400" fill="${locked ? '#e7e4dc' : '#fbfaf6'}" stroke="${c}" stroke-width="1.200"/><path d="${ART[id] || ART.first_game}" transform="translate(8 8)" fill="none" stroke="${c}" stroke-width="1.700" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  return t.content.firstChild;
}
