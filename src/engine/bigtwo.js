import { makeDeck, randInt, rankOf, suitOf, shuffle } from './cards.js';
import { finishRule, isOut, nextIn, rankDelta, rankOut } from './finish.js';

const o = (value, label, help) => ({ value, label, help });
const rules = [
  finishRule,
  { key: 'straight', label: '順大小', help: '順是五張連號的牌。同花順和小順也照這個規則比大小。', default: 'tw', options: [
    o('tw', '台式：23456 最大', 'A2345 最小，10JQKA 第二大。'), o('hk', '港式：A2345 最大', '23456 第二大，10JQKA 第三大。'),
    o('pure', '單純：10JQKA 最大', '2 不能放進順，34567 最小。')] },
  { key: 'straightAllowed', label: '出順', help: '不同花色的五張連號能不能出。同花順不受影響，永遠可以出。', default: 'yes', options: [
    o('yes', '可以', '五張連號就能出。'), o('no', '不行', '連號要同花色，變成同花順才能出。')] },
  { key: 'miniStraight', label: '小順', help: '小順是三張同花色的連號，例如 ♠5 ♠6 ♠7。', default: 'no', options: [
    o('no', '不行', '不能出三張連號。'), o('yes', '可以', '要用更大的小順壓，不能和三條互壓；怪物牌看「怪物牌」規則。')] },
  { key: 'twoPair', label: '兩對', help: '兩個配再加一張，共五張。', default: 'no', options: [
    o('no', '不行', '配只能一個一個出。'), o('yes', '可以', '只比大的配：先比點數，再比那一配的最大花色。')] },
  { key: 'jokers', label: '鬼牌', help: '要不要加 2 張鬼牌當百搭。', default: 'none', options: [
    o('none', '不加', '只用一般的 52 張牌。'), o('wild', '加 2 張百搭', '鬼牌可以當 2 以外的任何一張牌，有多種可能時可以自己選。單出時當黑桃 A。')] },
  { key: 'flush', label: '同花', help: '同花是五張同花色的牌。同花順不受影響，永遠可以出。', default: 'no', options: [
    o('no', '不能單獨出', '只有同花順可以出。'), o('suit', '可以，先比花色', '花色一樣再比點數。'), o('rank', '可以，先比點數', '從最大張比起，全一樣再比花色。')] },
  { key: 'triple', label: '三條', help: '可不可以只出三張同點數的牌。', default: 'no', options: [
    o('no', '不行', '三張要再加一個配，變成胡才能出。'), o('yes', '可以', '別人要用更大的三條來壓。')] },
  { key: 'bombs', label: '怪物牌', help: '鐵支（四張同點再加一張）和同花順特別大，但壓不了一張 2。同花順大於鐵支。', default: 'any', options: [
    o('any', '除了 2 都能壓', '一張、配、三條、小順也能用怪物壓，只有一張 2 不行。'), o('five', '只能壓五張牌', '桌上是一張、配、三條、小順時不能用。')] },
  { key: 'fiveRank', label: '五張牌互壓', help: '不同種類的五張牌能不能互相壓。', default: 'same', options: [
    o('same', '要同一種', '順壓順、胡壓胡；怪物牌例外。'), o('cross', '可以跨種類', '兩對<順<同花<胡<鐵支<同花順。')] },
  { key: 'passLock', label: '不出之後', help: '喊「不出」後，同一輪還能不能再出。', default: 'lock', options: [
    o('lock', '這輪不能再出', '要等下一輪開始。'), o('free', '還能再出', '再輪到你時可以出牌。')] },
  { key: 'lastTwo', label: '最後一手有 2', help: '能不能靠含有 2 的牌出完獲勝。', default: 'allow', options: [
    o('allow', '可以', '沒有限制。'), o('ban', '不可以', '要先把 2 出掉；但輪到你先出、手上又只剩 2 時可以出。')] },
  { key: 'scoring', label: '計分', help: '輸家依剩牌扣分，贏家拿走全部。', default: 'tw', options: [
    o('one', '一張一分', '剩幾張扣幾分。'), o('tw', '台式加倍', '剩 10 張以上×2、13 張以上×3；每剩一張 2 再×2。'),
    o('hk', '港式加倍', '剩 8–9 張×2、10–12 張×3、13 張以上×4。')] },
];
const fixedRules = [
  '每一局都由有梅花 3 的人先出，第一手一定要包含梅花 3。',
  '52 張牌全部發完：2 人各 26 張，3 人各 17 張，4 人各 13 張。每局隨機選一人發牌，從他的下一家開始輪流發。',
  '三人局剩下的 1 張，補給有梅花 3 的人。如果剩下的剛好是梅花 3，就整副重洗。',
  '補牌蓋在桌中央，只有拿到的人能按「領牌」，也只有他看得到牌面。全部領完才開始出牌；超過 15 秒沒領、斷線或退出時自動領。',
  '發完牌後，如果有人拿到四張 2，就整副重洗。鬼牌不算 2。',
  '點數一樣時比花色：♣<♦<♥<♠，黑桃最大。',
  '順 23456 最大，10JQKA 第二大，A2345 最小。兩手順的大小一樣時比決定牌的花色，23456 和 A2345 都看「2」的花色。JQKA2、QKA23、KA234 都不算順，KA2 也不算小順。',
  '三條和同花不能單獨出。三條要再加一個配變成胡；同花要連號變成同花順。',
  '五張牌要同一種才能互壓，例如順壓順、胡壓胡。',
  '鐵支和同花順是怪物牌，除了一張 2，什麼牌都能壓。同花順大於鐵支。',
  '一條龍是 13 張牌，3 到 2 每個點數各一張，花色不限。輪到你時隨時可以出，任何牌都能壓（2、鐵支、同花順也可以）；出了之後只有更大的一條龍能壓它。這輪喊過「不出」的人，一樣要等下一輪。',
  '一條龍壓一條龍時，比「2」的花色。13 張都同花色的叫清龍，比一般的一條龍大；清龍壓清龍時比花色。一樣大不能壓。',
  '喊「不出」之後，這一輪就不能再出牌，要等下一輪。',
  '投票選「第一名就結束」時，輸家剩幾張牌扣幾分，剩 10 張以上×2，13 張以上×3；每剩一張 2 再×2。贏家拿走全部。',
  '投票選「打到剩一人」時，出完的人依序排名次，其他人繼續。他的最後一手不用壓，直接由下一位自由領出。四人局得 +3、+1、−1、−3 分，三人局 +2、0、−2 分。',
];
const defaults = Object.fromEntries(rules.map((r) => [r.key, r.default]));
const mode = (id, label, help, extra) => ({ id, label, help, rules: { ...defaults, ...extra } });
const modes = [
  mode('classic', '經典台灣', '一張、配、順、胡、怪物牌'),
  mode('twopair', '開放兩對', '兩個配再加一張，五張一起出', { twoPair: 'yes' }),
  mode('mini', '開放小順', '同花色的三張連號也能出', { miniStraight: 'yes' }),
  mode('fancy', '兩對＋小順', '兩種牌型都開放，更容易出完', { twoPair: 'yes', miniStraight: 'yes' }),
  mode('nostraight', '不准出順子', '五張連號要同花色才能出', { straightAllowed: 'no' }),
  mode('joker', '鬼牌亂鬥', '2 張百搭，兩對和小順都能出', { twoPair: 'yes', miniStraight: 'yes', jokers: 'wild' }),
];
// 只有鬼牌模式會用到，規則頁另外列出
const jokerRules = [
  '共 54 張：2 人各 27 張，3 人各 18 張，都不補牌。4 人各 13 張，剩下 2 張由有梅花 3 和方塊 3 的人各補 1 張；這兩張如果在剩牌裡，就整副重洗。兩張補牌由本人各自領。',
  '鬼牌可以當 2 以外的任何一張牌，但不能和同一手裡的牌重複。出牌時有兩種以上可能會讓你自己選，也可以按「自動」用最大的用法。任何牌型裡鬼牌都不能當 2。',
  '鬼牌單出時當黑桃 A，可以壓過其他花色的 A，但壓不過真的黑桃 A，也壓不過任何 2。',
  '第一手的梅花 3 要用真的那張，不能用鬼牌代替。',
  '一條龍缺的點數可以用鬼牌補，但鬼牌不能當 2，所以一定要有真的 2。其他牌都和 2 同花色時，鬼牌會補成清龍。',
];
const fill = (r) => Object.fromEntries(rules.map((d) =>
  [d.key, d.options.some((x) => x.value === r?.[d.key]) ? r[d.key] : d.default]));

