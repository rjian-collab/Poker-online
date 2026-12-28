// 大老二電腦。只看自己座位的 view：自己的手牌、桌面、各家張數、已經打出來的牌。
// 內部用整數代表牌：v*4+s（v：0=3 … 12=2；s：♣♦♥♠），52、53 是鬼牌。
// 鬼牌單出算黑桃 A，任何牌型都不能當 2。
import { knows, learned } from './bigtwo-net.js';
import { classify, dragonIn, legalReason } from '../engine/bigtwo.js';

const ORDER = '3456789TJQKA2', SUIT = 'CDHS';
const toInt = (c) => (c[0] === 'X' ? 51 + Number(c[1]) : ORDER.indexOf(c[0]) * 4 + SUIT.indexOf(c[1]));
const toId = (i) => (i > 51 ? `X${i - 51}` : ORDER[i >> 2] + SUIT[i & 3]);
const TYPES = ['single', 'pair', 'triple', 'ministraight', 'twopair', 'straight', 'flush', 'fullhouse', 'quads', 'straightflush', 'dragon'];
const [SINGLE, PAIR, TRIPLE, MINI, TWO, STR, , FULL, QUAD, SF, DRAGON] = TYPES.map((_, i) => i);
const JOKER = 47; // 單張鬼牌的大小：黑桃 A
const FLUSH = 6, SIZE = [1, 2, 3, 3, 5, 5, 5, 5, 5, 5, 13];
// 由小到大的順與小順（台式）；[點數…, 決定大小的點數]
const RUN5 = [[0, 1, 2, 11, 12, 12], ...Array.from({ length: 8 }, (_, i) => [i, i + 1, i + 2, i + 3, i + 4, i + 4]), [0, 1, 2, 3, 12, 12]];
const RUN3 = [[0, 11, 12], ...Array.from({ length: 10 }, (_, i) => [i, i + 1, i + 2]), [0, 1, 12]];
const LOW = [0, 0, 1, 0, 2, 0, 1, 0, 3, 0, 1, 0, 2, 0, 1, 0], HIGH = [0, 0, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 3], BITS = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];

const flags = (r) => ({ mini: r.miniStraight === 'yes', two: r.twoPair === 'yes', str: r.straightAllowed !== 'no', triple: r.triple === 'yes', any: r.bombs !== 'five', lock: r.passLock !== 'free' });

// 還沒出現的牌（每個點數幾張）。困難級會記牌，所以知道 K 什麼時候變成最大；null 表示不記牌
let LIVE = null;
const above = (k) => { let n = 0; for (let v = (k >> 2) + 1; v < 13; v++) n += LIVE[v]; return n + (k < JOKER ? LIVE[13] : 0); };
const pairsAbove = (k) => { let n = 0; for (let v = (k >> 2) + 1; v < 13; v++) n += LIVE[v] > 3 ? 0.9 : LIVE[v] === 3 ? 0.6 : LIVE[v] === 2 ? 0.3 : 0; return n; };
/** 這手牌有多可能拿到牌權，0–1；怪物更高。拿來估「還要幾輪才能出完」 */
function power(it) {
  if (LIVE && it.t === SINGLE) return 0.97 * Math.exp(-0.26 * above(it.k));
  if (LIVE && it.t === PAIR) return 0.97 * Math.exp(-0.75 * pairsAbove(it.k));
  switch (it.t) {
    case SINGLE: return it.k >= 48 ? 0.82 + (it.k - 48) * 0.05 : it.k >= 44 ? 0.5 : it.k >= 40 ? 0.28 : it.k * 0.004;
    case PAIR: return it.k >= 48 ? 0.95 : it.k >= 44 ? 0.75 : it.k >= 40 ? 0.52 : it.k * 0.009;
    case TRIPLE: return 0.3 + it.k * 0.05;
    case MINI: return 0.3 + it.k * 0.01;
    case TWO: return 0.3 + it.k * 0.012;
    case STR: return 0.3 + it.k * 0.013;
    case FLUSH: return 0.5;
    case FULL: return 0.5 + it.k * 0.038;
    case QUAD: return 1.45 + it.k * 0.01;
    default: return 1.6;
  }
}
const item = (t, k, c) => { const x = { t, k, c, w: 0 }; x.w = power(x); return x; };

