// 自學吹牛 AI：自己和自己打了幾萬局練出來的小型神經網路（2 層、每層 128 格）。
// 只會 4 人或 2 人（各有一份權重）、一副牌、同點跟到底、第一名就結束的經典吹牛；其他玩法回 null，由原本的打法接手。
// 訓練程式在另一個專案。這裡的輸入（4 人 145 個、2 人 99 個），順序和數值必須和訓練時的 observe() 完全一樣。
import * as FOUR from './bluff-net-weights.js';
import * as TWO from './bluff-net-weights-2p.js';
const RANKS = 'A23456789TJQK', ix = (c) => (c[0] === 'X' ? 13 : RANKS.indexOf(c[0]));
const H = 128, OUT = 17, CONFIRM = 14, CHALLENGE = 15, NETS = { 2: TWO, 4: FOUR };
const size = (n) => 76 + 23 * (n - 1), cap = (n) => 40 * n;
const shape = (n) => [[H, size(n)], [H], [H], [H], [H, H], [H], [H], [H], [OUT, H], [OUT]]; // 權重、偏移、LayerNorm 的倍率與偏移，三層依序

const layers = {};
function load(n) {
  const { SCALES, WEIGHTS } = NETS[n];
  const raw = atob(WEIGHTS), v = new DataView(new ArrayBuffer(raw.length)); for (let i = 0; i < raw.length; i++) v.setUint8(i, raw.charCodeAt(i));
  let at = 0;
  return shape(n).map(([a, b = 1], k) => { const x = new Float32Array(a * b); for (let i = 0; i < x.length; i++, at += 2) x[i] = v.getInt16(at, true) * SCALES[k]; return x; });
}
function linear(x, w, b) {
  const n = b.length, m = x.length, y = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = b[i]; for (let j = 0, o = i * m; j < m; j++) s += w[o + j] * x[j]; y[i] = s; }
  return y;
}
function normRelu(x, g, b) {
  let mean = 0, q = 0; for (const a of x) mean += a; mean /= x.length; for (const a of x) q += (a - mean) ** 2;
  const d = Math.sqrt(q / x.length + 1e-5); return x.map((a, i) => Math.max(0, (a - mean) / d * g[i] + b[i]));
}
/** 輸入 → 17 種動作的分數。人數由輸入的長度看出來 */
export function forward(obs) {
  const n = (obs.length - 76) / 23 + 1;
  const [w1, b1, g1, c1, w2, b2, g2, c2, w3, b3] = layers[n] ??= load(n);
  return linear(normRelu(linear(normRelu(linear(obs, w1, b1), g1, c1), w2, b2), g2, c2), w3, b3);
}
/** 照機率抽一個合法動作（吹牛要有時真、有時假，不能每次都選分數最高的） */
function pick(logits, legal, rnd) {
  let top = -Infinity; for (const a of legal) top = Math.max(top, logits[a]);
  const p = legal.map((a) => Math.exp(logits[a] - top)); let r = rnd() * p.reduce((x, y) => x + y, 0);
  for (let i = 0; i < legal.length; i++) if ((r -= p[i]) < 0) return legal[i];
  return legal.at(-1);
}

const counts = (cards) => { const h = Array(14).fill(0); for (const c of cards) h[ix(c)]++; return h; };
/** 從公開的流水帳重算：誰出過什麼、誰常被抓包、確定誰手上還有哪些牌。closed：最後一手的質疑時間過了沒 */
export function replay(log, laid, me, closed, n = 4) {
  const four = (f) => Array.from({ length: n }, f), T = { put: four(() => 0), low: four(() => Array(14).fill(0)), lies: four(() => [0, 0]), doubts: four(() => [0, 0]), stung: four(() => false), burnt: four(() => false), mine: Array(14).fill(0), plays: 0, last: null };
  let open = null, shown = null, own = 0;
  const settle = () => { // 沒人抓就過了：其他人都算選了相信
    if (!open) return; T.doubts.forEach((d, i) => { if (i !== open.p) d[1]++; }); T.burnt.fill(false); T.stung[open.p] = false; open = null;
  };
  for (const [t, a, b, c] of log) {
    if (t === 'p') {
      settle(); T.plays++; T.put[a] += c; T.low[a] = T.low[a].map((x) => Math.max(0, x - c)); T.last = { p: a, r: ix(b), n: c }; open = { p: a, trust: [], by: null };
      if (a === me) counts(laid[own++] ?? '').forEach((x, r) => { T.mine[r] += x; });
    } else if (t === 't') open?.trust.push(a);
    else if (t === 'c') { if (open) open.by = a; }
    else if (t === 'r' && open) {
      for (const i of open.trust) T.doubts[i][1]++; T.burnt.fill(false); T.lies[open.p][1]++; if (!b) T.lies[open.p][0]++; T.stung[open.p] = !b;
      if (open.by !== null) { T.doubts[open.by][0]++; T.doubts[open.by][1]++; T.burnt[open.by] = b; }
      shown = open.p === me ? Array(14).fill(0) : counts(a); open = null; // 自己那手已經算在 mine 裡
    } else if (t === 'k') {
      if (a !== me) T.low[a] = T.low[a].map((x, r) => x + T.mine[r] + (shown?.[r] ?? 0));
      T.put.fill(0); T.mine.fill(0); T.last = null; shown = null;
    } else if (t === 'q') { const r = ix(b); T.low[a][r] = Math.max(0, T.low[a][r] - 4); }
  }
  if (closed) settle();
  return T;
}

