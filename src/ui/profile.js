/* 名片的畫面：檢視與換造型、成就、設定（救援碼、不上排行榜、刪除資料）、排行榜，以及升級、解鎖成就的演出。
   資料都從 ../profile.js 來，這裡不直接碰儲存或網路。
   openProfile(app, profile, { editable })、openLeaderboard(app)、celebrate(result) → Promise */
import './profile.css';
import { h, toast } from './dom.js';
import { art, frame, icon, playerCard, reel, still, titleOf } from './card3.js';
import { achievementBadge } from './badges.js';
import { AVATARS, avatar } from './avatars.js';
import { dropZone, photoRow, setPhoto } from './photo.js';
import * as P from '../profile.js';
import { openAccount } from './account.js';
import { ACHIEVEMENTS, FRAMES, RARITY, TITLES, achievement, needText } from '../achievements.js';

const I = { x: 'M6 6l12 12M18 6L6 18', lock: 'M7 11V8a5 5 0 0 1 10 0v3M5 11h14v9H5Z', card: 'M5 3h14v18H5ZM9 15h6M9 18h6M12 6a2.500 2.500 0 1 0 0 5a2.500 2.500 0 0 0 0-5', look: 'M4 20l4-1L20 7l-3-3L5 16ZM14 7l3 3', ach: 'M7 4h10v6a5 5 0 0 1-10 0ZM7 6H4c0 3 1 5 3 5M17 6h3c0 3-1 5-3 5M12 15v3M8 21h8', set: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4v6M9 14v6', copy: 'M9 9h11v11H9ZM5 15H4V4h11v1', ok: 'M5 12l5 5L20 6' };
const btn = (text, props, ic) => h('button', props, ic && icon(I[ic]), h('span', {}, text));
/** 全螢幕的視窗：Esc、返回焦點都交給瀏覽器的 dialog。 */
function sheet(cls, label, onclose) {
  const d = h('dialog', { class: `pf ${cls}`, 'aria-label': label });
  const under = document.getElementById('app'); // 視窗蓋滿畫面，底下的首頁或牌桌先不畫，省圖層記憶體
  d.addEventListener('close', () => { d.remove(); if (!document.querySelector('dialog.pf[open]')) { under.style.visibility = ''; back?.focus?.({ preventScroll: true }); } onclose?.(); });
  const back = document.activeElement; document.body.append(d); d.showModal(); under.style.visibility = 'hidden'; return d;
}
const bar = (title, d, id) => h('header', { class: 'pf-bar' }, h('h2', {}, title), h('button', { class: 'pf-x', tid: id, 'aria-label': '關閉', onclick: () => d.close() }, icon(I.x)));
const track = (n, max) => h('span', { class: 'pf-track', role: 'img', 'aria-label': `進度 ${n} / ${max}` }, h('i', { style: `transform:scaleX(${Math.min(1, n / max).toFixed(3)})` }));

/** 還沒解鎖的東西：要做什麼、做到哪裡。 */
export function progress(p, need) {
  const t = needText(need), s = p.stats ?? {};
  if (need.level) return { text: t, n: p.level, max: need.level };
  if (need.wins) return { text: t, n: s.wins ?? 0, max: need.wins };
  if (need.games) return { text: t, n: s.games ?? 0, max: need.games };
  const a = need.ach && achievement(need.ach); return { text: t, n: a?.hidden ? 0 : p.achievements?.[need.ach]?.progress ?? 0, max: a && !a.hidden ? a.goal : 1 };
}

export function openProfile(app, profile, { editable = profile?.id === P.getProfile().id && !profile?.bot, photo = true } = {}) { // photo:false 只用小人，從排行榜點開時
  let p = profile, tab = 'card', part = 'avatar', off = null, card = null, asking = false, achGot;
  const wide = matchMedia('(min-width:820px)'), d = sheet('pf-card', editable ? '我的名片' : `${p.name}的名片`, () => { card?.stop(); off?.(); removeEventListener('resize', size); });
  const stage = h('div', { class: 'pf-stage' }), info = h('div', { class: 'pf-id' }), body = h('div', { class: 'pf-body' }), tabs = h('nav', { class: 'pf-tabs', 'aria-label': '名片選單' });
  d.append(bar(editable ? '我的名片' : '玩家名片', d, 'profile-close'), h('div', { class: 'pf-main' }, h('div', { class: 'pf-left' }, stage, info), body), tabs); if (!editable) d.classList.add('solo');
  function size() {
    const W = innerWidth, H = innerHeight, big = wide.matches, edit = !big && tab === 'look';
    const room = big ? H - 200 : edit ? H * .43 - 40 : H - (editable ? 232 : 160), u = Math.max(1.1, Math.min((big ? Math.min(W * .4, 420) : W - 62) / 100, room / 170, 4)); stage.style.setProperty('--u', `${u.toFixed(2)}px`); d.dataset.tab = tab;
  }
  /** 換上新的名片。how：進場、或只讓改到的地方動一下。 */
  function paint(how) {
    card?.stop(); const next = playerCard(p, { size: 'full', animate: how === 'enter', photo }); next.dataset.testid = 'profile-card'; stage.replaceChildren(card = next);
    if (how && how !== 'enter' && !still()) {
      const r = reel(), q = c => next.querySelector(c), sel = { avatar: '.c3-print', title: '.c3-sub', frame: '.c3-in', badges: '.c3-front-slots' }[how];
      r.run(q(sel), [{ transform: 'translateY(8px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 260 });
    }
    info.replaceChildren(h('b', { class: 'pf-tag', tid: 'profile-tag' }, p.bot ? titleOf(p) : p.tag ?? p.name), h('p', {}, p.guest ? '這位玩家還沒有戰績' : p.bot ? '電腦玩家，沒有戰績' : still() ? '按一下看戰績' : '拖一下會轉動，按一下看戰績'));
  }
  const save = (patch, how) => { p = P.updateCard(patch); paint(how); draw(); };
  const views = {
    look() {
      const u = p.unlocked, seg = [['avatar', '頭像'], ['title', '稱號'], ['frame', '名片框'], ['badges', '徽章']];
      const lockNote = need => { const g = progress(p, need); return h('span', { class: 'need' }, h('small', {}, g.text), g.max > 1 && h('span', { class: 'at' }, track(g.n, g.max), h('small', {}, `${Math.min(g.n, g.max)}/${g.max}`))); };
      const pick = (key, x, open, pic, cls) => h('button', { class: `opt ${cls}${open ? '' : ' shut'}${p[key] === x.id ? ' on' : ''}`, tid: `${key}-${x.id}`, 'aria-pressed': String(p[key] === x.id), 'aria-disabled': open ? null : 'true', onclick: () => { if (!open) return toast(`還沒解鎖：${needText(x.need)}`); if (p[key] !== x.id) save({ [key]: x.id }, key); } }, pic, h('b', {}, x.name), !open && lockNote(x.need), !open && icon(I.lock));
      const grid = {
        avatar: () => [photoRow(p.avatar), h('div', { class: 'grid g4' }, AVATARS.map(a => pick('avatar', a, true, h('img', { src: art(`${a.id}.webp`), alt: '' }), 'face')))],
        title: () => h('div', { class: 'grid g2' }, TITLES.map(t => pick('title', t, u.titles.includes(t.id), null, 'word'))),
        frame: () => h('div', { class: 'grid g2' }, FRAMES.map(t => pick('frame', t, true, h('span', { class: 'swatch' }, frame(h('span', { class: 'c3 sw-card' }), { ...p, frame: t.id }, 'small')), 'edge'))),
        badges() {
          const got = ACHIEVEMENTS.filter(a => p.achievements[a.id]?.at);
          if (!got.length) return h('div', { class: 'pf-empty' }, achievementBadge('first_game', { locked: true }), h('b', {}, '還沒有徽章'), h('p', {}, '打完一局就會拿到第一個。最多可以放三個在名片上。'));
          return [h('p', { class: 'pf-tip' }, `選最多三個放在名片上（${p.shown.length}/3）`), h('div', { class: 'grid g4' }, got.map(a => { const i = p.shown.indexOf(a.id); return h('button', { class: `opt pin${i < 0 ? '' : ' on'}`, tid: `badge-${a.id}`, 'aria-pressed': String(i >= 0), onclick: () => save({ badges: i < 0 ? [...p.shown, a.id].slice(-3) : p.shown.filter(x => x !== a.id) }, 'badges') /* 滿了就換掉最早選的那枚 */ }, achievementBadge(a.id), h('b', {}, a.name), i >= 0 && h('i', { class: 'num' }, String(i + 1))); }))];
        },
      };
      return [h('div', { class: 'pf-seg', role: 'group', 'aria-label': '要換什麼' }, seg.map(([k, t]) => h('button', { class: part === k ? 'on' : '', tid: `part-${k}`, 'aria-pressed': String(part === k), onclick: () => { part = k; draw(true); } }, t))), h('div', { class: 'pf-scroll' }, grid[part]())];
    },
    ach() {
      const has = a => !!p.achievements?.[a.id]?.at, list = [...ACHIEVEMENTS].sort((a, b) => has(b) - has(a) || a.rarity - b.rarity), n = list.filter(has).length, got = achGot ?? n > 0;
      return [h('div', { class: 'pf-seg', role: 'group', 'aria-label': '成就' }, [[true, `已拿到 ${n}`], [false, `還沒拿到 ${list.length - n}`]].map(([k, t]) => h('button', { class: got === k ? 'on' : '', tid: k ? 'ach-got' : 'ach-todo', 'aria-pressed': String(got === k), onclick: () => { achGot = k; draw(true); } }, t))), h('div', { class: 'pf-scroll' }, h('div', { class: 'ach-sum' }, h('b', {}, `${n} / ${list.length}`), track(n, list.length)), !list.some(a => has(a) === got) && h('div', { class: 'pf-empty' }, achievementBadge('first_game', { locked: true }), h('b', {}, got ? '還沒有成就' : '全部拿到了'), h('p', {}, got ? '打完一局就會拿到第一個。' : '28 個都到手，太厲害了。'.replace('28', list.length))), h('ul', { class: 'ach' }, list.filter(a => has(a) === got).map(a => {
        const x = p.achievements?.[a.id], ok = !!x?.at, secret = a.hidden && !ok;
        return h('li', { class: `r${a.rarity}${ok ? '' : ' shut'}` }, achievementBadge(a.id, { locked: !ok }), h('div', {}, h('b', {}, secret ? '隱藏成就' : a.name), h('small', { class: 'rare' }, RARITY[a.rarity]), h('p', {}, secret ? '打牌時碰到了就會解鎖' : a.desc), !ok && !secret && a.goal > 1 && h('span', { class: 'at' }, track(x?.progress ?? 0, a.goal), h('small', {}, `${x?.progress ?? 0}/${a.goal}`))), ok && icon(I.ok));
      })))];
    },
    set() {
      const code = P.recoveryCode(), show = h('output', { class: 'code-box', tid: 'recovery-code' }, '●●●●-●●●●-●●●●-●●●●'), st = P.syncState(); let seen = false;
      const input = h('input', { tid: 'recover-input', 'aria-label': '救援碼', placeholder: 'XXXX-XXXX-XXXX-XXXX', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: '24' }), msg = h('p', { class: 'pf-msg', role: 'status' });
      const back = h('button', { class: 'primary', type: 'submit', tid: 'recover' }, '找回');
      return h('div', { class: 'pf-scroll pf-set' },
        h('section', {}, h('h3', {}, '帳號'), h('p', { tid: 'account-state' }, P.account() ? `已登入 ${P.account()}。換手機時用同一組帳號密碼登入，名字、頭像和戰績就會跟過去。` : '不一定要註冊。有帳號的話，換手機登入就能接著玩。'), h('button', { tid: 'account-open', onclick: () => openAccount() }, P.account() ? '切換帳號、改密碼或登出' : '登入／註冊')),
        code ? h('section', {}, h('h3', {}, '救援碼'), h('p', {}, '換手機或清掉瀏覽器資料後，輸入這組碼就能找回名片和戰績。不要給別人看。'), show, h('div', { class: 'row' },
          btn('顯示', { tid: 'code-show', onclick: e => { seen = !seen; show.textContent = seen ? code : '●●●●-●●●●-●●●●-●●●●'; e.currentTarget.lastChild.textContent = seen ? '藏起來' : '顯示'; if (seen) P.markCodeSaved(); } }),
          btn('複製', { tid: 'code-copy', onclick: async () => { try { await navigator.clipboard.writeText(code); P.markCodeSaved(); say('已複製救援碼'); } catch { show.textContent = code; seen = true; say('請長按救援碼來複製'); } } }, 'copy'))) : h('section', {}, h('h3', {}, '救援碼'), h('p', {}, '這台裝置是用帳號登入的，看不到救援碼。沒抄過的話，請把密碼記好。')),
        h('section', {}, h('h3', {}, '找回以前的名片'), h('p', {}, '輸入舊的救援碼。這台裝置現在的名片會被換掉。'), h('form', { class: 'row', onsubmit: async e => { e.preventDefault(); if (input.value.replace(/[^a-z0-9]/gi, '').length !== 16) { msg.textContent = '救援碼是 16 個英文和數字'; return; } back.disabled = true; msg.textContent = '找名片中…'; const r = await P.recover(input.value).catch(() => ({ ok: false, error: '現在連不上，等一下再試' })); back.disabled = false; if (!r.ok) { msg.textContent = /連不上/.test(r.error) ? '現在連不上，等一下再試' : r.error; return; } p = r.profile; tab = 'card'; paint('enter'); draw(true); say('找回名片了'); } }, input, back), msg),
        h('section', {}, h('div', { class: 'pf-sw' }, h('div', {}, h('h3', {}, '不上排行榜'), h('p', {}, '戰績照樣會記，只是別人在排行榜看不到你。')), h('button', { class: `sw${p.hide ? ' on' : ''}`, role: 'switch', tid: 'hide-me', 'aria-checked': String(!!p.hide), 'aria-label': '不上排行榜', onclick: () => { p = P.updateCard({ hide: !p.hide }); draw(); } }, h('i', {})))),
        h('p', { class: 'pf-sync' }, st.pending ? `有 ${st.pending} 局戰績還沒上傳，連上網會自動補送。` : st.saved ? '戰績已經存到雲端。' : '打完第一局後，戰績會存到雲端。'),
        h('section', { class: 'danger-zone' }, h('h3', {}, '刪除我的資料'), asking ? [h('p', {}, `${P.account() ? '帳號、頭像照片、' : ''}名片、戰績、成就都會刪掉，救援碼也會失效，沒辦法復原。雲端的每日備份會在之後幾次更新時陸續覆蓋掉。`), h('div', { class: 'row' }, h('button', { tid: 'delete-no', onclick: () => { asking = false; draw(); } }, '不刪了'), h('button', { class: 'danger', tid: 'delete-yes', onclick: async e => { e.currentTarget.disabled = true; const r = await P.deleteMe().catch(() => ({ ok: false, error: '現在連不上，等一下再試' })); asking = false; if (!r.ok) { draw(); return say(r.error); } setPhoto(null); p = P.getProfile(); tab = 'card'; paint('enter'); draw(true); say('資料都刪掉了'); } }, '全部刪除'))] : [h('p', {}, '把雲端和這台裝置上的名片、戰績、成就全部刪掉。'), h('button', { tid: 'delete-me', onclick: () => { asking = true; draw(); } }, '刪除我的資料')]));
    },
  };
  let sayTimer; const note = h('p', { class: 'pf-toast', role: 'status' }); d.append(note);
  function say(t) { note.textContent = t; note.classList.add('on'); clearTimeout(sayTimer); sayTimer = setTimeout(() => note.classList.remove('on'), 2200); } // 視窗在最上層，一般的 toast 會被蓋住
  const toast = say;
  function draw(top) {
    if (wide.matches && tab === 'card' && editable) tab = 'look'; size();
    const list = [['card', '名片', 'card'], ['look', '換造型', 'look'], ['ach', '成就', 'ach'], ['set', '設定', 'set']], keep = !top && body.querySelector('.pf-scroll')?.scrollTop, focus = document.activeElement?.dataset?.testid;
    if (editable) tabs.replaceChildren(...list.map(([k, t, i]) => h('button', { class: tab === k ? 'on' : '', tid: `tab-${k}`, 'aria-current': tab === k ? 'page' : null, onclick: () => { if (tab === k) return; tab = k; asking = false; draw(true); } }, icon(I[i]), t)));
    body.replaceChildren(...(tab === 'card' || !editable ? [] : [views[tab]()].flat())); if (keep) body.querySelector('.pf-scroll').scrollTop = keep;
    for (const s of body.querySelectorAll('.swatch')) for (const k of ['--img', '--bg']) s.style.setProperty(k, card?.style.getPropertyValue(k) ?? '');
    if (focus) d.querySelector(`[data-testid="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
  }
  dropZone(d, () => (editable ? [stage, body.querySelector('.ph-row')] : []), t => { const err = body.querySelector('.ph-err'); if (err) err.textContent = t; else if (t) say(t); });
  addEventListener('resize', size); const flip = () => draw(); wide.addEventListener?.('change', flip);
  if (editable) { const stop = P.onChange(n => { if (JSON.stringify(n) !== JSON.stringify(p)) { p = n; paint(); if (!d.contains(document.activeElement) || document.activeElement.tagName !== 'INPUT') draw(); } }); off = () => { stop(); wide.removeEventListener?.('change', flip); }; }
  draw(); paint('enter'); if (editable) P.wake(); return d;
}

// ---- 排行榜：依勝場排序，同分看勝率 ----
const score = p => `${p.stats.wins} 勝　${p.stats.games ? `${p.stats.winRate}%` : '－'}`;
export function openLeaderboard(app) {
  const d = sheet('pf-board', '排行榜'), body = h('div', { class: 'pf-scroll', tid: 'leaderboard-body' }), foot = h('footer', { class: 'lb-me' });
  d.append(bar('排行榜', d, 'leaderboard-close'), body, foot);
  const open = p => () => openProfile(app, p, { editable: false, photo: false });
  const state = (pic, title, text, act) => h('div', { class: 'pf-empty big' }, h('span', { class: 'who' }, pic.map(a => avatar(a))), h('b', {}, title), h('p', {}, text), act);
  function me(row) {
    const p = P.getProfile(), rank = row?.rank ?? p.rank, text = p.hide ? '你選了不上排行榜' : rank ? null : '和其他真人打完一局就會上榜';
    foot.replaceChildren(h('p', {}, text ?? `你的名次${p.total ? `（共 ${p.total} 人）` : ''}`), h('button', { class: 'lb-row', tid: 'my-rank', 'aria-label': `我的名片${rank ? `，第 ${rank} 名` : ''}`, onclick: () => openProfile(app, P.getProfile(), { editable: true }) }, playerCard(p, { size: 'banner', no: p.hide || !rank ? undefined : rank, extra: score(p), photo: false })));
  }
  async function load() {
    me(); body.setAttribute('aria-busy', 'true');
    body.replaceChildren(h('p', { class: 'sr', role: 'status' }, '排行榜讀取中'), h('div', { class: 'rk-list wait', 'aria-hidden': 'true' }, Array.from({ length: 6 }, () => h('span', { class: 'ghost' }))));
    const r = await P.fetchLeaderboard().catch(() => ({ ok: false, error: '排行榜暫時讀不到，等一下再試' })); if (!d.isConnected) return; body.removeAttribute('aria-busy');
    if (!r.ok) return body.replaceChildren(state(['a4'], '現在連不上排行榜', '檢查一下網路再試。連不上也能照常打牌，戰績會先記在這台裝置。', h('button', { class: 'primary', tid: 'lb-retry', onclick: load }, '再試一次')));
    if (!r.rows.length) return body.replaceChildren(state(['a2', 'a3', 'a7'], '榜上還沒有人', '找朋友打一局，第一名就是你們其中一個。只有兩位以上真人的牌局才算。'));
    const row = p => h('li', {}, h('button', { class: `lb-row${p.me ? ' me' : ''}`, tid: p.rank <= 3 ? `top-${p.rank}` : null, 'aria-label': `第 ${p.rank} 名，${p.name}，${p.stats.wins} 勝，勝率 ${p.stats.winRate}%`, onclick: open(p) }, playerCard(p, { size: 'banner', no: p.rank, extra: score(p), photo: false, width: Math.min(innerWidth, 640) - 28 }))), rows = h('ol', { class: 'rk-list' });
    const rest = r.rows.slice(); me(r.rows.find(x => x.me));
    body.replaceChildren(rows);
    const more = () => { if (!d.isConnected || !rest.length) return; rows.append(...rest.splice(0, 4).map(row)); requestAnimationFrame(more); }; more(); // 一次畫幾列，長名單不會卡住
    if (!still()) { const v = reel(); [...body.querySelectorAll('.rk-list li')].slice(0, 8).forEach((el, i) => v.run(el, [{ transform: 'translateY(10px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 240, delay: i * 40 })); }
  }
  load(); return d;
}

// ---- 升級、解鎖成就 ----
let queue = Promise.resolve();
/** result 是 applyReport 的回傳值。依序演出，全部結束才 resolve；按一下通知就跳到下一個。 */
export function celebrate(result) { return queue = queue.then(() => run(result)).catch(() => {}); }
async function run(r) {
  if (!r) return; const sign = n => (n > 0 ? `+${n}` : String(n)), p = r.profile;
  if (r.xpGain) await notice({ cls: 'xp', pic: h('b', { class: 'cb-lv' }, String(p.level)), title: `經驗 ${sign(r.xpGain)}`, text: p.xp >= p.xpNext ? '已滿級' : `再 ${p.xpNext - p.xp} 經驗升級`, bar: p.xp / p.xpNext, ms: 1500 });
  if (r.levelUp) await notice({ cls: 'lvup', pic: h('b', { class: 'cb-lv' }, String(r.levelUp.to)), title: '升級了！', text: `等級 ${r.levelUp.from} 升到 ${r.levelUp.to}`, ms: 1900 });
  for (const id of r.unlocked ?? []) { const a = achievement(id); if (a) await notice({ cls: `r${a.rarity}`, pic: achievementBadge(id), title: a.name, text: a.desc, tag: `解鎖${RARITY[a.rarity]}成就`, ms: 1900 + a.rarity * 150 }); }
  const it = r.items ?? {}, names = [[TITLES, it.titles, '稱號']].flatMap(([all, ids, k]) => (ids ?? []).map(id => `${k}「${all.find(x => x.id === id)?.name}」`));
  if (names.length) await notice({ cls: 'gift', pic: icon(I.look), title: '可以換新造型了', text: names.slice(0, 2).join('、') + (names.length > 2 ? `，還有 ${names.length - 2} 個` : ''), ms: 2300 });
}
/** 從上方滑入的一條通知。只有通知本身接得到點擊，其他地方照常操作。 */
function notice({ cls, pic, title, text, tag, bar: pct, ms }) {
  return new Promise(done => {
    const el = h('button', { class: `cb ${cls}`, tid: 'celebrate', 'aria-label': `${tag ? `${tag}：` : ''}${title}。${text}。按一下跳過` }, h('span', { class: 'cb-pic' }, pic), h('span', { class: 'cb-txt' }, tag && h('small', { class: 'cb-tag' }, tag), h('b', {}, title), h('small', {}, text), pct !== undefined && h('span', { class: 'pf-track' }, h('i', { style: `transform:scaleX(${Math.min(1, pct).toFixed(3)})` }))));
    const root = h('div', { class: 'cb-root', role: 'status' }, el), r = reel(), calm = still(); document.body.append(root); let timer, out = false;
    const end = () => { clearTimeout(timer); r.stop(); root.remove(); done(); };
    const leave = () => { if (out) return end(); out = true; clearTimeout(timer); if (calm || still()) return end(); r.run(el, [{ transform: 'none', opacity: 1 }, { transform: 'translateY(-16px)', opacity: 0 }], { duration: 180, fill: 'both' }); timer = setTimeout(end, 190); };
    el.onclick = leave; timer = setTimeout(leave, ms); if (calm) return;
    r.run(el, [{ transform: 'translateY(-16px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 240 });
  });
}