const ORDER = '3456789TJQKA2';
const SUIT = 'CDHS'; // 台式，由小到大
const isJoker = (c) => c[0] === 'X';
const rv = (c) => (isJoker(c) ? 13 : ORDER.indexOf(rankOf(c))); // 鬼牌排在 2 後面
const sv = (c) => SUIT.indexOf(suitOf(c));
const cv = (c) => rv(c) * 4 + sv(c);
const sorted = (cards) => [...cards].sort((a, b) => cv(a) - cv(b));
const isTwo = (c) => rankOf(c) === '2';

// 由小到大；[組成, 決定大小的那張]
const MID = Array.from({ length: 8 }, (_, i) => [ORDER.slice(i, i + 5), ORDER[i + 4]]);
const STRAIGHTS = {
  tw: [['345A2', '2'], ...MID, ['34562', '2']],
  hk: [...MID, ['34562', '2'], ['345A2', '2']],
  pure: MID,
};
// 小順（三張同花連號）同樣由小到大
const MID3 = Array.from({ length: 10 }, (_, i) => ORDER.slice(i, i + 3));
const MINIS = { tw: ['3A2', ...MID3, '342'], hk: [...MID3, '342', '3A2'], pure: MID3 };
const LABEL = { single: '一張', pair: '配', triple: '三條', ministraight: '小順', twopair: '兩對', straight: '順', flush: '同花', fullhouse: '胡', quads: '鐵支', straightflush: '同花順', dragon: '一條龍' };
const POWER = { ministraight: 1, triple: 2, twopair: 3, straight: 4, flush: 5, fullhouse: 6, quads: 7, straightflush: 8 };
const CLEAN = 4; // 清龍（同花色的一條龍）贏過所有一般的一條龍；改成 0 就是兩種混著只比花色
const isBomb = (c) => c.type === 'quads' || c.type === 'straightflush';
const SIZES = [1, 2, 3, 5, 13];
/** 桌上是一張 2：怪物牌壓不了（key 是最大那張的 cv；鬼牌單出算 A，不在此列） */
const isLoneTwo = (c) => c.type === 'single' && Math.floor(c.key / 4) === ORDER.indexOf('2');

