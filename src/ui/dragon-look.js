// 一條龍動畫的純計算：選哪條龍、用哪個檔、畫面怎麼擺、「OOO使用了」每一格的位置。座標是手機版影片的 480×1040，不碰畫面，測試直接用。
export const DRAGONS = ['water', 'fire', 'wind', 'earth'], CLEAN = 'mist', /* 清龍固定用霧裡的白金龍 */ W = 480, H = 1040, FPS = 20, dragonTime = 5200;
/** 依打出的 13 張牌選龍：和牌的順序無關，同桌每個人算出來都一樣。 */
export function pickDragon(cards) {
  let n = 0x811c9dc5;
  for (const c of [...cards].sort().join()) n = Math.imul(n ^ c.charCodeAt(0), 0x01000193);
  n = Math.imul(n ^ n >>> 15, 0x2c1b3c6d); n = Math.imul(n ^ n >>> 12, 0x297a2d39); n ^= n >>> 15; // 再攪散一次，四條龍才平均
  return DRAGONS[(n >>> 0) % 4];
}
/** 兩種影片：一格點就是一個座標單位，龍、叫牌字的大小和位置完全一樣。寬版只多了兩旁的浪、火、風、岩石，下面寬螢幕本來就看不到的部分不收。 */
export const PHONE = { w: W, h: H, file: '', side: .13 }, WIDE = { w: 1840, h: 880, file: '-wide', side: .1 };
/** 龍頭到叫牌字都在畫面上方 82%：短螢幕放大鋪滿寬度，只裁掉最下面；填不滿的邊要淡出（回傳淡出寬度，佔影片的比例）。寬版的 k、left、top 和手機版相同。 */
export function fit(w, h, art = PHONE) {
  const k = Math.min(Math.max(w / W, h / H), h / (H * .82), w / (W * .92)), left = (w - W * k) / 2, gap = h - H * k, top = gap < 0 ? gap * .06 : gap;
  return { k, left, top, side: w - art.w * k > 1 ? art.side : 0, up: gap > .5 ? .08 : 0, down: h - top - art.h * k > .5 ? .2 : 0 };
}
/** 平板、電腦：手機版左右會空一塊，改用寬版。手機（含橫拿、網址列佔掉高度時）一律用小檔。 */
export const pickArt = (w, h) => Math.min(w, h) >= 500 && fit(w, h).side ? WIDE : PHONE;
const clamp = v => Math.max(0, Math.min(1, v)), ss = (a, b, t) => { const x = clamp((t - a) / (b - a)); return x * x * (3 - 2 * x); };
/** 第一行字的中心高度與進出場。影片是每秒 20 格，字也跟著一格一格動，才不會和影片裡的「一條龍！」分開。 */
export const CENTER = { water: 659, fire: 695.5, wind: 695.5, earth: 695.5, mist: 694.5 };
const MOVE = {
  water(t) { const k = ss(3.82, 4.37, t), o = ss(2.69, 2.87, t); return { o: o * (1 - ss(3.9, 4.4, t)), y: 112 * k * k, blur: 3 * (1 - o) + 4 * k }; },
  fire(t) { const k = clamp((t - 2.65) / .32), s = 1 + .55 * (1 - k) ** 3; return { o: clamp(2 * k) * (1 - ss(3.99, 4.59, t)), y: -73 * (s - 1), s }; },
  wind(t) { const k = clamp((t - 2.65) / .34), e = 1 + 2.2 * (k - 1) ** 3 + 1.2 * (k - 1) ** 2; return { o: clamp(2.4 * k) * (1 - ss(3.99, 4.59, t)), x: (e - 1) * 456 + 231 * ss(3.94, 4.69, t) ** 2, shape: ' matrix(1.09,-.0751,-.3195,1,0,0)' }; },
  mist(t) { const i = 1 - ss(2.72, 3.1, t), k = ss(3.94, 4.52, t); return { o: (1 - i) * (1 - k), y: -14 * i + 16 * k, blur: 5 * i + 5 * k }; }, // 從霧裡凝出來，再化回霧裡
  earth(t) { const k = clamp((t - 2.65) / .3); return { o: t < 2.65 ? 0 : 1 - ss(3.99, 4.59, t), y: -912.7 * (1 - k * k) + 213.7 * ss(3.94, 4.74, t) ** 2 }; },
};
export function pose(kind, time) {
  const { o, x = 0, y = 0, s = 1, blur = 0, shape = '' } = MOVE[kind](Math.floor(time * FPS + 1e-3) / FPS);
  return { opacity: +o.toFixed(3), transform: `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) scale(${s.toFixed(3)})${shape}`, blur: +blur.toFixed(2) };
}