// ---- 拆牌：把手牌分成幾手，讓「還要幾輪」最少 ----
function maskOf(cards) { const m = new Uint8Array(14); for (const c of cards) if (c > 51) m[13]++; else m[c >> 2] |= 1 << (c & 3); return m; }
function less(m, cards) { const o = m.slice(); for (const c of cards) if (c > 51) o[13]--; else o[c >> 2] &= ~(1 << (c & 3)); return o; }
const jokers = (m, n) => (n === 0 ? [] : m[13] === 1 ? [m.jk ?? 52] : n === 1 ? [52] : [52, 53]);
const take = (m, v, n) => { const o = []; let b = m[v]; while (n-- > 0 && b) { const s = LOW[b]; o.push(v * 4 + s); b &= b - 1; } return o; };

/** 所有值得考慮的五張牌。鬼牌補缺，但每手最多用 m[13] 張。all：找可以壓牌的走法時，順的最大張也試大花色 */
function fives(m, F, all) {
  const out = [], J = m[13];
  for (let i = 0; i < 10; i++) {
    const r = RUN5[i]; let miss = 0, top = r[5];
    for (let j = 0; j < 5; j++) { if (!m[r[j]]) miss++; }
    for (let s = 0; s < 4; s++) { // 同花順
      let lack = 0; for (let j = 0; j < 5; j++) if (!(m[r[j]] >> s & 1)) lack++;
      if (lack <= J && !(r.slice(0, 5).includes(12) && !(m[12] >> s & 1))) { const c = []; for (let j = 0; j < 5; j++) if (m[r[j]] >> s & 1) c.push(r[j] * 4 + s); out.push(item(SF, i * 4 + s, [...c, ...jokers(m, lack)])); }
    }
    if (!F.str || miss > J || miss > 1 && !all || r.slice(0, 5).includes(12) && !m[12]) continue;
    // 先拿不成對的花色；最大張可以挑最大花色
    for (const hi of all && m[top] ? [0, 1] : [0]) {
      const c = []; for (let j = 0; j < 5; j++) { const b = m[r[j]]; if (b) c.push(r[j] * 4 + (r[j] === top && hi ? HIGH[b] : LOW[b])); }
      if (c.length === 5 && c.every((x) => (x & 3) === (c[0] & 3))) { const j = r.slice(0, 5).findIndex((v) => BITS[m[v]] > 1); if (j < 0) continue; c[j] = r[j] * 4 + HIGH[m[r[j]] & ~(1 << (c[j] & 3))]; }
      const tc = c.find((x) => x >> 2 === top); out.push(item(STR, i * 4 + (tc === undefined ? 3 : tc & 3), [...c, ...jokers(m, miss)]));
      if (all && !hi && tc !== undefined && BITS[m[top]] < 2) break;
    }
  }
  const kick = (skip, n, used = 0) => { // 最該丟的零牌；只剩鬼牌能配時就用鬼牌（used：同一手已經用掉幾張鬼牌）
    let best = -1, bs = 99; for (let v = 0; v < 13; v++) { const n2 = BITS[m[v]]; if (!n2 || skip.includes(v)) continue; const sc = v + (n2 > 1 ? 9 + n2 : 0) + (v === 12 ? 9 : 0); if (sc < bs) { bs = sc; best = v; } }
    return best >= 0 ? take(m, best, n) : n === 1 && J > used ? jokers(m, used + 1).slice(-1) : null;
  };
  for (let v = 0; v < 13; v++) {
    const n = BITS[m[v]]; if (!n) continue;
    if (n + (v === 12 ? 0 : J) >= 4) { const k = kick([v], 1, 4 - n); if (k) out.push(item(QUAD, v, [...take(m, v, 4), ...jokers(m, 4 - n), ...k])); }
    const need = 3 - Math.min(3, n);
    if (need <= (v === 12 ? 0 : J)) {
      let seen = 0;
      for (let u = 0; u < 13 && seen < (all ? 3 : 2); u++) {
        const n2 = BITS[m[u]]; if (u === v || !n2 || n2 > 2 && !all && seen) continue; const lack = 2 - Math.min(2, n2); if (need + lack > J || u === 12 && lack) continue;
        seen++; out.push(item(FULL, v, [...take(m, v, 3), ...take(m, u, 2), ...jokers(m, need + lack)]));
      }
    }
    if (F.two && n >= 2) for (let u = 0, seen = 0; u < v && seen < 3; u++) if (BITS[m[u]] === 2) { const k = kick([v, u], 1); if (k) { seen++; out.push(item(TWO, v * 4 + (n === 2 ? HIGH[m[v]] : take(m, v, 2)[1] & 3), [...take(m, v, 2), ...take(m, u, 2), ...k])); } }
  }
  return out;
}
function minis(m) {
  const out = []; for (let i = 0; i < 12; i++) { const r = RUN3[i]; for (let s = 0, b = m[r[0]] & m[r[1]] & m[r[2]]; s < 4; s++) if (b >> s & 1) out.push(item(MINI, i * 4 + s, r.map((v) => v * 4 + s))); }
  return out;
}
function rest(m, F) { // 剩下的零散牌
  const out = []; let J = m[13];
  for (let v = 0; v < 13; v++) {
    const n = BITS[m[v]]; if (!n) continue; const c = take(m, v, 4);
    if (n === 1) out.push(item(SINGLE, c[0], c)); else if (n === 2) out.push(item(PAIR, c[1], c));
    else if (n === 3) { if (F.triple) out.push(item(TRIPLE, v, c)); else { out.push(item(PAIR, c[1], [c[0], c[1]]), item(SINGLE, c[2], [c[2]])); } }
    else out.push(item(PAIR, c[1], [c[0], c[1]]), item(PAIR, c[3], [c[2], c[3]]));
  }
  for (const j of jokers(m, J)) out.push(item(SINGLE, JOKER, [j]));
  return out;
}
const total = (list) => { let s = 0; for (const x of list) s += 1 - x.w * 0.92; return s; };
/** 回傳最好的拆法（幾手牌的清單）。budget 是最多試幾種 */
function plan(m, F, budget = 40) {
  let best = null, cost = 1e9, left = budget;
  const go = (cur, picked, base, from) => {
    const r = rest(cur, F), c = base + total(r); left--;
    if (c < cost) { cost = c; best = [...picked, ...r]; }
    if (left <= 0) return;
    let n = 0; for (let v = 0; v < 14; v++) n += v < 13 ? BITS[cur[v]] : cur[v];
    const list = n >= 5 ? fives(cur, F) : []; if (F.mini && n >= 3) list.push(...minis(cur));
    // 先試最有價值的：消掉的零牌多、本身又大
    for (const x of list) { let loose = 0; for (const y of x.c) loose += y > 51 ? -0.8 : BITS[cur[y >> 2]] === 1 ? 1 : 0.45; x.v = loose - (loose > 0 ? 0 : 1) + x.w - (x.c.some((y) => y >> 2 === 12) ? 0.8 : 0); }
    list.sort((a, b) => b.v - a.v);
    const width = budget > 30 ? 6 : 2;
    for (let i = 0; i < list.length && i < width && left > 0; i++) go(less(cur, list[i].c), [...picked, list[i]], base + 1 - list[i].w * 0.92, i);
  };
  go(m, [], 0, 0); best.cost = cost; return best;
}

