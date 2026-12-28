import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import dgram from 'node:dgram';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { lanAddresses, stunReply } from '../offline/server.mjs';
const ip = (address, internal = false) => [{ family: 'IPv4', address, internal }];

test('離線版：Wi-Fi 位址排在虛擬網卡前面，沒連線的不算', () => {
  const got = lanAddresses({ 'vEthernet (WSL)': ip('172.20.0.1'), 'VMware Network Adapter': ip('192.168.56.1'), 'Wi-Fi': ip('192.168.1.5'), 乙太網路: ip('169.254.3.4'), lo: ip('127.0.0.1', true) });
  assert.equal(got[0].address, '192.168.1.5'); assert.equal(got.length, 3);
  assert.equal(lanAddresses({ 'Wi-Fi': ip('192.168.1.5'), '區域連線* 2': ip('192.168.137.1') })[0].address, '192.168.137.1', '開了行動熱點就用熱點');
  assert.deepEqual(lanAddresses({ lo: ip('127.0.0.1', true) }), []);
});
test('離線版：STUN 只回應正確的詢問', () => {
  assert.equal(stunReply(Buffer.from('hi'), { address: '1.2.3.4', port: 5 }), null);
  assert.equal(stunReply(Buffer.alloc(20), { address: '1.2.3.4', port: 5 }), null);
});
test('離線版：網頁、牽線、戰績、STUN 都通，跳不出網頁資料夾，埠號被占用會換', async t => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'offline-')), web = path.join(dir, 'web'); mkdirSync(web);
  writeFileSync(path.join(web, 'index.html'), '首頁'); writeFileSync(path.join(dir, 'secret.txt'), 'x');
  const busy = net.createServer(); await new Promise(r => busy.listen(0, '0.0.0.0', r)); const taken = busy.address().port;
  // 牽線套件的計時器關不掉，所以另開一個程序來跑
  const run = `import { start } from ${JSON.stringify(new URL('../offline/server.mjs', import.meta.url).href)}; console.log((await start(${JSON.stringify({ web, data: path.join(dir, 'data'), port: taken })})).port);`;
  const s = spawn(process.execPath, ['--input-type=module', '-e', run], { stdio: ['ignore', 'pipe', 'inherit'] });
  const port = Number(await new Promise(ok => s.stdout.once('data', d => ok(String(d))))), base = `http://127.0.0.1:${port}`;
  t.after(() => { s.kill(); busy.close(); rmSync(dir, { recursive: true, force: true }); });
  assert.ok(port > taken);
  assert.equal(await (await fetch(base + '/?room=ABC234')).text(), '首頁');
  assert.equal((await fetch(base + '/%2e%2e%2fsecret.txt')).status, 403);
  assert.equal((await fetch(base + '/none.js')).status, 404);
  assert.match(await (await fetch(base + '/peer/peerjs/id')).text(), /^[0-9a-f-]{36}$/);
  assert.match((await fetch(base + '/api/profile')).headers.get('content-type'), /json/);
  const c = dgram.createSocket('udp4'), q = Buffer.alloc(20); q.writeUInt16BE(1, 0); q.writeUInt32BE(0x2112a442, 4); q.write('123456789012', 8);
  const r = await new Promise(ok => { c.on('message', ok); c.send(q, port, '127.0.0.1'); }), mine = c.address().port; c.close();
  assert.equal(r.readUInt16BE(26) ^ 0x2112, mine); assert.equal([...r.subarray(28)].map((x, i) => x ^ q[4 + i]).join('.'), '127.0.0.1');
});
