// 電腦玩家的入口。只吃自己座位的 view（引擎 view() 的輸出），不碰引擎 state，也不連任何外部服務。
import * as bigtwo from './bigtwo.js';
import * as bluff from './bluff.js';
import { isReady, knows, prepare } from './bigtwo-net.js';
export const LEVELS = [{ id: 'easy', label: '簡單' }, { id: 'normal', label: '普通' }, { id: 'hard', label: '困難' }];
const BRAIN = { bigtwo, bluff };
/** 產生器版本：每次 yield 都是可以中斷的地方，給主執行緒分段用。effort：困難級最多模擬幾份牌；late()：回 true 就用目前最好的結果 */
export const think = (view, level, rng = Math.random, effort, late) => BRAIN[view.game].think(view, level, rng, effort, late);
/** 這一手要先下載東西才能發揮時，回一個 Promise；不用等就回 null */
export const warmup = (view, level) => (level === 'hard' && knows(view) && !isReady(view.rules.finish) ? prepare(view.rules.finish) : null);
/** decide(view, level, rng) → action；沒有事情可做時回 null。view.memory（可省略）是 memory.js 累積的公開紀錄 */
export function decide(view, level, rng = Math.random, effort) {
  const g = think(view, level, rng, effort); let r; do r = g.next(); while (!r.done); return r.value;
}
