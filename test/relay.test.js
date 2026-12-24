import test from 'node:test';
import assert from 'node:assert/strict';
import { Channel, newPair, relayClient, relayHost, roomKeys, sessionKeys } from '../src/relay.js';
const sleep = ms => new Promise(r => setTimeout(r, ms)), IT = 1000, RTO = 60;
async function until(fn, ms = 6000) { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return; await sleep(5); } assert.fail('逾時：' + fn); }
// 記憶體 broker：lose(topic, data) 回 true 就掉包
function memory(lose = () => false) {
  const all = new Set(), sent = [];
  const deliver = (t, d) => { for (const b of all) if (b.subs.has(t)) setTimeout(() => b.onPacket(new Uint8Array(d), b.link), 1); };
  const makeBus = ({ onPacket, onUp, onState }) => {
    const b = { subs: new Set(), onPacket, link: { up: true } }; all.add(b); setTimeout(() => { onState('ok'); onUp?.(b.link); });
    return { subscribe: t => b.subs.add(t), unsubscribe: t => b.subs.delete(t), close: () => all.delete(b), publish(t, d) { sent.push([t, d]); if (!lose(t, d)) deliver(t, d); } };
  };
  return { makeBus, sent, deliver };
}
async function link(net, code = 'ABC234', other = code) {
  const got = { host: [], client: [], conns: [], closed: 0, open: null };
  const opt = { makeBus: net.makeBus, iterations: IT, rto: RTO };
  const host = relayHost({ ...opt, code, onState() {}, onConn(c) { got.conns.push(c); c.ondata = s => got.host.push(s); c.onclose = () => got.closed++; return true; } });
  await sleep(30);
  const client = relayClient({ ...opt, code: other });
  client.dial({ onOpen: c => { got.open = c; }, onData: s => got.client.push(s), onClose() { got.lost = true; } });
  return { host, client, got, end() { client.close(); host.close(); } };
}
const pairKeys = async (roomA, roomB) => {
  const c = await newPair(), h = await newPair(), cid = new Uint8Array(16).fill(7);
  return { cid, a: await sessionKeys(roomA, c.priv, h.pub, cid, c.pub, h.pub), b: await sessionKeys(roomB, h.priv, c.pub, cid, c.pub, h.pub) };
};
const chan = (cid, sendKey, recvKey, out, got) => new Channel({ cid, sendKey, recvKey, max: 1e5, rto: 5000, transmit: p => out.push(p), onData: s => got.push(s), onClose() {} });

