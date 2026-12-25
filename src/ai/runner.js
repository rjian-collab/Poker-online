// 在主執行緒分段執行電腦的思考：每段約 4 毫秒，就把畫面還給瀏覽器。
// 用 health.js 的計時器，房主切到別的分頁時也不會變慢。
import { after, fault } from '../health.js';
import { think } from './index.js';
const SLICE_MS = 4, LIMIT_MS = 1100;
/** brain({ view, level, alive }, done)：alive() 回 false 表示局面已經變了，直接放棄、不回覆；算不出來回 null，由房間改用保守的走法 */
export function brain({ view, level, alive }, done) {
  const end = performance.now() + LIMIT_MS; let g;
  const step = () => {
    if (!alive()) return; let r;
    try { g ??= think(view, level, Math.random, undefined, () => performance.now() > end); const t = performance.now(); do r = g.next(); while (!r.done && performance.now() - t < SLICE_MS); } catch (e) { fault('電腦思考', e); return done(null); }
    r.done ? done(r.value) : after(step, 0);
  };
  after(step, 0);
}
