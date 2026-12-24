import { makeDeck, rankOf, suitOf, shuffle } from './cards.js';

const o = (value, label, help) => ({ value, label, help });
const rules = [
  { key: 'suitOrder', label: '花色大小', help: '點數一樣時，比花色決定誰大。', default: 'tw', options: [
    o('tw', '台灣：♣<♦<♥<♠', '黑桃最大，梅花最小。'), o('hk', '港式：♦<♣<♥<♠', '黑桃最大，方塊最小。')] },
  { key: 'straight', label: '順子大小', help: '順子是五張連號的牌。', default: 'tw', options: [
    o('tw', '台式：23456 最大', 'A2345 最小，10JQKA 第二大。'), o('hk', '港式：A2345 最大', '23456 第二大，10JQKA 第三大。'),
    o('pure', '單純：10JQKA 最大', '2 不能放進順子，34567 最小。')] },
  { key: 'jqka2', label: 'JQKA2 算順子嗎', help: '允許的話，它是最大的順子。', default: 'no', showIf: (r) => r.straight !== 'pure', options: [
    o('no', '不算', '不能當順子出。'), o('yes', '算', '可以出，而且最大。')] },
  { key: 'flush', label: '同花', help: '同花是五張同花色的牌。同花順不受影響，永遠可以出。', default: 'no', options: [
    o('no', '不能單獨出', '只有同花順可以出。'), o('suit', '可以，先比花色', '花色一樣再比點數。'), o('rank', '可以，先比點數', '從最大張比起，全一樣再比花色。')] },
  { key: 'triple', label: '三條', help: '可不可以只出三張同點數的牌。', default: 'no', options: [
    o('no', '不行', '三張要配一對，變成葫蘆才能出。'), o('yes', '可以', '別人要用更大的三條來壓。')] },
  { key: 'bombs', label: '怪物牌', help: '鐵支（四張同點加一張單張）和同花順特別大。同花順大於鐵支。', default: 'any', options: [
    o('any', '什麼牌都能壓', '單張、對子也能用怪物壓。'), o('five', '只能壓五張牌', '單張、對子時不能用。')] },
  { key: 'fiveRank', label: '五張牌互壓', help: '不同種類的五張牌能不能互相壓。', default: 'same', options: [
    o('same', '要同一種', '順子壓順子、葫蘆壓葫蘆；怪物牌例外。'), o('cross', '可以跨種類', '順子<同花<葫蘆<鐵支<同花順。')] },
  { key: 'passLock', label: '不出之後', help: '喊「不出」後，同一輪還能不能再出。', default: 'lock', options: [
    o('lock', '這輪不能再出', '要等下一輪開始。'), o('free', '還能再出', '再輪到你時可以出牌。')] },
  { key: 'firstLead', label: '下一局誰先出', help: '第一局一定是拿最小牌的人先出，而且要出那張牌。', default: 'winner', options: [
    o('winner', '上局贏家', '想出什麼都可以。'), o('lowest', '拿最小牌的人', '第一手要包含最小那張。')] },
  { key: 'lastTwo', label: '最後一手有 2', help: '能不能靠含有 2 的牌出完獲勝。', default: 'allow', options: [
    o('allow', '可以', '沒有限制。'), o('ban', '不可以', '要先把 2 出掉；但輪到你先出、手上又只剩 2 時可以出。')] },
  { key: 'scoring', label: '計分', help: '輸家依剩牌扣分，贏家拿走全部。', default: 'tw', options: [
    o('one', '一張一分', '剩幾張扣幾分。'), o('tw', '台式加倍', '剩 10 張以上×2、13 張以上×3；每剩一張 2 再×2。'),
    o('hk', '港式加倍', '剩 8–9 張×2、10–12 張×3、13 張以上×4。')] },
];
const defaults = Object.fromEntries(rules.map((r) => [r.key, r.default]));
const presets = [
  { id: 'tw', label: '台灣通行', help: '台灣常見玩法，怪物牌可以壓任何牌。', rules: { ...defaults } },
  { id: 'hk', label: '港式鋤大D', help: '可出同花和三條，五張牌能跨種類互壓。', rules: {
    suitOrder: 'hk', straight: 'hk', jqka2: 'no', flush: 'suit', triple: 'yes', bombs: 'five', fiveRank: 'cross',
    passLock: 'free', firstLead: 'winner', lastTwo: 'allow', scoring: 'hk' } },
  { id: 'easy', label: '簡單新手', help: '順子最單純，一張一分，不出之後還能再出。', rules: {
    ...defaults, straight: 'pure', fiveRank: 'cross', passLock: 'free', firstLead: 'lowest', scoring: 'one' } },
];
const fill = (r) => Object.fromEntries(rules.map((d) =>
  [d.key, d.options.some((x) => x.value === r?.[d.key]) ? r[d.key] : d.default]));

