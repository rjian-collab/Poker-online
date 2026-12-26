// 成就、稱號、名片框、等級。純函式，伺服器（api/profile.js）與客戶端共用同一份，不碰 DOM、網路與時間。
/* 一局的報告（由 src/tally.js 產生，伺服器會重新檢查並改寫 ranked、weight、guest）：
   Report = { v:1, gameId, game:'bigtwo'|'bluff', mode, finish:'first'|'last', at:毫秒, ranked:bool, weight:0–1,
     players:[{ pid, name, bot:null|'easy'|'normal'|'hard', guest?, quit?, win:bool, delta, left:剩幾張, f:{事實} }] }
   ranked：至少兩位不同的真人。weight：同一批人當天打太多場時，經驗會打折。guest：沒有有效票券的真人，不列入戰績比較。
   f 的欄位見 FACTS；沒有的一律當 0。 */

// 每個事實的上限，伺服器用來夾住數值
export const FACTS = {
  // 大老二
  pair: 13, triple: 9, twopair: 6, ministraight: 9, straight: 6, flush: 6, fullhouse: 6, quads: 5, straightflush: 5, // 出過幾次
  quadsOnSingle: 5, // 用鐵支壓一張
  sfOnQuads: 3,     // 用同花順壓鐵支
  passes: 200,      // 喊過幾次「不出」
  lastFull: 1,      // 最後一手是胡
  behind: 30,       // 最多曾比手牌最少的對手多幾張
  // 吹牛
  caught: 40, wrong: 40, busted: 40, // 抓到別人、抓錯人、說謊被抓
  lies: 80, fooled: 80, fooledRun: 80, // 說謊幾手、沒被抓的幾手、連續幾手沒被抓
  baited: 40,       // 說真話卻被抓
  quadSets: 13,     // 湊齊四張丟掉幾組
  maxTake: 108,     // 一次收最多幾張
  lastLie: 1,       // 最後一手說謊還過關
  // 共用
  rivalLeft: 108,   // 第一個出完的人：那一刻對手最少還有幾張
  atOne: 1,         // 別人第一個出完的那一刻，自己剛好剩一張
};

