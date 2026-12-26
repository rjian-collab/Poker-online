// 吹牛電腦。只看自己座位的 view：手牌、各家張數、喊過的話、翻開過的牌。
// 內部把手牌記成 14 格的張數（A、2 … K、鬼牌）。S 是一份「局面」：從 view 做出來時，別人的手牌是 null。
const RANKS = 'A23456789TJQK', JOKER = 13;
const idx = (c) => (c[0] === 'X' ? JOKER : RANKS.indexOf(c[0]));
const LF = [0]; for (let i = 1; i < 130; i++) LF[i] = LF[i - 1] + Math.log(i);
const choose = (n, k) => (k < 0 || k > n ? -1e9 : LF[n] - LF[k] - LF[n - k]);
/** 從 U 張裡抽 n 張，其中 A 張是目標，剛好抽到 k 張的機率 */
const pmf = (k, U, A, n) => (k > A || n - k > U - A || k > n ? 0 : Math.exp(choose(A, k) + choose(U - A, n - k) - choose(U, n)));
const count = (cards) => { const h = new Uint8Array(14); for (const c of cards) h[idx(c)]++; return h; };
const sum = (a) => { let s = 0; for (const x of a) s += x; return s; };

// ---- 規則：和引擎相同，但只記張數，模擬時夠快 ----
const next = (S, p) => { for (let k = 1; k <= S.n; k++) { const i = (p + k) % S.n; if (!S.out[i]) return i; } return p; };
const dead = (S, r) => S.gone[r] >= 4 * S.decks;
function claims(S) {
  const ok = []; for (let r = 0; r < 13; r++) if (!dead(S, r)) ok.push(r); if (!ok.length) for (let r = 0; r < 13; r++) ok.push(r);
  if (S.claim < 0) return S.seq === 'up' ? [ok[0]] : ok;
  if (S.seq === 'same') return ok.includes(S.claim) ? [S.claim] : ok;
  const at = (d) => { let i = S.claim; do i = (i + d + 13) % 13; while (!ok.includes(i)); return i; };
  if (S.seq === 'up') return [at(1)];
  return [...new Set(S.seq === 'adjacent' ? [at(-1), at(1)] : [at(-1), ...(ok.includes(S.claim) ? [S.claim] : []), at(1)])];
}
const mayPass = (S, p) => S.leader !== p && (S.seq === 'same' || S.passOk);

function fromView(v) {
  const r = v.rules, n = v.counts.length, gone = new Uint8Array(13), m = v.memory;
  for (const [k, x] of Object.entries(v.gone ?? {})) gone[RANKS.indexOf(k)] = x;
  const S = { n, me: v.me, hand: v.hand, seq: r.sequence, passOk: r.pass === 'yes', anyone: r.challenger === 'any', light: r.penalty === 'light', flip: r.lastCard === 'flip', ranked: r.finish === 'last', decks: v.decks, jokers: r.jokers === 'wild' ? 2 : 0,
    maxPlay: v.maxPlay, cnt: [...v.counts], out: v.counts.map((_, i) => !!v.order?.includes(i)), rank: v.order?.length ?? 0, h: v.counts.map((_, i) => (i === v.me ? count(v.hand) : null)), gone, hidden: v.discard - sum(gone), pileN: v.pile,
    habit: v.counts.map((_, i) => { const [a, b] = m?.stats?.[i] ?? [0, 0]; return Math.min(8, Math.max(0.4, (a + 1) / (b + 1))); }), turns: m?.turns ?? 0,
    claim: v.lastPlay ? RANKS.indexOf(v.lastPlay.claim) : r.sequence === 'up' && m?.claim ? RANKS.indexOf(m.claim) : -1, turn: v.turn, leader: v.canPass || v.turn !== v.me ? -1 : v.me, last: null, pile: null };
  if (v.lastPlay) S.last = { p: v.lastPlay.player, k: v.lastPlay.count, r: RANKS.indexOf(v.lastPlay.claim), first: v.pile === v.lastPlay.count, lie: null };
  return S;
}

