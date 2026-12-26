// 吹牛電腦的「讀人」筆記：這個房間裡每個人什麼時候愛吹、愛抓，出牌前想多久。
// 只放在房主的記憶體（不進房間存檔、不廣播、不上雲端），同一個房間跨局保留。
// 只吃全桌都看得到的事：出了幾張、翻開的結果、誰抓誰、誰說相信、花的時間。
export const STYLES = ['steady', 'wild', 'trap', 'reader']; // 穩健、瘋狂、陷阱、讀心
const SLOW_MS = 25000, KEEP = 24; // 超過這麼久多半是斷線或切到別的畫面，不算

export const freshReads = () => ({ who: {}, all: {}, cur: null });
const person = (r, id) => (r.who[id] ??= { lie: [0, 0], lieLow: [0, 0], lieBig: [0, 0], lieLead: [0, 0], lieStung: [0, 0],
  doubt: [0, 0], doubtLow: [0, 0], doubtBig: [0, 0], doubtStung: [0, 0], stung: false, burnt: false, times: [], tLie: [0, 0], tHon: [0, 0] });
// 舊紀錄慢慢淡掉，對方改變打法時跟得上
const mark = (pair, yes) => { pair[0] += yes ? 1 : 0; pair[1]++; if (pair[1] > KEEP) { pair[0] *= KEEP / pair[1]; pair[1] = KEEP; } };

/** 這次想的時間和他平常比起來如何（-2 很快 … 2 很慢）；資料不夠或不可信回 null，可信的時間記進他的基準 */
function pace(who, ms) {
  if (typeof ms !== 'number' || !(ms >= 0) || ms > SLOW_MS) return null;
  const x = Math.log(ms + 400), past = [...who.times].sort((a, b) => a - b), mid = past[past.length >> 1];
  who.times.push(x); if (who.times.length > KEEP) who.times.shift();
  if (past.length < 4) return null;
  const spread = past.map((t) => Math.abs(t - mid)).sort((a, b) => a - b)[past.length >> 1];
  return Math.max(-2, Math.min(2, (x - mid) / Math.max(0.3, spread * 1.5)));
}

function doubted(r, seat, yes) {
  const c = r.cur, id = c.ids[seat]; if (c.seen.includes(seat)) return; c.seen.push(seat);
  const who = person(r, id);
  mark(who.doubt, yes); if (c.low) mark(who.doubtLow, yes); if (c.big) mark(who.doubtBig, yes); if (who.burnt) mark(who.doubtStung, yes);
}

/**
 * ids：各座位的人；events：引擎事件；open：質疑窗是否還開著；
 * counts、pile：動作之後的張數；able：可以抓這一手的座位；first：這手是不是開新點數；ms：出牌的人想了多久（不可信給 null）
 */
export function observe(r, { ids, events, open, counts, pile, able, first, ms }) {
  for (const e of events ?? []) {
    if (e.type === 'play') {
      const who = person(r, ids[e.player]), left = counts[e.player];
      r.cur = { ids: [...ids], seat: e.player, low: left <= 3, big: e.count >= 2, lead: first, stung: who.stung, z: pace(who, ms), able: able ?? [], seen: [], count: e.count, pile };
      who.stung = false;
    } else if (!r.cur) continue;
    else if (e.type === 'trust') doubted(r, e.player, false);
    else if (e.type === 'challenge') doubted(r, e.player, true);
    else if (e.type === 'reveal') {
      const c = r.cur, who = person(r, c.ids[e.player]), lie = !e.honest;
      for (const [name, on] of [['lie', true], ['lieLow', c.low], ['lieBig', c.big], ['lieLead', c.lead], ['lieStung', c.stung]]) if (on) { mark(who[name], lie); mark(r.all[name] ??= [0, 0], lie); }
      if (c.z !== null) { const t = lie ? who.tLie : who.tHon; t[0] += c.z; t[1]++; }
      if (lie) who.stung = true;
      if (e.challenger !== null) person(r, c.ids[e.challenger]).burnt = e.honest;
      r.cur = null;
    }
  }
  // 沒人抓就過了：能抓的人都算「放過」
  if (r.cur && !open) { for (const i of r.cur.able) doubted(r, i, false); r.cur = null; }
}

/** 房間與對打工具共用：從引擎的前後狀態取出公開資訊餵給 observe。ms：出牌的人想了多久 */
export function watch(r, engine, ids, before, after, events, ms = null) {
  const b = before && engine.view(before, 0), a = engine.view(after, 0);
  observe(r, { ids, events, open: !!a.window, counts: a.counts, pile: a.pile, able: ids.map((_, i) => i).filter((i) => engine.view(after, i).canChallenge), first: !b?.pile, ms });
}

/** 給某個電腦看的摘要，依座位排。tell：上一手出牌的人想的時間（相對他自己平常） */
export function briefing(r, ids) {
  return { reads: ids.map((id) => { const w = r.who[id]; if (!w) return null; const { times, ...rest } = w; return structuredClone(rest); }), usual: structuredClone(r.all), tell: r.cur?.z ?? null };
}
