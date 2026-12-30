// 吹牛電腦。只看自己座位的 view：手牌、各家張數、喊過的話、翻開過的牌。
// 內部把手牌記成 14 格的張數（A、2 … K、鬼牌）。S 是一份「局面」：從 view 做出來時，別人的手牌是 null。
// 困難級靠 reads.js 記下的對手習慣下判斷（view.memory.reads），算張數只當佐證。
import { learned } from './bluff-net.js';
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

function fromView(v) {
  const r = v.rules, n = v.counts.length, gone = new Uint8Array(13), m = v.memory;
  for (const [k, x] of Object.entries(v.gone ?? {})) gone[RANKS.indexOf(k)] = x;
  const S = { n, me: v.me, hand: v.hand, seq: r.sequence, anyone: r.challenger === 'any', light: r.penalty === 'light', flip: r.lastCard === 'flip', ranked: r.finish === 'last', decks: v.decks, jokers: r.jokers === 'wild' ? 2 : 0,
    maxPlay: v.maxPlay, cnt: [...v.counts], out: v.counts.map((_, i) => !!v.order?.includes(i)), rank: v.order?.length ?? 0, h: v.counts.map((_, i) => (i === v.me ? count(v.hand) : null)), gone, hidden: v.discard - sum(gone), pileN: v.pile,
    habit: v.counts.map((_, i) => { const [a, b] = m?.stats?.[i] ?? [0, 0]; return Math.min(8, Math.max(0.4, (a + 1) / (b + 1))); }), turns: m?.turns ?? 0,
    claim: v.lastPlay ? RANKS.indexOf(v.lastPlay.claim) : r.sequence === 'up' && m?.claim ? RANKS.indexOf(m.claim) : -1, turn: v.turn, last: null, pile: null };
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
  const free = S.seq === 'same' && first, will = (free ? 0.1 : 1) * habit;
  const honest = free ? 0.5 : exact + more * 0.25, lie = (free ? 1 : none + (1 - none) * 0.12) * will * LIE_SIZE[k];
  return lie / (lie + honest + 1e-9);
}
/** 兩人對打、對方快出完了，新一輪卻沒有出好出滿：多半是先混掉雜牌，把真的留到下一手一次出完 */
const stalling = (S) => { const { p, k, r, first } = S.last; return S.n === 2 && S.seq === 'same' && first && S.cnt[p] > 0 && S.cnt[p] <= 4 && k < Math.min(S.maxPlay, 4 * S.decks + S.jokers - S.gone[r] - S.h[S.me][r] - S.h[S.me][JOKER]); };
/** 要不要抓。cut 是說謊機率的門檻 */
function doubtful(S, p, chance, rnd) {
  const left = S.cnt[S.last.p]; if (chance > 0.995) return true; if (S.turns > 28 * S.n) return false;
  let cut = S.n - S.rank > 2 ? 0.4 : 0.5;
  if (!left) cut = 0.24; else if (left <= 2) cut -= 0.1;
  if (S.pileN <= 2) cut -= 0.05; else if (S.pileN > 12) cut += 0.05;
  if (chance > cut + (rnd() - 0.5) * 0.12) return true;
  return stalling(S) && rnd() < 0.65; // 不能每次都抓，不然會被反過來利用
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
/** 普通級的出牌基本型（吹牛不能跳過，一定出牌）。回傳 { r, k, c, lie } */
function basic(S, p, rnd) {
  const h = S.h[p], n = S.cnt[p], ok = claims(S), J = h[JOKER];
  let best = -1; for (const r of ok) if (h[r] && (best < 0 || h[r] > h[best])) best = r;
  if (best >= 0) {
    const k = Math.min(S.maxPlay, h[best]), rest = n - k;
    if (rest && rest <= J && k + rest <= S.maxPlay) return mk(best, [...same(best, k), ...same(JOKER, rest)]); // 加鬼牌一次出完
    if (ok.length > 2 && rest > 3 && k < 3 && rnd() < 0.3) { const j = junk(S, p, best); if (j.length) return mk(best, [...same(best, k), j[0]]); }
    return mk(best, same(best, k));
  }
  if (J && (n <= J + 1 || rnd() < 0.3 && n < 6)) return mk(ok[0], same(JOKER, Math.min(J, n, S.maxPlay)));
  const j = junk(S, p, -1); if (!j.length) return mk(ok[0], same(JOKER, Math.min(J, S.maxPlay)));
  const r = ok[ok.length > 1 ? Math.floor(rnd() * ok.length) : 0];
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

/** 對方出完最後一手，又只剩我能抓：放過就輸定了，抓了才有機會 */
const lastChance = (S) => !S.cnt[S.last.p] && !S.flip && S.out.every((x, i) => i === S.me || i === S.last.p || !mayDoubt(S, i, S.last.p));
/** 上一手一定是假的 */
const certain = (S, m) => { const { r, k, p } = S.last; return k > 4 * S.decks + S.jokers - S.gone[r] - S.h[S.me][r] - S.h[S.me][JOKER] - facts(S, m, S.hand, r, p); };

// ---- 出假牌前先想：普通級用，也是困難級的保底 ----
const goesOutLying = (S, x) => x.lie && x.k === S.cnt[S.me]; // 最後一手說謊幾乎一定被抓
const FORCED = 0.95; // 不能跳過時本來就常得吹，沒穿幫定就照打
/** 手上有真牌，偶爾故意換成一張雜牌出，真的留著下次用。快出完或對手很愛抓時不冒險；依序喊牌本來就常得吹，也不換 */
function swap(S, m, x, rnd) {
  const n = S.cnt[S.me], lead = S.claim < 0; if (S.seq === 'up' || n < 5 || x.k >= n || S.turns > 12 * S.n || rnd() >= (lead ? 0.25 : 0.12) || nosiness(S, m, 1) > 0.55) return null;
  const j = junk(S, S.me, x.r), y = j.length && mk(x.r, j.slice(0, lead && j.length > 2 && rnd() < 0.4 ? 2 : 1));
  return y && exposure(S, m, y.r, y.k) <= 0.25 ? y : null;
}
/** 普通級的出牌。回傳格式同 basic */
function careful(S, m, rnd) {
  const p = S.me, x = basic(S, p, rnd), limit = 0.12 + rnd() * 0.18;
  if (x && !x.lie) return swap(S, m, x, rnd) ?? x;
  const h = S.h[p], ok = claims(S), risk = (y) => exposure(S, m, y.r, y.k);
  // 假牌一手最多兩張；不能跳過時，混著真牌的可以多丟一點
  if (x && !goesOutLying(S, x) && (x.k <= 2 || x.c[x.r] > 0) && risk(x) <= (h[x.r] ? limit : FORCED)) return x;
  // 手上有能喊的真牌就老實出
  let best = -1; for (const r of ok) if (h[r] && (best < 0 || h[r] > h[best])) best = r;
  if (best >= 0) return mk(best, same(best, Math.min(S.maxPlay, h[best])));
  // 非吹不可：挑最不容易被看穿的點數，通常只出一張
  const j = junk(S, p, -1); if (!j.length) return x;
  const list = ok.map((r) => [exposure(S, m, r, 1) + rnd() * 0.15, r]).sort((a, b) => a[0] - b[0]), r = list[0][1];
  const two = j.length > 2 && rnd() < 0.2 && exposure(S, m, r, 2) <= limit;
  return mk(r, j.slice(0, two ? 2 : 1));
}

// ---- 困難：讀人。主要看這個對手過去怎麼玩，張數只當佐證 ----
// 每種個性：cut 抓牌門檻的偏移、bold 趁沒人抓時多塞牌、whim 沒讀到什麼也亂來、trap 留真牌設局
const PERSONA = {
  steady: { cut: 0.04, bold: 0.6, whim: 0.02, trap: 0 },
  wild: { cut: -0.05, bold: 1.2, whim: 0.14, trap: 0 },
  trap: { cut: 0.02, bold: 0.8, whim: 0.04, trap: 0.5 },
  reader: { cut: 0, bold: 1, whim: 0.05, trap: 0.15 },
};
/** 次數紀錄 [發生, 總共] → 機率。資料少時靠近 prior */
const rate = (x, prior, w = 3) => ((x?.[0] ?? 0) + prior * w) / ((x?.[1] ?? 0) + w);
/** 紀錄愈少，愈不照它下判斷（0…1） */
const sure = (x) => (x?.[1] ?? 0) / ((x?.[1] ?? 0) + 6);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const odds = (p) => clamp(p, 0.02, 0.98) / (1 - clamp(p, 0.02, 0.98));
const mayDoubt = (S, j, by) => j !== by && !S.out[j] && (S.anyone || j === next(S, by));

/** 這個人在這種情況下的比率。conds：[紀錄名稱, 是否符合] */
function habitOf(who, base, prior, conds) {
  let r = rate(who?.[base], prior);
  for (const [name, on] of conds) if (on) r = rate(who?.[name], r, 2);
  return r;
}

/** 想的時間和平常比：只微調。看過他吹和沒吹的時間後，照他自己的規律判斷（有人吹時變慢，有人反而變快） */
function timing(who, z) {
  if (z === null || z === undefined) return 0;
  const [ls, ln] = who?.tLie ?? [0, 0], [hs, hn] = who?.tHon ?? [0, 0];
  if (ln < 2 || hn < 2) return 0.06 * z;
  const a = ls / ln, b = hs / hn, trust = Math.min(ln, hn) / (Math.min(ln, hn) + 4);
  return clamp((a - b) * (z - (a + b) / 2), -1, 1) * 0.7 * trust;
}

/** 上一手是假的可能性：張數算出的底，乘上「這個人比全桌平均愛吹多少」和想的時間 */
function read(S, m) {
  const { p: who, k, first } = S.last, w = m.reads?.[who], lead = first && S.seq !== 'up', trust = sure(w?.lie);
  // 翻開看到的多半是本來就可疑的牌，所以跟全桌的平均比，不直接當機率
  const conds = [['lieLow', S.cnt[who] <= 3], ['lieBig', k >= 2], ['lieLead', lead], ['lieStung', !!w?.stung]];
  const usual = habitOf(m.usual, 'lie', lead ? 0.25 : 0.55, conds), habit = habitOf(w, 'lie', usual, conds);
  S.habit[who] = 1 + (S.habit[who] - 1) * (1 - trust);
  const card = lieChance(S, S.me);
  if (card > 0.995) return 1;
  const o = odds(card) * Math.pow(odds(habit) / odds(usual), trust) * Math.exp(timing(w, m.tell));
  return o / (1 + o);
}

function judge(S, m, style, rnd) {
  if (certain(S, m)) return true;
  // 同點玩法：輪到我又沒那個點，放過就得吹；下家愈愛抓，愈值得現在先抓
  const stuck = S.seq === 'same' && S.turn === S.me && !S.h[S.me][S.last.r];
  const push = stuck ? 0.15 + clamp(nosiness(S, m, 1) - 0.3, 0, 0.4) * 0.6 : 0;
  return doubtful(S, S.me, read(S, m) - PERSONA[style].cut + push, rnd);
}

/** 能抓我的人有多愛抓：0.5 是一般，愈大愈愛抓。只看紀錄，資料少時接近 0.5 */
function nosiness(S, m, k) {
  const me = S.me, low = S.cnt[me] - k <= 3; let most = 0, seen = false;
  for (let j = 0; j < S.n; j++) {
    if (!mayDoubt(S, j, me)) continue; seen = true;
    const w = m.reads?.[j], usual = habitOf(m.usual, 'doubt', 0.3, []);
    const mine = habitOf(w, 'doubt', usual, [['doubtBig', k >= 2], ['doubtLow', low], ['doubtStung', !!w?.burnt]]);
    const o = odds(mine) / odds(usual), t = sure(w?.doubt), x = odds(0.5) * Math.pow(o, t) * Math.pow(odds(usual) / odds(0.3), sure(m.usual?.doubt));
    most = Math.max(most, x / (1 + x)); // 只要有一個愛抓的就算危險
  }
  return seen ? most : 0.5;
}

/** 輪到我出牌：平常照穩的打法，讀到對手的習慣才偏離 */
function scheme(S, m, style, rnd) {
  const p = S.me, h = S.h[p], n = S.cnt[p], P = PERSONA[style], x = careful(S, m, rnd);
  const q = nosiness(S, m, Math.max(2, x.k)), soft = clamp((0.42 - q) * 2.5, 0, 1); // soft：這桌有多放水
  const J = h[JOKER], truth = x.lie ? 0 : x.k;
  // 對愛抓的人設局：留一張真的下次再請他抓（只有同點玩法留得住）
  if (truth >= 3 && truth < n && S.seq === 'same' && h[x.r] === x.c[x.r] && q > 0.55 && rnd() < P.trap) return mk(x.r, same(x.r, x.k - 1));
  if (rnd() >= soft * P.bold + (q < 0.55 ? P.whim : 0)) return x;
  // 趁沒人抓（或偶爾心血來潮）多塞雜牌
  const j = junk(S, p, x.r), keep = x.lie ? [] : [...same(x.r, x.c[x.r]), ...same(JOKER, x.c[JOKER])];
  const room = Math.min(S.maxPlay, n - 1) - keep.length, spare = x.lie ? j : j.filter((r) => r !== x.r);
  let add = Math.min(room, spare.length, soft > 0.7 ? 3 : soft > 0.3 ? 2 : 1); if (x.lie && add <= x.k) return x;
  for (; add > 0; add--) {
    const y = mk(x.r, [...keep, ...spare.slice(0, add)]);
    if (y.lie && exposure(S, m, y.r, y.k) <= 0.1 + 0.3 * soft && (J >= y.c[JOKER])) return y;
  }
  return x;
}

function hard(S, v, rnd) {
  const m = v.memory ?? {}, style = PERSONA[m.style] ? m.style : 'reader';
  // 拖太久就不再耍花招：老實出牌，只抓一定是假的。不然幾個電腦會互抓個沒完
  if (S.turns > 20 * S.n) return v.window ? { type: doubtful(S, S.me, lieChance(S, S.me), rnd) ? 'challenge' : 'trust' } : say(v, careful(S, m, rnd));
  if (v.window) return { type: judge(S, m, style, rnd) ? 'challenge' : 'trust' };
  return say(v, scheme(S, m, style, rnd));
}

/** 把張數換回真的牌 */
function say(v, x) {
  const left = [...v.hand], cards = [];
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
  const all = []; for (let r = 0; r < 14; r++) for (let k = 0; k < h[r]; k++) all.push(r); all.sort(() => rnd() - 0.5);
  return say(v, mk(ok[Math.floor(rnd() * ok.length)], all.slice(0, Math.min(S.maxPlay, all.length, 1 + Math.floor(rnd() * 3)))));
}
/** 困難：能用自學 AI 的局面就用它，其他玩法照原本的讀人打法 */
export function* think(v, level, rnd) {
  if (v.phase !== 'playing' || (v.window ? !v.canChallenge : v.turn !== v.me)) return null;
  const S = fromView(v);
  if (level === 'easy') return easy(S, v, rnd);
  if (v.window && lastChance(S)) return { type: 'challenge' };
  if (level === 'hard') return learned(v, rnd) ?? hard(S, v, rnd);
  const m = v.memory ?? {};
  if (v.window) { // 看過這個人幾次翻牌後，稍微偏向他的習慣
    if (S.last) { const x = m.reads?.[S.last.p]?.lie; if (x) S.habit[S.last.p] = clamp(S.habit[S.last.p] * (0.6 + 0.8 * rate(x, 0.5, 4)), 0.4, 8); }
  }
  if (v.window) { // 除了自己手牌，自己丟過的和公開知道在別人手上的也算進去：張數對不上就一定是假的
    const L = S.last; if (certain(S, m)) return { type: 'challenge' };
    return { type: doubtful(S, S.me, lieChance(S, S.me), rnd) ? 'challenge' : 'trust' };
  }
  const x = careful(S, m, rnd);
  // 大家都很少抓時，偶爾多塞一張雜牌
  if (x && !x.lie && x.k < Math.min(S.maxPlay, S.cnt[S.me] - 1) && S.cnt[S.me] > 3 && m.reads && nosiness(S, m, x.k + 1) < 0.3 && rnd() < 0.35) {
    const j = junk(S, S.me, x.r), y = j.length && mk(x.r, [...same(x.r, x.c[x.r]), ...same(JOKER, x.c[JOKER]), j[0]]);
    if (y && exposure(S, m, y.r, y.k) < 0.2) return say(v, y);
  }
  return say(v, x);
}
