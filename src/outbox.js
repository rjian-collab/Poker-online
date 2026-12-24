// 投票訊息的送達保證。Outbox 在客戶端（重送），Receipts 在房主端（去重）。不碰 DOM 與網路。
export const RETRY_MS = 1500, MAX_TRIES = 4;

// send(msg) 回 false 表示現在沒連上：先留著，等 flush() 再送，不算次數
export class Outbox {
  constructor({ send, onChange = () => {}, onFail = () => {}, later = (f, ms) => setTimeout(f, ms), cancel = id => clearTimeout(id) }) {
    Object.assign(this, { send, onChange, onFail, later, cancel }); this.n = 0; this.pending = null; this.timer = null;
  }
  push(value, ballot) { this.pending = { n: ++this.n, value, ballot, tries: 0 }; this.onChange(); this.fire(); }
  fire() {
    this.cancel(this.timer); const p = this.pending; if (!p) return;
    if (p.tries >= MAX_TRIES) { this.pending = null; this.onChange(); this.onFail('票沒有送到，房主沒有回應。請再按一次。'); return; }
    if (this.send({ t: 'vote', value: p.value, n: p.n, ballot: p.ballot }) === false) return;
    if (this.pending !== p) return; // 房主自己投票時，回覆會同步抵達
    p.tries++; this.timer = this.later(() => this.fire(), RETRY_MS);
  }
  flush() { if (this.pending) { this.pending.tries = 0; this.fire(); } } // 重新連上
  settle(n) { if (this.pending?.n !== n) return false; this.clear(); return true; }
  ack(n) { return this.settle(n); }
  nack(n, text) { if (this.settle(n)) this.onFail(String(text || '這一票沒有成功，請再按一次。')); }
  clear() { this.cancel(this.timer); if (this.pending) { this.pending = null; this.onChange(); } }
}

// 每條連線記住最後一則編號的回覆；重送的只回覆，不再處理一次
export class Receipts {
  constructor() { this.last = new Map(); }
  handle(key, n, run) {
    if (!Number.isSafeInteger(n) || n < 1) return { t: 'nack', n: 0, text: '投票內容不正確' };
    const old = this.last.get(key);
    if (old && n === old.n) return old;
    if (old && n < old.n) return { t: 'ack', n }; // 已經有更新的一票
    const r = run(), out = r.ok ? { t: 'ack', n } : { t: 'nack', n, text: r.error };
    this.last.set(key, out); return out;
  }
  forget(key) { this.last.delete(key); }
}