/** 只看牌面是什麼牌型，不管這局准不准出。鬼牌要先換成代替的牌。 */
function identify(cards, r) {
  const n = cards?.length;
  if (!SIZES.includes(n) || new Set(cards).size !== n) return null;
  const make = (type, key) => ({ type, label: LABEL[type], size: n, key });
  const c = sorted(cards), top = c[n - 1], str = c.map(rankOf).join('');
  const same = c.every((x) => suitOf(x) === suitOf(top));
  const cnt = {};
  for (const x of str) cnt[x] = (cnt[x] || 0) + 1;
  const ks = Object.keys(cnt);
  if (n === 13) { // 3 到 2 各一張，比 2 的花色；sorted 後最後一張就是 2
    if (ks.length !== 13 || ks.includes('X')) return null;
    return same ? { ...make('dragon', CLEAN + sv(top)), label: '清龍', clean: true } : make('dragon', sv(top));
  }
  if (n < 5) {
    if (ks.length === 1) return n === 3 ? make('triple', rv(top)) : make(n === 1 ? 'single' : 'pair', cv(top));
    const i = n === 3 && same ? (MINIS[r.straight] || MINIS.tw).indexOf(str) : -1;
    return i < 0 ? null : make('ministraight', i * 4 + sv(top));
  }
  if (ks.length === 2) {
    const big = ks.find((k) => cnt[k] >= 3);
    return make(cnt[big] === 4 ? 'quads' : 'fullhouse', ORDER.indexOf(big));
  }
  if (ks.length === 3) {
    const pairs = c.filter((x) => cnt[rankOf(x)] === 2); // 由小到大，最後一張是大配的最大花色
    return pairs.length === 4 ? make('twopair', cv(pairs[3])) : null; // 只比大的那一配：點數，再比花色
  }
  if (ks.length < 5) return null;
  const list = STRAIGHTS[r.straight] || STRAIGHTS.tw, i = list.findIndex((s) => s[0] === str);
  if (i >= 0) return make(same ? 'straightflush' : 'straight', i * 4 + sv(c.find((x) => rankOf(x) === list[i][1])));
  if (!same) return null;
  const pts = c.reduceRight((a, x) => a * 13 + rv(x), 0);
  return make('flush', r.flush === 'suit' ? sv(top) * 13 ** 5 + pts : pts * 4 + sv(top));
}
// 要看規則才能出的牌型：[規則, 不能出的值, 提示]
const GATED = {
  triple: ['triple', 'no', '這局不能單獨出三條'], flush: ['flush', 'no', '這局不能單獨出同花'],
  straight: ['straightAllowed', 'no', '這局不能出順'], ministraight: ['miniStraight', 'no', '這局不能出小順'],
  twopair: ['twoPair', 'no', '這局不能出兩對'],
};
const banned = (type, r) => (GATED[type] && r[GATED[type][0]] === GATED[type][1] ? GATED[type][2] : null);
const WRAP = { JQKA2: 'JQKA2', '3QKA2': 'QKA23', '34KA2': 'KA234', KA2: 'KA2' };

const bits = (ranks) => [...ranks].reduce((m, x) => m | (1 << ORDER.indexOf(x)), 0);
const withBits = (lists, f) => Object.fromEntries(Object.entries(lists).map(([k, l]) => [k, l.map((x) => [bits(f(x)), f(x)]).reverse()]));
const RUNS = { 3: withBits(MINIS, (x) => x), 5: withBits(STRAIGHTS, (x) => x[0]) }; // 由大到小
const TWO = bits('2');

/** 鬼牌值得考慮的代替法。不必試遍每一種，但各牌型的最大解讀一定在裡面。 */
function fills(real, k, r) {
  const n = real.length + k, out = [], [u, t] = SUIT.slice(2);
  // 鬼牌不能當 2：新點數和可代替的點數都不含 2
  const ranks = [...new Set(real.map(rankOf))], fresh = [...ORDER].reverse().filter((x) => x !== '2' && !ranks.includes(x));
  // 湊同點：手上有的點數，加上一個最大的新點數；花色由大到小取還沒用到的
  const pool = [...ranks.filter((x) => x !== '2'), fresh[0]];
  for (let a = 0; a < pool.length; a++) for (let b = a; b < (k === 2 ? pool.length : a + 1); b++) {
    const want = k === 2 ? [pool[a], pool[b]] : [pool[a]];
    if (ranks.length + (want.includes(fresh[0]) ? 1 : 0) > (n === 5 ? 3 : 1)) continue;
    const got = [];
    for (const x of want) for (let i = 3; i >= 0; i--) {
      const c = x + SUIT[i];
      if (!real.includes(c) && !got.includes(c)) { got.push(c); break; }
    }
    if (got.length === k) out.push(got);
  }
  if (n < 3 || ranks.length < real.length) return out;
  const suit = suitOf(real[0]), same = real.every((c) => suitOf(c) === suit);
  // 湊連號：只需要看放得進去的最大一組（連號裡有 2 時，2 必須是真牌）
  const have = bits(ranks), run = (n === 5 || same) && (RUNS[n][r.straight] || RUNS[n].tw).find((x) => (x[0] & have) === have && !(x[0] & ~have & TWO));
  if (run) {
    const miss = [...run[1]].filter((x) => !ranks.includes(x));
    if (same) out.push(miss.map((x) => x + suit));
    if (n === 5) {
      out.push(miss.map((x) => x + t));
      if (same && suit === t) for (const x of miss) out.push(miss.map((y) => y + (y === x ? u : t))); // 避開同花順，才是一般順
    }
  }
  // 湊同花：補最大的幾個點數；多試幾個以避開同花順
  if (n === 5 && same) for (let a = 0; a < 3; a++) {
    if (k === 1) out.push([fresh[a] + suit]);
    else for (let b = a + 1; b < 4; b++) out.push([fresh[a] + suit, fresh[b] + suit]);
  }
  return out;
}