const ORDER = '3456789TJQKA2';
const SUIT = { tw: 'CDHS', hk: 'DCHS' };
const rv = (c) => ORDER.indexOf(rankOf(c));
const sv = (c, r) => SUIT[r.suitOrder === 'hk' ? 'hk' : 'tw'].indexOf(suitOf(c));
const cv = (c, r) => rv(c) * 4 + sv(c, r);
const sorted = (cards, r) => [...cards].sort((a, b) => cv(a, r) - cv(b, r));
const isTwo = (c) => rankOf(c) === '2';

// 由小到大；[組成, 決定大小的那張]
const MID = Array.from({ length: 8 }, (_, i) => [ORDER.slice(i, i + 5), ORDER[i + 4]]);
const STRAIGHTS = {
  tw: [['345A2', '5'], ...MID, ['34562', '2']],
  hk: [...MID, ['34562', '2'], ['345A2', '2']],
  pure: MID,
};
const LABEL = { single: '單張', pair: '對子', triple: '三條', straight: '順子', flush: '同花', fullhouse: '葫蘆', quads: '鐵支', straightflush: '同花順' };
const POWER = { straight: 1, flush: 2, fullhouse: 3, quads: 4, straightflush: 5 };
const isBomb = (c) => c.type === 'quads' || c.type === 'straightflush';

/** 回 {type,label,size,key} 或 null；key 只在同牌型間比較。 */
export function classify(cards, inRules) {
  const r = { ...defaults, ...inRules }, n = cards?.length;
  if (![1, 2, 3, 5].includes(n) || new Set(cards).size !== n) return null;
  const make = (type, key) => ({ type, label: LABEL[type], size: n, key });
  const c = sorted(cards, r), top = c[n - 1];
  if (n < 5) {
    if (c.some((x) => rankOf(x) !== rankOf(top))) return null;
    if (n === 3) return r.triple === 'yes' ? make('triple', rv(top)) : null;
    return make(n === 1 ? 'single' : 'pair', cv(top, r));
  }
  const cnt = {};
  for (const x of c) cnt[rankOf(x)] = (cnt[rankOf(x)] || 0) + 1;
  const ks = Object.keys(cnt);
  if (ks.length === 2) {
    const big = ks.find((k) => cnt[k] >= 3);
    return make(cnt[big] === 4 ? 'quads' : 'fullhouse', ORDER.indexOf(big));
  }
  if (ks.length < 5) return null;
  const same = c.every((x) => suitOf(x) === suitOf(top));
  const str = c.map(rankOf).join('');
  const list = STRAIGHTS[r.straight] || STRAIGHTS.tw;
  let i = list.findIndex((s) => s[0] === str), dec = list[i]?.[1];
  if (str === 'JQKA2' && r.jqka2 === 'yes' && r.straight !== 'pure') { i = list.length; dec = '2'; }
  if (i >= 0) return make(same ? 'straightflush' : 'straight', i * 4 + sv(c.find((x) => rankOf(x) === dec), r));
  if (!same || r.flush === 'no') return null;
  const pts = c.reduceRight((a, x) => a * 13 + rv(x), 0);
  return make('flush', r.flush === 'suit' ? sv(top, r) * 13 ** 5 + pts : pts * 4 + sv(top, r));
}

