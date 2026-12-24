// 本機 MQTT broker（WebSocket），只供測試
import { createServer } from 'node:http';
import { WebSocketServer, createWebSocketStream } from 'ws';
import { Aedes } from 'aedes';
export async function startBroker(port) {
  const broker = await Aedes.createBroker(), http = createServer(), wss = new WebSocketServer({ server: http });
  wss.on('connection', (ws, req) => { const s = createWebSocketStream(ws); s.on('error', () => {}); broker.handle(s, req); });
  await new Promise((ok, no) => http.on('error', no).listen(port, '127.0.0.1', ok));
  return { broker, close() { for (const c of wss.clients) c.terminate(); broker.close(); http.close(); } };
}