/** 五張牌快速排除：點數超過三種時，只剩連號或同花有機會。提示要試上萬種組合，這裡不配置記憶體。 */
function hopeless(cards, r) {
  let have = 0, kinds = 0, suit = null, same = true;
  for (const c of cards) {
    if (isJoker(c)) continue;
    const bit = 1 << rv(c);
    if (!(have & bit)) { have |= bit; kinds++; }
    suit ??= c[1];
    if (c[1] !== suit) same = false;
  }
  if (kinds <= 3 || same) return false;
  const real = cards.reduce((k, c) => k + !isJoker(c), 0);
  return kinds < real || !(RUNS[5][r.straight] || RUNS[5].tw).some((x) => (x[0] & have) === have);
}

/** 每種牌型的最大解讀，由強到弱。有鬼牌時附 as:{鬼牌:代替的牌}。清龍另附 clean:true。 */
function readings(cards, r) {
  const n = cards?.length;
  if (!SIZES.includes(n) || new Set(cards).size !== n || (n === 5 && hopeless(cards, r))) return [];
  const jokers = cards.filter(isJoker);
  if (!jokers.length) { const c = identify(cards, r); return c ? [c] : []; }
  const real = cards.filter((c) => !isJoker(c)), best = {};
  if (n === 13) { // 鬼牌只能補缺的點數，而且不能當 2
    const miss = [...ORDER].filter((x) => !real.some((c) => rankOf(c) === x));
    if (miss.length !== jokers.length || miss.includes('2')) return [];
    const suit = suitOf(real[0]), to = real.every((c) => suitOf(c) === suit) ? suit : 'S'; // 真牌都同花色就補成清龍
    const f = miss.map((x) => x + to), c = identify([...real, ...f], r);
    return c ? [{ ...c, as: Object.fromEntries(jokers.map((x, i) => [x, f[i]])) }] : [];
  }
  for (const f of fills(real, jokers.length, r)) {
    const c = identify([...real, ...f], r);
    if (c && !(best[c.type]?.key >= c.key)) best[c.type] = { ...c, as: Object.fromEntries(jokers.map((x, i) => [x, f[i]])) };
  }
  return Object.values(best).sort((a, b) => (POWER[b.type] || 0) - (POWER[a.type] || 0));
}

/** 回 {type,label,size,key,as?} 或 null；key 只在同牌型間比較。有鬼牌時取最強的合法解讀。 */
export function classify(cards, inRules) {
  const r = { ...defaults, ...inRules };
  return readings(cards, r).find((c) => !banned(c.type, r)) ?? null;
}

function beats(a, b, r) {
  if (b.type === 'dragon') return a.type === 'dragon' && a.key > b.key; // 只有更大的一條龍能壓一條龍
  if (a.type === 'dragon') return true;
  if (isBomb(a) && isLoneTwo(b)) return false;
  if (a.type === b.type) return a.key > b.key;
  if (isBomb(a)) return isBomb(b) ? POWER[a.type] > POWER[b.type] : r.bombs === 'any' || b.size === 5;
  return !isBomb(b) && a.size === 5 && b.size === 5 && r.fiveRank === 'cross' && POWER[a.type] > POWER[b.type];
}

const NAME = { C: '♣', D: '♦', H: '♥', S: '♠' };
const show = (c) => (isJoker(c) ? '鬼牌' : NAME[suitOf(c)] + (rankOf(c) === 'T' ? '10' : rankOf(c)));

/** 字幕用的代表點數：順、小順、同花順是「最小–最大」，兩對大的在前，胡取三張的點數。cards 要先換掉鬼牌。 */
function keyText(type, cards) {
  const say = (x) => (x === 'T' ? '10' : x), c = sorted(cards).map(rankOf), cnt = (x) => c.filter((y) => y === x).length;
  if (type === 'twopair') return [...new Set(c.filter((x) => cnt(x) === 2))].reverse().map(say).join('、');
  if (type === 'fullhouse' || type === 'quads') return say(c.find((x) => cnt(x) >= 3));
  if (type === 'dragon') return '';
  if (!['straight', 'ministraight', 'straightflush'].includes(type)) return say(c.at(-1));
  const low = [...c].sort((a, b) => 'A23456789TJQK'.indexOf(a) - 'A23456789TJQK'.indexOf(b)), high = low[0] === 'A' && low.at(-1) === 'K'; // 10JQKA、QKA 的 A 在最後
  return high ? `${say(low[1])}–A` : `${say(low[0])}–${say(low.at(-1))}`;
}

