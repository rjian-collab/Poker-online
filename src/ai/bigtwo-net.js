// 自學大老二 AI：自己和自己打了幾百萬局練出來的小型神經網路（2 層、每層 512 格）。
// 先由網路挑出幾種走法，再隨機補全別人的手牌，把每種走法往後試打到底，選平均損益最好的。
// 內建的玩法、2～4 人、兩種結束方式都會，用哪個網路看 which()；自訂規則（例如能單出三條）learned() 回 undefined，由原本的打法接手。
// 輪到自己時的一條龍在 bigtwo.js 先處理掉了，試打時別人湊得出一條龍也一定會出。
// 牌用整數：點數*4+花色（點數 0=3 … 12=2；花色 ♣♦♥♠）。手牌是 13 個點數各 4 個位元。
// 訓練程式在另一個專案。輸入和動作表的順序，必須和那邊的 big2_env.py（4 人經典，496 個輸入）、big2_all.py（其他玩法，577 個輸入）完全一樣。
import { classify } from '../engine/bigtwo.js';
const OLD = 523, OUT = 810; // 有幾種動作：前 523 種是 4 人經典就有的，後面是單出鬼牌、小順、兩對、一條龍
const WIN = 0.6, LOSS = 0.03, CAP = 60, WIDE = 6; // 贏一局的基本分、每扣一分的價值、單一輸家最多算幾分（和訓練時相同）；一次比較幾種走法
const PLACE = 0.4; // 打到剩一人：名次每分的價值
const RUNS = [[0, 1, 2, 11, 12, 12], ...Array.from({ length: 8 }, (_, i) => [i, i + 1, i + 2, i + 3, i + 4, i + 4]), [0, 1, 2, 3, 12, 12]];
const SIDE = RUNS.map((r) => r.slice(0, 5).filter((v) => v !== r[5])), BITS = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];
const RUNS3 = [[0, 11, 12], ...Array.from({ length: 10 }, (_, i) => [i, i + 1, i + 2]), [0, 1, 12]];
const [SINGLE, PAIR, STRAIGHT, FULL, QUADS, SFLUSH, MINI, TWO, DRAGON] = [1, 2, 3, 4, 5, 6, 7, 8, 9], AT = [0, 1, 53, 131, 171, 327, 483, 524, 572, 806], LEN = [0, 1, 2, 5, 5, 5, 5, 3, 5, 13], JOKER = OLD;
const PAIRS = []; for (let v = 0; v < 13; v++) for (let h = 1; h < 4; h++) for (let u = 0; u < v; u++) PAIRS.push([v, h, u]); // 兩對：大對的點數、最大花色、小對的點數
const AT2 = (v, h, u) => 572 + 3 * (v * (v - 1) / 2) + (h - 1) * v + u;
const lowest = (b, n) => { let o = 0; for (let s = 0; s < 4 && n; s++) if (b >> s & 1) { o |= 1 << s; n--; } return o; };
const KIND = new Uint8Array(OUT), KEY = new Uint8Array(OUT);
for (let a = 1; a < OUT; a++) {
  if (a === JOKER) { KIND[a] = SINGLE; KEY[a] = 47; continue; } // 鬼牌單出當黑桃 A
  let k = 9; while (a < AT[k]) k--; KIND[a] = k; const x = a - AT[k];
  KEY[a] = k === PAIR ? (x / 6 | 0) * 4 + [1, 2, 2, 3, 3, 3][x % 6] : k === FULL || k === QUADS ? x / 12 | 0 : k === TWO ? PAIRS[x][0] * 4 + PAIRS[x][1] : x;
}
/** 現在能做的動作（編號）。t：桌上 { kind, key }，kind 0 是先出；first：第一手要有梅花 3 */
function legal(m, t, first, out) {
  if (t.rare) return legalAll(m, t.joke[t.turn], t, first, out);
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
/** 有鬼牌、兩對、小順或不准順子時用的完整版，規則和訓練程式的 big2_all.py 一樣。J：手上幾張鬼牌 */
function legalAll(m, J, t, first, out) {
  out.length = 0; const k = t.kind, key = t.key, n = cnt, free = (q, x) => !k || k === q && x > key, bomb = (q) => q === SFLUSH ? k !== SFLUSH : k !== SFLUSH && k !== QUADS, lone = k === SINGLE && key >= 48;
  for (let v = 0; v < 13; v++) n[v] = BITS[m[v]];
  let gap = 0; for (let v = 0; v < 12; v++) if (!n[v]) gap++; // 湊得出一條龍就一定出，和 bigtwo.js 一樣
  const best = m[12] ? 31 - Math.clz32(m[12]) : -1; if (gap <= J && best >= 0 && (k !== DRAGON || best > key)) { out.push(806 + best); return out; }
  if (k) out.push(0); if (k === DRAGON) return out;
  if (k < 2) for (let c = 0; c < 52; c++) if (m[c >> 2] >> (c & 3) & 1 && free(SINGLE, c)) out.push(1 + c);
  if (!k || k === PAIR) for (let v = 0; v < 13; v++) {
    const g = J && v < 12 ? (m[v] & 8 ? m[v] & 4 ? m[v] & 2 ? 0 : 1 : 2 : 3) : -1; // 鬼牌會變成的花色：手上沒有的最大那個
    for (let h = 1; h < 4; h++) if (free(PAIR, v * 4 + h)) for (let l = 0; l < h; l++) {
      const a = m[v] >> h & 1, b = m[v] >> l & 1;
      if (a && b || g >= 0 && h === 3 && (g === 3 ? b : a && l === g) || J === 2 && v === 11 && h === 3 && l === 2 && !a && !b) out.push(53 + v * 6 + h * (h - 1) / 2 + l);
    }
  }
  if (!t.noRun && (!k || k === STRAIGHT)) for (let i = 0; i < 10; i++) {
    const d = SIDE[i], w = RUNS[i][5]; let lack = 0; for (const v of d) if (!m[v]) lack++; if (lack > J) continue;
    for (let s = 0; s < 4; s++) { const top = m[w] >> s & 1, b = 1 << s; if (free(STRAIGHT, i * 4 + s) && (top || s === 3 && w !== 12 && lack < J) && !d.every((v) => m[v] === b)) out.push(131 + i * 4 + s); }
  }
  const fill = (v, x) => (n[v] >= x ? 0 : n[v] && v < 12 ? x - n[v] : 9);
  if (!k || k === FULL) for (let v = 0; v < 13; v++) if (free(FULL, v) && fill(v, 3) <= J) for (let p = 0; p < 13; p++) if (p !== v && fill(v, 3) + fill(p, 2) <= J) out.push(171 + v * 12 + (p < v ? p : p - 1));
  let kinds = 0; for (let v = 0; v < 13; v++) if (n[v]) kinds++;
  if (!lone) for (let v = 0; v < 13; v++) if ((free(QUADS, v) || bomb(QUADS)) && fill(v, 4) <= J) for (let p = 0; p < 13; p++) if (p !== v && (n[p] || kinds === 1 && p === (v === 11 ? 10 : 11) && fill(v, 4) < J)) out.push(327 + v * 12 + (p < v ? p : p - 1));
  const suited = (r, b) => { let lack = 0; for (const v of r) if (!(m[v] & b)) { if (v === 12) return 9; lack++; } return lack === r.length ? 9 : lack; };
  if (!lone) for (let i = 0; i < 10; i++) for (let s = 0; s < 4; s++) if ((free(SFLUSH, i * 4 + s) || bomb(SFLUSH)) && suited(R5[i], 1 << s) <= J) out.push(483 + i * 4 + s);
  if (J && k < 2 && free(SINGLE, 47)) out.push(JOKER);
  if (t.mini && (!k || k === MINI)) for (let i = 0; i < 12; i++) for (let s = 0; s < 4; s++) if (free(MINI, i * 4 + s) && suited(RUNS3[i], 1 << s) <= J) out.push(524 + i * 4 + s);
  if (t.two && (!k || k === TWO)) for (let v = 1; v < 13; v++) if (n[v]) for (let h = 1; h < 4; h++) {
    if (!free(TWO, v * 4 + h)) continue; const big = m[v] >> h & 1 && m[v] & (1 << h) - 1 ? 0 : h === 3 && v < 12 ? 1 : 9; if (big > J) continue;
    for (let u = 0; u < v; u++) if (n[u]) { const need = big + (n[u] > 1 ? 0 : 1) + (kinds === 2 ? 1 : 0); if (need <= J) out.push(AT2(v, h, u)); }
  }
  if (first) { let q = 0; for (const a of out) if (cards(m, a, true)[0] & 1) out[q++] = a; out.length = q; }
  return out;
}
const R5 = RUNS.map((r) => r.slice(0, 5)), cnt = new Uint8Array(13), used = new Uint8Array(13);
const least = (b) => b & -b;
/** 動作會用掉哪幾張真的牌（同樣是 13 個 4 位元），不夠的就是用鬼牌。first：第一手，兩對的單張優先帶梅花 3。回傳的陣列會重複使用 */
function cards(m, a, first) {
  used.fill(0); if (a === JOKER) return used; const k = KIND[a], x = a - AT[k];
  if (k === SINGLE) used[x >> 2] = 1 << (x & 3); else if (k === PAIR) used[x / 6 | 0] = [3, 5, 6, 9, 10, 12][x % 6] & m[x / 6 | 0];
  else if (k === DRAGON) { for (let v = 0; v < 12; v++) used[v] = least(m[v]); used[12] = 1 << x; }
  else if (k === MINI) for (const v of RUNS3[x >> 2]) used[v] = m[v] & 1 << (x & 3);
  else if (k === TWO) {
    const [v, h, u] = PAIRS[x], hi = m[v] & 1 << h; used[v] = hi | least(m[v] & ~(1 << h)); used[u] = lowest(m[u], 2);
    let best = -1, low = 999; for (let q = 0; q < 13; q++) if (m[q] && q !== v && q !== u) { const c = first && !q && m[0] & 1 ? -1 : q + (BITS[m[q]] > 1 ? 100 : 0) + (q === 12 ? 50 : 0); if (c < low) { low = c; best = q; } }
    if (best >= 0) used[best] = least(m[best]);
  }
  else if (k === FULL || k === QUADS) { const v = x / 12 | 0, q = x % 12, p = q < v ? q : q + 1; used[v] = lowest(m[v], k === FULL ? 3 : 4); used[p] = lowest(m[p], k === FULL ? 2 : 1); } else if (k) {
    const i = x >> 2, b = 1 << (x & 3), r = RUNS[i], d = SIDE[i]; used[r[5]] = b & m[r[5]];
    if (k === SFLUSH) for (const v of d) used[v] = b & m[v]; else {
      for (const v of d) used[v] = m[v] & -m[v];
      if (d.every((v) => used[v] === b)) for (let j = 3; j >= 0; j--) if (BITS[m[d[j]]] > 1) { const rest = m[d[j]] & ~b; used[d[j]] = rest & -rest; break; } // 剛好同花就換掉一張
    }
  }
  return used;
}

/** 依序是三層的權重、偏移，和中間兩個 LayerNorm 的倍率、偏移。權重先放倍率（第一層每欄一個，其他層每列一個），再放 8 位元整數 */
function network({ WEIGHTS, HIDDEN: H, IN = 496, OUT = OLD, BITS: Q = 8 }) {
  const raw = atob(WEIGHTS), v = new DataView(new ArrayBuffer(raw.length)); for (let i = 0; i < raw.length; i++) v.setUint8(i, raw.charCodeAt(i));
  let at = 0; const cut = (n) => Float32Array.from({ length: n }, () => v.getFloat32((at += 4) - 4, true));
  // turn：前兩層換成一欄一欄放，輸入大多是 0，可以整欄跳過
  const grid = (r, c, turn, byCol) => { const k = cut(byCol ? c : r), o = new Float32Array(r * c), hi = at, lo = at += r * c; if (Q === 10) at += r * c / 4; for (let i = 0; i < r; i++) for (let j = 0; j < c; j++) o[turn ? j * r + i : i * c + j] = (Q === 10 ? v.getInt8(hi + i * c + j) * 4 + (v.getUint8(lo + (i * c + j >> 2)) >> (i * c + j & 3) * 2 & 3) : v.getInt8(hi + i * c + j)) * k[byCol ? j : i]; return o; };
  const w1 = grid(H, IN, true, true), b1 = cut(H), g1 = cut(H), c1 = cut(H), w2 = grid(H, H, true), b2 = cut(H), g2 = cut(H), c2 = cut(H), w3 = grid(OUT, H), b3 = cut(OUT);
  const all = IN > 496, x = new Float32Array(H), y = new Float32Array(H), n = new Uint8Array(13), gone = new Uint8Array(13), un = new Uint8Array(13);
  const norm = (a, g, c) => { let u = 0, q = 0; for (let i = 0; i < H; i++) u += a[i]; u /= H; for (let i = 0; i < H; i++) q += (a[i] - u) ** 2; const d = 1 / Math.sqrt(q / H + 1e-5); for (let i = 0; i < H; i++) { const z = (a[i] - u) * d * g[i] + c[i]; a[i] = z > 0 ? z : 0; } };
  const add = (j, v = 1) => { for (let i = 0, o = j * H; i < H; i++) x[i] += v * w1[o + i]; };
  const mask = (base, m) => { for (let v = 0; v < 13; v++) for (let s = 0, b = m[v]; b; s++, b >>= 1) if (b & 1) add(base + v * 4 + s); };
  /** 每個合法動作的機率，寫進 p */
  return (S, list, p) => {
    x.set(b1); const me = S.turn, m = S.hand[me], k = S.kind, key = S.key; gone.fill(0); for (const q of S.played) for (let v = 0; v < 13; v++) gone[v] |= q[v];
    mask(0, m); mask(128, gone); let up = 0;
    for (let v = 12; v >= 0; v--) { n[v] = BITS[m[v]]; un[v] = 4 - n[v] - BITS[gone[v]]; if (un[v]) add(180 + v, un[v] / 4); if (up) add(193 + v, up / 16); up += un[v]; for (let c = 1; c <= n[v]; c++) add(39 + c * 13 + v); }
    if (k < 7) add(104 + k); const byRank = k === SINGLE || k === PAIR || k === STRAIGHT || k > 5 && k < 9; if (k) add(111 + (byRank ? key >> 2 : key)); if (byRank) add(124 + (key & 3));
    for (let i = 0; i < 10; i++) { const r = RUNS[i]; if (n[r[0]] && n[r[1]] && n[r[2]] && n[r[3]] && n[r[4]]) add(206 + i); } if (S.first) add(216);
    for (let d = 1; d < 4; d++) { const i = (me + d) % 4, b = 217 + 93 * (d - 1); mask(b, S.played[i]); if (S.left[i] && S.left[i] < 14) add(b + 51 + S.left[i]); if (S.passed[i]) add(b + 65); if (k && S.owner === i) add(b + 66); const y1 = S.shy[i * 2], y2 = S.shy[i * 2 + 1]; if (y1 < 13) add(b + 67 + y1); if (y2 < 13) add(b + 80 + y2); }
    if (all) { // 全部玩法共用的網路多看這些
      const J = S.joke[me], seen = S.jout[0] + S.jout[1] + S.jout[2] + S.jout[3], rest = (S.wild ? 2 : 0) - J - seen;
      [S.two, S.mini, S.noRun, S.wild, S.last, S.n === 2, S.n === 3].forEach((q, i) => q && add(496 + i)); add(503, S.left[me] / 27); if (J) add(504); if (J > 1) add(505); if (seen) add(506, seen / 2); if (rest) add(507, rest / 2); if (k > 6) add(501 + k);
      for (let i = 0; i < 12; i++) if (RUNS3[i].reduce((q, v) => q & m[v], 15)) add(511 + i);
      for (let d = 1; d < 4; d++) { const i = (me + d) % 4, b = 523 + 18 * (d - 1), l = S.left[i]; if (l) add(b + 1, l / 27); else add(b); if (S.jout[i]) add(b + 2); if (S.jout[i] > 1) add(b + 3); if (l > 13) add(b + 4 + l - 14); }
    }
    norm(x, g1, c1); y.set(b2); for (let j = 0; j < H; j++) if (x[j]) { const v = x[j]; for (let i = 0, o = j * H; i < H; i++) y[i] += v * w2[o + i]; } norm(y, g2, c2);
    let top = -1e9, sum = 0; for (let q = 0; q < list.length; q++) { let s = b3[list[q]]; for (let i = 0, o = list[q] * H; i < H; i++) s += w3[o + i] * y[i]; p[q] = s; if (s > top) top = s; }
    for (let q = 0; q < list.length; q++) sum += p[q] = Math.exp(p[q] - top); for (let q = 0; q < list.length; q++) p[q] /= sum; return p;
  };
}

const copy = (S) => ({ ...S, hand: S.hand.map((h) => h.slice()), played: S.played.map((h) => h.slice()), left: S.left.slice(), shy: S.shy.slice(), passed: S.passed.slice(), out: S.last ? S.out.slice() : null, joke: S.joke?.slice(), jout: S.jout?.slice() });
/** 做一個動作，直接改 S。me 的輸贏已經確定就回 true：有人出完；打到剩一人時，是自己出完或只剩自己 */
function step(S, a, me) {
  const p = S.turn;
  if (!a) { S.passed[p] = true; if (S.kind < 3) { const i = p * 2 + S.kind - 1; S.shy[i] = Math.min(S.shy[i], S.key >> 2); } } else {
    const c = cards(S.hand[p], a, S.first); let real = 0; for (let v = 0; v < 13; v++) { S.hand[p][v] &= ~c[v]; S.played[p][v] |= c[v]; real += BITS[c[v]]; }
    S.left[p] -= LEN[KIND[a]]; if (S.rare) { const j = LEN[KIND[a]] - real; S.joke[p] -= j; S.jout[p] += j; } S.kind = KIND[a]; S.key = KEY[a]; S.owner = p; S.first = false;
    if (!S.left[p]) {
      if (!S.last) return true; S.out.push(p); if (p === me || S.out.length === S.n - 1) return true;
      let t = p; do t = (t + 1) % 4; while (!S.left[t]); S.turn = S.owner = t; S.kind = S.key = 0; S.passed.fill(false); return false; // 最後一手不用壓，下一位自由領出
    }
  }
  for (let d = 1; d <= 4; d++) { const i = (p + d) % 4; if (!S.passed[i] && i !== S.owner && S.left[i]) { S.turn = i; return false; } }
  S.turn = S.owner; S.kind = S.key = 0; S.passed.fill(false); return false;
}
const lost = (S, i) => { const n = S.left[i]; return Math.min(CAP, n * (n >= 13 ? 3 : n >= 10 ? 2 : 1) * 2 ** BITS[S.hand[i][12]]); };
const worth = (S, me) => (S.last ? PLACE * (S.n - 1 - 2 * (S.left[me] ? S.n - 1 : S.out.indexOf(me))) : S.left[me] ? -WIN / (S.n - 1) - LOSS * lost(S, me) : WIN + LOSS * [0, 1, 2, 3].reduce((a, i) => a + (i === me ? 0 : lost(S, i)), 0));
/** 依看過的牌，隨機補全另外三家 */
function guess(S, rnd) {
  const me = S.turn, pool = [], T = copy(S); for (let v = 0; v < 13; v++) { let b = 15 & ~S.hand[me][v]; for (const q of S.played) b &= ~q[v]; for (let s = 0; s < 4; s++) if (b >> s & 1) pool.push(v * 4 + s); }
  if (S.wild) for (let j = 2 - S.joke[me] - S.jout.reduce((a, b) => a + b); j > 0; j--) pool.push(52);
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)), t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
  let at = 0; for (let i = 0; i < 4; i++) if (i !== me) { T.hand[i].fill(0); if (S.wild) T.joke[i] = 0; for (let k = 0; k < S.left[i]; k++) { const c = pool[at++]; if (c > 51) T.joke[i]++; else T.hand[i][c >> 2] |= 1 << (c & 3); } }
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
const toInt = (c) => ORDER.indexOf(c[0]) * 4 + SUIT.indexOf(c[1]), jokers = (l) => l.filter((c) => c[0] === 'X'), pack = (l) => { const m = new Uint8Array(13); for (const c of l) if (c[0] !== 'X') { const i = toInt(c); m[i >> 2] |= 1 << (i & 3); } return m; };
const TYPE = { single: SINGLE, pair: PAIR, straight: STRAIGHT, fullhouse: FULL, quads: QUADS, straightflush: SFLUSH, ministraight: MINI, twopair: TWO };
const FILES = { all: () => import('./bigtwo-net-weights-all.js'), joker: () => import('./bigtwo-net-weights-joker.js'), first: () => import('./bigtwo-net-weights.js'), last: () => import('./bigtwo-net-weights-last.js') }, nets = {}, loading = {};
const PLAYS_LIKE = { straight: 'tw', flush: 'no', triple: 'no', bombs: 'any', fiveRank: 'same', passLock: 'lock', lastTwo: 'allow', scoring: 'tw' };
/** 用哪個網路：4 人經典兩種結束方式各有專用的，鬼牌亂鬥一個，其他玩法和人數共用一個 */
export const which = (v) => (v.rules.jokers === 'wild' ? 'joker' : v.counts.length === 4 && v.rules.straightAllowed !== 'no' && ['miniStraight', 'twoPair'].every((k) => v.rules[k] === 'no') ? v.rules.finish : 'all');
/** 這個局面是不是它練過的。*/
export const knows = (v) => v.game === 'bigtwo' && Array.isArray(v.memory?.by) && Array.isArray(v.memory.shy) && Object.entries(PLAYS_LIKE).every(([k, x]) => v.rules[k] === x);