// ---- 判斷：這一手是假的機率 ----
const LIE_SIZE = [0, 0.66, 0.26, 0.06, 0.02, 0, 0, 0, 0];
/** 站在 p 的角度估上一手說謊的機率。extra：已知不在對方手上的張數（困難級用記憶算出來的）。habit：那個人被翻過的牌，假的多就更可疑 */
function lieChance(S, p, extra = 0) {
  const habit = S.habit[S.last.p], { p: who, k, r, first } = S.last, h = S.h[p], mine = h[r], U = sum(S.cnt) + S.pileN + S.hidden - S.cnt[p], had = S.cnt[who] + k;
  const A = Math.max(0, 4 * S.decks - S.gone[r] - mine - extra) + (S.jokers - h[JOKER]);
  if (k > A) return 1;
  if (!S.cnt[who]) { // 最後一手：只能真的剩這些才是真話
    const real = Math.exp(choose(A, k) - choose(U, k)); return Math.min(0.97, 1 - Math.min(1, real * (S.seq === 'same' && first ? 13 * 3 : 6)) * 0.75);
  }
  const none = pmf(0, U, A, had), exact = pmf(k, U, A, had); let more = 0; for (let x = k + 1; x <= Math.min(A, k + 3); x++) more += pmf(x, U, A, had);
  const free = S.seq === 'same' && first, will = (free ? 0.1 : S.seq === 'same' || S.passOk ? 0.42 : 1) * habit;
  const honest = free ? 0.5 : exact + more * 0.25, lie = (free ? 1 : none + (1 - none) * 0.12) * will * LIE_SIZE[k];
  return lie / (lie + honest + 1e-9);
}
/** 要不要抓。cut 是說謊機率的門檻 */
function doubtful(S, p, chance, rnd) {
  const left = S.cnt[S.last.p]; if (chance > 0.995) return true; if (S.turns > 28 * S.n) return false;
  let cut = S.n - S.rank > 2 ? 0.4 : 0.5;
  if (!left) cut = 0.24; else if (left <= 2) cut -= 0.1;
  if (S.pileN <= 2) cut -= 0.05; else if (S.pileN > 12) cut += 0.05;
  return chance > cut + (rnd() - 0.5) * 0.12;
}

// ---- 選牌 ----
/** 最該丟的雜牌，由先到後。同點模式先丟單張；依序模式先丟離下次最遠的 */
function junk(S, p, skip) {
  const h = S.h[p], list = [], live = S.out.filter((x) => !x).length;
  for (let r = 0; r < 13; r++) if (h[r] && r !== skip) {
    let s = h[r] * 4 + r * 0.01;
    if (S.seq === 'up') { let far = 13; for (let k = 1; k < 13; k++) if ((((S.claim < 0 ? 0 : S.claim + 1) + k * live) % 13) === r) { far = k; break; } s = h[r] * 2 - far; }
    list.push([s, r]);
  }
  list.sort((a, b) => a[0] - b[0]); const o = []; for (const [, r] of list) for (let i = 0; i < h[r]; i++) o.push(r); return o;
}
const mk = (r, parts) => { const c = new Uint8Array(14); let k = 0; for (const x of parts) { c[x]++; k++; } return { r, k, c, lie: parts.some((x) => x !== r && x !== JOKER) }; };
const same = (r, n) => Array(n).fill(r);
/** 普通級的出牌，也是模擬時大家的打法。回傳 { r, k, c, lie } 或 null（跳過） */
function basic(S, p, rnd) {
  const h = S.h[p], n = S.cnt[p], ok = claims(S), J = h[JOKER], pass = mayPass(S, p);
  let best = -1; for (const r of ok) if (h[r] && (best < 0 || h[r] > h[best])) best = r;
  if (best >= 0) {
    const k = Math.min(S.maxPlay, h[best]), rest = n - k;
    if (rest && rest <= J && k + rest <= S.maxPlay) return mk(best, [...same(best, k), ...same(JOKER, rest)]); // 加鬼牌一次出完
    if (ok.length > 2 && rest > 3 && k < 3 && rnd() < 0.3) { const j = junk(S, p, best); if (j.length) return mk(best, [...same(best, k), j[0]]); }
    return mk(best, same(best, k));
  }
  if (J && (n <= J + 1 || !pass && rnd() < 0.3 && n < 6)) return mk(ok[0], same(JOKER, Math.min(J, n, S.maxPlay)));
  if (pass && S.turns > 14 * S.n) return null;
  const j = junk(S, p, -1); if (!j.length) return mk(ok[0], same(JOKER, Math.min(J, S.maxPlay)));
  const r = ok[ok.length > 1 ? Math.floor(rnd() * ok.length) : 0];
  if (pass && (n <= 2 || rnd() < (S.pileN < 5 ? 0.6 : 0.8))) return null;
  return mk(r, j.slice(0, n > 4 && rnd() < 0.3 ? 2 : 1));
}

