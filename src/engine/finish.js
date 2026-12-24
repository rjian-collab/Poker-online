// 「有人出完後呢？」兩個引擎、投票與規則頁共用
export const FINISH = [
  { id: 'first', label: '第一名就結束', help: '依剩牌計分' },
  { id: 'last', label: '打到剩一人', help: '依名次計分' },
];
export const finishRule = {
  key: 'finish', label: '有人出完後', help: '有人出完手牌時，這局要不要繼續。', default: 'first',
  options: [{ value: 'first', label: '第一名就結束', help: '馬上結束，依剩牌計分。' }, { value: 'last', label: '打到剩一人', help: '其他人繼續，直到只剩一人有牌，依名次計分。' }],
};
const out = (s, i) => !!s.order?.includes(i); // 舊存檔沒有 order
/** p 之後第一位還在玩的人；沒有別人時回 p 自己。 */
export function nextIn(s, p) { const n = s.hands.length; for (let k = 1; k < n; k++) if (!out(s, (p + k) % n)) return (p + k) % n; return p; }
export const isOut = out;
/** p 出完：排入名次。回 true 表示只剩一人有牌，那人已補為末名。 */
export function rankOut(s, p, events) {
  s.order = [...(s.order ?? []), p];
  events.push({ type: 'finish', player: p, rank: s.order.length, text: `{p${p}} 出完牌，第 ${s.order.length} 名！` });
  const left = s.hands.map((_, i) => i).filter((i) => !out(s, i));
  if (left.length > 1) return false;
  s.order.push(...left);
  events.push({ type: 'over', player: s.order[0], text: `只剩 {p${left[0]}} 有牌，這局打完了` });
  return true;
}
/** 第 k 名得 人數 + 1 − 2k 分，總和為零。 */
export function rankDelta(order) { const d = Array(order.length); order.forEach((p, i) => { d[p] = order.length - 1 - 2 * i; }); return d; }