const f = (c, k) => c.f[k] ?? 0;
const big = c => c.game === 'bigtwo', bluff = c => c.game === 'bluff', yes = x => (x ? 1 : 0);
// add：這局增加多少進度；max：進度取歷來最大值。solo：單人練習也能拿。hidden：解鎖前只顯示「隱藏成就」
export const ACHIEVEMENTS = [
  { id: 'first_game', name: '入座', desc: '打完第一局', rarity: 1, goal: 1, solo: true, add: () => 1 },
  { id: 'first_win', name: '開張', desc: '贏一局有真人的牌局', rarity: 1, goal: 1, add: c => yes(c.win) },
  { id: 'first_full', name: '胡了', desc: '第一次打出胡', rarity: 1, goal: 1, solo: true, add: c => f(c, 'fullhouse') },
  { id: 'straight10', name: '一路順', desc: '累計打出 10 次順', rarity: 2, goal: 10, solo: true, add: c => f(c, 'straight') },
  { id: 'quads1', name: '鐵支', desc: '打出一次鐵支', rarity: 3, goal: 1, solo: true, add: c => f(c, 'quads') },
  { id: 'quads_single', name: '大砲打小鳥', desc: '用鐵支壓別人的一張', rarity: 4, goal: 1, add: c => f(c, 'quadsOnSingle') },
  { id: 'sflush1', name: '花開順遂', desc: '打出一次同花順', rarity: 5, goal: 1, solo: true, add: c => f(c, 'straightflush') },
  { id: 'sf_quads', name: '以大吃大', desc: '用同花順壓過別人的鐵支', rarity: 6, goal: 1, hidden: true, add: c => f(c, 'sfOnQuads') },
  { id: 'last_full', name: '胡著走', desc: '最後一手用胡出完，拿下第一', rarity: 3, goal: 1, add: c => yes(c.win && f(c, 'lastFull')) },
  { id: 'one_left', name: '就差一張', desc: '手上只剩一張，卻被別人搶先贏走', rarity: 2, goal: 1, solo: true, add: c => yes(!c.win && f(c, 'atOne')) },
  { id: 'snatch', name: '搶先一步', desc: '大老二裡有對手只剩一張時，你先出完拿第一', rarity: 3, goal: 1, add: c => yes(big(c) && c.win && f(c, 'rivalLeft') === 1) },
  { id: 'no_pass', name: '沒在不出', desc: '大老二整局沒喊過「不出」就贏', rarity: 4, goal: 1, add: c => yes(big(c) && c.win && f(c, 'passes') === 0) },
  { id: 'comeback26', name: '26 張逆轉', desc: '兩人對打大老二，落後 10 張以上還贏回來', rarity: 5, goal: 1, add: c => yes(big(c) && c.win && c.seats === 2 && f(c, 'behind') >= 10) },
  { id: 'crush', name: '全桌滿手', desc: '3 人以上的大老二，贏的時候其他人都還剩 10 張以上', rarity: 4, goal: 1, add: c => yes(big(c) && c.win && c.seats > 2 && f(c, 'rivalLeft') >= 10) },
  { id: 'catch1', name: '抓！', desc: '吹牛第一次抓到別人說謊', rarity: 1, goal: 1, solo: true, add: c => f(c, 'caught') },
  { id: 'catch50', name: '抓包王', desc: '累計抓到 50 次說謊', rarity: 4, goal: 50, add: c => f(c, 'caught') },
  { id: 'liar5', name: '臉不紅', desc: '一局裡連續說謊 5 手都沒被抓', rarity: 4, goal: 5, add: null, max: c => f(c, 'fooledRun') },
  { id: 'honest_win', name: '老實人', desc: '整局沒說過謊，還贏了吹牛', rarity: 3, goal: 1, add: c => yes(bluff(c) && c.win && f(c, 'lies') === 0) },
  { id: 'bait10', name: '就說是真的', desc: '說真話卻被抓，累計 10 次', rarity: 2, goal: 10, add: c => f(c, 'baited') },
  { id: 'quad_drop', name: '四張到齊', desc: '吹牛湊齊四張，丟掉一組', rarity: 1, goal: 1, solo: true, add: c => f(c, 'quadSets') },
  { id: 'big_take', name: '整桌打包', desc: '吹牛一次收走 20 張以上', rarity: 2, goal: 1, hidden: true, solo: true, add: c => yes(f(c, 'maxTake') >= 20) },
  { id: 'take_win', name: '谷底翻身', desc: '一次收過 15 張以上，最後還是贏了吹牛', rarity: 5, goal: 1, add: c => yes(bluff(c) && c.win && f(c, 'maxTake') >= 15) },
  { id: 'last_lie', name: '最後一騙', desc: '最後一手說謊，還是過關', rarity: 4, goal: 1, hidden: true, add: c => f(c, 'lastLie') },
  { id: 'streak3', name: '三連勝', desc: '連贏 3 局', rarity: 3, goal: 3, max: c => c.stats.streak },
  { id: 'streak7', name: '手氣正旺', desc: '連贏 7 局', rarity: 5, goal: 7, max: c => c.stats.streak },
  { id: 'hard_win', name: '電腦當機', desc: '贏過困難電腦', rarity: 3, goal: 1, solo: true, add: c => yes(c.win && c.hard) },
  { id: 'games100', name: '固定班底', desc: '和真人打滿 100 局', rarity: 4, goal: 100, add: () => 1 },
];
export const RARITY = ['', '普通', '少見', '稀有', '史詩', '夢幻', '傳說'];
export const achievement = id => ACHIEVEMENTS.find(a => a.id === id) ?? null;

/** 名片上實際展示的徽章：挑過的照挑的；沒挑過就放已解鎖裡最稀有的 3 枚。bare 是自己全部拿掉。 */
function shownBadges({ badges, bare, achievements }) {
  if (badges.length || bare) return badges;
  return ACHIEVEMENTS.filter(a => achievements[a.id]?.at).sort((a, b) => b.rarity - a.rarity).slice(0, 3).map(a => a.id);
}

// ---- 等級 ----
export const MAX_LEVEL = 99;
export const xpFor = level => 60 + (level - 1) * 20; // 從這一級升到下一級要多少經驗
export function levelOf(total) {
  let level = 1, xp = Math.max(0, Math.floor(total) || 0);
  while (level < MAX_LEVEL && xp >= xpFor(level)) xp -= xpFor(level++);
  return level === MAX_LEVEL ? { level, xp: xpFor(level), xpNext: xpFor(level) } : { level, xp, xpNext: xpFor(level) };
}
const SOLO_XP = { easy: 2, normal: 6, hard: 12 };