// 一條龍什麼都能壓，只有更大的龍能壓它（think 一開始就處理掉了，這裡不會遇到兩條龍）；怪物牌壓不了一張 2
const beats = (a, t, F) => (t.t === DRAGON ? false : a.t === DRAGON ? true : a.t === t.t ? a.k > t.k : a.t >= QUAD && !(t.t === SINGLE && t.k >> 2 === 12) && (t.t >= QUAD ? a.t > t.t : F.any || SIZE[t.t] === 5));

// ---- 出牌判斷：普通級直接用，困難級拿來模擬。items：拆好的手牌；low：對手最少剩幾張；rnd：0–1 亂數 ----
function leadPick(items, low, rnd) {
  const n = items.length; if (n === 1) return 0;
  let best = 0, bs = 1e9;
  if (n === 2) { const a = items[0].w > items[1].w ? 0 : 1; if (items[a].w >= 0.8) return a; }
  for (let i = 0; i < n; i++) {
    const x = items[i], sz = x.c.length;
    let s = x.w - sz * 0.07 + rnd() * 0.08;
    if (x.t >= QUAD) s += n > 3 ? 1 : 0;
    if (low <= 1 && sz === 1) s = 5 - x.k / 60; else if (low === 2 && sz === 2) s = 4 - x.k / 60; else if (low < 5 && sz > low) s -= 0.3;
    if (s < bs) { bs = s; best = i; }
  }
  return best;
}
function followPick(items, table, F, low, rnd) {
  let best = -1, bomb = -1;
  for (let i = 0; i < items.length; i++) {
    const x = items[i]; if (!beats(x, table, F)) continue;
    if (x.t === table.t && x.t < QUAD) { if (best < 0 || x.k < items[best].k) best = i; } else if (bomb < 0 || x.w < items[bomb].w) bomb = i;
  }
  const n = items.length;
  if (best >= 0) {
    if (n === 1 || low <= 2) { if (low === 1 && table.t === SINGLE) for (let i = 0; i < n; i++) if (items[i].t === SINGLE && items[i].k > items[best].k) best = i; return best; }
    const x = items[best]; // 大牌不急著壓小牌
    if (x.w > 0.7 && table.k < 40 && x.t <= PAIR && n > 3 && low > 5 && rnd() < 0.2) return bomb >= 0 && rnd() < 0.05 ? bomb : -1;
    return best;
  }
  if (bomb >= 0 && (n <= 3 || low <= 6 || rnd() < 0.12)) return bomb;
  return -1;
}
/** 沒有現成的可以壓時，拆開較大的組合。回傳要出的 item 或 null */
function split(m, table, low, count) {
  if (table.t !== SINGLE && table.t !== PAIR) return null;
  if (low > 4 && count > 5 && table.k > 28) return null;
  const need = table.t === SINGLE ? 1 : 2;
  for (let v = table.k >> 2; v < 13; v++) {
    const n = BITS[m[v]]; if (n < need) continue; const c = take(m, v, 4);
    if (need === 1) { const x = c.find((y) => y > table.k); if (x !== undefined && (low <= 4 || v >= 9)) return item(SINGLE, x, [x]); } else if (c.at(-1) > table.k && (low <= 4 || n === 2)) return item(PAIR, c.at(-1), c.slice(-2));
  }
  return null;
}