function beats(a, b, r) {
  if (a.type === b.type) return a.key > b.key;
  if (isBomb(a)) return isBomb(b) ? POWER[a.type] > POWER[b.type] : r.bombs === 'any' || b.size === 5;
  return !isBomb(b) && a.size === 5 && b.size === 5 && r.fiveRank === 'cross' && POWER[a.type] > POWER[b.type];
}

const NAME = { C: '♣', D: '♦', H: '♥', S: '♠' };
const show = (c) => NAME[suitOf(c)] + (rankOf(c) === 'T' ? '10' : rankOf(c));

function comboReason(v, cards) {
  const r = v.rules, a = classify(cards, r);
  if (!a) {
    if (cards.length === 3 && cards.every((c) => rankOf(c) === rankOf(cards[0]))) return '這局不能單獨出三條';
    if (cards.length === 5 && cards.every((c) => suitOf(c) === suitOf(cards[0]))) return '這局不能單獨出同花';
    return '這些牌湊不成牌型';
  }
  if (v.mustInclude && !cards.includes(v.mustInclude)) return `第一手要包含 ${show(v.mustInclude)}`;
  if (v.table) {
    const b = classify(v.table.cards, r);
    if (!beats(a, b, r)) {
      if (a.size !== b.size) return isBomb(a) ? '這局怪物牌只能壓五張牌' : `要出 ${b.size} 張牌`;
      return a.type === b.type ? '要比桌上的牌大' : `壓不過桌上的${b.label}`;
    }
  }
  if (r.lastTwo === 'ban' && cards.length === v.hand.length && cards.some(isTwo)
    && !(!v.table && v.hand.every(isTwo))) return '最後一手不能有 2';
  return null;
}

/** null 表示合法，否則回中文原因。 */
export function legalReason(v, cards) {
  if (v.phase !== 'playing') return '這局已經結束';
  if (v.turn !== v.me) return '還沒輪到你';
  if (!Array.isArray(cards) || !cards.length) return '請先選牌';
  if (new Set(cards).size !== cards.length || cards.some((c) => !v.hand.includes(c))) return '你沒有這些牌';
  return comboReason(v, cards);
}

function* choose(a, k, from = 0, pick = []) {
  if (pick.length === k) { yield [...pick]; return; }
  for (let i = from; i <= a.length - (k - pick.length); i++) {
    pick.push(a[i]);
    yield* choose(a, k, i + 1, pick);
    pick.pop();
  }
}

/** 跟牌：最小的可壓牌，怪物留到最後。先出：帶最小牌、張數多的組合優先。 */
export function suggest(v) {
  if (v.phase !== 'playing' || v.turn !== v.me) return null;
  const hand = sorted(v.hand, v.rules), lead = !v.table;
  const sizes = lead ? [5, 3, 2, 1] : [...new Set([v.table.cards.length, 5])];
  let best = null;
  for (const k of sizes) for (const cards of choose(hand, k)) {
    if (lead && cards[0] !== hand[0]) break; // 組合依序產生，之後都不含最小牌
    const c = classify(cards, v.rules);
    if (!c || comboReason(v, cards)) continue;
    const score = [isBomb(c) ? 1 : 0, lead ? -k : 0, POWER[c.type] || 0, c.key, cards.reduce((s, x) => s + cv(x, v.rules), 0)];
    const d = best ? score.map((x, i) => x - best.score[i]).find((x) => x) : -1;
    if (d < 0) best = { cards, score };
  }
  return best?.cards ?? null;
}

