// 吹牛引擎：純函式，時間一律由外部傳入 now（毫秒）
import { makeDeck, rankOf, shuffle } from './cards.js';
import { finishRule, isOut, nextIn, rankDelta, rankOut } from './finish.js';

const RANKS = [...'A23456789TJQK'];
const isJoker = (c) => c[0] === 'X';
const label = (r) => (r === 'T' ? '10' : r);
const fits = (c, claim) => isJoker(c) || rankOf(c) === claim;
const o = (value, label, help) => ({ value, label, help });

const rules = [
  finishRule,
  { key: 'sequence', label: '喊點數的方式', help: '每次出牌要喊「這幾張是幾點」，這裡決定能喊什麼。', default: 'same', options: [
    o('same', '同點跟到底', '第一個人喊點數，後面都要喊同一點。大家都跳過時，桌上的牌移出遊戲，由最後出牌的人重新喊。'),
    o('up', '依序往上', '從 A 開始，下一手喊 2、再下一手喊 3……K 之後回到 A。質疑後也接著往下喊。'),
    o('adjacent', '上下一級', '只能喊比上一手大一級或小一級的點數，A 和 K 相連。質疑後可重新任選。'),
    o('near', '上下一級或同點', '可以喊和上一手相同，或差一級的點數，A 和 K 相連。質疑後可重新任選。') ] },
  { key: 'pass', label: '可以跳過嗎', help: '輪到你時能不能不出牌。帶頭出牌的人一定要出。', default: 'no', showIf: (r) => r.sequence !== 'same', options: [
    o('no', '不可跳過', '輪到就一定要出牌，沒有就只能吹牛。'),
    o('yes', '可以跳過', '不想出可以跳過。轉一圈都沒人出，最後出牌的人必須接著出，桌上的牌不清掉。') ] },
  { key: 'challenger', label: '誰可以質疑', help: '有人出牌後，誰能喊「抓！」。', default: 'any', options: [
    o('any', '任何人', '除了出牌的人，誰都能抓，先喊的算。'),
    o('next', '只有下家', '只有下一位玩家可以抓。') ] },
  { key: 'penalty', label: '質疑的處罰', help: '翻牌之後，輸的人要收多少牌。', default: 'pile', options: [
    o('pile', '輸家收整疊', '說謊被抓或抓錯人，都要收走桌上全部的牌。'),
    o('light', '抓錯輕罰', '說謊被抓收整疊；抓錯的人只收剛翻開的那幾張，其他牌留在桌上。') ] },
  { key: 'jokers', label: '鬼牌', help: '要不要加入鬼牌。', default: 'none', options: [
    o('none', '不用', '只用一般的牌。'),
    o('wild', '加 2 張萬用', '整場共 2 張鬼牌，可當任何點數，不算說謊。') ] },
  { key: 'decks', label: '用幾副牌', help: '人多時用兩副牌比較好玩。', default: 'auto', options: [
    o('auto', '自動', '4 人以下一副，5 人以上兩副。'), o('1', '一副', '固定用一副牌。'), o('2', '兩副', '固定用兩副牌，每個點數有 8 張。') ] },
  { key: 'maxCards', label: '一次最多幾張', help: '一手最多可以蓋幾張牌。', default: '4', options: [
    o('4', '4 張', '每次出 1 到 4 張。'),
    o('all', '一個點數的總張數', '一副牌最多 4 張，兩副牌最多 8 張；鬼牌也算在張數內。') ] },
  { key: 'lastCard', label: '最後一手', help: '出完手牌時怎麼確認勝利。', default: 'challenge', options: [
    o('challenge', '可以被質疑', '出完後仍可被抓，沒被抓到說謊才算贏。'),
    o('flip', '自動翻牌', '出完立刻翻開最後一手。誠實就贏；說謊就收回整疊，換下家先出。') ] },
  { key: 'window', label: '質疑時間', help: '每次出牌後，留多久給大家決定要不要抓。', default: '8', options: [
    o('5', '5 秒', '節奏快。'), o('8', '8 秒', '一般速度。'), o('15', '15 秒', '新手慢慢想。') ] },
];
const defaults = Object.fromEntries(rules.map((r) => [r.key, r.default]));
const fixedRules = [
  '4 人以下用一副牌，5 人以上用兩副，全部發完。',
  '每次出 1 到 4 張。張數一定要說真的，點數可以說謊。',
  '出牌後有 8 秒可以質疑。除了出牌的人，誰都能喊「抓！」，先喊的算。',
  '說謊被抓，或是抓錯人，都要收走桌上全部的牌。',
  '最後一手也可以被質疑，沒被抓到說謊才算出完。',
  '湊齊四張要丟掉：發完牌和每次收牌後，手上有四張同點數的真牌，就自動翻開、丟出遊戲。鬼牌不能拿來湊；兩副牌時每滿四張丟四張。',
  '某個點數全部丟光後，就不能再喊那個點數。手牌全丟完也算出完。',
  '第一名下一局先出。',
  '投票選「第一名就結束」時，輸家剩幾張牌扣幾分，贏家拿走全部。',
  '投票選「打到剩一人」時，最後一手過關的人排入名次，不再出牌也不能抓人，其他人繼續。換他領出時，由他的下一位接手。每差一名差 2 分，例如四人局得 +3、+1、−1、−3 分。',
];
const mode = (id, label, help, extra) => ({ id, label, help, rules: { ...defaults, ...extra } });
const modes = [
  mode('classic', '經典吹牛', '第一個人喊點數，大家都跟著喊同一點'),
  mode('sequence', '依序喊牌', '從 A 開始，2、3……輪流往上喊', { sequence: 'up' }),
  mode('joker', '鬼牌吹牛', '跟經典一樣，多 2 張鬼牌當任何點數', { jokers: 'wild' }),
];
const jokerRules = ['整場共 2 張鬼牌，可以當任何點數，不算說謊。'];