const tableCombo = (t, r) => identify(t.cards.map((c) => t.as?.[c] ?? c), r); // 桌上的鬼牌沿用出牌時的解讀

/** 回 { combo } 或 { why:中文原因 }。跟牌時取壓得過桌面的最強解讀。b 可傳入算好的桌面牌型。 */
function resolve(v, cards, r = { ...defaults, ...v.rules }, b = v.table && tableCombo(v.table, r), all = readings(cards, r)) {
  const ok = all.filter((c) => !banned(c.type, r));
  if (!all.length) {
    const wrap = WRAP[sorted(cards).map(rankOf).join('')];
    return { why: wrap ? `${wrap} 不算${wrap.length === 3 ? '小順' : '順'}` : '這些牌湊不成牌型' };
  }
  if (!ok.length) return { why: banned(all[0].type, r) };
  if (v.mustInclude && !cards.includes(v.mustInclude)) return { why: `第一手要包含 ${show(v.mustInclude)}` };
  const combo = b ? ok.find((c) => beats(c, b, r)) : ok[0];
  if (!combo) {
    const a = ok.find((c) => c.type === b.type) ?? ok[0];
    if (b.type === 'dragon' && a.type !== 'dragon') return { why: `只有更大的一條龍能壓${b.label}` };
    if (isBomb(a) && isLoneTwo(b)) return { why: '怪物牌壓不了一張 2' };
    if (a.size !== b.size) return { why: isBomb(a) ? '這局怪物牌只能壓五張牌' : `要出 ${b.size} 張牌` };
    if (a.size === 3 && a.type !== b.type) return { why: '三條和小順不能互壓' };
    return { why: a.type === b.type ? '要比桌上的牌大' : `壓不過桌上的${b.label}` };
  }
  if (r.lastTwo === 'ban' && cards.length === v.hand.length && cards.some(isTwo)
    && !(!v.table && v.hand.every(isTwo))) return { why: '最後一手不能有 2' };
  return { combo };
}

/**
 * 玩家指定鬼牌代表哪張牌：as = { X1:'7H' }。這手的每張鬼牌都要指定；不能是 2，也不能和同一手的牌重複。
 * 回 { all:[牌型] } 或 { why }。
 */
function chosen(cards, as, r) {
  const jokers = cards.filter(isJoker), keys = as && typeof as === 'object' ? Object.keys(as) : null;
  if (!keys || keys.length !== jokers.length || !jokers.every((x) => keys.includes(x))) return { why: '每張鬼牌都要指定' };
  const to = jokers.map((x) => as[x]);
  if (!to.every((c) => typeof c === 'string' && /^[A3-9TJQK2][CDHS]$/.test(c))) return { why: '鬼牌指定的牌不正確' };
  if (to.some(isTwo)) return { why: '鬼牌不能當 2' };
  const sub = cards.map((c) => (isJoker(c) ? as[c] : c));
  if (new Set(sub).size !== sub.length) return { why: '鬼牌不能和同一手的牌重複' };
  const c = identify(sub, r);
  return { all: c ? [{ ...c, ...(jokers.length && { as: Object.fromEntries(jokers.map((x, i) => [x, to[i]])) }) }] : [] };
}

function check(v, cards, as) {
  if (v.phase !== 'playing') return { why: '這局已經結束' };
  if (v.refill?.length) return { why: '等大家領完補牌' };
  if (v.turn !== v.me) return { why: '還沒輪到你' };
  if (!Array.isArray(cards) || !cards.length) return { why: '請先選牌' };
  if (new Set(cards).size !== cards.length || cards.some((c) => !v.hand.includes(c))) return { why: '你沒有這些牌' };
  if (as === undefined || as === null) return resolve(v, cards);
  const r = { ...defaults, ...v.rules }, got = chosen(cards, as, r);
  return got.why ? got : resolve(v, cards, r, v.table && tableCombo(v.table, r), got.all);
}
/** null 表示合法，否則回中文原因。as 省略時鬼牌自動取最大。 */
export const legalReason = (v, cards, as) => check(v, cards, as).why ?? null;
/** 這手合法時的牌型與鬼牌解讀，不合法回 null。 */
export const reading = (v, cards, as) => check(v, cards, as).combo ?? null;
/** 鬼牌選擇面板用：回 {combo} 或 {why}；湊得成牌型時附 name（例如「兩對 K、5」），出不去也一樣。 */
export function readingAs(v, cards, as) {
  const res = check(v, cards, as), sub = cards.map((c) => (isJoker(c) ? as[c] : c));
  const c = sub.some((x, i) => isJoker(cards[i]) && isTwo(x)) || new Set(sub).size !== sub.length ? null : identify(sub, { ...defaults, ...v.rules });
  return c ? { ...res, name: `${c.label} ${keyText(c.type, sub)}`.trim() } : res;
}
/** 鬼牌怎麼選，會出現幾種「不一樣的結果」（牌型或大小不同，而且出得出去）。兩種以上才需要問玩家。 */
export function jokerOutcomes(v, cards) {
  const jokers = cards.filter(isJoker), seen = new Set();
  if (!jokers.length) return 0;
  const deck = [...SUIT].flatMap((s) => [...ORDER].filter((x) => x !== '2').map((x) => x + s));
  for (const a of deck) for (const b of jokers.length > 1 ? deck : [null]) {
    const c = check(v, cards, { [jokers[0]]: a, ...(b && { [jokers[1]]: b }) }).combo;
    if (c) seen.add(`${c.type}|${c.key}`);
    if (seen.size > 1) return 2; // 知道不只一種就夠了
  }
  return seen.size;
}
/** 例如「鬼牌當 ♠2」；沒有鬼牌回空字串。as 來自 table.as 或 reading()。 */
export const jokerText = (as) => { const l = Object.values(as ?? {}); return l.length ? `鬼牌當 ${l.map(show).join('、')}` : ''; };

