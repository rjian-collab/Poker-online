// 離線連線被作業系統或瀏覽器擋住時，用來看出原因的小工具。
import { note } from '../health.js';
/** Android 主版本；不是 Android 或問不到就是 0。網址列報的版本（userAgent）固定寫 10，要另外問。 */
export const android = (async () => {
  const d = navigator.userAgentData; if (d?.platform !== 'Android') return 0;
  try { const v = parseInt((await d.getHighEntropyValues(['platformVersion'])).platformVersion) || 0; note('系統', `Android ${v}`); return v; } catch { return 0; }
})();
/** Android 17 起，Chrome 沒有「附近的裝置」權限就完全連不到同一個 Wi-Fi 的裝置，而且不會提示。 */
export const needsNearby = async () => await android >= 17;
/** 試著讓 Chrome 跳出區域網路的詢問：對區網位址發一次請求。結果不重要，最多等 12 秒。 */
export async function askLocal(ip) {
  if (!ip || !await needsNearby()) return;
  const state = await navigator.permissions?.query({ name: 'local-network' }).then(x => x.state, () => '不明') ?? '不明'; note('區域網路權限', state); if (state !== 'prompt') return;
  const c = new AbortController(), t = setTimeout(() => c.abort(), 12000);
  try { await fetch(`http://${ip}/`, { mode: 'no-cors', cache: 'no-store', targetAddressSpace: 'local', signal: c.signal }); } catch { /* 對方本來就不會回應 */ } finally { clearTimeout(t); }
}
/** 連不上時：敲門送出幾次、對方敲門收到幾次、有沒有回應。 */
export async function traffic(pc) {
  let sent = 0, back = 0, got = 0; const mine = new Set(), theirs = new Set(); try { for (const s of (await pc.getStats()).values()) if (s.type === 'candidate-pair') { sent += s.requestsSent ?? 0; back += s.responsesReceived ?? 0; got += s.requestsReceived ?? 0; } else if (s.type === 'local-candidate' || s.type === 'remote-candidate') { if (/^\d+\./.test(s.address ?? '')) (s.type[0] === 'l' ? mine : theirs).add(s.address); } } catch { /* 已關閉 */ }
  note('離線連線', `送出 ${sent}、回應 ${back}、收到 ${got}`); return { sent, back, got, mine: [...mine].join('、'), theirs: [...theirs].join('、') };
}