const next = nextIn; // 跳過已經出完的人
const eligible = (s, p) => !!s.window && Number.isInteger(p) && p >= 0 && p < s.hands.length && p !== s.window.player && !isOut(s, p)
  && (s.rules.challenger === 'any' || p === next(s, s.window.player));
const mayPass = (s, p) => s.phase === 'playing' && !s.window && s.turn === p && s.leader !== p
  && (s.rules.sequence === 'same' || s.rules.pass === 'yes');
const maxPlay = (s) => (s.rules.maxCards === '4' ? 4 : 4 * s.decks);

// 湊齊丟光的點數不能再喊。全部丟光時大家手上只剩鬼牌，怎麼喊都是真的，就不限制，免得卡住
const alive = (s) => { const l = RANKS.filter((r) => !((s.gone?.[r] ?? 0) >= 4 * s.decks)); return l.length ? l : [...RANKS]; };
function claims(s) {
  const seq = s.rules.sequence, ok = alive(s);
  if (s.claim === null) return seq === 'up' ? [ok[0]] : ok;
  if (seq === 'same') return ok.includes(s.claim) ? [s.claim] : ok;
  const at = (d) => { let i = RANKS.indexOf(s.claim); do i = (i + d + 13) % 13; while (!ok.includes(RANKS[i])); return RANKS[i]; };
  if (seq === 'up') return [at(1)];
  return [...new Set(seq === 'adjacent' ? [at(-1), at(1)] : [at(-1), ...(ok.includes(s.claim) ? [s.claim] : []), at(1)])];
}

/** 手上每湊滿四張同點數的真牌，就公開丟出遊戲。 */
function dropQuads(s, p, events) {
  for (const r of RANKS) {
    const same = s.hands[p].filter((c) => rankOf(c) === r);
    for (let k = 0; k + 4 <= same.length; k += 4) {
      const cards = same.slice(k, k + 4);
      s.hands[p] = s.hands[p].filter((c) => !cards.includes(c));
      s.discard.push(...cards);
      s.gone = { ...s.gone, [r]: (s.gone?.[r] ?? 0) + 4 };
      events.push({ type: 'quad', player: p, rank: r, cards, text: `{p${p}} 湊齊四張 ${label(r)}，丟掉！` });
    }
  }
}

function finish(s, winner, events) {
  const ranked = s.rules.finish === 'last', delta = ranked ? rankDelta(s.order) : s.hands.map((h) => 0 - h.length);
  if (!ranked) delta[winner] = s.hands.reduce((n, h) => n + h.length, 0);
  s.phase = 'over';
  s.window = null;
  s.turn = winner;
  s.result = { winner, order: ranked ? [...s.order] : s.hands.map((_, i) => i).sort((a, b) => delta[b] - delta[a]), delta, scores: s.scores.map((x, i) => x + delta[i]), hands: s.hands.map((h) => [...h]) };
  if (!ranked) events.push({ type: 'win', player: winner, text: `{p${winner}} 出完手牌，獲勝！` });
}

// 出完並過關：結束，或排入名次讓其他人繼續
function goOut(s, p, events) {
  if (s.rules.finish !== 'last') finish(s, p, events);
  else if (rankOut(s, p, events)) finish(s, s.order[0], events);
}

function lead(s, p) {
  s.turn = s.leader = p;
  if (s.rules.sequence !== 'up') s.claim = null;
}

