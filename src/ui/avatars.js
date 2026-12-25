// 角色半身像。圖稿在 tools/art/avatars.js，由 tools/sprites.mjs 排成一列 img/avatars.webp，順序與這裡相同。
export const AVATARS = [
  { id: 'a1', name: '熱炒阿勇', bg: '#b5472f' },
  { id: 'a2', name: '丸子小圓', bg: '#d98a2b' },
  { id: 'a3', name: '釣蝦老張', bg: '#2f6d8a' },
  { id: 'a4', name: '夜貓阿哲', bg: '#5a4fa0' },
  { id: 'a5', name: '牌后玉蘭', bg: '#a8436b' },
  { id: 'a6', name: '貓帽咪咪', bg: '#3b8f74' },
  { id: 'a7', name: '衝浪小海', bg: '#1f93b8' },
  { id: 'a8', name: '算命墨先生', bg: '#55402b' },
];
export const avatarOf = (id, pid = 0) => AVATARS.find(a => a.id === id) || AVATARS[(Math.max(1, pid) - 1) % AVATARS.length];
// 自己上傳的圖由 photo.js 提供：faces(pid) 回傳檢查過的 data URL 或 null
let faces = () => null; export const facesFrom = f => { faces = f; };
export const faceOf = pid => (pid == null ? null : faces(pid));
const put = (el, src) => { let i = el.querySelector('.photo'); if (!src) i?.remove(); else { if (!i) { i = document.createElement('img'); i.className = 'photo'; i.alt = ''; i.draggable = false; el.append(i); } if (i.src !== src) i.src = src; } el.classList.toggle('has-photo', !!src); el.closest('.c3')?.dispatchEvent(new CustomEvent('face')); };
/** 這位玩家的圖有變：畫面上所有他的頭像就地更換 */
export function repaint(pid) { if (pid != null) for (const el of document.querySelectorAll(`.avatar[data-face="${pid === 'me' ? pid : Number(pid)}"]`)) put(el, faces(pid)); }
repaint.on = put;
/** 回傳一個 <span class="avatar">：圓框加上點陣圖的其中一格。有給 pid 時，那位玩家上傳過圖就顯示圖。 */
export function avatar(id, pid) {
  const a = avatarOf(id, pid), el = document.createElement('span');
  el.className = 'avatar'; el.dataset.avatar = a.id;
  el.style.cssText = `background-color:${a.bg};background-position:${AVATARS.indexOf(a) / (AVATARS.length - 1) * 100}% 0`;
  if (pid != null) { el.dataset.face = pid; const src = faces(pid); if (src) put(el, src); }
  return el;
}