function* choose(a, k, from = 0, pick = []) {
  if (pick.length === k) { yield [...pick]; return; }
  for (let i = from; i <= a.length - (k - pick.length); i++) {
    pick.push(a[i]);
    yield* choose(a, k, i + 1, pick);
    pick.pop();
  }
}

/** 手上湊得出一條龍就回最大的那 13 張（不看輪到誰），所以它壓不過桌上的龍，就沒有別的能壓。2 以外同點取最小花色；第一手帶指定的梅花 3；缺的點數用鬼牌補，2 一定要真的。 */
export function dragonIn(hand, mustInclude) {
  if (hand.length < 13) return null;
  const real = sorted(hand.filter((c) => !isJoker(c))), jokers = hand.filter(isJoker);
  let best = null, key = -1;
  for (const two of real.filter(isTwo)) for (const clean of [false, true]) { // 每張 2 各試一般和清龍
    const from = clean ? real.filter((c) => suitOf(c) === suitOf(two)) : real;
    const own = [...ORDER].map((x) => (x === '2' ? two : from.find((c) => c === mustInclude && rankOf(c) === x) ?? from.find((c) => rankOf(c) === x))).filter(Boolean);
    if (13 - own.length > jokers.length || mustInclude && !own.includes(mustInclude)) continue;
    const cards = [...own, ...jokers.slice(0, 13 - own.length)], k = readings(cards, defaults)[0].key;
    if (k >= key) { best = cards; key = k; }
  }
  return best;
}

/** 跟牌：最小的可壓牌，怪物留到最後，其次少用鬼牌。先出：帶最小牌、張數多的組合優先。 */
export function suggest(v) {
  if (v.phase !== 'playing' || v.turn !== v.me || v.refill?.length) return null;
  const dragon = dragonIn(v.hand, v.mustInclude); // 一次出 13 張，只有更大的龍能壓，有就直接出
  if (dragon && !check(v, dragon).why) return dragon;
  const r = { ...defaults, ...v.rules }, hand = sorted(v.hand), lead = !v.table, b = v.table && tableCombo(v.table, r);
  if (b && b.type === 'dragon') return null; // 手上最大的龍也壓不過；別去試上千萬種 13 張的組合
  const real = hand.filter((c) => !isJoker(c)), jokers = hand.filter(isJoker), size = v.table?.cards.length;
  const sizes = lead ? [5, 3, 2, 1] : size === 5 || r.bombs === 'any' && !isLoneTwo(b) ? [...new Set([size, 5])] : [size];
  let best = null;
  // 由少到多試鬼牌（兩張鬼牌一樣，不必分開試）；已經有不用怪物的出法，就不必再多花鬼牌
  for (let j = 0; j <= jokers.length && !(best && !best.score[0]); j++) for (const k of sizes) {
    if (k < j) continue;
    const bombOnly = !lead && k !== size;
    if (bombOnly && best && !best.score[0]) continue;
    for (const part of choose(real, k - j)) {
      if (lead && part[0] !== real[0]) break; // 組合依序產生，之後都不含最小牌
      if (bombOnly && new Set(part.map(rankOf)).size > 2 && part.some((c) => suitOf(c) !== suitOf(part[0]))) continue;
      const cards = [...part, ...jokers.slice(0, j)], all = readings(cards, r), c = all.length ? resolve(v, cards, r, b, all).combo : null;
      if (!c) continue;
      const score = [isBomb(c) ? 1 : 0, j, lead ? -k : 0, POWER[c.type] || 0, c.key, cards.reduce((s, x) => s + cv(x), 0)];
      const d = best ? score.map((x, i) => x - best.score[i]).find((x) => x) : -1;
      if (d < 0) best = { cards, score };
    }
  }
  return best?.cards ?? null;
}

const MAX_REDEALS = 200;
/**
 * 從發牌者（dealer，座位編號）的下一家開始，一張一張輪流發，再補牌。補牌依序給持有 takers 那幾張的人；takers 落在剩牌，或有人拿到四張 2，就整副重洗。
 * 回 { hands, takers, drawn:[每人補幾張], redeals:{ twos, left } }。
 * 重洗超過上限（只會發生在注入的假 rng）時改用固定的換牌方式，保證條件成立。
 */