// ---- 看穿的風險：只用自己手牌、自己丟進桌上的牌、公開翻開過的牌、喊過的話 ----
const isR = (r) => (c) => idx(c) === r || idx(c) === JOKER;
/** 除了自己手牌以外，我確實知道不在某家手上的 r（含鬼牌）：自己丟過的、公開知道在別人手上的。skip：被懷疑的人。
 * 用牌的編號去重；「在別人手上」的紀錄可能過時，同一張若後來回到我手上就不能再算一次 */
function facts(S, m, hand, r, skip) {
  const ids = new Set([...(m.mine ?? []), ...(m.out ?? [])].filter(isR(r)));
  for (const [p, l] of Object.entries(m.held ?? {})) if (Number(p) !== skip) for (const c of l) if (isR(r)(c)) ids.add(c);
  for (const c of hand) ids.delete(c);
  return ids.size;
}
const said = (m, r, who) => (m.claims ?? []).reduce((n, x) => n + (x.r === RANKS[r] && who(x.p) ? x.n : 0), 0);
/** 我喊 k 張 r（裡面有假牌）時，至少一位能抓的人「看自己知道的牌就覺得不可能」的機率 */
function exposure(S, m, r, k) {
  const me = S.me, h = S.h[me], tot = 4 * S.decks + S.jokers - S.gone[r];
  // 依序喊牌時大家常非吹不可，喊過的話不太能信；其他玩法喊超過整副牌的張數，誰都看得出來
  const up = S.seq === 'up'; if (!up && said(m, r, () => true) + k > tot) return 1;
  const held = (p) => (m.held?.[p] ?? []).length, known = facts(S, { held: m.held }, S.hand, r, me), free = Math.max(0, tot - h[r] - h[JOKER] - facts(S, m, S.hand, r, me));
  let W = S.pileN - (m.mine?.length ?? 0) + Math.max(0, S.hidden - (m.out?.length ?? 0)); for (let i = 0; i < S.n; i++) if (i !== me) W += Math.max(0, S.cnt[i] - held(i));
  let safe = 1;
  for (let j = 0; j < S.n; j++) {
    if (j === me || S.out[j] || !S.anyone && j !== next(S, me)) continue;
    // 他自己喊過的多半是真的；別人喊的打折算
    const own = up ? 0 : said(m, r, (p) => p === j), rest = up ? 0 : said(m, r, (p) => p !== j && p !== me), A = Math.max(0, free - own), need = tot - k + 1 - known - own - Math.floor(rest * 0.5);
    let p = need <= 0 ? 1 : 0; const draw = Math.min(W, Math.max(0, S.cnt[j] - held(j))); if (!p) for (let x = need; x <= A; x++) p += pmf(x, W, A, draw);
    safe *= 1 - Math.min(1, p);
  }
  return 1 - safe;
}

/** 上一手一定是假的 */
const certain = (S, m) => { const { r, k, p } = S.last; return k > 4 * S.decks + S.jokers - S.gone[r] - S.h[S.me][r] - S.h[S.me][JOKER] - facts(S, m, S.hand, r, p); };

