// 自學大老二 AI：自己和自己打了幾百萬局練出來的小型神經網路（2 層、每層 512 格）。
// 先由網路挑出幾種走法，再隨機補全別人的手牌，把每種走法往後試打到底，選平均損益最好的。
// 只會 4 人、經典台灣。「第一名就結束」和「打到剩一人」各有一個網路，計算方式一樣；其他玩法 learned() 回 undefined，由原本的打法接手。一條龍在 bigtwo.js 先處理掉了。
// 牌用整數：點數*4+花色（點數 0=3 … 12=2；花色 ♣♦♥♠）。手牌是 13 個點數各 4 個位元。
// 訓練程式在另一個專案。輸入的 496 個數字和動作表的順序，必須和那邊的 big2_env.py 完全一樣。
import { classify } from '../engine/bigtwo.js';
const IN = 496, OUT = 523; // 輸入幾個數字、有幾種動作
const WIN = 0.6, LOSS = 0.03, CAP = 60, WIDE = 6; // 贏一局的基本分、每扣一分的價值、單一輸家最多算幾分（和訓練時相同）；一次比較幾種走法
const PLACE = 0.4; // 打到剩一人：名次每分的價值
const RUNS = [[0, 1, 2, 11, 12, 12], ...Array.from({ length: 8 }, (_, i) => [i, i + 1, i + 2, i + 3, i + 4, i + 4]), [0, 1, 2, 3, 12, 12]];
const SIDE = RUNS.map((r) => r.slice(0, 5).filter((v) => v !== r[5])), BITS = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];
const [SINGLE, PAIR, STRAIGHT, FULL, QUADS, SFLUSH] = [1, 2, 3, 4, 5, 6], AT = [0, 1, 53, 131, 171, 327, 483], LEN = [0, 1, 2, 5, 5, 5, 5];
const lowest = (b, n) => { let o = 0; for (let s = 0; s < 4 && n; s++) if (b >> s & 1) { o |= 1 << s; n--; } return o; };
const KIND = new Uint8Array(OUT), KEY = new Uint8Array(OUT);
for (let a = 1; a < OUT; a++) {
  let k = 6; while (a < AT[k]) k--; KIND[a] = k; const x = a - AT[k];
  KEY[a] = k === PAIR ? (x / 6 | 0) * 4 + [1, 2, 2, 3, 3, 3][x % 6] : k === FULL || k === QUADS ? x / 12 | 0 : x;
}
/** 現在能做的動作（編號）。t：桌上 { kind, key }，kind 0 是先出；first：第一手要有梅花 3 */
function legal(m, t, first, out) {
  out.length = 0; const k = t.kind, key = t.key; if (k) out.push(0);
  const five = k === 0 || k > 2, lone = k === SINGLE && key >= 48;
  if (k < 2) for (let v = k ? key >> 2 : 0; v < 13; v++) for (let s = 0; s < 4; s++) if (m[v] >> s & 1 && (!k || v * 4 + s > key)) out.push(1 + v * 4 + s);
  if (k === 0 || k === PAIR) for (let v = k ? key >> 2 : 0; v < 13; v++) if (BITS[m[v]] > 1) for (let h = 1; h < 4; h++) if (m[v] >> h & 1 && (!k || v * 4 + h > key)) for (let l = 0; l < h; l++) if (m[v] >> l & 1) out.push(53 + v * 6 + h * (h - 1) / 2 + l);
  if (five || !lone) for (let i = 0; i < 10; i++) {
    const r = RUNS[i]; if (!(m[r[0]] && m[r[1]] && m[r[2]] && m[r[3]] && m[r[4]])) continue; const d = SIDE[i];
    for (let s = 0; s < 4; s++) {
      if (!(m[r[5]] >> s & 1)) continue; const b = 1 << s;
      if ((k === 0 || k === STRAIGHT && i * 4 + s > key) && !(m[d[0]] === b && m[d[1]] === b && m[d[2]] === b && m[d[3]] === b)) out.push(131 + i * 4 + s);
      if (m[d[0]] & b && m[d[1]] & b && m[d[2]] & b && m[d[3]] & b && (k !== SFLUSH || i * 4 + s > key)) out.push(483 + i * 4 + s);
    }
  }
  if (k === 0 || k === FULL) for (let v = k ? key + 1 : 0; v < 13; v++) if (BITS[m[v]] > 2) for (let p = 0; p < 13; p++) if (p !== v && BITS[m[p]] > 1) out.push(171 + v * 12 + (p < v ? p : p - 1));
  if (!lone && k !== SFLUSH) for (let v = k === QUADS ? key + 1 : 0; v < 13; v++) if (m[v] === 15) for (let p = 0; p < 13; p++) if (p !== v && m[p]) out.push(327 + v * 12 + (p < v ? p : p - 1));
  if (first) { let n = 0; for (const a of out) { const c = cards(m, a); if (c[0] & 1) out[n++] = a; } out.length = n; }
  return out;
}
const used = new Uint8Array(13);
/** 動作會用掉哪幾張（同樣是 13 個 4 位元）。回傳的陣列會重複使用 */
function cards(m, a) {
  used.fill(0); const k = KIND[a], x = a - AT[k];
  if (k === SINGLE) used[x >> 2] = 1 << (x & 3); else if (k === PAIR) used[x / 6 | 0] = [3, 5, 6, 9, 10, 12][x % 6];
  else if (k === FULL || k === QUADS) { const v = x / 12 | 0, q = x % 12, p = q < v ? q : q + 1; used[v] = k === FULL ? lowest(m[v], 3) : 15; used[p] = lowest(m[p], k === FULL ? 2 : 1); } else if (k) {
    const i = x >> 2, b = 1 << (x & 3), r = RUNS[i], d = SIDE[i]; used[r[5]] = b;
    if (k === SFLUSH) for (const v of d) used[v] = b; else {
      for (const v of d) used[v] = m[v] & -m[v];
      if (d.every((v) => used[v] === b)) for (let j = 3; j >= 0; j--) if (BITS[m[d[j]]] > 1) { const rest = m[d[j]] & ~b; used[d[j]] = rest & -rest; break; } // 剛好同花就換掉一張
    }
  }
  return used;
}

