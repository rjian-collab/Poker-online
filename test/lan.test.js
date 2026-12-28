import test from 'node:test';
import assert from 'node:assert/strict';
import { alike, candidates, cleanCode, lanScore, looksLan, makeCode, nearest, packGuest, packHost, readCode, readCreds, roomOf, unpack, withCreds } from '../src/lan/code.js';
import { KEEP, tidy } from '../src/lan/known.js';
const validCode = s => /^[2-9A-HJKMNP-Z]{6}$/.test(s); // 同 net.js
const fp = n => Array.from({ length: 32 }, (_, i) => ((n * 37 + i * 11) % 256).toString(16).toUpperCase().padStart(2, '0')).join(':');
const H = fp(1), G = fp(2), others = Array.from({ length: 6 }, (_, i) => fp(i + 10));

test('離線短碼：各種區網位址都能還原，並認出是哪位房主', () => {
  for (const [ip, len] of [['192.168.43.7', 8], ['192.168.255.254', 8], ['10.203.7.9', 10], ['172.16.0.5', 9], ['172.31.255.1', 9], ['100.64.3.200', 11], ['192.0.2.2', 11]]) for (const port of [1024, 51234, 65535]) {
    const c = makeCode({ ip, port }, H, G); assert.equal(c.length, len, ip); assert.ok(looksLan(c));
    assert.ok(readCode(c, [...others, H], G).some(x => x.fp === H && x.ip === ip && x.port === port), `${ip}:${port}`);
  }
});
test('離線短碼：大小寫、分隔線、O 與 I 都認得；打錯一個字大多會被發現', () => {
  const c = makeCode({ ip: '192.168.1.10', port: 40000 }, H, G); assert.equal(readCode(` ${c.slice(0, 4).toLowerCase()}-${c.slice(4)} `, [H], G)[0].port, 40000); assert.equal(cleanCode('oil-1'), '0111');
  let missed = 0, n = 0; for (let i = 0; i < c.length; i++) for (const x of '0123456789ABCDEFGHJKMNPQRSTVWXYZ') if (x !== c[i]) { n++; if (readCode(c.slice(0, i) + x + c.slice(i + 1), [H], G)?.length) missed++; }
  assert.ok(missed / n < .06, `${missed}/${n}`);
});
test('6 碼房號不會被當成短碼', () => { assert.equal(looksLan('ABC234'), false); assert.equal(readCode('ABC234', [H], G), null); assert.equal(readCode('ZZZZZZZZ', [H], G)?.length ?? 0, 0); assert.equal(readCode('', [H], G), null); });
test('離線房號由指紋決定，格式和線上房號相同', () => { assert.ok(validCode(roomOf(H))); assert.equal(roomOf(H), roomOf(H)); assert.notEqual(roomOf(H), roomOf(G)); });
test('QR code：房主與玩家的內容都能還原，壞掉或別人的 QR code 回 null', () => {
  const p = 'a'.repeat(24), host = packHost({ fp: H, at: [{ ip: '192.168.43.1', port: 40001 }, { ip: '172.20.0.1', port: 40009 }], open: { u: 'Ab+/', p }, seats: [{ fp: G, ports: [40002] }] });
  const x = unpack(`https://example.com/#L=${host}`); assert.deepEqual([x.host, x.ip, x.at.map(a => a.port), x.fp, x.open, x.seats[0].at], [true, '192.168.43.1', [40001, 40009], H, { u: 'Ab+/', p }, [{ ip: '192.168.43.1', port: 40002 }]]);
  const g = unpack(packGuest({ fp: G, seat: 40001, at: [], u: 'abcd', p })); assert.deepEqual(g, { host: false, seat: 40001, at: [], fp: G, u: 'abcd', p });
  assert.deepEqual(unpack(packGuest({ fp: G, seat: 1, at: [{ ip: '10.0.0.2', port: 9 }], u: 'abcd', p })).at, [{ ip: '10.0.0.2', port: 9 }]);
  for (const bad of ['', 'https://example.com/?room=ABC234', host.slice(0, -6), host + 'AAAA', 'x'.repeat(200), null]) assert.equal(unpack(bad), null);
  assert.equal(unpack(packHost({ fp: H, at: [{ ip: '127.0.0.1', port: 1 }], open: { u: 'abcd', p }, seats: [] })), null);
});
test('只取區網的 IPv4 位址；.local 代號與 TCP 不算', () => {
  const l = (ip, port, proto = 'udp') => `a=candidate:1 1 ${proto} 2113937151 ${ip} ${port} typ host generation 0`;
  assert.deepEqual(candidates([l('abc.local', 5), l('192.168.1.2', 6), l('192.168.1.2', 9, 'tcp'), l('fe80::1', 7), l('127.0.0.1', 8), l('10.1.1.1', 9)].join('\r\n')), [{ ip: '192.168.1.2', port: 6 }, { ip: '10.1.1.1', port: 9 }]);
  assert.ok(lanScore('192.168.1.1') > lanScore('10.0.0.1')); assert.ok(lanScore('192.168.137.1') > lanScore('192.168.1.1')); for (const x of ['999.1.1.1', '169.254.1.1', '127.0.0.1', '0.0.0.0', 'x']) assert.equal(lanScore(x), 0, x);
  assert.deepEqual(readCreds(withCreds('a=ice-ufrag:x\r\na=ice-pwd:y\r\n', { u: 'uu', p: 'pp' })), { u: 'uu', p: 'pp' });
});
test('記得的人：過期清除、好友保留、壞資料不收、數量有上限', () => {
  const now = Date.now(), old = now - (KEEP + 1) * 864e5, one = (i, x) => ({ id: i.toString(16).padStart(16, '0'), fp: fp(i), name: `P${i}`, at: now, star: false, ...x });
  const got = tidy([one(1, { at: old }), one(2, { at: old, star: true }), one(3), { id: 'x', fp: 'y' }, null], now); assert.deepEqual(got.map(x => x.name), ['P2', 'P3']);
  assert.equal(tidy(Array.from({ length: 80 }, (_, i) => one(i + 1)), now).length, 40); assert.deepEqual(tidy('壞掉'), []);
});
test('有好幾個位址時，和對方同一個網段的排前面', () => {
  const at = ip => ({ ip, port: 5 }), mine = ['192.168.56.1', '10.88.1.2', '10.227.4.9', '172.20.0.1'].map(at);
  assert.deepEqual(nearest(mine, [at('10.227.4.1')]).map(a => a.ip), ['10.227.4.9', '10.88.1.2', '192.168.56.1']); assert.equal(nearest(mine, []).length, 3); assert.equal(alike('10.227.4.9', '10.227.4.1'), 3); assert.equal(alike('10.1.4.1', '10.2.4.1'), 1);
});
