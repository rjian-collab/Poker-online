// 同網域備援（443 埠）：學校網路常擋其他埠時用。只轉送已加密的封包，不儲存任何資料。
// 記憶體不跨執行個體共用，所以是最後一道備援，不能只靠它。
import http from 'node:http';
import { WebSocketServer, createWebSocketStream } from 'ws';
import { Aedes } from 'aedes';

const TOPIC = /^rjpk1\/[0-9a-f]{32}\/(h|c\/[0-9a-f]{32})$/;
const ready = Aedes.createBroker({
  authorizePublish: (_c, p, done) => done(TOPIC.test(p.topic) && !p.retain && p.payload.length <= 262144 ? null : new Error('denied')),
  authorizeSubscribe: (_c, s, done) => done(null, TOPIC.test(s.topic) ? s : null),
});
const server = http.createServer((_q, r) => { r.statusCode = 426; r.end('WebSocket only'); });
const wss = new WebSocketServer({ server, maxPayload: 300000, handleProtocols: p => p.has('mqtt') ? 'mqtt' : false });
wss.on('connection', async (ws, req) => {
  if (wss.clients.size > 400) return ws.close();
  const s = createWebSocketStream(ws); s.on('error', () => {});
  s.pause(); const broker = await ready; broker.handle(s, req); s.resume();
});
export default server;