/** 依序是三層的權重、偏移，和中間兩個 LayerNorm 的倍率、偏移。權重先放倍率（第一層每欄一個，其他層每列一個），再放 8 位元整數 */
function network({ WEIGHTS, HIDDEN: H }) {
  const raw = atob(WEIGHTS), v = new DataView(new ArrayBuffer(raw.length)); for (let i = 0; i < raw.length; i++) v.setUint8(i, raw.charCodeAt(i));
  let at = 0; const cut = (n) => Float32Array.from({ length: n }, () => v.getFloat32((at += 4) - 4, true));
  // turn：前兩層換成一欄一欄放，輸入大多是 0，可以整欄跳過
  const grid = (r, c, turn, byCol) => { const k = cut(byCol ? c : r), o = new Float32Array(r * c); for (let i = 0; i < r; i++) for (let j = 0; j < c; j++) o[turn ? j * r + i : i * c + j] = v.getInt8(at++) * k[byCol ? j : i]; return o; };
  const w1 = grid(H, IN, true, true), b1 = cut(H), g1 = cut(H), c1 = cut(H), w2 = grid(H, H, true), b2 = cut(H), g2 = cut(H), c2 = cut(H), w3 = grid(OUT, H), b3 = cut(OUT);
  const x = new Float32Array(H), y = new Float32Array(H), n = new Uint8Array(13), gone = new Uint8Array(13), un = new Uint8Array(13);
  const norm = (a, g, c) => { let u = 0, q = 0; for (let i = 0; i < H; i++) u += a[i]; u /= H; for (let i = 0; i < H; i++) q += (a[i] - u) ** 2; const d = 1 / Math.sqrt(q / H + 1e-5); for (let i = 0; i < H; i++) { const z = (a[i] - u) * d * g[i] + c[i]; a[i] = z > 0 ? z : 0; } };
  const add = (j, v = 1) => { for (let i = 0, o = j * H; i < H; i++) x[i] += v * w1[o + i]; };
  const mask = (base, m) => { for (let v = 0; v < 13; v++) for (let s = 0, b = m[v]; b; s++, b >>= 1) if (b & 1) add(base + v * 4 + s); };
  /** 每個合法動作的機率，寫進 p */
  return (S, list, p) => {
    x.set(b1); const me = S.turn, m = S.hand[me], k = S.kind, key = S.key; gone.fill(0); for (const q of S.played) for (let v = 0; v < 13; v++) gone[v] |= q[v];
    mask(0, m); mask(128, gone); let up = 0;
    for (let v = 12; v >= 0; v--) { n[v] = BITS[m[v]]; un[v] = 4 - n[v] - BITS[gone[v]]; if (un[v]) add(180 + v, un[v] / 4); if (up) add(193 + v, up / 16); up += un[v]; for (let c = 1; c <= n[v]; c++) add(39 + c * 13 + v); }
    add(104 + k); const byRank = k === SINGLE || k === PAIR || k === STRAIGHT || k === SFLUSH; if (k) add(111 + (byRank ? key >> 2 : key)); if (byRank) add(124 + (key & 3));
    for (let i = 0; i < 10; i++) { const r = RUNS[i]; if (n[r[0]] && n[r[1]] && n[r[2]] && n[r[3]] && n[r[4]]) add(206 + i); } if (S.first) add(216);
    for (let d = 1; d < 4; d++) { const i = (me + d) % 4, b = 217 + 93 * (d - 1); mask(b, S.played[i]); if (S.left[i]) add(b + 51 + S.left[i]); if (S.passed[i]) add(b + 65); if (k && S.owner === i) add(b + 66); const y1 = S.shy[i * 2], y2 = S.shy[i * 2 + 1]; if (y1 < 13) add(b + 67 + y1); if (y2 < 13) add(b + 80 + y2); }
    norm(x, g1, c1); y.set(b2); for (let j = 0; j < H; j++) if (x[j]) { const v = x[j]; for (let i = 0, o = j * H; i < H; i++) y[i] += v * w2[o + i]; } norm(y, g2, c2);
    let top = -1e9, sum = 0; for (let q = 0; q < list.length; q++) { let s = b3[list[q]]; for (let i = 0, o = list[q] * H; i < H; i++) s += w3[o + i] * y[i]; p[q] = s; if (s > top) top = s; }
    for (let q = 0; q < list.length; q++) sum += p[q] = Math.exp(p[q] - top); for (let q = 0; q < list.length; q++) p[q] /= sum; return p;
  };
}

