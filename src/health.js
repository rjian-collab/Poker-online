// 頁面健康狀態：當掉偵測、省電模式、診斷紀錄，以及不受背景降速影響的計時器。
// main.js 第一個載入它，所以第一次畫面之前就會套用省電模式。在 Node（單元測試）裡只有計時器有作用。
const web = typeof document !== 'undefined';
const KEEP = 80, BEAT_MS = 2000, CRASH_MS = 30000, LITE_MS = 24 * 3600e3;
const read = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 無痕模式或空間不足 */ } };

// ---- 計時器 ----
// 瀏覽器會把隱藏頁的計時器降到每秒甚至每分鐘一次，Worker 裡的不會。Worker 開不起來就用一般計時器。
const jobs = new Map(); let worker = null, nextId = 1;
if (web && typeof Worker !== 'undefined') try {
  const url = URL.createObjectURL(new Blob(['const m=new Map();onmessage=e=>{const[id,ms,rep]=e.data;if(ms<0){clearInterval(m.get(id));m.delete(id)}else m.set(id,rep?setInterval(()=>postMessage(id),ms):setTimeout(()=>{m.delete(id);postMessage(id)},ms))}'], { type: 'text/javascript' }));
  worker = new Worker(url);
  worker.onmessage = e => { const j = jobs.get(e.data); if (!j) return; if (!j.rep) jobs.delete(e.data); safe(j.fn, '計時器'); };
  worker.onerror = () => { const w = worker; worker = null; w?.terminate(); for (const [id, j] of jobs) j.own = start(id, j); };
} catch { worker = null; }
const start = (id, j) => j.rep ? setInterval(() => safe(j.fn, '計時器'), j.ms) : setTimeout(() => { jobs.delete(id); safe(j.fn, '計時器'); }, j.ms);
function add(fn, ms, rep) {
  const id = nextId++, j = { fn, ms, rep }; jobs.set(id, j);
  if (worker) worker.postMessage([id, ms, rep]); else j.own = start(id, j);
  return id;
}
export const every = (fn, ms) => add(fn, ms, true);
export const after = (fn, ms) => add(fn, ms, false);
export function cancel(id) {
  const j = jobs.get(id); if (!j) return; jobs.delete(id);
  if (j.own !== undefined) { clearInterval(j.own); clearTimeout(j.own); } else worker?.postMessage([id, -1]);
}

// ---- 診斷紀錄 ----
// 不收房號、金鑰、token、玩家名字：先用已知的值比對，再用樣式清掉長得像的
let secrets = [], log = web && read('rj-diag') || [];
if (!Array.isArray(log)) log = [];
export const hide = list => { secrets = [...new Set([...secrets, ...list.filter(x => typeof x === 'string' && x)])].sort((a, b) => b.length - a.length).slice(0, 60); };
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function clean(s) {
  let t = String(s).replace(/rjpoker-v1-\w+/gi, '〔房間〕').replace(/rjpk1\/\S+/g, '〔主題〕').replace(/([?&]room=)\w*/gi, '$1〔房號〕').replace(/\b[0-9a-f]{12,}\b/gi, '〔代碼〕');
  for (const x of secrets) t = t.replace(/^[\w-]+$/.test(x) ? new RegExp(`\\b${esc(x)}\\b`, 'gi') : new RegExp(esc(x), 'g'), '〔隱藏〕');
  return t.slice(0, 300);
}
export function note(kind, detail = '') {
  if (!web) return;
  log.push([new Date().toLocaleTimeString('en-GB'), clean(kind), clean(detail)]); log = log.slice(-KEEP); write('rj-diag', log);
}
const lastNote = new Map();
export function fault(where, e) { // 同一個錯誤 5 秒內只記一次，避免每一格動畫都寫
  const text = `${e?.message ?? e} ${String(e?.stack ?? '').split('\n').slice(1, 3).join(' ').replace(/https?:\/\/[^/\s]+/g, '')}`, key = where + text;
  if (web) console.warn(`[${where}]`, e); if (Date.now() - (lastNote.get(key) ?? 0) < 5000) return;
  if (lastNote.size > 50) lastNote.clear(); lastNote.set(key, Date.now()); note(`錯誤：${where}`, text);
}
// 出錯就記下來，回傳 undefined，不讓一次錯誤停掉整個畫面或計時器
export function safe(fn, where, ...a) { try { return fn(...a); } catch (e) { fault(where, e); } }
export function report() {
  const n = navigator, m = performance.memory, c = n.connection;
  return ['來一桌 診斷資料', `時間：${new Date().toISOString()}`, `瀏覽器：${n.userAgent}`,
    `螢幕：${innerWidth}x${innerHeight}，倍率 ${devicePixelRatio}，核心 ${n.hardwareConcurrency ?? '?'}，記憶體 ${n.deviceMemory ?? '?'}GB${m ? `，已用 ${Math.round(m.usedJSHeapSize / 1048576)}MB／上限 ${Math.round(m.jsHeapSizeLimit / 1048576)}MB` : ''}`,
    `網路：${n.onLine ? '連線' : '離線'} ${c?.type ?? ''} ${c?.effectiveType ?? ''}；省電模式：${liteMode() ? '開' : '關'}`, ...log.map(x => x.map(clean).join(' '))].join('\n');
}

