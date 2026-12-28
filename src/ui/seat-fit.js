// 座位排法的純計算（test/seats.test.js 直接測），畫面由 scene.js 套用
// 每種人數的 [左, 上, 右]；牌局中圍著桌子坐，窄螢幕的等候室與投票改坐上緣，把桌面讓出來
export const SPREAD = [[0, 0, 0], [0, 1, 0], [1, 0, 1], [1, 1, 1], [1, 2, 1], [1, 3, 1], [2, 2, 2], [2, 3, 2], [2, 4, 2], [3, 3, 3], [3, 4, 3], [3, 5, 3]];
/** 寬螢幕的座位大小與排法。圍著桌子坐（ring）由大到小挑第一個放得下的；視窗太矮、上下排會疊在一起或擠掉桌面中央時，
    改成所有人（含自己）分坐左右兩側（flank），中間整塊留給牌與叫牌的字。k＝對手人數。 */
export function wideFit(k, W, H, playing) {
  const [l, t] = SPREAD[k] || [Math.floor(k / 3), k - 2 * Math.floor(k / 3)], sizes = [...(k > 7 ? [] : [[116, 112]]), [96, 92], [78, 74]];
  for (const [sw, sh] of sizes) {
    const top = t ? 8 + sh + (k > 5 ? 6 : 0) : 8, sides = l > 1 || k > 5 ? top + l * sh : l ? 8 + 2 * sh + 10 : 8 + sh, felt = playing && t ? 14 + sh + 170 : 0; // 中央要放得下叫牌、牌與紀錄
    if (H >= Math.max(sides, felt)) return { sw, sh, kind: 'ring' };
  }
  const edge = Math.max(38, W / 2 - 590) + 14, left = Math.ceil((k + 1) / 2);
  const [sw, sh] = sizes.find(([w, h]) => H >= h + 30 && W - 2 * (edge + left * (w + 12)) >= 400) ?? [66, 62];
  return { sw, sh, kind: 'flank' };
}