const copy = (S) => ({ hand: S.hand.map((h) => h.slice()), played: S.played.map((h) => h.slice()), left: S.left.slice(), shy: S.shy.slice(), passed: S.passed.slice(), kind: S.kind, key: S.key, owner: S.owner, turn: S.turn, first: S.first, last: S.last, out: S.last ? S.out.slice() : null });
/** 做一個動作，直接改 S。me 的輸贏已經確定就回 true：有人出完；打到剩一人時，是自己出完或只剩自己 */
function step(S, a, me) {
  const p = S.turn;
  if (!a) { S.passed[p] = true; if (S.kind < 3) { const i = p * 2 + S.kind - 1; S.shy[i] = Math.min(S.shy[i], S.key >> 2); } } else {
    const c = cards(S.hand[p], a); for (let v = 0; v < 13; v++) { S.hand[p][v] &= ~c[v]; S.played[p][v] |= c[v]; }
    S.left[p] -= LEN[KIND[a]]; S.kind = KIND[a]; S.key = KEY[a]; S.owner = p; S.first = false;
    if (!S.left[p]) {
      if (!S.last) return true; S.out.push(p); if (p === me || S.out.length === 3) return true;
      let t = p; do t = (t + 1) % 4; while (!S.left[t]); S.turn = S.owner = t; S.kind = S.key = 0; S.passed.fill(false); return false; // 最後一手不用壓，下一位自由領出
    }
  }
  for (let d = 1; d <= 4; d++) { const i = (p + d) % 4; if (!S.passed[i] && i !== S.owner && S.left[i]) { S.turn = i; return false; } }
  S.turn = S.owner; S.kind = S.key = 0; S.passed.fill(false); return false;
}
const lost = (S, i) => { const n = S.left[i]; return Math.min(CAP, n * (n >= 13 ? 3 : n >= 10 ? 2 : 1) * 2 ** BITS[S.hand[i][12]]); };
const worth = (S, me) => (S.last ? PLACE * (3 - 2 * (S.left[me] ? 3 : S.out.indexOf(me))) : S.left[me] ? -WIN / 3 - LOSS * lost(S, me) : WIN + LOSS * [0, 1, 2, 3].reduce((a, i) => a + (i === me ? 0 : lost(S, i)), 0));
/** 依看過的牌，隨機補全另外三家 */
function guess(S, rnd) {
  const me = S.turn, pool = [], T = copy(S); for (let v = 0; v < 13; v++) { let b = 15 & ~S.hand[me][v]; for (const q of S.played) b &= ~q[v]; for (let s = 0; s < 4; s++) if (b >> s & 1) pool.push(v * 4 + s); }
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)), t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
  let at = 0; for (let i = 0; i < 4; i++) if (i !== me) { T.hand[i].fill(0); for (let k = 0; k < S.left[i]; k++) { const c = pool[at++]; T.hand[i][c >> 2] |= 1 << (c & 3); } }
  return T;
}
/** 產生器：回傳動作編號。rounds：最多模擬幾份牌；late()：時間到就用目前最好的 */
function* choose(net, S, rnd, rounds, late) {
  const list = legal(S.hand[S.turn], S, S.first, []), P = new Float32Array(OUT), L = [], me = S.turn; if (list.length === 1) return list[0];
  net(S, list, P); let opts = list.map((a, i) => ({ a, p: P[i], s: 0, q: 0 })).sort((x, y) => y.p - x.p).filter((x, i) => !i || i < WIDE && x.p > 0.01), N = 0;
  while (N < rounds && opts.length > 1 && !late?.()) {
    const T = guess(S, rnd); // 每種走法都面對同一份假想的牌，比較才公平
    for (const o of opts) {
      const G = copy(T); let end = step(G, o.a, me);
      while (!end) { legal(G.hand[G.turn], G, G.first, L); let i = 0; if (L.length > 1) { net(G, L, P); let r = rnd(); while (i < L.length - 1 && (r -= P[i]) >= 0) i++; } end = step(G, L[i], me); }
      const w = worth(G, me); o.s += w; o.q += w * w; yield;
    }
    if (++N % 8 === 0) { const top = opts.reduce((x, y) => (y.s > x.s ? y : x)); opts = opts.filter((x) => { const d = (top.s - x.s) / N, v = (x.q + top.q) / N - (x.s / N) ** 2 - (top.s / N) ** 2; return x === top || d < 2.5 * Math.sqrt(Math.max(0.01, v) / N); }); } // 明顯落後的不再浪費時間
  }
  return opts.reduce((x, y) => (y.s > x.s ? y : x)).a;
}