/** 下載並準備好這種結束方式的網路（各約 790 KB～1.2 MB，用到才載）。載不到就照原本的打法，下次再試 */
export const prepare = (finish = 'first') => loading[finish] ??= FILES[finish]().then((w) => { nets[finish] = network(w); }).catch(() => { loading[finish] = null; });
export const isReady = (finish = 'first') => !!nets[finish];

const read = (v) => {
  const c = v.table && classify(v.table.cards.map((x) => v.table.as?.[x] ?? x), v.rules), kind = c ? TYPE[c.type] : 0; if (kind === undefined) return null;
  const R = v.rules, n = v.counts.length, pad = (l, x) => [...l, ...Array(4 - n).fill(x)], by = pad(v.memory.by, []), two = R.twoPair === 'yes', mini = R.miniStraight === 'yes', noRun = R.straightAllowed === 'no', wild = R.jokers === 'wild';
  return { hand: by.map((_, i) => pack(i === v.me ? v.hand : [])), played: by.map(pack), left: pad(v.counts, 0), shy: pad(v.memory.shy, [13, 13]).flat(), passed: pad(v.passed, false), kind, key: c?.key ?? 0, owner: v.table?.player ?? v.me, turn: v.me, first: !!v.mustInclude, last: R.finish === 'last', out: [...v.order],
    n, two, mini, noRun, wild, rare: two || mini || noRun || wild || n < 4, joke: by.map((_, i) => (i === v.me ? jokers(v.hand).length : 0)), jout: by.map((l) => jokers(l).length) };
};
/** 這個動作裡，鬼牌要代替哪幾張 */
function stand(m, a, u) {
  const k = KIND[a], x = a - AT[k], out = [], put = (v, s) => out.push(ORDER[v] + SUIT[s]);
  const more = (v, need) => { for (let s = 3, lack = need - BITS[u[v]]; s >= 0 && lack > 0; s--) if (!(u[v] >> s & 1)) { put(v, s); lack--; } }; // 補同點數：手上沒用到的最大花色
  if (a === JOKER) put(11, 3); else if (k === PAIR) more(x / 6 | 0, 2);
  else if (k === FULL || k === QUADS) { const v = x / 12 | 0, q = x % 12; more(v, k === FULL ? 3 : 4); more(q < v ? q : q + 1, k === FULL ? 2 : 1); }
  else if (k === TWO) { const [v, , w] = PAIRS[x]; more(v, 2); more(w, 2); if (u.filter((b) => b).length < 3) more([11, 10, 9].find((q) => q !== v && q !== w), 1); }
  else if (k === DRAGON) { for (let v = 0; v < 12; v++) if (!u[v]) put(v, 3); }
  else if (k > 2) { const s = x & 3, r = (k === MINI ? RUNS3 : R5)[x >> 2], top = RUNS[x >> 2]?.[5]; for (const v of r) if (!u[v]) put(v, k !== STRAIGHT || v === top ? s : s === 3 ? 2 : 3); }
  return out;
}
/** 產生器：回傳動作；不是它練過的玩法、或還沒載入好，回 undefined */
export function* learned(v, rnd, effort, late) {
  if (!knows(v)) return undefined; const file = which(v), net = nets[file]; if (!net) { prepare(file); return undefined; }
  const S = read(v); if (!S) return undefined;
  const a = yield* choose(net, S, rnd, Math.min(ROUNDS, effort), late); return a ? play(v, S, a) : { type: 'pass' };
}
function play(v, S, a) {
  const c = cards(S.hand[v.me], a, S.first), real = v.hand.filter((x) => { if (x[0] === 'X') return false; const i = toInt(x); return c[i >> 2] >> (i & 3) & 1; }), sub = stand(S.hand[v.me], a, [...c]);
  if (!sub.length) return { type: 'play', cards: real };
  const j = jokers(v.hand).slice(0, sub.length); return { type: 'play', cards: [...real, ...j], as: Object.fromEntries(j.map((x, i) => [x, sub[i]])) };
}
/** 測試用：這個局面所有能做的動作 */
export const options = (v) => { const S = read(v); return legal(S.hand[v.me], S, S.first, []).map((a) => ({ a, kind: KIND[a], key: KEY[a], action: a ? play(v, S, a) : { type: 'pass' } })); };
/** 測試用：每個合法動作的編號、機率和用到的牌 */
export const odds = (S, finish = 'first') => { const l = legal(S.hand[S.turn], S, S.first, []), p = nets[finish](S, l, new Float32Array(OUT)); return l.map((a, i) => [a, p[i]]).sort((x, y) => x[0] - y[0]); };
