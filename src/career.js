// 把玩家檔案接到牌局上：進房交票券、局終送報告、把結果帶給每個人、播演出。資料在 profile.js，畫面在 ui/。
import { note, safe } from './health.js';
import * as P from './profile.js';
import { reportFor } from './tally.js';
import { dialog, h, closeDialog, toast } from './ui/dom.js';
import { playerCard, winnerCard } from './ui/card3.js';
import { celebrate, openLeaderboard, openProfile } from './ui/profile.js';
import { playIntro } from './ui/intro.js';
import { openAccount, whenPlaying } from './ui/account.js';
import { myPhoto, openFace, wearPhoto } from './ui/photo.js';
export { openLeaderboard, playIntro, winnerCard };


export const wait = ms => new Promise(r => setTimeout(r, ms));
let app = null, held = [], showing = null, count = { code: '', n: 0 }; let told = '';

export function wire(a) {
  app = a; P.photoBox({ get: myPhoto, set: wearPhoto }); P.start(); app.ident = P.ident; whenPlaying(() => !!app.session); app.onOver = r => over(r);
  P.onChange(() => { const k = JSON.stringify(P.ident()); if (k !== told) { told = k; app.sendIdent(); } paintMyCard();
    const tell = P.takeNotice(); if (tell) toast(tell); if (link) link.textContent = accountText();
    const n = P.getProfile().name, box = document.getElementById('name'); if (n && !app.session && n !== app.name) { if (box && (box !== document.activeElement || box.value === app.name)) box.value = n; app.name = n; } // 換裝置找回或在別台改名後，首頁的名字跟著換；正在打字就不動
  });
}
/** 首頁名字旁的帳號按鈕。 */
let link = null;
const accountText = () => (P.account() ? `帳號 ${P.account()}` : '登入／註冊');
export const accountLink = () => (link = h('button', { type: 'button', class: 'account-link', tid: 'account', onclick: () => openAccount() }, accountText()));
/** 首頁上方自己的名片；檔案有變就換掉。 */
let slot = null;
export function myCard() { slot = h('button', { class: 'my-card', tid: 'my-card', 'aria-label': '我的名片', onclick: () => openProfile(app, P.getProfile()) }); paintMyCard(); return slot; }
function paintMyCard() { if (slot) slot.replaceChildren(playerCard(P.getProfile(), { size: 'banner' })); }
export const openSeat = pid => { const l = app?.lobby, m = l?.members.find(x => x.pid === pid); if (!m) return; const card = () => openProfile(app, pid === l.me ? P.getProfile() : cardOf(pid)); if (!openFace(app, m, card)) card(); };
export const cardOf = pid => { const l = app.lobby, m = l.members.find(x => x.pid === pid); return !m ? null : pid === l.me ? { ...P.getProfile(), pid, name: m.name, avatar: m.avatar } : { ...P.profileOf(m), pid }; };
export const profiles = l => l.seats.map(pid => ({ pid, ...cardOf(pid) })).filter(p => p.name);

// ---- 局終 ----
async function over(report) { // 房主端：先存雲端，再把結果交給每個人；存不了也照樣給
  const s = app.session, me = app.lobby?.me ?? report.players.find(p => !p.bot)?.pid, { mine, ...res } = await P.submit(report, me);
  for (const p of report.players) if (!p.bot) { const m = { t: 'result', report: reportFor({ ...report, practice: undefined, players: report.players.map(({ ticket, stats, ...x }) => x) }, p.pid), ...res }; p.pid === me ? take(m, me, mine) : safe(() => s?.tell?.(p.pid, m), '送出戰績'); }
}
/** 收到這局的結果。每局只收一次，房主多送也沒用。 */
export function take(m, me = app.lobby?.me, mine = null) { // mine：房主自己的，雲端已經算好
  const l = app.lobby; if (!l || me === undefined) return;
  if (count.code !== l.code) count = { code: l.code, n: 0 }; if (count.n >= l.roundNo) return; // 收到的不會比打過的局多
  const out = mine ? { ...mine, profile: P.getProfile() } : P.record(m.report, me, m); if (!out) return; count.n++; note('戰績', `${m.cloud ? '已存雲端' : '先記在本機'} 經驗 ${out.xpGain}`); held.push(out); show();
}
/** 牌局進行中不演出，等這局或下一局結束。main.js 換階段時也會呼叫。 */
export async function show() {
  if (app.lobby?.phase === 'over') { // 房主還沒把結果送到就關掉了：自己向雲端拿。順便讓快到期的票券換新
    const n = count.n; P.getTicket(); setTimeout(() => { if (count.n === n && !held.length) P.refresh(); }, 12000);
  }
  if (showing || !held.length || app.lobby?.phase === 'playing') return;
  showing = (async () => {
    for (let i = 0; i < 70 && app.lobby?.phase === 'over' && !document.querySelector('.over'); i++) await wait(200); // 等結算面板出來；同花順、一條龍的影片會讓它晚十幾秒
    while (held.length && app.lobby?.phase !== 'playing') await celebrate(held.shift());
    tip();
  })();
  try { await showing; } catch (e) { note('演出', e?.message ?? ''); } finally { showing = null; }
}
// 放在結算面板裡，不跳視窗：跳出來會擋住房主的「再來一局」，全桌都要等
function tip() {
  const box = document.querySelector('.over'); if (!box || !P.needCode() || box.querySelector('.code-tip')) return;
  const el = h('div', { class: 'code-tip', tid: 'code-tip' }, h('p', {}, '戰績存到雲端了。抄下救援碼，換手機也找得回來。'), h('button', { tid: 'code-open', onclick: () => { el.remove(); askCode(); } }, '看救援碼')); box.append(el);
}
export function askCode() {
  const code = P.recoveryCode();
  dialog('抄下你的救援碼', h('p', {}, '戰績已經存到雲端。換手機或清掉瀏覽器資料時，輸入這組碼就能找回來。'), h('p', { class: 'rescue', tid: 'rescue-code' }, code), h('p', { class: 'note' }, '拿到這組碼的人就能用你的名片，不要給別人看。之後可以在「我的名片」裡再看一次。'),
    h('div', { class: 'row' }, h('button', { tid: 'copy-code', onclick: async () => { try { await navigator.clipboard.writeText(code); toast('已複製救援碼'); } catch { toast('請長按選取後複製'); } } }, '複製'), h('button', { tid: 'code-done', class: 'primary', onclick: () => { P.markCodeSaved(); closeDialog(); } }, '抄好了')));
}