test('加解密往返；密文與主題都看不到內容和房號', async () => {
  const net = memory(), x = await link(net);
  await until(() => x.got.open); x.got.open.send('{"t":"join","name":"小美"}');
  await until(() => x.got.host.length === 1); x.got.conns[0].send('{"t":"view"}'); await until(() => x.got.client.length === 1);
  assert.equal(x.got.host[0], '{"t":"join","name":"小美"}');
  for (const [t, d] of net.sent) { assert.ok(!t.includes('ABC234')); const s = Buffer.from(d).toString(); assert.ok(!s.includes('小美') && !s.includes('ABC234') && !s.includes('view')); }
  x.end();
});
test('重放、竄改與亂碼都被安靜丟棄', async () => {
  const room = await roomKeys('ABC234', IT), k = await pairKeys(room, room), out = [], got = [];
  const c = chan(k.cid, k.a.c2h, k.a.h2c, out, []), h = chan(k.cid, k.b.h2c, k.b.c2h, [], got);
  c.send('甲'); await c.tx; await h.receive(out[0]); await h.receive(out[0]);
  const hi = h.hi; assert.deepEqual(got, ['甲']); assert.equal(h.seen.size, 1);
  c.send('乙'); await c.tx;
  for (const i of [3, 24, 30, out[1].length - 1]) { const bad = out[1].slice(); bad[i] ^= 1; await h.receive(bad); }
  await h.receive(crypto.getRandomValues(new Uint8Array(80))); await h.receive(new Uint8Array(3)); await h.receive(new Uint8Array(2e5));
  assert.deepEqual(got, ['甲']); assert.equal(h.hi, hi);
  await h.receive(out[1]); assert.deepEqual(got, ['甲', '乙']); c.stop(); h.stop();
});
test('房號錯誤：主題不同，就算換到同一把 ECDH 也解不開', async () => {
  const good = await roomKeys('ABC234', IT), bad = await roomKeys('ABC235', IT); assert.notEqual(good.root, bad.root);
  const k = await pairKeys(bad, good), out = [], got = [], c = chan(k.cid, k.a.c2h, k.a.h2c, out, []), h = chan(k.cid, k.b.h2c, k.b.c2h, [], got);
  c.send('秘密'); await c.tx; await h.receive(out[0]); assert.deepEqual(got, []); c.stop(); h.stop();
  const x = await link(memory(), 'ABC234', 'ABC235'); await sleep(200); assert.equal(x.got.open, null); assert.equal(x.got.conns.length, 0); x.end();
});
test('大量掉包、重複、亂序仍依序且只處理一次', async () => {
  let n = 0; const net = memory((t, d) => { n++; if (n % 5 === 0) setTimeout(() => net.deliver(t, d), 25); return n % 3 === 0; }), x = await link(net);
  await until(() => x.got.open);
  const want = Array.from({ length: 40 }, (_, i) => `m${i}`);
  for (const m of want) { x.got.open.send(m); await sleep(3); }
  await until(() => x.got.conns.length); for (const m of want) x.got.conns[0].send(m);
  await until(() => x.got.host.length >= 40 && x.got.client.length >= 40); await sleep(150);
  assert.deepEqual(x.got.host, want); assert.deepEqual(x.got.client, want); assert.equal(x.got.conns.length, 1); x.end();
});
test('整段錄下重播，不會多出連線或動作', async () => {
  const net = memory(), x = await link(net); await until(() => x.got.open);
  x.got.open.send('出牌'); await until(() => x.got.host.length); await sleep(80);
  for (const [t, d] of net.sent.slice()) net.deliver(t, d);
  await sleep(100); assert.deepEqual(x.got.host, ['出牌']); assert.equal(x.got.conns.length, 1); x.end();
});
test('關閉會通知對方；房主重開後舊連線被要求重新握手', async () => {
  const net = memory(), x = await link(net); await until(() => x.got.open); x.got.open.send('a'); await until(() => x.got.conns.length);
  x.got.open.close(); await until(() => x.got.closed === 1); x.end();
  let mute = false; const net2 = memory(() => mute), y = await link(net2); await until(() => y.got.open); y.got.open.send('a'); await until(() => y.got.host.length);
  mute = true; y.host.close(); await sleep(600); mute = false; // 房主突然消失，沒送出道別
  const host = relayHost({ code: 'ABC234', makeBus: net2.makeBus, iterations: IT, rto: RTO, onState() {}, onConn: () => true });
  await sleep(50); y.got.open.send('ping'); await until(() => y.got.lost); host.close(); y.client.close();
});
test('斷線期間送出的訊息，接回後依序補到，雙方都不會收到關閉通知', async () => {
  let cut = false; const net = memory(() => cut), x = await link(net); await until(() => x.got.open); x.got.open.send('a'); await until(() => x.got.conns.length);
  cut = true; for (const m of ['b', 'c']) x.got.open.send(m); x.got.conns[0].send('h'); await sleep(RTO * 12); cut = false;
  await until(() => x.got.host.length === 3 && x.got.client.length === 1); assert.deepEqual(x.got.host, ['a', 'b', 'c']); assert.equal(x.got.closed, 0); assert.equal(x.got.lost, undefined); x.end();
});
test('同一個玩家端可以同時有新舊兩條連線，關掉舊的不影響新的', async () => {
  const net = memory(), x = await link(net); await until(() => x.got.open); x.got.open.send('舊'); await until(() => x.got.host.length === 1);
  let second = null; x.client.dial({ onOpen: c => { second = c; }, onData() {}, onClose() { assert.fail('新連線不該斷'); } }); await until(() => second); second.send('新'); await until(() => x.got.host.length === 2);
  x.got.open.close(); await until(() => x.got.closed === 1); second.send('還在'); await until(() => x.got.host.length === 3); assert.deepEqual(x.got.host, ['舊', '新', '還在']);
  x.client.dial = null; second.onclose = () => {}; x.end();
});