// ---- 出假牌前先想：普通和困難用；簡單和模擬裡的對手仍用 basic ----
const goesOutLying = (S, x) => x.lie && x.k === S.cnt[S.me]; // 最後一手說謊幾乎一定被抓
const FORCED = 0.95; // 不能跳過時本來就常得吹，沒穿幫定就照打
/** 普通級的出牌。回傳格式同 basic */
function careful(S, m, rnd) {
  const p = S.me, x = basic(S, p, rnd), pass = mayPass(S, p), limit = 0.12 + rnd() * 0.18;
  if (x && !x.lie) return x;
  const h = S.h[p], ok = claims(S), risk = (y) => exposure(S, m, y.r, y.k);
  // 假牌一手最多兩張；不能跳過時，混著真牌的可以多丟一點
  if (x && !goesOutLying(S, x) && (x.k <= 2 || !pass && x.c[x.r] > 0) && risk(x) <= (pass || h[x.r] ? limit : FORCED)) return x;
  // 手上有能喊的真牌就老實出
  let best = -1; for (const r of ok) if (h[r] && (best < 0 || h[r] > h[best])) best = r;
  if (best >= 0) return mk(best, same(best, Math.min(S.maxPlay, h[best])));
  if (pass) return null;
  // 非吹不可：挑最不容易被看穿的點數，通常只出一張
  const j = junk(S, p, -1); if (!j.length) return x;
  const list = ok.map((r) => [exposure(S, m, r, 1) + rnd() * 0.15, r]).sort((a, b) => a[0] - b[0]), r = list[0][1];
  const two = j.length > 2 && rnd() < 0.2 && exposure(S, m, r, 2) <= limit;
  return mk(r, j.slice(0, two ? 2 : 1));
}

// ---- 模擬 ----
function quads(S, p) { for (let r = 0; r < 13; r++) while (S.h[p][r] >= 4) { S.h[p][r] -= 4; S.cnt[p] -= 4; S.gone[r] += 4; } }
const value = (S, me, place) => (S.ranked ? 1 - (2 * (place - 1)) / (S.n - 1) : place === 1 ? 1 : -Math.min(40, S.cnt[me]) * 0.004);
/** 沒打完就停時，用張數估勝率 */
function guess(S, me) {
  let tot = 0, mine = 0, left = 0; for (let i = 0; i < S.n; i++) if (!S.out[i]) { const w = Math.exp(-S.cnt[i] * 0.16); tot += w; left++; if (i === me) mine = w; }
  const p = mine / tot; if (!S.ranked) return p - Math.min(40, S.cnt[me]) * 0.004 * (1 - p);
  const top = value(S, me, S.rank + 1), end = -1; return left < 2 ? end : end + (top - end) * Math.min(1, p * left / 2);
}
const goOut = (S, p) => { S.out[p] = true; S.rank++; };
const over = (S) => (S.ranked ? S.out.filter((x) => !x).length < 2 : S.rank > 0);
const leadBy = (S, p) => { S.turn = S.leader = S.out[p] ? next(S, p) : p; if (S.seq !== 'up') S.claim = -1; };
/** 翻牌。who：抓的人，null 是自動翻牌 */
function settle(S, who) {
  const L = S.last, honest = !L.lie, loser = honest ? who : L.p; S.last = null;
  if (loser !== null) {
    const got = honest && S.light ? L.c : S.pile; for (let r = 0; r < 14; r++) { const x = got[r]; S.h[loser][r] += x; S.cnt[loser] += x; S.pileN -= x; if (got !== S.pile) S.pile[r] -= x; else S.pile[r] = 0; }
    quads(S, loser);
  }
  for (const p of honest ? [L.p, loser] : [loser]) if (p !== null && !S.out[p] && !S.cnt[p]) goOut(S, p);
  if (!over(S)) leadBy(S, honest ? L.p : who ?? next(S, L.p));
}
function put(S, p, x) {
  for (let r = 0; r < 14; r++) if (x.c[r]) { S.h[p][r] -= x.c[r]; S.pile[r] += x.c[r]; }
  S.cnt[p] -= x.k; const first = !S.pileN; S.pileN += x.k; S.last = { p, k: x.k, r: x.r, c: x.c, lie: x.lie, first }; S.claim = x.r; S.leader = p; S.turn = next(S, p);
}
function skip(S, p) {
  S.turn = next(S, p); const gap = (i) => (i - p + S.n) % S.n || S.n;
  if (gap(S.leader) <= gap(S.turn)) { if (S.seq === 'same') { S.hidden += S.pileN; S.pileN = 0; S.pile.fill(0); S.last = null; leadBy(S, S.turn); } else S.leader = S.turn; }
}
/** 質疑窗：從隨機一位開始輪流想。never：這個人已經決定相信 */
function react(S, never, rnd) {
  const L = S.last, s = Math.floor(rnd() * S.n);
  for (let k = 0; k < S.n; k++) {
    const i = (s + k) % S.n; if (i === L.p || i === never || S.out[i] || !S.anyone && i !== next(S, L.p)) continue;
    if (doubtful(S, i, lieChance(S, i), rnd)) { settle(S, i); return; }
  }
  if (!S.cnt[L.p]) goOut(S, L.p);
}
function playout(S, me, rnd, steps) {
  for (let g = 0; g < steps; g++) {
    if (S.out[me]) return value(S, me, S.place ?? S.rank); if (over(S)) return S.ranked ? -1 : value(S, me, 2);
    const p = S.turn; if (S.out[p]) { S.turn = next(S, p); continue; }
    const x = basic(S, p, rnd);
    if (!x) skip(S, p); else { put(S, p, x); if (!S.cnt[p] && S.flip) settle(S, null); else react(S, -1, rnd); }
  }
  return S.out[me] ? value(S, me, S.rank) : guess(S, me);
}