// 沒人質疑：出完的人過關，否則輪到下家（turn 出牌時已指向下家）
function closeWindow(s, events) {
  const p = s.window.player;
  s.window = null;
  if (!s.hands[p].length) goOut(s, p, events);
}

// challenger 為 null 代表最後一手自動翻牌
function resolve(s, challenger, events) {
  const { player, cards, claim } = s.lastPlay;
  const honest = cards.every((c) => fits(c, claim));
  const loser = honest ? challenger : player;
  s.window = null;
  s.reveal = { player, cards: [...cards], claim, honest, challenger, loser };
  events.push({ type: 'reveal', ...s.reveal, cards: [...cards],
    text: honest ? `翻牌：{p${player}} 說的是真的！` : `翻牌：{p${player}} 吹牛被抓到！` });
  if (loser !== null) {
    const light = honest && s.rules.penalty === 'light';
    const taken = light ? s.pile.splice(-cards.length) : s.pile.splice(0);
    s.hands[loser].push(...taken);
    events.push({ type: 'take', player: loser, count: taken.length, text: `{p${loser}} 收走 ${taken.length} 張牌` });
    dropQuads(s, loser, events);
  }
  s.lastPlay = null;
  // 出牌的人過關先算，收牌的人丟完四張一組後沒牌了也算出完
  for (const p of honest ? [player, loser] : [loser]) if (p !== null && s.phase === 'playing' && !isOut(s, p) && !s.hands[p].length) goOut(s, p, events);
  if (s.phase !== 'playing') return;
  const first = honest ? player : challenger ?? next(s, player);
  lead(s, isOut(s, first) ? next(s, first) : first);
}

const fail = (error) => ({ ok: false, error });