export function deal({ playerCount: n, deckHasJokers = false, rng, dealer = n - 1 } = {}) {
  const per = Math.floor((deckHasJokers ? 54 : 52) / n), cut = n * per; // 牌全部發完，除不盡的當補牌
  const takers = n === 3 && !deckHasJokers ? ['3C'] : n === 4 && deckHasJokers ? ['3C', '3D'] : [];
  const redeals = { twos: 0, left: 0 };
  for (let round = 0; ; round++) {
    const deck = shuffle(makeDeck({ jokers: deckHasJokers ? 2 : 0 }), rng), forced = round >= MAX_REDEALS;
    if (forced) for (const c of takers) {
      const at = deck.indexOf(c), to = deck.findIndex((x) => !takers.includes(x));
      if (at >= cut) [deck[at], deck[to]] = [deck[to], deck[at]];
    }
    if (takers.some((c) => deck.indexOf(c) >= cut)) { redeals.left++; continue; }
    const hands = Array.from({ length: n }, (_, p) => deck.slice(0, cut).filter((c, i) => (dealer + 1 + i) % n === p)), drawn = Array(n).fill(0);
    takers.forEach((c, k) => {
      const p = hands.findIndex((h) => h.includes(c));
      hands[p].push(deck[cut + k]);
      drawn[p]++;
    });
    const full = hands.findIndex((h) => h.filter(isTwo).length === 4);
    if (full >= 0 && !forced) { redeals.twos++; continue; }
    if (full >= 0) {
      const a = hands[full], b = hands[(full + 1) % n];
      const i = a.findIndex(isTwo), j = b.findIndex((x) => !isTwo(x) && !takers.includes(x));
      [a[i], b[j]] = [b[j], a[i]];
    }
    return { hands, takers, drawn, redeals };
  }
}

function create({ playerCount: n, rules: inRules, rng, prev } = {}) {
  if (![2, 3, 4].includes(n)) throw new Error('大老二需要 2–4 人');
  const r = fill(inRules), dealer = randInt(n, rng);
  const { hands, takers, drawn, redeals } = deal({ playerCount: n, deckHasJokers: r.jokers === 'wild', rng, dealer });
  const names = (list, sep) => list.map((c) => (c === '3C' ? '梅花 3' : '方塊 3')).join(sep);
  const notices = [
    { type: 'dealer', player: dealer, text: `這局由 {p${dealer}} 發牌` },
    redeals.twos && { type: 'redeal', text: '有人拿到四張 2，已重洗' },
    redeals.left && { type: 'redeal', text: `剩下的牌有${names(takers, ' 或')}，已重洗` },
    ...drawn.map((count, player) => count && { type: 'draw', player, count, text: `{p${player}} 有${names(takers.filter((c) => hands[player].includes(c)), ' 和')}，領 ${count} 張補牌` }),
  ].filter(Boolean);
  // 牌全部發完，所以梅花 3 一定在某人手上；每一局都由他先出
  const mustInclude = '3C', starter = hands.findIndex((h) => h.includes(mustInclude));
  // 補牌（deal 放在各家手牌最後面）先拿出來蓋在桌上，本人領了才進手牌；領完前輪到待領的人
  const extra = hands.map((h, p) => h.splice(h.length - drawn[p], drawn[p]));
  const pending = takers.map((c) => { const p = hands.findIndex((h, i) => h.includes(c) || extra[i].includes(c)); return { player: p, for: c }; });
  for (const x of pending) x.card = extra[x.player].shift();
  const turn = pending[0]?.player ?? starter;
  return {
    game: 'bigtwo', phase: 'playing', rules: r, hands: hands.map((h) => sorted(h)), turn, table: null,
    passed: Array(n).fill(false), order: [], mustInclude, dealer, notices, result: null, pending, starter, fresh: {},
    base: prev?.scores?.length === n ? [...prev.scores] : Array(n).fill(0),
  };
}

function penalty(hand, mode) {
  const n = hand.length;
  if (mode === 'one') return n;
  if (mode === 'hk') return n * (n >= 13 ? 4 : n >= 10 ? 3 : n >= 8 ? 2 : 1);
  return n * (n >= 13 ? 3 : n >= 10 ? 2 : 1) * 2 ** hand.filter(isTwo).length;
}

function finish(s, w) {
  const ranked = s.rules.finish === 'last', delta = ranked ? rankDelta(s.order) : s.hands.map((h) => -penalty(h, s.rules.scoring));
  if (!ranked) {
    delta[w] = 0;
    delta[w] = -delta.reduce((a, b) => a + b, 0);
  }
  s.phase = 'over';
  s.turn = null;
  s.result = {
    winner: w, order: ranked ? [...s.order] : s.hands.map((_, i) => i).sort((a, b) => s.hands[a].length - s.hands[b].length),
    delta, scores: delta.map((d, i) => d + s.base[i]), hands: s.hands.map((h) => [...h]),
  };
}

