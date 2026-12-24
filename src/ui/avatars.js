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
/** 回傳一個 <span class="avatar">：圓框加上點陣圖的其中一格。 */
export function avatar(id, pid) {
  const a = avatarOf(id, pid), el = document.createElement('span');
  el.className = 'avatar'; el.dataset.avatar = a.id;
  el.style.cssText = `background-color:${a.bg};background-position:${AVATARS.indexOf(a) / (AVATARS.length - 1) * 100}% 0`;
  return el;
}