function create({ playerCount: n, rules: inRules, rng, prev } = {}) {
  if (![2, 3, 4].includes(n)) throw new Error('大老二需要 2–4 人');
  const r = fill(inRules), deck = shuffle(makeDeck(), rng), per = n === 3 ? 17 : 13;
  const hands = Array.from({ length: n }, (_, i) => deck.slice(i * per, (i + 1) * per));
  const holder = () => {
    const low = sorted(hands.flat(), r)[0];
    return hands.findIndex((h) => h.includes(low));
  };
  let turn = holder();
  if (n === 3) hands[turn].push(deck[51]);
  const byWinner = r.firstLead === 'winner' && Number.isInteger(prev?.winner) && prev.winner >= 0 && prev.winner < n;
  const mustInclude = byWinner ? null : sorted(hands[turn], r)[0];
  if (byWinner) turn = prev.winner;
  return {
    game: 'bigtwo', phase: 'playing', rules: r, hands: hands.map((h) => sorted(h, r)), turn, table: null,
    passed: Array(n).fill(false), mustInclude, result: null,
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
  const delta = s.hands.map((h) => -penalty(h, s.rules.scoring));
  delta[w] = 0;
  delta[w] = -delta.reduce((a, b) => a + b, 0);
  s.phase = 'over';
  s.turn = null;
  s.result = {
    winner: w, order: s.hands.map((_, i) => i).sort((a, b) => s.hands[a].length - s.hands[b].length),
    delta, scores: delta.map((d, i) => d + s.base[i]), hands: s.hands.map((h) => [...h]),
  };
}

function act(state, p, action) {
  const fail = (error) => ({ ok: false, error });
  if (state.phase !== 'playing') return fail('這局已經結束');
  if (state.turn !== p) return fail('還沒輪到你');
  const s = structuredClone(state), n = s.hands.length, events = [];
  const next = () => { do s.turn = (s.turn + 1) % n; while (s.passed[s.turn]); };
  if (action?.type === 'pass') {
    if (!s.table) return fail('輪到你先出，不能不出');
    s.passed[p] = true;
    events.push({ type: 'pass', player: p, text: `{p${p}} 不出` });
    const lead = s.table.player;
    if (s.passed.every((x, i) => x || i === lead)) {
      s.table = null;
      s.passed.fill(false);
      s.turn = lead;
      events.push({ type: 'round', player: lead, text: `沒人要壓，{p${lead}} 重新出牌` });
    } else next();
    return { ok: true, state: s, events };
  }
  if (action?.type !== 'play') return fail('不認得的動作');
  const why = legalReason(view(s, p), action.cards);
  if (why) return fail(why);
  const cards = sorted(action.cards, s.rules), { type, label } = classify(cards, s.rules);
  s.hands[p] = s.hands[p].filter((c) => !cards.includes(c));
  s.table = { player: p, cards, combo: { type, label } };
  s.mustInclude = null;
  if (s.rules.passLock === 'free') s.passed.fill(false);
  events.push({ type: 'play', player: p, cards, combo: { type, label }, text: `{p${p}} 出${label} ${cards.map(show).join(' ')}` });
  if (!s.hands[p].length) {
    finish(s, p);
    events.push({ type: 'over', player: p, text: `{p${p}} 出完牌，贏了這局！` });
  } else next();
  return { ok: true, state: s, events };
}

function view(s, me) {
  const v = {
    game: s.game, phase: s.phase, turn: s.turn, me, hand: s.hands[me] ?? [], counts: s.hands.map((h) => h.length),
    rules: s.rules, table: s.table, passed: s.passed, mustInclude: s.turn === me ? s.mustInclude : null,
    canPass: s.phase === 'playing' && s.turn === me && !!s.table,
  };
  if (s.result) v.result = s.result;
  return structuredClone(v);
}

function autoAct(s, p) {
  if (s.table) return { type: 'pass' };
  return { type: 'play', cards: [s.mustInclude ?? sorted(s.hands[p], s.rules)[0]] };
}

export default { id: 'bigtwo', name: '大老二', minPlayers: 2, maxPlayers: 4, rules, presets, create, act, tick: () => null, view, autoAct };