// ---- 走法產生：自己真的要出的牌才用，之後一律交給引擎確認 ----
function candidates(m, F, table) {
  const out = [], add = (x) => { if (!table || beats(x, table, F)) out.push(x); };
  for (let v = 0; v < 13; v++) {
    const c = take(m, v, 4); if (!c.length) continue;
    if (!table || table.t === SINGLE) { const low = c.find((x) => !table || x > table.k); if (low !== undefined) { add(item(SINGLE, low, [low])); if (c.at(-1) !== low && v > 9) add(item(SINGLE, c.at(-1), [c.at(-1)])); } }
    if (!table || table.t === PAIR) {
      if (c.length > 1) { add(item(PAIR, c[1], [c[0], c[1]])); if (c.length > 2) add(item(PAIR, c.at(-1), [c.at(-2), c.at(-1)])); if (c.length === 4) add(item(PAIR, c[3], [c[0], c[3]])); }
      if (m[13] && v !== 12) add(item(PAIR, v * 4 + 3, [c[0], ...jokers(m, 1)]));
    }
    if (F.triple && (!table || table.t === TRIPLE) && c.length + (v === 12 ? 0 : m[13]) > 2) add(item(TRIPLE, v, [...c.slice(0, 3), ...jokers(m, Math.max(0, 3 - c.length))]));
  }
  if (m[13] && (!table || table.t === SINGLE)) add(item(SINGLE, JOKER, jokers(m, 1)));
  if (m[13] > 1 && (!table || table.t === PAIR)) add(item(PAIR, JOKER, jokers(m, 2))); // 兩張鬼牌是一對 A
  if (F.mini && (!table || table.t === MINI)) {
    minis(m).forEach(add);
    if (m[13]) for (let i = 0; i < 12; i++) for (let s = 0; s < 4; s++) { const c = RUN3[i].filter((v) => m[v] >> s & 1).map((v) => v * 4 + s); if (c.length < 3 && c.length + m[13] >= 3 && c.length && !(RUN3[i].includes(12) && !(m[12] >> s & 1))) add(item(MINI, i * 4 + s, [...c, ...jokers(m, 3 - c.length)])); }
  }
  if (!table || F.any || SIZE[table.t] === 5) fives(m, F, true).forEach(add);
  return out;
}