// ---- 省電模式與當掉偵測 ----
let crashed = false;
export const crashedRecently = () => crashed;
export const liteMode = () => web && document.documentElement.classList.contains('lite');
export function setLite(on, ms = 0) { // ms：幾毫秒後自動取消；0 表示一直記住
  document.documentElement.classList.toggle('lite', !!on); write('rj-lite', { on: !!on, until: ms ? Date.now() + ms : 0 }); note('省電模式', on ? '開' : '關');
}
// 每次載入有自己的編號。正常離開或轉到背景會刪掉編號，留著的就是在前景突然消失的
const me = Math.random().toString(36).slice(2), beats = () => { const b = read('rj-beat'); return b && typeof b === 'object' ? b : {}; };
const beat = () => { const b = beats(); b[me] = Date.now(); write('rj-beat', b); }, rest = () => { const b = beats(); delete b[me]; write('rj-beat', b); };
if (web) {
  const saved = read('rj-lite'); if (saved?.on && (!saved.until || saved.until > Date.now())) document.documentElement.classList.add('lite');
  const now = Date.now(), old = beats(), dead = Object.entries(old).filter(([, at]) => now - at < CRASH_MS && at <= now);
  write('rj-beat', Object.fromEntries(dead)); note('開啟頁面', navigator.userAgent.replace(/^Mozilla\/5\.0 /, ''));
  if (dead.length) {
    const was = liteMode(); crashed = true; document.documentElement.classList.add('lite');
    // 兩個視窗並排時，另一個可能還活著：等一下看它的時間有沒有前進，有就不算當掉
    setTimeout(() => {
      const b = beats(); if (dead.every(([id, at]) => !b[id] || b[id] > at)) { crashed = false; if (!was) document.documentElement.classList.remove('lite'); return; }
      for (const [id] of dead) delete b[id]; write('rj-beat', b);
      note('偵測到當掉', `前一次在 ${Math.round((now - Math.max(...dead.map(x => x[1]))) / 1000)} 秒前中斷`); if (!was) setLite(true, LITE_MS);
      dispatchEvent(new Event('rj-crashed'));
    }, BEAT_MS + 700);
  }
  if (!document.hidden) beat();
  setInterval(() => { if (!document.hidden) beat(); }, BEAT_MS);
  document.addEventListener('visibilitychange', () => { document.hidden ? rest() : beat(); note(document.hidden ? '轉到背景' : '回到前景'); });
  addEventListener('pagehide', e => { rest(); note('離開頁面', e.persisted ? '可能保留' : ''); }); addEventListener('pageshow', e => { if (e.persisted) { beat(); note('從保留狀態回來'); } });
  document.addEventListener('freeze', () => { rest(); note('頁面被凍結'); }); document.addEventListener('resume', () => note('解除凍結'));
  for (const k of ['online', 'offline']) addEventListener(k, () => note('網路', k === 'online' ? '恢復' : '中斷'));
  addEventListener('error', e => fault('頁面', e.error ?? e.message)); addEventListener('unhandledrejection', e => fault('非同步', e.reason));
}
