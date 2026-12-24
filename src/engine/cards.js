export const RANKS = 'A23456789TJQK';
export const SUITS = 'CDHS';

/** jokers 是整副牌堆的鬼牌總張數（0–2），不隨 decks 倍增。 */
export function makeDeck({ decks = 1, jokers = 0 } = {}) {
  const out = [];
  for (let d = 1; d <= decks; d++)
    for (const r of RANKS) for (const s of SUITS) out.push(r + s + (d > 1 ? '#' + d : ''));
  for (let j = 1; j <= Math.min(2, Number(jokers)); j++) out.push('X' + j);
  return out;
}
export const rankOf = (id) => id[0];                          // 鬼牌回 'X'
export const suitOf = (id) => (id[0] === 'X' ? null : id[1]); // 鬼牌回 null

/** 0 <= 回傳值 < n 的不偏差整數。rng 可注入，介面同 Math.random。 */
export function randInt(n, rng) {
  if (rng) return Math.floor(rng() * n);
  const limit = Math.floor(2 ** 32 / n) * n, buf = new Uint32Array(1);
  do crypto.getRandomValues(buf); while (buf[0] >= limit);
  return buf[0] % n;
}
/** 回傳洗好的新陣列，不改動輸入。 */
export function shuffle(arr, rng) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randInt(i + 1, rng);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
