// 讀人強度量測：固定習慣的模擬真人對電腦（吹牛）。
// node test/habits.mjs [局數] [舊版 bluff.js 路徑（比較用，可省略）]
import bluff from '../src/engine/bluff.js';
import { decide } from '../src/ai/index.js';
import { freshMemory, recall, remember } from '../src/ai/memory.js';
import { briefing, freshReads, STYLES, watch } from '../src/ai/reads.js';
import { seeded } from './arena.mjs';

const rank = (c) => c[0], joker = (c) => c[0] === 'X';
const gauss = (r) => Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(2 * Math.PI * r());
const certainLie = (v) => v.lastPlay.count > 4 * v.decks - (v.gone[v.lastPlay.claim] ?? 0) - v.hand.filter((c) => rank(c) === v.lastPlay.claim).length;
/** catch：抓的機率；bluffy：有真牌仍要吹的機率；size：吹的張數上限；think：[真話, 吹牛] 想幾秒 */
export const HUMANS = {
  愛抓型: { catch: 0.55, bluffy: 0.05, size: 1 },
  不抓型: { catch: 0, bluffy: 0.25, size: 2 },
  愛吹型: { catch: 0.15, bluffy: 0.7, size: 3 },
  猶豫型: { catch: 0.2, bluffy: 0.35, size: 2, think: [2.5, 7] },
  一律抓: { catch: 1, bluffy: 0, size: 1 },
  一律不抓: { catch: 0, bluffy: 0, size: 1, blind: true },
};
export function human(t, v, r) {
  if (v.window) return { action: { type: !t.blind && (certainLie(v) || r() < t.catch) ? 'challenge' : 'trust' }, ms: null };
  const by = {}; for (const c of v.hand) if (!joker(c)) (by[rank(c)] ??= []).push(c);
  const ok = v.allowedClaims, have = ok.filter((x) => by[x]).sort((a, b) => by[b].length - by[a].length), lie = !have.length || r() < t.bluffy;
  let cards, claim;
  if (!lie) { claim = have[0]; cards = by[claim].slice(0, v.maxPlay); }
  else {
    claim = ok[Math.floor(r() * ok.length)];
    const junk = v.hand.filter((c) => rank(c) !== claim && !joker(c)).sort((a, b) => (by[rank(a)].length - by[rank(b)].length) || r() - 0.5);
    cards = junk.slice(0, 1 + Math.floor(r() * t.size)); if (!cards.length) cards = v.hand.slice(0, 1);
  }
  const truth = cards.every((c) => joker(c) || rank(c) === claim), base = t.think?.[truth ? 0 : 1] ?? 3;
  return { action: { type: 'play', cards, claim }, ms: 1000 * base * Math.exp(0.3 * gauss(r)) };
}

/** seats：每個座位是 {type}（模擬真人）或 {bot(view)} */
export function game(seats, rng, rules, book, ids, tally) {
  const n = seats.length, m = freshMemory('bluff', n); let s = bluff.create({ playerCount: n, rules, rng }), steps = 0, lie = false;
  book.cur = null; watch(book, bluff, ids, null, s, s.notices); remember(m, s.notices);
  while (s.phase === 'playing') {
    if (++steps > 3000) return null;
    const order = s.window ? [...seats.keys()].sort(() => rng() - 0.5) : [s.turn]; let i, a, r, ms = null;
    for (i of order) {
      const v = bluff.view(s, i); if (s.window && !v.canChallenge) continue;
      if (seats[i].type) ({ action: a, ms } = human(seats[i].type, v, rng));
      else { v.memory = Object.assign(recall(m, i), briefing(book, ids), { style: seats[i].style }); a = seats[i].bot(v, rng); }
      r = bluff.act(s, i, a, 0); if (!r.ok) throw new Error(r.error + JSON.stringify(a)); break;
    }
    if (a.type === 'play') { lie = !a.cards.every((c) => joker(c) || rank(c) === a.claim); if (!seats[i].type) { tally.plays++; tally.lies += lie; } }
    for (const e of r.events) if (e.type === 'reveal' && !e.honest && !seats[e.player].type) tally.caught++;
    remember(m, r.events, i, a); watch(book, bluff, ids, s, r.state, r.events, ms); s = r.state;
  }
  return s.result;
}

/** 一個模擬真人對 k 個電腦，每 12 局換一組人（筆記歸零）。回傳真人勝率與電腦被抓率 */
export function series(name, bot, k, games, rules, seed = 5) {
  const tally = { plays: 0, lies: 0, caught: 0 }; let book, win = 0, done = 0;
  for (let g = 0; g < games; g++) {
    if (g % 12 === 0) book = freshReads();
    const rng = seeded(seed * 1000 + g), at = g % (k + 1), ids = [...Array(k + 1).keys()].map((i) => (i === at ? 100 : i < at ? i : i - 1));
    const seats = ids.map((id) => (id === 100 ? { type: HUMANS[name] } : { bot, style: STYLES[(id + Math.floor(g / 12)) % 4] }));
    const res = game(seats, rng, rules, book, ids, tally); if (!res) continue; done++; if (res.winner === at) win++;
  }
  return { human: +(100 * win / done).toFixed(1), caught: +(100 * tally.caught / tally.plays).toFixed(1), lies: +(100 * tally.lies / tally.plays).toFixed(1), stuck: games - done };
}

if (process.argv[1]?.endsWith('habits.mjs')) {
  const [, , games = 240, oldPath, only] = process.argv, old = oldPath && await import(oldPath);
  const wrap = (mod, level) => (v, rng) => { const g = mod.think(v, level, rng, 24); let r; do r = g.next(); while (!r.done); return r.value; };
  const bots = { ...(old && { 改前困難: wrap(old, 'hard') }), 改後困難: (v, r) => decide(v, 'hard', r), ...(old && { 改前普通: wrap(old, 'normal') }), 改後普通: (v, r) => decide(v, 'normal', r) };
  for (const [label, rules] of [['同點', bluff.modes[0].rules], ['依序', bluff.modes[1].rules]]) for (const k of [1, 3]) for (const name of Object.keys(HUMANS)) for (const [b, fn] of Object.entries(bots)) {
    if (only && !b.includes(only)) continue;
    console.log(label, `${k + 1}人`, name, b, JSON.stringify(series(name, fn, k, +games, rules)));
  }
}