// ---- 稱號、名片框 ----
// need：{ free } | { level } | { ach } | { wins } | { games }
export const TITLES = [
  { id: 'rookie', name: '新來的', need: { free: true } },
  { id: 'regular', name: '常客', need: { level: 5 } },
  { id: 'oldhand', name: '老江湖', need: { level: 15 } },
  { id: 'tablelord', name: '桌長', need: { wins: 30 } },
  { id: 'huking', name: '胡王', need: { ach: 'last_full' } },
  { id: 'cannon', name: '大砲手', need: { ach: 'quads_single' } },
  { id: 'monster', name: '以大吃大', need: { ach: 'sf_quads' } },
  { id: 'bloom', name: '花開順遂', need: { ach: 'sflush1' } },
  { id: 'comeback', name: '逆轉王', need: { ach: 'comeback26' } },
  { id: 'detective', name: '抓包王', need: { ach: 'catch50' } },
  { id: 'poker_face', name: '臉不紅', need: { ach: 'liar5' } },
  { id: 'honest', name: '老實人', need: { ach: 'honest_win' } },
];
// 名片框兩款都可以直接用。舊存檔的段位外框（bronze…legend）與背景（theme）讀進來後一律忽略，外框改用第一款。
export const FRAMES = [{ id: 'ab', name: '雙細線', need: { free: true } }, { id: 'ac', name: '內凹角', need: { free: true } }];
export function needText(n) {
  if (n.free) return '一開始就有';
  if (n.level) return `等級 ${n.level}`;
  if (n.wins) return `和真人打贏 ${n.wins} 局`;
  if (n.games) return `和真人打 ${n.games} 局`;
  const a = achievement(n.ach); return a.hidden ? '解鎖一個隱藏成就' : `成就「${a.name}」`;
}
function met(p, n) {
  if (n.free) return true;
  if (n.level) return p.level >= n.level;
  if (n.wins) return p.stats.wins >= n.wins;
  if (n.games) return p.stats.games >= n.games;
  return !!p.achievements[n.ach]?.at;
}

// ---- 玩家檔案 ----
export const AVATAR_IDS = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8'];
const num = (x, max = 1e6) => (Number.isFinite(x) ? Math.min(max, Math.max(0, Math.floor(x))) : 0);
const emptyStats = () => ({
  games: 0, wins: 0, streak: 0, bestStreak: 0,
  bigtwo: { games: 0, wins: 0, fullhouse: 0, quads: 0, straightflush: 0 }, bluff: { games: 0, wins: 0, caught: 0, fooled: 0, busted: 0, quads: 0 },
  solo: { games: 0, wins: 0, hard: 0 }, // 單人練習分開算
});
/** 只看編號前 8 碼，所以每台裝置算出來都一樣。 */
export const tagNo = id => String(parseInt(String(id).slice(0, 8), 16) % 10000 || 0).padStart(4, '0');
/** 名字去掉控制字元、零寬與左右方向字元，最多 10 個字。顯示一律用 textContent。 */
export const tidyName = s => (typeof s === 'string' ? [...s.slice(0, 200).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, '').trim()].slice(0, 10).join('') : '');
export const makeTag = (name, no) => `${name}#${no}`;
/** 補齊缺的欄位、夾住數值，重新算出等級、勝率與已解鎖的項目。外來資料一律先過這裡。 */
export function normalize(raw) {
  const r = raw && typeof raw === 'object' ? raw : {}, has = (list, id) => list.some(x => x.id === id);
  const stats = emptyStats(), from = r.stats && typeof r.stats === 'object' ? r.stats : {};
  for (const [k, v] of Object.entries(stats)) if (typeof v === 'number') stats[k] = num(from[k]); else for (const j of Object.keys(v)) v[j] = num(from[k]?.[j]);
  stats.wins = Math.min(stats.wins, stats.games); stats.winRate = stats.games ? Math.round(stats.wins / stats.games * 100) : 0;
  for (const g of ['bigtwo', 'bluff', 'solo']) stats[g].wins = Math.min(stats[g].wins, stats[g].games);
  const achievements = {};
  for (const a of ACHIEVEMENTS) { const x = r.achievements?.[a.id]; if (x && num(x.progress)) achievements[a.id] = { at: x.at ? num(x.at, 8e12) : null, progress: num(x.progress, a.goal) }; }
  const xpTotal = num(r.xpTotal, 1e7), name = tidyName(r.name), no = /^\d{4}$/.test(r.no) ? r.no : tagNo(r.id);
  const p = { id: typeof r.id === 'string' ? r.id : '', no, tag: makeTag(name, no), name, avatar: AVATAR_IDS.includes(r.avatar) ? r.avatar : 'a1', xpTotal, ...levelOf(xpTotal), stats, achievements, hide: !!r.hide, rev: num(r.rev, 1e9) };
  const open = list => list.filter(x => met(p, x.need)).map(x => x.id);
  p.unlocked = { titles: open(TITLES), frames: open(FRAMES) };
  p.title = has(TITLES, r.title) && p.unlocked.titles.includes(r.title) ? r.title : 'rookie';
  p.frame = has(FRAMES, r.frame) && p.unlocked.frames.includes(r.frame) ? r.frame : 'ab';
  p.badges = Array.isArray(r.badges) ? [...new Set(r.badges)].filter(id => achievements[id]?.at).slice(0, 3) : [];
  p.bare = !!r.bare && !p.badges.length; // 舊存檔的空清單分不出是沒挑還是拿掉，一律當沒挑過
  p.shown = shownBadges(p);
  return p;
}
export const newProfile = ({ id, name = '', avatar } = {}) => normalize({ id, name, avatar: avatar ?? AVATAR_IDS[Number(tagNo(id)) % 8] });