export default {
  id: 'bluff', name: '吹牛', about: '蓋牌喊點數，看誰敢說謊', minPlayers: 2, maxPlayers: 8, rules, fixedRules, jokerRules, modes,

  create({ playerCount: n, rules: given, rng, prev }) {
    if (!Number.isInteger(n) || n < 2 || n > 8) throw new Error('吹牛需要 2 到 8 人');
    const r = Object.fromEntries(rules.map(({ key, default: d, options }) =>
      [key, options.some((x) => x.value === given?.[key]) ? given[key] : d]));
    const decks = r.decks === 'auto' ? (n >= 5 ? 2 : 1) : Number(r.decks);
    let deck = makeDeck({ decks, jokers: 0 });
    if (r.jokers === 'wild') deck.push('X1', 'X2');
    deck = shuffle(deck, rng) ?? deck;
    const seats = [...Array(n).keys()];
    const start = seats.includes(prev?.winner) ? prev.winner : (shuffle(seats, rng) ?? seats)[0];
    const hands = Array.from({ length: n }, () => []);
    deck.forEach((c, i) => hands[(start + i) % n].push(c));
    const s = { game: 'bluff', phase: 'playing', rules: r, decks, hands, pile: [], discard: [], turn: start, leader: start,
      claim: null, lastPlay: null, window: null, reveal: null, result: null, order: [],
      gone: {}, notices: [], scores: prev?.scores?.length === n ? [...prev.scores] : Array(n).fill(0) };
    for (let k = 0; k < n && s.phase === 'playing'; k++) {
      const p = (start + k) % n;
      dropQuads(s, p, s.notices);
      if (!s.hands[p].length && !isOut(s, p)) goOut(s, p, s.notices);
    }
    if (s.phase === 'playing' && isOut(s, start)) lead(s, next(s, start));
    return s;
  },

  act(state, p, action, now) {
    if (state.phase !== 'playing') return fail('這局已經結束');
    if (!Number.isInteger(p) || p < 0 || p >= state.hands.length) return fail('找不到這位玩家');
    const s = structuredClone(state);
    const events = [];
    const type = action?.type;
    if (type === 'challenge' || type === 'trust') {
      if (!s.window) return fail('現在沒有可以質疑的牌');
      if (!eligible(s, p)) return fail(p === s.window.player ? '不能質疑自己' : '這局只有下家可以質疑');
      if (type === 'challenge') {
        if (s.window.trusted.includes(p)) return fail('你已經選擇相信');
        if (!(now < s.window.until)) return fail('質疑時間已過');
        events.push({ type: 'challenge', player: p, text: `{p${p}} 喊「抓！」` });
        resolve(s, p, events);
      } else if (!s.window.trusted.includes(p)) {
        s.window.trusted.push(p);
        events.push({ type: 'trust', player: p, text: `{p${p}} 選擇相信` });
        if (s.hands.every((_, i) => !eligible(s, i) || s.window.trusted.includes(i))) closeWindow(s, events);
      }
      return { ok: true, state: s, events };
    }
    if (type !== 'play' && type !== 'pass') return fail('不認得的動作');
    if (s.window) return fail('請等質疑時間結束');
    if (s.turn !== p) return fail('還沒輪到你');
    if (type === 'pass') {
      if (!mayPass(s, p)) return fail(s.leader === p ? '輪到你帶頭，一定要出牌' : '這局不能跳過');
      events.push({ type: 'pass', player: p, text: `{p${p}} 跳過` });
      s.turn = next(s, p);
      // 轉回最後出牌的人；他已經出完時，經過他的位子就算轉完一圈，由下一位領出
      const n = s.hands.length, gap = (i) => (i - p + n) % n || n;
      if (gap(s.leader) <= gap(s.turn)) {
        if (s.rules.sequence === 'same') {
          s.discard.push(...s.pile.splice(0));
          s.lastPlay = null;
          lead(s, s.turn);
          events.push({ type: 'clear', player: s.turn, text: `大家都跳過，桌上的牌移出遊戲，{p${s.turn}} 重新喊點數` });
        } else s.leader = s.turn;
      }
      return { ok: true, state: s, events };
    }
    const { cards, claim } = action;
    if (!Array.isArray(cards) || !cards.length) return fail('請先選牌');
    if (cards.length > maxPlay(s)) return fail(`一次最多出 ${maxPlay(s)} 張`);
    if (new Set(cards).size !== cards.length) return fail('同一張牌不能重複選');
    if (!cards.every((c) => s.hands[p].includes(c))) return fail('你沒有這些牌');
    if (!claims(s).includes(claim)) return fail(`這手只能喊 ${claims(s).map(label).join('、')}`);
    if (!Number.isFinite(now)) return fail('缺少目前時間');
    s.hands[p] = s.hands[p].filter((c) => !cards.includes(c));
    s.pile.push(...cards);
    s.lastPlay = { player: p, cards: [...cards], claim };
    s.claim = claim;
    s.leader = p;
    s.turn = next(s, p);
    s.reveal = null;
    s.notices = [];
    events.push({ type: 'play', player: p, count: cards.length, claim, combo: { type: 'claim', key: label(claim) }, text: `{p${p}} 出了 ${cards.length} 張，說是 ${label(claim)}` });
    if (!s.hands[p].length && s.rules.lastCard === 'flip') resolve(s, null, events);
    else s.window = { player: p, count: cards.length, claim, until: now + Number(s.rules.window) * 1000, trusted: [] };
    return { ok: true, state: s, events };
  },

  tick(state, now) {
    if (state.phase !== 'playing' || !state.window || !(now >= state.window.until)) return null;
    const s = structuredClone(state);
    const events = [];
    closeWindow(s, events);
    return { state: s, events };
  },

  view(s, me) {
    const mine = s.phase === 'playing' && !s.window && s.turn === me;
    const lp = s.lastPlay;
    const v = { game: 'bluff', phase: s.phase, turn: s.turn, me, hand: [...(s.hands[me] ?? [])], counts: s.hands.map((h) => h.length),
      rules: s.rules, decks: s.decks, pile: s.pile.length, discard: s.discard.length, maxPlay: maxPlay(s),
      lastPlay: lp && { player: lp.player, count: lp.cards.length, claim: lp.claim },
      window: s.window, canChallenge: eligible(s, me) && !s.window.trusted.includes(me),
      canPass: mayPass(s, me), order: s.order ?? [], gone: s.gone ?? {}, notices: s.notices ?? [], allowedClaims: mine ? claims(s) : [], reveal: s.reveal };
    if (s.result) v.result = s.result;
    return structuredClone(v);
  },

  // 沒有事情可做時回 null
  autoAct(s, p) {
    if (s.phase !== 'playing') return null;
    if (s.window) return eligible(s, p) ? { type: 'trust' } : null;
    if (s.turn !== p) return null;
    // 「牌堆不清＋最後一手自動翻牌」時若大家一直跳過，會反覆收回同一疊牌，所以改為出牌
    if (mayPass(s, p) && (s.rules.sequence === 'same' || s.rules.lastCard !== 'flip')) return { type: 'pass' };
    const hand = s.hands[p];
    const allowed = claims(s);
    const card = hand.find((c) => !isJoker(c) && allowed.includes(rankOf(c))) ?? hand.find(isJoker) ?? hand[0];
    const claim = allowed.find((r) => rankOf(card) === r) ?? allowed[0];
    return { type: 'play', cards: [card], claim };
  },
};
