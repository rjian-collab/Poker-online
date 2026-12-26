import test from 'node:test';
import assert from 'node:assert/strict';
import { Room } from '../src/room.js';
import { cleanTaunt, TAUNTS } from '../src/taunt.js';

// 出 play 換下一位；出完牌的人（done）會被跳過
const engine = {
  id: 'g', name: 'g', minPlayers: 2, maxPlayers: 4, modes: [{ id: 'a', label: 'a', help: 'a', rules: {} }],
  create: ({ playerCount }) => ({ turn: 0, n: playerCount, done: [], over: false }),
  act(s, i) { if (i !== s.turn) return { ok: false, error: '還沒輪到你' }; let t = (i + 1) % s.n; while (s.done.includes(t)) t = (t + 1) % s.n; return { ok: true, state: { ...s, turn: t }, events: [] }; },
  tick: () => null, autoAct: () => ({ type: 'pass' }),
  view: (s, i) => ({ me: i, turn: s.turn, phase: s.over ? 'over' : 'playing', window: null, order: s.done }),
};
function setup(n = 3) {
  const r = new Room({ engines: [engine], code: 'ABCDEF', now: 0 });
  for (let i = 1; i <= n; i++) r.join(`token-0123456789-${i}`, 'P' + i, 0);
  r.deal('g', 'a', r.d.members.map(m => m.pid), 0); return r;
}
const pass = (r, pid) => assert.ok(r.act(pid, { type: 'pass' }, 0).ok);
const say = (r, pid, m = { code: 'lol' }) => r.taunt(pid, m);

test('嗆聲清洗：只收預設代碼或 20 字內純文字', () => {
  assert.equal(Object.keys(TAUNTS).length, 8);
  for (const code of Object.keys(TAUNTS)) assert.deepEqual(cleanTaunt({ code }), { code });
  for (const bad of [null, 'lol', {}, { code: 'nope' }, { code: '__proto__' }, { code: 'toString' }, { code: ['lol'] }, { code: 5, text: 'x' }, { text: 5 }, { text: '' }, { text: '  \n ' }, { text: '\u200d\ufe0f' }, { text: '\u202e\u200b\u0007' }, { text: '字'.repeat(21) }, { text: 'a'.repeat(201) }]) assert.equal(cleanTaunt(bad), null, JSON.stringify(bad));
  assert.deepEqual(cleanTaunt({ text: '  哈\n哈\u0000\u202e\u200b\r\n哈  ' }), { text: '哈 哈 哈' });
  assert.deepEqual(cleanTaunt({ text: '字'.repeat(20) }), { text: '字'.repeat(20) });
  assert.deepEqual(cleanTaunt({ text: '🤡'.repeat(20) }), { text: '🤡'.repeat(20) });
  assert.deepEqual(cleanTaunt({ text: '<img src=x>' }), { text: '<img src=x>' }); // 原樣當文字，畫面只用 textContent
  assert.deepEqual(cleanTaunt({ code: 'down', text: '夾帶', pid: 9 }), { code: 'down' });
});

test('嗆聲限次：到下次輪到自己之前只能傳一則，身分以房主認的為準', () => {
  const r = setup(3); // 輪到 1
  assert.deepEqual(say(r, 2, { code: 'thanks', pid: 3 }).taunt, { t: 'taunt', pid: 2, code: 'thanks' });
  assert.equal(say(r, 2).error, '下回合再嗆'); assert.equal(r.lobbyFor(2, 0).tauntUsed, true); assert.equal(r.lobbyFor(3, 0).tauntUsed, false);
  assert.ok(say(r, 1).ok); assert.ok(say(r, 3).ok);
  pass(r, 1); // 輪到 2：只有 2 恢復
  assert.deepEqual([1, 2, 3].map(p => r.lobbyFor(p, 0).tauntUsed), [true, false, true]);
  assert.ok(say(r, 2).ok); assert.equal(say(r, 2).ok, false); // 自己的回合裡也只有一則
  pass(r, 2); pass(r, 3); assert.equal(say(r, 1).ok, true); assert.equal(say(r, 2).ok, false);
});

test('嗆聲限次：清洗不過不算用掉；出完牌的人在牌權繞過座位時恢復', () => {
  const r = setup(3);
  assert.equal(say(r, 2, { text: '字'.repeat(21) }).ok, false); assert.ok(say(r, 2, { text: '好' }).ok);
  r.d.state.done = [1]; // 2 號玩家（座位 1）出完了
  pass(r, 1); assert.equal(r.d.state.turn, 2); assert.equal(r.lobbyFor(2, 0).tauntUsed, false);
});

test('嗆聲：只有牌局中入座的真人能傳；新的一局歸零', () => {
  const r = setup(2);
  assert.equal(say(r, 99).ok, false);
  r.join('token-0123456789-9', '晚到', 0); assert.equal(say(r, 3).ok, false);
  assert.ok(say(r, 2).ok); r.deal('g', 'a', [1, 2], 0); assert.ok(say(r, 2).ok);
  r.d.phase = 'over'; assert.equal(say(r, 1).ok, false);
  r.addBot(1, 'easy'); r.deal('g', 'a', r.d.members.map(m => m.pid), 0);
  assert.equal(say(r, r.d.members.find(m => m.bot).pid).ok, false);
});