const read = (v) => {
  const F = flags(v.rules), hand = v.hand.map(toInt), m = maskOf(hand); if (m[13] === 1) m.jk = hand.find((x) => x > 51);
  let table = null;
  if (v.table) { const c = classify(v.table.cards.map((x) => v.table.as?.[x] ?? x), { ...v.rules, triple: 'yes', flush: 'suit', twoPair: 'yes', miniStraight: 'yes', straightAllowed: 'yes' }); table = { t: TYPES.indexOf(c.type), k: c.key, c: v.table.cards }; }
  const n = v.counts.length, live = [...Array(n).keys()].filter((i) => i !== v.me && !v.order?.includes(i));
  return { F, hand, m, table, n, live, low: Math.min(...live.map((i) => v.counts[i])) };
};
const jokerSafe = (m, x) => (m.jk ? x.c.map((y) => (y > 51 ? m.jk : y)) : x.c); // 手上只有一張鬼牌時，用真的那張
/** 引擎說了算：不合法的走法全部丟掉，牌型也以引擎的解讀為準 */
function legal(v, m, list) {
  const seen = new Set(), out = [];
  for (const x of list) {
    const c = jokerSafe(m, x), ids = c.map(toId), key = [...c].sort((a, b) => a - b).join(); if (seen.has(key)) continue; seen.add(key);
    if (legalReason(v, ids)) continue;
    out.push({ ...x, c, ids });
  }
  return out;
}
const play = (x) => ({ type: 'play', cards: x.ids });
const PASS = { type: 'pass' };
function moves(v, R) {
  let list = legal(v, R.m, candidates(R.m, R.F, R.table));
  if (!list.length && !v.canPass) list = legal(v, R.m, [...(v.mustInclude ? [item(SINGLE, toInt(v.mustInclude), [toInt(v.mustInclude)])] : []), ...R.hand.map((c) => item(SINGLE, c > 51 ? JOKER : c, [c]))]);
  return list;
}

// ---- 簡單：會出合法的牌，但像新手 ----
function easy(v, R, rnd) {
  const list = moves(v, R).filter((x) => x.t < QUAD || rnd() < 0.3);
  const any = list.length ? list : moves(v, R);
  if (v.canPass && (!any.length || rnd() < 0.18)) return PASS; // 有牌也會不敢出
  if (v.table) { // 常拿大牌壓小牌、拆散對和順
    any.sort((a, b) => a.k - b.k); return play(any[rnd() < 0.5 ? 0 : Math.floor(rnd() * any.length)]);
  }
  const small = any.filter((x) => x.c.length < 3); // 先出時多半一張一張丟，不記得湊五張
  const pool = small.length && rnd() < 0.7 ? small : any;
  return play(pool[Math.floor(rnd() ** 2 * pool.length)]);
}

// ---- 普通：拆好牌再出，留大牌，盯著別人剩幾張 ----
function normal(v, R, rnd) {
  const all = moves(v, R).find((x) => x.c.length === R.hand.length); if (all) return play(all); // 一手出完
  const items = plan(R.m, R.F, 60);
  if (!R.table) {
    if (v.mustInclude) { const c = toInt(v.mustInclude), x = legal(v, R.m, items.filter((y) => y.c.includes(c)))[0]; return play(x ?? moves(v, R)[0]); }
    const x = legal(v, R.m, [items[leadPick(items, R.low, rnd)]])[0]; return play(x ?? moves(v, R)[0]);
  }
  const i = followPick(items, R.table, R.F, R.low, rnd), x = i >= 0 ? items[i] : split(R.m, R.table, R.low, R.hand.length), ok = x && legal(v, R.m, [x])[0];
  return ok ? play(ok) : v.canPass ? PASS : play(moves(v, R)[0]);
}

