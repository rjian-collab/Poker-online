// 房主端邊打邊記的事實（誰出過鐵支、誰說謊沒被抓……），局終做成報告給 achievements.js 用。純函式，不碰 DOM 與網路。
// 內容含有蓋牌的真假，只留在房主的 Room 裡；送給別人的報告要先用 reportFor() 拿掉其他人的部分。
import { rankOf } from './engine/cards.js';
import { FACTS } from './achievements.js';

const hex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
export const newTally = n => ({ gameId: hex(12), f: Array.from({ length: n }, () => ({})), run: Array(n).fill(0), cur: null, first: false });
const add = (o, k, n = 1) => { o[k] = Math.min(FACTS[k], (o[k] ?? 0) + n); }, most = (o, k, n) => { if (n > 0) o[k] = Math.min(FACTS[k], Math.max(o[k] ?? 0, n)); };

/** 每次引擎有變化就呼叫。before 是動作前的 state（剛發牌時給 null）。直接改 t。 */
export function feed(t, before, after, events) {
  const big = after.game === 'bigtwo', left = after.hands.map(h => h.length);
  for (const e of events ?? []) {
    const me = t.f[e.player]; if (!me) continue;
    if (e.type === 'pass' && big) add(me, 'passes');
    if (e.type === 'quad') add(me, 'quadSets');
    if (e.type === 'take') most(me, 'maxTake', e.count);
    if (e.type === 'play' && big) {
      const type = e.combo.type, on = before?.table;
      if (type in FACTS) add(me, type);
      if (type === 'quads' && on?.cards.length === 1) add(me, 'quadsOnSingle');
      if (type === 'straightflush' && on?.combo.type === 'quads') add(me, 'sfOnQuads');
      if (!left[e.player]) me.lastFull = type === 'fullhouse' ? 1 : 0;
    }
    if (e.type === 'play' && !big) {
      const gone = before.hands[e.player].filter(c => !after.hands[e.player].includes(c)), cards = after.lastPlay?.cards ?? gone, lie = cards.some(c => c[0] !== 'X' && rankOf(c) !== e.claim);
      if (lie) add(me, 'lies');
      t.cur = { player: e.player, lie, last: before.hands[e.player].length === e.count };
    }
    if (e.type === 'reveal') {
      const by = t.f[e.challenger];
      if (e.honest) { if (by) { add(by, 'wrong'); add(me, 'baited'); } }
      else { add(me, 'busted'); t.run[e.player] = 0; if (by) add(by, 'caught'); }
      t.cur = null;
    }
  }
  if (t.cur && !after.window) { // 沒人抓，這手過關
    const { player: p, lie, last } = t.cur, me = t.f[p]; t.cur = null;
    if (lie) { add(me, 'fooled'); most(me, 'fooledRun', ++t.run[p]); if (last) me.lastLie = 1; }
  }
  if (big && left.every(n => n)) left.forEach((n, p) => { if (n) most(t.f[p], 'behind', n - Math.min(...left.filter((_, i) => i !== p))); });
  const win = after.order?.[0] ?? after.result?.winner;
  if (!t.first && win !== undefined) {
    t.first = true; const rest = left.filter((_, i) => i !== win);
    most(t.f[win], 'rivalLeft', Math.min(...rest)); left.forEach((n, i) => { if (i !== win && n === 1) t.f[i].atOne = 1; });
  }
}

/** members 要能用 pid 查到 { name, bot, quit, gone }。 */
export function makeReport(t, { game, mode, finish, seats, result, member, at }) {
  const players = seats.map((pid, i) => {
    const m = member(pid) ?? {};
    return { pid, name: m.name ?? '', bot: m.bot ?? null, quit: !!(m.quit || m.gone), win: result.winner === i, delta: result.delta[i], left: result.hands[i].length, f: t.f[i] };
  });
  return { v: 1, gameId: t.gameId, game, mode, finish, at, ranked: players.filter(p => !p.bot).length > 1, weight: 1, players };
}
/** 給某位玩家的版本：別人的事實（說了幾次謊）拿掉。 */
export const reportFor = (r, pid) => ({ ...r, players: r.players.map(p => (p.pid === pid ? p : { ...p, f: {} })) });