// ---- 困難：用公開紀錄推測每個人可能的手牌 ----
/** 上一手說謊的機率，加上記憶：同點已經喊了幾張、自己丟過的牌、這個人被翻過幾次 */
function informed(S, v) {
  const m = v.memory, L = S.last; if (!m) return lieChance(S, S.me);
  const r = RANKS[L.r], held = (m.held?.[L.p] ?? []).filter(isR(L.r)).length;
  if (held >= L.k) return 0.04;
  let claimed = 0; for (const x of (m.claims ?? []).slice(0, -1)) if (x.r === r && x.p !== S.me) claimed += x.n; // 別人先前喊的同點，多半是真的
  return lieChance(S, S.me, facts(S, m, v.hand, L.r, L.p) + Math.round(claimed * 0.6));
}
/** 補全一份局面：手牌、牌堆與蓋著移出的牌都隨機分配，已知的牌放在該在的地方 */
function imagine(S, v, rnd, lie) {
  const m = v.memory ?? {}, me = S.me, pool = [], T = { ...S, cnt: [...S.cnt], out: [...S.out], gone: S.gone.slice(), h: S.h.map((x) => (x ? x.slice() : new Uint8Array(14))), pile: new Uint8Array(14), last: S.last && { ...S.last } };
  const bag = new Uint8Array(14); for (let r = 0; r < 13; r++) bag[r] = 4 * S.decks - S.gone[r] - S.h[me][r]; bag[JOKER] = S.jokers - S.h[me][JOKER];
  const grab = (r) => { if (!bag[r]) return false; bag[r]--; return true; };
  for (const c of m.out ?? []) grab(idx(c));
  const need = S.cnt.map((n, i) => (i === me ? 0 : n)); let pileLeft = S.pileN, hidden = S.hidden - (m.out?.length ?? 0);
  const inPile = (r) => { T.pile[r]++; pileLeft--; };
  for (const c of m.mine ?? []) if (grab(idx(c))) inPile(idx(c));
  for (const [p, l] of Object.entries(m.held ?? {})) for (const c of l) if (need[p] > 0 && grab(idx(c))) { T.h[p][idx(c)]++; need[p]--; }
  // 牌堆：每一手依喊的點數放真牌，或隨機放
  const L = S.last, fill = [];
  if (L && L.p !== me) { L2: { const c = new Uint8Array(14); let got = 0;
    if (!lie) for (; got < L.k; got++) { if (grab(L.r)) c[L.r]++; else if (grab(JOKER)) c[JOKER]++; else break; }
    T.last.lie = lie; T.last.c = c; for (let r = 0; r < 14; r++) T.pile[r] += c[r]; pileLeft -= got; if (got < L.k) fill.push(L.k - got); break L2; } }
  for (const x of (m.claims ?? []).slice(0, L ? -1 : undefined)) if (x.p !== me && rnd() < 0.72) for (let k = 0; k < x.n; k++) { const r = RANKS.indexOf(x.r); if (pileLeft - (fill[0] ?? 0) > 0 && grab(r)) inPile(r); }
  for (let r = 0; r < 14; r++) for (let k = 0; k < bag[r]; k++) pool.push(r);
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)), t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
  if (fill.length) for (let k = 0; k < fill[0]; k++) { let i = pool.length - 1; if (lie) while (i > 0 && (pool[i] === L.r || pool[i] === JOKER)) i--; const [r] = pool.splice(i, 1); if (r === undefined) break; T.last.c[r]++; inPile(r); }
  while (pileLeft > 0 && pool.length) inPile(pool.pop());
  while (hidden-- > 0 && pool.length) pool.pop();
  for (let p = 0; p < S.n; p++) while (need[p] > 0 && pool.length) { // 手上滿四張的早就丟掉了，換一張
    let i = pool.length - 1; while (i > 0 && T.h[p][pool[i]] >= 3 && pool[i] !== JOKER) i--; T.h[p][pool.splice(i, 1)[0]]++; need[p]--;
  }
  for (let p = 0; p < S.n; p++) T.cnt[p] = sum(T.h[p]);
  T.pileN = sum(T.pile); return T;
}
const clone = (S) => ({ ...S, cnt: [...S.cnt], out: [...S.out], gone: S.gone.slice(), h: S.h.map((x) => x.slice()), pile: S.pile.slice(), last: S.last && { ...S.last } });