const ORDER = '3456789TJQKA2', SUIT = 'CDHS', ROUNDS = 32;
const toInt = (c) => ORDER.indexOf(c[0]) * 4 + SUIT.indexOf(c[1]), pack = (l) => { const m = new Uint8Array(13); for (const c of l) { const i = toInt(c); m[i >> 2] |= 1 << (i & 3); } return m; };
const TYPE = { single: SINGLE, pair: PAIR, straight: STRAIGHT, fullhouse: FULL, quads: QUADS, straightflush: SFLUSH };
const FILES = { first: () => import('./bigtwo-net-weights.js'), last: () => import('./bigtwo-net-weights-last.js') }, nets = {}, loading = {};
const PLAYS_LIKE = { straight: 'tw', straightAllowed: 'yes', miniStraight: 'no', twoPair: 'no', jokers: 'none', flush: 'no', triple: 'no', bombs: 'any', fiveRank: 'same', passLock: 'lock', lastTwo: 'allow', scoring: 'tw' };
/** 這個局面是不是它練過的。finish 兩種都會，各用各的網路 */
export const knows = (v) => v.game === 'bigtwo' && v.counts.length === 4 && Array.isArray(v.memory?.by) && Array.isArray(v.memory.shy) && !!FILES[v.rules.finish] && Object.entries(PLAYS_LIKE).every(([k, x]) => v.rules[k] === x);

/** 下載並準備好這種結束方式的網路（各約 790 KB，用到才載）。載不到就照原本的打法，下次再試 */
export const prepare = (finish = 'first') => loading[finish] ??= FILES[finish]().then((w) => { nets[finish] = network(w); }).catch(() => { loading[finish] = null; });
export const isReady = (finish = 'first') => !!nets[finish];

const read = (v) => {
  const c = v.table && classify(v.table.cards, v.rules), kind = c ? TYPE[c.type] : 0; if (kind === undefined) return null;
  return { hand: v.counts.map((_, i) => pack(i === v.me ? v.hand : [])), played: v.memory.by.map(pack), left: [...v.counts], shy: v.memory.shy.flat(), passed: [...v.passed], kind, key: c?.key ?? 0, owner: v.table?.player ?? v.me, turn: v.me, first: !!v.mustInclude, last: v.rules.finish === 'last', out: [...v.order] };
};
/** 產生器：回傳動作；不是它練過的玩法、或還沒載入好，回 undefined */
export function* learned(v, rnd, effort, late) {
  if (!knows(v)) return undefined; const { finish } = v.rules, net = nets[finish]; if (!net) { prepare(finish); return undefined; }
  const S = read(v); if (!S) return undefined;
  const a = yield* choose(net, S, rnd, Math.min(ROUNDS, effort), late); if (!a) return { type: 'pass' };
  const c = cards(S.hand[v.me], a); return { type: 'play', cards: v.hand.filter((x) => { const i = toInt(x); return c[i >> 2] >> (i & 3) & 1; }) };
}
/** 測試用：每個合法動作的編號、機率和用到的牌 */
export const odds = (S, finish = 'first') => { const l = legal(S.hand[S.turn], S, S.first, []), p = nets[finish](S, l, new Float32Array(OUT)); return l.map((a, i) => [a, p[i]]).sort((x, y) => x[0] - y[0]); };