// ---- 困難：依已經出現的牌，隨機補全對手手牌，每種走法都往後打完再比較 ----
const penalty = (n, twos) => n * (n >= 13 ? 3 : n >= 10 ? 2 : 1) * 2 ** twos;
/** 從某個局面照普通級的打法打完。P：各家 { m, items, n }；回傳我的得分 0–1 上下 */
function rollout(P, me, turn, table, by, passed, ranked, F, rnd) {
  const n = P.length; let out = 0; const lively = () => { let c = 0; for (const p of P) if (p.n) c++; return c; };
  let alive = lively();
  for (const p of P) if (!p.n) out++;
  if (!P[me].n) return ranked ? 1 - (2 * (out - 1)) / (n - 1) : 1;
  for (let guard = 0; guard < 400; guard++) {
    const p = P[turn]; let low = 99; for (let i = 0; i < n; i++) if (i !== turn && P[i].n && P[i].n < low) low = P[i].n;
    let x = null;
    if (!table) { const i = leadPick(p.items, low, rnd); x = p.items[i]; p.items.splice(i, 1); } else {
      const i = followPick(p.items, table, F, low, rnd);
      if (i >= 0) { x = p.items[i]; p.items.splice(i, 1); } else if ((x = split(p.m, table, low, p.n))) p.items = plan(less(p.m, x.c), F, 6);
    }
    if (x) {
      p.m = less(p.m, x.c); p.n -= x.c.length; table = x; by = turn; if (!F.lock) passed.fill(false);
      if (!p.n) {
        out++; alive--;
        if (turn === me) { if (ranked) return 1 - (2 * (out - 1)) / (n - 1); let w = WIN; for (const q of P) w += Math.min(60, penalty(q.n, BITS[q.m[12]])) * LOSS; return w; }
        if (!ranked) return -Math.min(60, penalty(P[me].n, BITS[P[me].m[12]])) * LOSS;
        if (alive === 1) return -1;
        // 出完者的最後一手不用壓，下一位自由領出
        table = null; passed.fill(false); do turn = (turn + 1) % n; while (!P[turn].n); continue;
      }
    } else passed[turn] = true;
    // 換下一位；沒人能接就清桌
    let next = -1; for (let k = 1; k <= n; k++) { const i = (turn + k) % n; if (i !== by && P[i].n && !passed[i]) { next = i; break; } }
    if (next < 0) { table = null; passed.fill(false); let l = by; while (!P[l].n) l = (l + 1) % n; turn = l; } else turn = next;
  }
  return 0;
}
// 讓出執行權時，別的局可能會插進來算，所以 LIVE 要先收好
function* rest_() { const x = LIVE; LIVE = null; yield; LIVE = x; }
const gone = (v, R) => new Set([...R.hand, ...(v.memory?.played ?? []).map(toInt), ...(v.table ? v.table.cards.map(toInt) : [])]);
function unseen(v, R) { const seen = gone(v, R), o = new Uint8Array(14); for (let c = 0; c < (v.rules.jokers === 'wild' ? 54 : 52); c++) if (!seen.has(c)) o[c >> 2]++; return o; }
/** 對手手牌的可能分法。之前「不出」透露的訊息拿來挑比較合理的一份 */
function dealer(v, R, rnd) {
  const seen = gone(v, R), pool = [];
  for (let c = 0; c < (v.rules.jokers === 'wild' ? 54 : 52); c++) if (!seen.has(c)) pool.push(c);
  const passes = (v.memory?.passes ?? []).filter((x) => x.p !== v.me && x.k !== undefined);
  const once = () => {
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)), t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
    let at = 0; return v.counts.map((n, i) => (i === v.me ? null : maskOf(pool.slice(at, at += n))));
  };
  const odd = (H) => { let s = 0; for (const x of passes) { const m = H[x.p]; if (!m) continue; for (let w = (x.k >> 2) + 1; w < 12; w++) if (x.t === 'single' ? BITS[m[w]] === 1 : BITS[m[w]] === 2) s++; } return s; };
  return { sure: R.live.length === 1, next() { if (R.live.length === 1 || !passes.length) return once(); let a = once(), sa = odd(a); for (let k = 0; k < 3 && sa; k++) { const b = once(), sb = odd(b); if (sb < sa) { a = b; sa = sb; } } return a; } };
}
const LOSS = 0.03, WIN = 0.6;
/** 每份模擬的牌，各走法都用同一串亂數，比較才公平 */
const stream = (a) => () => { a = Math.imul(a ^ a >>> 15, 1 | a) + 0x6D2B79F5 | 0; const t = a ^ a >>> 13; return ((t ^ t >>> 16) >>> 0) / 4294967296; };
function* hard(v, R, rnd, effort, late) {
  LIVE = unseen(v, R); try { return yield* search(v, R, rnd, effort, late); } finally { LIVE = null; }
}
function* search(v, R, rnd, effort, late) {
  const list = moves(v, R); yield* rest_(); if (!list.length) return PASS; if (list.length === 1 && !v.canPass) return play(list[0]);
  const all = list.find((x) => x.c.length === R.hand.length); if (all) return play(all); // 一手出完
  for (const x of list) { x.m = less(R.m, x.c); x.plan = plan(x.m, R.F, 40); x.s = x.plan.cost - (R.table ? 0 : x.c.length * 0.02) + (x.t >= QUAD ? 0 : x.w * 0.1); yield* rest_(); }
  list.sort((a, b) => a.s - b.s);
  const opts = list.slice(0, R.table ? 9 : 12);
  if (v.canPass) opts.push({ pass: true, m: R.m, plan: plan(R.m, R.F, 60) });
  if (opts.length === 1) return play(opts[0]);
  const deck = dealer(v, R, rnd), ranked = v.rules.finish === 'last', n = R.n, me = v.me, sums = opts.map(() => 0), sq = opts.map(() => 0); let N = 0, alive = opts.map((_, i) => i);
  const rounds = Math.round(effort * (n === 2 ? 1.4 : 1));
  for (let s = 0; s < rounds && alive.length > 1 && !late?.(); s++) {
    const seed = Math.floor(rnd() * 2 ** 31), H = deck.next(), base = H.map((m, i) => m && { m, items: plan(m, R.F, 8), n: v.counts[i] });
    for (const i of alive) {
      const o = opts[i], P = base.map((p, k) => (k === me ? { m: o.m, items: [...o.plan], n: R.hand.length - (o.pass ? 0 : o.c.length) } : { m: p.m, items: [...p.items], n: p.n }));
      const passed = [...v.passed]; let table = R.table, by = v.table?.player ?? me, turn;
      if (o.pass) passed[me] = true; else { table = o; by = me; if (!R.F.lock) passed.fill(false); }
      turn = -1; for (let k = 1; k <= n; k++) { const j = (me + k) % n; if (j !== by && P[j].n && !passed[j]) { turn = j; break; } }
      if (turn < 0) { table = null; passed.fill(false); turn = by; while (!P[turn].n) turn = (turn + 1) % n; }
      const r = rollout(P, me, turn, table, by, passed, ranked, R.F, stream(seed)); sums[i] += r; sq[i] += r * r;
    }
    N++;
    if (N % 12 === 0) { // 明顯落後的走法不再浪費時間
      const top = Math.max(...alive.map((i) => sums[i])) / N; alive = alive.filter((i) => { const a = sums[i] / N, se = Math.sqrt(Math.max(0.02, sq[i] / N - a * a) / N); return a + 2.2 * se >= top; });
    }
    yield* rest_();
  }
  let best = alive[0]; for (const i of alive) if (sums[i] > sums[best] + 1e-9) best = i;
  return opts[best].pass ? PASS : play(opts[best]);
}

/** 產生器：困難級每模擬一份牌就 yield 一次，方便分段執行。回傳 action */
export function* think(v, level, rnd, effort = 300, late) {
  if (v.phase !== 'playing') return null;
  if (v.refill?.length) return v.refill.some((x) => x.player === v.me) ? { type: 'claim' } : null; // 補牌一定領
  if (v.turn !== v.me || !v.hand.length) return null;
  const dragon = dragonIn(v.hand, v.mustInclude); // 一條龍：各級都直接出；桌上也是龍時，要更大才合法
  if (dragon && !legalReason(v, dragon)) return { type: 'play', cards: dragon };
  const R = read(v);
  if (R.table?.t === DRAGON && v.canPass) return PASS; // 手上最大的龍也壓不過，不用想
  if (level === 'easy') return easy(v, R, rnd);
  // 自學 AI 會的玩法：困難用它（還沒載入好就先用原本的困難），原本的困難改當普通
  if (level === 'hard') { const a = yield* learned(v, rnd, effort, late); if (a) return a; }
  return level === 'hard' || knows(v) ? yield* hard(v, R, rnd, effort, late) : normal(v, R, rnd);
}
