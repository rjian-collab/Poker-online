// 客戶端的徽章選擇：直接跑 src/profile.js，雲端用真的 API 邏輯（記憶體儲存）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApi, memoryStore } from '../api/_profile.js';

const box = new Map();
globalThis.localStorage = { getItem: k => box.get(k) ?? null, setItem: (k, v) => box.set(k, String(v)), removeItem: k => box.delete(k) };
const api = createApi({ store: memoryStore() });
globalThis.fetch = async (url, { body }) => api(new Request('http://x.test/api/profile', { method: 'POST', headers: { 'content-type': 'application/json' }, body }));
const P = await import('../src/profile.js');

const game = f => ({ v: 1, gameId: crypto.randomUUID(), game: 'bigtwo', mode: 'classic', finish: 'first', at: Date.now(), ranked: false, practice: true, players: [{ pid: 1, bot: null, win: true, delta: 1, left: 0, f }, { pid: 2, bot: 'hard', win: false, delta: -1, left: 5, f: {} }] });
const play = async f => { const r = game(f); P.record(r, 1); await P.submit(r, 1); await P.flush(); };
const card = () => JSON.parse(box.get('rj-player')).card;
const pick = badges => P.updateCard({ badges }).shown;

test('徽章：還沒上傳的局拿到的也能選，雲端回寫後不被預設蓋回', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  P.setName('小選'); await P.getTicket();
  await play({ straightflush: 1 }); // 第一局馬上上雲端
  await play({ fullhouse: 1, quads: 1 }); // 10 分鐘內的第二局先留在本機
  assert.equal(P.syncState().pending, 1);
  assert.deepEqual(P.getProfile().shown, ['sflush1', 'quads1', 'hard_win']);
  assert.deepEqual(pick(['quads1', 'hard_win', 'first_game']), ['quads1', 'hard_win', 'first_game']);
  assert.deepEqual(pick(['quads1', 'first_game']), ['quads1', 'first_game'], '取消一枚');
  assert.deepEqual(pick([]), [], '全部清掉');
  assert.deepEqual(pick(['quads1']), ['quads1'], '清掉後選一枚就只有那一枚');

  t.mock.timers.tick(9000); await new Promise(setImmediate); await new Promise(setImmediate); // 8 秒後的雲端存檔
  assert.deepEqual(P.getProfile().shown, ['quads1']);
  assert.deepEqual(card().badges, ['quads1'], '雲端還不認得這枚，選擇要留著');

  await P.flush(true); // 戰績補送完，選擇跟著存上去
  assert.deepEqual(P.getProfile().shown, ['quads1']);
  assert.deepEqual(card(), {});
  assert.deepEqual(JSON.parse(box.get('rj-player')).base.badges, ['quads1']);
  assert.deepEqual(pick([]), []);
});