/** 和訓練時的 observe() 一樣的數字。phase：0 喊點數、1 選牌、2 抓或相信 */
export function observe(v, T, { hand, sel, claim, phase }) {
  const N = v.counts.length, o = new Float32Array(size(N)), me = v.me, rel = Array.from({ length: N - 1 }, (_, k) => (me + k + 1) % N), gone = [...RANKS].map((r) => v.gone[r] ?? 0), L = T.last;
  for (let r = 0; r < 14; r++) { o[r] = hand[r] / 4; o[14 + r] = sel[r] / 4; o[57 + r] = T.mine[r] / 4; }
  o[28 + phase] = 1; if (claim >= 0) o[31 + claim] = 1; gone.forEach((x, r) => { o[44 + r] = x / 4; });
  o[71] = T.put.reduce((a, b) => a + b, 0) / 52; o[72] = (L?.n ?? 0) / 4; o[73] = L ? 0 : 1; o[74] = T.plays / cap(N);
  if (L && L.p !== me) { // 一定是假的：張數比真牌最多可能的張數還多
    let left = 4 - gone[L.r] - hand[L.r] - sel[L.r] - T.mine[L.r]; for (const i of rel) if (i !== L.p) left -= T.low[i][L.r];
    o[75] = L.n > Math.max(0, Math.min(3, left)) ? 1 : 0;
  }
  rel.forEach((i, k) => {
    const at = 76 + 23 * k, held = v.counts[i];
    o[at] = held / 13; o[at + 1] = L?.p === i ? 1 : 0; o[at + 2] = T.put[i] / 13; T.low[i].forEach((x, r) => { o[at + 3 + r] = x / 4; });
    [T.lies[i], T.doubts[i]].forEach(([yes, n], j) => { o[at + 17 + 2 * j] = (yes + 1) / (n + 2); o[at + 18 + 2 * j] = n / (n + 6); });
    o[at + 21] = T.stung[i] ? 1 : 0; o[at + 22] = T.burnt[i] ? 1 : 0;
  });
  return o;
}

const PLAYS_LIKE = { sequence: 'same', challenger: 'any', penalty: 'pile', jokers: 'none', maxCards: '4', lastCard: 'challenge', finish: 'first' };
/** 這個局面是不是它練過的 */
const knows = (v) => !!NETS[v.counts.length] && v.decks === 1 && Array.isArray(v.memory?.log) && Array.isArray(v.memory.laid) && Object.entries(PLAYS_LIKE).every(([k, x]) => v.rules[k] === x);

// 練出來的電腦太老實、又太愛抓三張，所以再調整。HIDE 愈大愈常藏真牌（4 以上會明顯變弱）；THREE 是上一手三張有可能是真的時，原本想抓的有幾成真的去抓
const HIDE = 2.5, THREE = 0.5;
// 輪到我出牌時，抓錯和騙人被抓一樣要收整疊，不如放過、跟著混一張，把牌堆推給別人。數字是原本想抓、改成放過的機率
const EASE = { 2: 0.7, 4: 0.9 };
/** 對方還有 5 張以上，而且下一個就是我：放過也不吃虧。對方快出完就要認真抓 */
const calm = (v, T) => v.counts[T.last.p] > 4 && (T.last.p + 1) % v.counts.length === v.me;
/** 上一手三張是不是真的有可能：從我看得到的牌算，外面還有三張以上。4 人時要我完全沒有那個點數才算 */
const threeOk = (T, hand, N, left) => T.last.n === 3 && left > 0 && hand[T.last.r] + T.mine[T.last.r] <= (N === 2 ? 1 : 0);

/** 回傳動作；不是它練過的玩法、或拖太久了，回 null */
export function learned(v, rnd) {
  if (!knows(v)) return null;
  const N = v.counts.length, T = replay(v.memory.log, v.memory.laid, v.me, !v.window, N); if (T.plays >= cap(N)) return null;
  const hand = counts(v.hand), sel = Array(14).fill(0), see = (phase, claim) => forward(observe(v, T, { hand, sel, claim, phase }));
  if (v.window) {
    const a = pick(see(2, ix(v.window.claim)), [CHALLENGE, CHALLENGE + 1], rnd);
    return { type: a === CHALLENGE && !(threeOk(T, hand, N, v.counts[T.last.p]) && rnd() > THREE) && !(calm(v, T) && rnd() < EASE[N]) ? 'challenge' : 'trust' };
  }
  const ok = v.allowedClaims.map(ix), claim = T.last ? T.last.r : pick(see(0, -1), ok, rnd); if (!ok.includes(claim)) return null;
  // 一張一張挑。先挑和喊的點數相同的，再照 A 到 K，同一組牌只有一種挑法
  const order = (r) => (r === claim ? 0 : r + 1); let key = 0, n = 0;
  const shy = N === 4 && v.hand.length > 1; // 4 人：手上有真牌也常換成假牌出，不只沒牌才騙
  while (n < 4 && n < v.hand.length) {
    const legal = []; for (let r = 0; r < 13; r++) if (hand[r] && order(r) >= key) legal.push(r); if (n) legal.push(CONFIRM);
    const l = legal.length > 1 && see(1, claim); if (l && shy && !n && hand[claim]) l[claim] -= HIDE;
    const a = l ? pick(l, legal, rnd) : legal[0]; if (a === CONFIRM) break;
    hand[a]--; sel[a]++; n++; key = order(a);
  }
  const left = [...sel], cards = v.hand.filter((c) => left[ix(c)]-- > 0);
  return { type: 'play', cards, claim: RANKS[claim] };
}
