// 同花順的畫面大小（純計算，可單獨測試）。舞台一律 360×640 單位，放在視窗正中央，k 是一單位幾像素。
// 電腦、平板用寬版影片：1440×720 單位，正中央那 360×640 和手機版是同一顆鏡頭，所以牌、植株、字的大小和位置都不變，只有背景往外延伸。
export const VW = 1440, VH = 720;
const base = (w, h) => Math.min(w / 360, h / 640, 1.5);
/** 要不要用寬版：直式舞台左右各空超過 24px，而且不是手機（螢幕短邊不到 600；手機橫放也照舊）。 */
export const useWide = (w, h, sw = w, sh = h) => Math.min(sw, sh) >= 600 && (w - 360 * base(w, h)) / 2 > 24;
/** 舞台的倍率與左上角；gap 是寬版影片還蓋不到的寬度（兩側合計，超寬螢幕才有）。 */
export function fit(w, h, wide) {
  let k = base(w, h);
  if (wide) k = Math.max(k, Math.min(h / VH, w / 360)); // 視窗比 1080 高：等比放大，影片才蓋得滿上下
  return { k, left: (w - 360 * k) / 2, top: (h - 640 * k) / 2, gap: wide ? Math.max(0, w - VW * k) : 0 };
}