function options(S, m) {
  const p = S.me, h = S.h[p], ok = claims(S), J = h[JOKER], n = S.cnt[p], out = [], add = (x) => { if (x.k && x.k <= S.maxPlay) out.push(x); };
  const have = ok.filter((r) => h[r]).sort((a, b) => h[b] - h[a]);
  for (const r of have.slice(0, 7)) add(mk(r, same(r, Math.min(h[r], S.maxPlay))));
  for (const r of have.slice(0, 2)) {
    const j = junk(S, p, r); if (j.length) add(mk(r, [...same(r, h[r]), j[0]])); // 真牌混一張假的
    if (J) add(mk(r, [...same(r, h[r]), ...same(JOKER, J)])); if (h[r] > 1) add(mk(r, same(r, h[r] - 1)));
  }
  if (J) { add(mk(ok[0], [JOKER])); if (J > 1) add(mk(ok[0], [JOKER, JOKER])); }
  // 純說謊：喊自己沒有的點數，或唯一能喊的那個
  const fake = ok.length > 3 ? have.slice(-1) : ok; for (const r of fake) { const j = junk(S, p, r); for (const k of [1, 2]) if (j.length >= k) add(mk(r, j.slice(0, k))); }
  // 一眼假的不列入考慮。手上有能喊的真牌時，不丟純假牌、不藏牌、不跳過：模擬裡的對手太好騙，照那樣選會吃虧
  const good = out.filter((x) => (!have.length || !x.lie && x.c[JOKER] > 0 || h[x.r] > 0 && x.c[x.r] === Math.min(h[x.r], S.maxPlay)) && (!x.lie || !goesOutLying(S, x) && exposure(S, m, x.r, x.k) <= 0.35));
  if (!have.length && mayPass(S, p)) good.push(null);
  if (!good.length) good.push(careful(S, m, () => 0.5));
  return good.filter((x) => x || n);
}
const MARGIN = 0.05; // 困難級：要比普通級的選擇好超過這麼多才換
const CAUTION = 0.3; // 困難級：假牌被看穿的機率每多 1，模擬分數扣多少
function* hard(S, v, rnd, effort, late) {
  const N = effort, me = S.me, STEPS = 10 * S.n;
  // 拖太久就不再耍花招：老實出牌，只抓一定是假的。不然幾個電腦會互抓個沒完
  if (S.turns > 14 * S.n) return v.window ? { type: doubtful(S, me, informed(S, v), rnd) ? 'challenge' : 'trust' } : say(v, careful(S, v.memory ?? {}, rnd));
  if (v.window) {
    const c = informed(S, v); if (c > 0.995 || certain(S, v.memory ?? {})) return { type: 'challenge' };
    if (c < 0.05) return { type: 'trust' };
    let hit = 0, miss = 0, let1 = 0, let0 = 0; const K = Math.max(8, N >> 1);
    for (let s = 0; s < K && !(s > 7 && late?.()); s++) {
      const A = imagine(S, v, rnd, true), a = clone(A), B = imagine(S, v, rnd, false), b = clone(B);
      settle(a, me); hit += playout(a, me, rnd, STEPS); settle(b, me); miss += playout(b, me, rnd, STEPS);
      react(A, me, rnd); let1 += playout(A, me, rnd, STEPS); react(B, me, rnd); let0 += playout(B, me, rnd, STEPS); yield;
    }
    return { type: c * hit + (1 - c) * miss > c * let1 + (1 - c) * let0 ? 'challenge' : 'trust' };
  }
  const m = v.memory ?? {}, opts = options(S, m), plain = careful(S, m, rnd), key = (x) => (x ? x.r + ':' + x.c.join('') : '');
  let base = opts.findIndex((x) => key(x) === key(plain)); if (base < 0) base = opts.push(plain) - 1;
  if (opts.length === 1) return say(v, opts[0]);
  // 模擬裡的對手不太會算牌，真人會：假牌再依被看穿的機率扣分
  const cost = opts.map((x) => (x?.lie ? CAUTION * exposure(S, m, x.r, x.k) : 0));
  const got = opts.map(() => 0); let alive = opts.map((_, i) => i), played = 1;
  for (let s = 0; s < N && alive.length > 1 && !(s > 7 && late?.()); s++) {
    const W = imagine(S, v, rnd, rnd() < 0.3);
    for (const i of alive) { const T = clone(W), x = opts[i]; T.last = null; if (!x) skip(T, me); else { put(T, me, x); if (!T.cnt[me] && T.flip) settle(T, null); else react(T, -1, rnd); } got[i] += playout(T, me, rnd, STEPS); }
    if (s % 16 === 15) { const score = (i) => got[i] / (s + 1) - cost[i], top = Math.max(...alive.map(score)), gap = 1.1 / Math.sqrt(s + 1); alive = alive.filter((i) => i === base || score(i) + gap >= top); }
    yield; played = s + 1;
  }
  const score = (i) => got[i] / played - cost[i]; let best = alive[0]; for (const i of alive) if (score(i) > score(best)) best = i;
  // 模擬份數有限、很吵：普通級的打法當底，別的選擇要明顯較好才換
  return say(v, alive.includes(base) && score(best) - score(base) <= MARGIN ? opts[base] : opts[best]);
}

