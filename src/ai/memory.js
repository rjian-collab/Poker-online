// 電腦看得到、也記得住的事：由房主端把公開事件累積起來。私下的只有「自己打出去的是哪幾張」，recall() 只給本人。
// 大老二的 by 是各家出過的牌；shy 是各家在多小的單張、對子前喊過不出（點數 0–12，13 是沒有），給自學 AI 用。
// 可 JSON 序列化，跟著房間存檔；絕不廣播。
export const freshMemory = (game, n) => (game === 'bigtwo' ? { game, played: [], passes: [], table: null, by: Array.from({ length: n }, () => []), shy: Array.from({ length: n }, () => [13, 13]) }
  : { game, turns: 0, claim: null, claims: [], log: [], held: Array.from({ length: n }, () => []), stats: Array.from({ length: n }, () => [0, 0]), priv: Array.from({ length: n }, () => ({ mine: [], out: [], held: {}, laid: [] })) });

/** 自學 AI（bluff-net.js）用的流水帳：只記全桌都看得到的事，牌只留點數 */
const NOTE = { play: (e) => ['p', e.player, e.claim, e.count], trust: (e) => ['t', e.player], challenge: (e) => ['c', e.player], reveal: (e) => ['r', e.cards.map((c) => c[0]).join(''), e.honest], take: (e) => ['k', e.player], quad: (e) => ['q', e.player, e.rank] };
/** 直接改 m。events：引擎事件；player、action：剛才的動作（時限到時省略） */
export function remember(m, events, player, action) {
  if (!m) return;
  for (const e of events ?? []) if (m.game === 'bigtwo') {
    if (e.type === 'play') { m.played.push(...e.cards); m.by?.[e.player].push(...e.cards); m.table = { t: e.combo.type, k: topOf(e) }; }
    else if (e.type === 'pass' && m.table && ['single', 'pair'].includes(m.table.t)) { const s = m.shy?.[e.player], i = m.table.t === 'pair' ? 1 : 0; if (s) s[i] = Math.min(s[i], m.table.k >> 2); m.passes.push({ p: e.player, ...m.table }); if (m.passes.length > 60) m.passes.shift(); }
    else if (e.type === 'round') m.table = null;
  } else {
    if (NOTE[e.type]) m.log?.push(NOTE[e.type](e));
    if (e.type === 'play') {
      m.turns++; m.claims.push({ p: e.player, r: e.claim, n: e.count }); m.claim = e.claim;
      if (e.player === player) { m.priv[player].mine.push(...action.cards); m.priv[player].laid?.push(action.cards.map((c) => c[0]).join('')); }
      // 已知在他手上的牌，喊同一點時多半就是打出那幾張
      for (const held of [m.held, ...m.priv.map((x, i) => (i === e.player ? null : x.held))]) { if (!held?.[e.player]) continue; let k = e.count; held[e.player] = held[e.player].filter((c) => !(c[0] === e.claim && k-- > 0)); }
    } else if (e.type === 'reveal') { m.stats[e.player][e.honest ? 1 : 0]++; m.shown = { p: e.player, cards: e.cards }; }
    else if (e.type === 'take') {
      const all = e.count > (m.shown?.cards.length ?? 0) || m.claims.length < 2; // 只收翻開那幾張時，其他留在桌上
      if (m.shown) { m.held[e.player].push(...m.shown.cards); if (!all) m.priv[m.shown.p].mine = m.priv[m.shown.p].mine.filter((c) => !m.shown.cards.includes(c)); }
      if (all) { m.priv.forEach((x, i) => { if (i !== e.player && x.mine.length) (x.held[e.player] ??= []).push(...x.mine.filter((c) => !m.shown?.cards.includes(c))); x.mine = []; }); m.claims = []; } else m.claims.pop();
      m.shown = null;
    } else if (e.type === 'quad') { const drop = (l) => l?.filter((c) => !e.cards.includes(c)); m.held = m.held.map(drop); for (const x of m.priv) for (const k of Object.keys(x.held)) x.held[k] = drop(x.held[k]); }
    else if (e.type === 'clear') { for (const x of m.priv) { x.out.push(...x.mine); x.mine = []; } m.claims = []; m.claim = null; }
  }
}
const topOf = (e) => { const c = e.cards.at(-1), x = e.as?.[c] ?? c; return '3456789TJQKA2'.indexOf(x[0]) * 4 + 'CDHS'.indexOf(x[1]); };
/** 第 i 位的記憶：公開的部分加上他自己的。放進 view.memory */
export function recall(m, i) {
  if (!m) return undefined; if (m.game === 'bigtwo') return structuredClone({ played: m.played, passes: m.passes, ...(m.by && { by: m.by, shy: m.shy }) });
  const mine = m.priv[i], held = Object.fromEntries(m.held.map((l, p) => [p, [...l, ...(mine.held[p] ?? []).filter((c) => !l.includes(c))]]).filter(([p, l]) => Number(p) !== i && l.length));
  return structuredClone({ turns: m.turns, claim: m.claim, claims: m.claims, stats: m.stats, mine: mine.mine, out: mine.out, held, ...(m.log && mine.laid && { log: m.log, laid: mine.laid }) });
}
