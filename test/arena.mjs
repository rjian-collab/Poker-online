// 電腦對打的共用工具：ai.test.js 與強度量測（node test/arena.mjs 局數）都用它。
import bigtwo from '../src/engine/bigtwo.js';
import bluff from '../src/engine/bluff.js';
import { decide } from '../src/ai/index.js';
import { freshMemory, recall, remember } from '../src/ai/memory.js';
import { briefing, freshReads, STYLES, watch } from '../src/ai/reads.js';
export const ENGINES = { bigtwo, bluff };
export const seeded = (a) => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
export const freeze = (x) => { if (x && typeof x === 'object' && !Object.isFrozen(x)) { Object.freeze(x); Object.values(x).forEach(freeze); } return x; };
/** 打完一局。levels：每個座位的難度。回傳 { result, steps, slow:最久一次決定的毫秒 } */
export function match(game, levels, rng, { rules, effort, max = 4000, see, book = freshReads(), ids = [...levels.keys()], styles = ids.map((i) => STYLES[i % STYLES.length]) } = {}) {
  const e = ENGINES[game], n = levels.length; let s = e.create({ playerCount: n, rules, rng }), now = 0, slow = 0, steps = 0; const m = freshMemory(game, n); remember(m, s.notices); if (game === 'bluff') { book.cur = null; watch(book, e, ids, null, s, s.notices); }
  while (s.phase === 'playing') {
    if (++steps > max) return { stuck: true, steps, state: s };
    let r = null, order = s.window ? [...levels.keys()].sort(() => rng() - 0.5) : [s.turn], i, a, ms = null; now += 10;
    for (i of order) {
      const v = e.view(s, i); if (s.window && !v.canChallenge) continue;
      v.memory = recall(m, i); if (game === 'bluff') Object.assign(v.memory, briefing(book, ids), { style: styles[i] }); freeze(v); const t = performance.now(); a = decide(v, levels[i], rng, effort); slow = Math.max(slow, performance.now() - t); see?.(v, a, levels[i], s);
      r = e.act(s, i, a, now); if (!r.ok) throw new Error(`${game} ${levels[i]} 非法：${JSON.stringify(a)} ${r.error} ${JSON.stringify(v)}`); break;
    }
    remember(m, r.events, i, a); if (game === 'bluff') watch(book, e, ids, s, r.state, r.events, ms); s = r.state;
  }
  return { result: s.result, steps, slow };
}
/** 兩種難度交錯入座，回傳 a 隊的勝率與 95% 信賴區間；4 人是 2 對 2，兩隊機會相等時都是 50% */
export function duel(game, a, b, n, games, seed = 1, opt = {}) {
  let win = 0, steps = 0, slow = 0, pts = 0;
  for (let g = 0; g < games; g++) {
    const flip = g % 2, lv = Array.from({ length: n }, (_, i) => ((i + flip) % 2 ? b : a)), r = match(game, lv, seeded(seed * 7919 + (g >> 1) * 2 + (n === 2 ? 0 : flip)), opt); if (r.stuck) throw new Error(`${game} 打不完`);
    if (lv[r.result.winner] === a) win++; lv.forEach((x, i) => { if (x === a) pts += r.result.delta[i]; }); steps += r.steps; slow = Math.max(slow, r.slow);
  }
  const p = win / games, z = 1.96, d = 1 + z * z / games, c = (p + z * z / (2 * games)) / d, w = z * Math.sqrt(p * (1 - p) / games + z * z / (4 * games * games)) / d;
  return { game, a, b, n, games, rate: +(p * 100).toFixed(1), ci: [+((c - w) * 100).toFixed(1), +((c + w) * 100).toFixed(1)], pts: +(pts / games).toFixed(2), steps: Math.round(steps / games), slow: +slow.toFixed(1) };
}
if (process.argv[1]?.endsWith('arena.mjs')) {
  const [, , games = 400, only = '', pair = '', nn = '', effort] = process.argv;
  for (const game of ['bigtwo', 'bluff']) for (const [a, b] of [['normal', 'easy'], ['hard', 'normal']]) for (const n of [2, 4]) {
    if (only && only !== game || pair && pair !== a || nn && +nn !== n) continue;
    const t = Date.now(); console.log(JSON.stringify(duel(game, a, b, n, +games, 3, { effort: effort && +effort })), `${Date.now() - t}ms`);
  }
}