/** 把張數換回真的牌 */
function say(v, x) {
  if (!x) return { type: 'pass' }; const left = [...v.hand], cards = [];
  for (let r = 0; r < 14; r++) for (let k = 0; k < x.c[r]; k++) cards.push(...left.splice(left.findIndex((c) => idx(c) === r), 1));
  return { type: 'play', cards, claim: RANKS[x.r] };
}
function easy(S, v, rnd) {
  const calm = S.turns > 18 * S.n; // 拖太久就少抓、少騙，讓牌局收得了尾
  if (v.window) { // 憑感覺抓，常抓錯，也常放過
    const mine = S.h[S.me][S.last.r], sure = S.last.k + mine > 4 * S.decks + S.jokers; return { type: rnd() < (sure ? 0.45 : !S.cnt[S.last.p] ? (calm ? 0.2 : 0.3) : calm ? 0.04 : 0.22) ? 'challenge' : 'trust' };
  }
  const h = S.h[S.me], ok = claims(S), have = ok.filter((r) => h[r]);
  if (have.length && (calm || rnd() < 0.58)) { const r = have[Math.floor(rnd() * have.length)]; return say(v, mk(r, same(r, Math.min(S.maxPlay, 1 + Math.floor(rnd() * h[r]))))); }
  if (v.canPass && (calm || rnd() < 0.35)) return { type: 'pass' };
  const all = []; for (let r = 0; r < 14; r++) for (let k = 0; k < h[r]; k++) all.push(r); all.sort(() => rnd() - 0.5);
  return say(v, mk(ok[Math.floor(rnd() * ok.length)], all.slice(0, Math.min(S.maxPlay, all.length, 1 + Math.floor(rnd() * 3)))));
}
export function* think(v, level, rnd, effort = 40, late) {
  if (v.phase !== 'playing' || (v.window ? !v.canChallenge : v.turn !== v.me)) return null;
  const S = fromView(v);
  if (level === 'easy') return easy(S, v, rnd);
  if (level === 'hard') return yield* hard(S, v, rnd, effort, late);
  const m = v.memory ?? {};
  if (v.window) { // 除了自己手牌，自己丟過的和公開知道在別人手上的也算進去：張數對不上就一定是假的
    const L = S.last; if (certain(S, m)) return { type: 'challenge' };
    return { type: doubtful(S, S.me, lieChance(S, S.me), rnd) ? 'challenge' : 'trust' };
  }
  return say(v, careful(S, m, rnd));
}