/**
 * 把一局的結果算進玩家檔案，不改動輸入。
 * 回 { profile, unlocked:[成就id], levelUp:null|{from,to}, items:{titles,frames}（這局新開放的）, xpGain, win, ranked }
 */
export function applyReport(profile, report, pid) {
  const old = normalize(profile), me = report?.players?.find(p => p.pid === pid);
  const same = { profile: old, unlocked: [], levelUp: null, items: { titles: [], frames: [] }, xpGain: 0, win: false, ranked: false };
  if (!me || me.bot) return same;
  const p = structuredClone(old), s = p.stats, others = report.players.filter(x => x !== me), rivals = others.filter(x => !x.bot && !x.guest);
  const ranked = !!report.ranked && rivals.length > 0, win = !!me.win && !me.quit, weight = Math.min(1, Math.max(0, report.weight ?? 1)), facts = me.f ?? {}; // 中途退出的人由系統代打，贏了也不算他的
  const hard = others.some(x => x.bot === 'hard'), n = k => num(facts[k], FACTS[k]);
  if (ranked) {
    const g = s[report.game]; s.games++; g.games++;
    if (win) { s.wins++; g.wins++; s.streak++; } else s.streak = 0;
    s.bestStreak = Math.max(s.bestStreak, s.streak);
    if (!me.quit) {
      if (report.game === 'bigtwo') { g.fullhouse += n('fullhouse'); g.quads += n('quads'); g.straightflush += n('straightflush'); }
      else { g.caught += n('caught'); g.fooled += n('fooled'); g.busted += n('busted'); g.quads += n('quadSets'); }
    }
  } else { s.solo.games++; if (win) { s.solo.wins++; if (hard) s.solo.hard++; } }
  const c = { game: report.game, win, others, seats: report.players.length, hard, stats: s, f: Object.fromEntries(Object.keys(FACTS).map(k => [k, n(k)])) }, unlocked = [];
  let xp = me.quit ? 0 : Math.round((ranked ? 20 + (win ? 20 : 0) : 6 + (win ? Math.max(0, ...others.map(x => SOLO_XP[x.bot] ?? 0)) : 0)) * weight);
  if (!me.quit) for (const a of ACHIEVEMENTS) {
    const was = p.achievements[a.id]; if (was?.at || (!ranked && !a.solo)) continue;
    const got = was?.progress ?? 0, now = Math.min(a.goal, a.max ? Math.max(got, a.max(c)) : got + a.add(c));
    if (!now) continue;
    p.achievements[a.id] = { at: now >= a.goal ? report.at || 1 : null, progress: now };
    if (now >= a.goal) { unlocked.push(a.id); xp += a.rarity * 10; }
  }
  p.xpTotal += xp;
  const out = normalize({ ...p, rev: old.rev + 1 }), more = k => out.unlocked[k].filter(id => !old.unlocked[k].includes(id));
  return {
    profile: out, unlocked, levelUp: out.level > old.level ? { from: old.level, to: out.level } : null,
    items: { titles: more('titles'), frames: more('frames') }, xpGain: out.xpTotal - old.xpTotal, win, ranked,
  };
}