function act(state, p, action) {
  const fail = (error) => ({ ok: false, error });
  if (state.phase !== 'playing') return fail('這局已經結束');
  if (state.pending?.length) return action?.type === 'claim' ? claim(state, p) : fail('等大家領完補牌');
  if (state.turn !== p) return fail('還沒輪到你');
  const s = structuredClone(state), n = s.hands.length, events = [];
  s.swept = null;
  const next = () => { do s.turn = (s.turn + 1) % n; while (s.passed[s.turn] || isOut(s, s.turn)); };
  // 除了最後出牌的人，還在玩的都不出了：清桌，由他領出。有人出完時也清桌，由下一位接手（舊存檔的桌面可能還是出完者的牌）
  const closed = () => s.passed.every((x, i) => x || i === s.table.player || isOut(s, i));
  const round = () => {
    const by = s.table.player, lead = isOut(s, by) ? nextIn(s, by) : by;
    s.table = null;
    s.notices = [];
    s.passed.fill(false);
    s.turn = lead;
    events.push({ type: 'round', player: lead, text: lead === by ? `沒人要壓，{p${lead}} 重新出牌` : `{p${lead}} 接手，自由出牌` });
  };
  if (action?.type === 'pass') {
    if (!s.table) return fail('輪到你先出，不能不出');
    s.passed[p] = true;
    events.push({ type: 'pass', player: p, text: `{p${p}} 不出` });
    if (closed()) round(); else next();
    return { ok: true, state: s, events };
  }
  if (action?.type !== 'play') return fail('不認得的動作');
  const { why, combo } = check(view(s, p), action.cards, action.as);
  if (why) return fail(why);
  if (s.fresh) delete s.fresh[p]; // 出過牌就不用再標「新」
  const { type, label, as } = combo, real = (c) => as?.[c] ?? c;
  const cards = [...action.cards].sort((a, b) => cv(real(a)) - cv(real(b)));
  s.hands[p] = s.hands[p].filter((c) => !cards.includes(c));
  const shown = { type, label, key: keyText(type, cards.map(real)), ...(combo.clean && { clean: true }) };
  s.table = { player: p, cards, combo: shown, ...(as && { as }) };
  s.mustInclude = null;
  if (s.rules.passLock === 'free') s.passed.fill(false);
  events.push({ type: 'play', player: p, cards, combo: shown, ...(as && { as }), text: `{p${p}} 出${label} ${cards.map(show).join(' ')}${as ? `（${jokerText(as)}）` : ''}` });
  if (!s.hands[p].length) {
    if (s.rules.finish !== 'last') {
      finish(s, p);
      events.push({ type: 'over', player: p, text: `{p${p}} 出完牌，贏了這局！` });
      return { ok: true, state: s, events };
    }
    if (rankOut(s, p, events)) { finish(s, s.order[0]); return { ok: true, state: s, events }; }
    // 出完者的最後一手不用壓：直接清桌，下一位自由領出。swept 給畫面演出這一手
    s.swept = s.table;
    round();
  } else next();
  return { ok: true, state: s, events };
}

/** 領補牌。不看輪到誰：兩個人各有一張時，誰先領都可以。 */
function claim(state, p) {
  const mine = state.pending.filter((x) => x.player === p);
  if (!mine.length) return { ok: false, error: '你沒有補牌要領' };
  const s = structuredClone(state), cards = mine.map((x) => x.card);
  s.hands[p] = sorted([...s.hands[p], ...cards]);
  s.fresh = { ...s.fresh, [p]: cards };
  s.pending = s.pending.filter((x) => x.player !== p);
  s.turn = s.pending[0]?.player ?? s.starter;
  return { ok: true, state: s, events: [{ type: 'claim', player: p, count: cards.length, text: `{p${p}} 領了 ${cards.length} 張補牌` }] };
}

function view(s, me) {
  const v = {
    game: s.game, phase: s.phase, turn: s.turn, me, hand: s.hands[me] ?? [], counts: s.hands.map((h) => h.length),
    rules: s.rules, table: s.table, dealer: s.dealer ?? null, notices: s.notices ?? [], passed: s.passed, order: s.order ?? [], swept: s.swept ?? null, mustInclude: s.turn === me && !s.pending?.length ? s.mustInclude : null,
    // 待領的補牌只送「誰、憑哪張 3」，牌面領了才進本人的手牌
    refill: (s.pending ?? []).map((x) => ({ player: x.player, for: x.for })), starter: s.pending?.length ? s.starter : null, fresh: s.fresh?.[me] ?? [],
    canPass: s.phase === 'playing' && s.turn === me && !!s.table,
  };
  if (s.result) v.result = s.result;
  return structuredClone(v);
}

function autoAct(s, p) {
  if (s.phase !== 'playing') return null;
  if (s.pending?.length) return s.pending.some((x) => x.player === p) ? { type: 'claim' } : null;
  if (s.turn !== p) return null;
  if (s.table) return { type: 'pass' };
  // 鬼牌單出算黑桃 A，比 2 小
  const low = (c) => (isJoker(c) ? cv('AS') : cv(c));
  return { type: 'play', cards: [s.mustInclude ?? [...s.hands[p]].sort((a, b) => low(a) - low(b))[0]] };
}

export default { id: 'bigtwo', name: '大老二', about: '比大小，最先出完手牌就贏', minPlayers: 2, maxPlayers: 4, rules, fixedRules, jokerRules, modes, create, act, tick: () => null, view, autoAct };
