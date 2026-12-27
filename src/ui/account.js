// 登入、註冊、切換帳號、忘記密碼、改密碼、登出。帳號是選用的，不登入一樣能玩。密碼只交給 profile.js 送出，不留在任何地方。
import { h, dialog, closeDialog } from './dom.js';
import * as P from '../profile.js';
import { avatar } from './avatars.js';
import { myPhoto, setPhoto } from './photo.js';
import { passwordProblem, userProblem } from '../account.js';

const field = (label, props, hint) => { const el = h('input', { autocapitalize: 'none', spellcheck: 'false', required: true, ...props }); return { el, box: h('label', {}, label, hint && h('small', {}, hint), el) }; };
const userField = hint => field('帳號', { tid: 'ac-user', name: 'username', autocomplete: 'username', maxlength: '16' }, hint);
const pwField = (label, tid, auto, hint) => field(label, { tid, type: 'password', name: tid, autocomplete: auto, maxlength: '100' }, hint);
const showBox = (...f) => h('label', { class: 'ac-check' }, h('input', { type: 'checkbox', tid: 'ac-show', onchange: e => { for (const x of f) x.el.type = e.target.checked ? 'text' : 'password'; } }), '顯示密碼');
const NEW = '至少 8 個字。不要用你其他網站的密碼';

/** 在房間裡不能換帳號，不然這局的戰績會算到別人身上。career.js 接上。 */
let playing = () => false; export const whenPlaying = fn => { playing = fn; };
const wear = r => { if (r.ok && r.photo !== undefined && r.photo !== myPhoto()) setPhoto(r.photo); return r; }; // 頭像照片跟著帳號走

/** 已經登入時開 'in'、'new'，就是再加一個帳號，現在的會留著。 */
export function openAccount(view = P.account() ? 'mine' : P.hasRecord() ? 'new' : 'in') {
  const msg = h('p', { class: 'ac-msg', role: 'alert', tid: 'ac-msg' }), say = t => { msg.textContent = t; if (t) msg.scrollIntoView?.({ block: 'nearest' }); }; // 小螢幕上訊息可能在捲動範圍外
  /** 表單：先檢查，再送出；送出時按鈕停用，才不會連送兩次。 */
  const form = (kids, button, check, go) => {
    const b = h('button', { class: 'primary', type: 'submit', tid: 'ac-go' }, button);
    return h('form', { class: 'ac', onsubmit: async e => {
      e.preventDefault(); if (b.disabled) return; const why = check(); if (why) return say(why); b.disabled = true; say(''); b.textContent = '處理中…';
      const r = await go().catch(() => ({ ok: false, error: '現在連不上，等一下再試' })); b.disabled = false; b.textContent = button; if (r && !r.ok) say(r.error);
    } }, kids, msg, b);
  };
  const tabs = () => h('div', { class: 'tabs', role: 'group' }, [['in', '登入'], ['new', '註冊']].map(([k, t]) => h('button', { type: 'button', tid: `ac-tab-${k}`, class: view === k ? 'primary' : '', 'aria-pressed': String(view === k), onclick: () => openAccount(k) }, t)));
  const done = (title, text) => dialog(title, h('p', { tid: 'ac-done' }, text), h('button', { class: 'primary', tid: 'ac-close', style: 'width:100%', onclick: closeDialog }, '好'));
  // 這台裝置已經有戰績：講清楚會換掉、不合併，並先給救援碼
  const swap = () => {
    if (P.account() || !P.hasRecord()) return null; const p = P.getProfile(), n = p.stats.games + p.stats.solo.games, ok = h('input', { type: 'checkbox', tid: 'ac-swap' });
    return { ok, box: h('div', { class: 'ac-warn' }, h('p', {}, h('b', {}, `這台裝置現在有「${p.name || '玩家'}」的 ${n} 局戰績。`)), h('p', {}, '登入後會換成那個帳號的戰績，兩份不會合併。'), p.saved ? [h('p', {}, '想留著現在這份，先抄下它的救援碼：'), h('p', { class: 'rescue', tid: 'ac-code' }, P.recoveryCode())] : h('p', {}, '現在這份還沒存到雲端，換掉就找不回來。'), h('label', { class: 'ac-check' }, ok, p.saved ? '抄好了，或不要這份了' : '我不要這份了')) };
  };
  // 記住的其他帳號：按一下就換過去。s 是上面那段警告，有的話要先勾選
  const others = s => {
    const all = P.savedAccounts(); if (!all.length) return null;
    const rows = all.map(a => h('li', {}, h('button', { type: 'button', class: 'ac-pick', tid: `ac-to-${a.account}`, 'aria-label': `切換到 ${a.name || '玩家'}，帳號 ${a.account}`, onclick: async e => {
      if (s && !s.ok.checked) return say('先勾選下面那一格，確認要換掉現在的戰績'); const el = e.currentTarget, off = on => { for (const b of el.closest('ul').querySelectorAll('button')) b.disabled = on; };
      off(true); say('切換中…'); const r = wear(await P.switchAccount(a.id, myPhoto()).catch(() => ({ ok: false, error: '現在連不上，等一下再試' }))); off(false);
      if (r.ok) return done('切換好了', `現在是「${r.profile.name || '玩家'}」，帳號 ${P.account()}。`);
      if (r.code) openAccount(P.account() ? 'mine' : 'in'); tell(r.error);
    } }, avatar(a.avatar), h('span', {}, h('b', {}, a.name || '玩家'), h('small', {}, a.account))), h('button', { type: 'button', class: 'plain', tid: `ac-drop-${a.account}`, 'aria-label': `移除帳號 ${a.account}`, onclick: () => drop(a) }, '移除')));
    return h('section', { class: 'ac-others' }, h('h3', {}, '切換帳號'), h('ul', {}, rows));
  };
  const tell = t => { const m = document.querySelector('#dialog [data-testid="ac-msg"]'); if (m) { m.textContent = t; m.scrollIntoView({ block: 'nearest' }); } }; // 重畫之後訊息要寫到新的那一行
  const drop = a => dialog('移除這個帳號？', h('div', { class: 'ac' }, h('p', {}, `${a.account} 的戰績還在雲端，之後用帳號密碼登入就會回來。`), a.code && [h('p', {}, '移除後這台裝置就看不到它的救援碼了。忘記密碼時要靠它，先抄下來：'), h('p', { class: 'rescue', tid: 'ac-code' }, a.code)],
    h('div', { class: 'row' }, h('button', { onclick: () => openAccount() }, '先不要'), h('button', { class: 'primary', tid: 'ac-drop-yes', onclick: () => { P.forgetAccount(a.id); openAccount(P.account() ? 'mine' : 'in'); } }, '移除'))));
  const adding = !!P.account(), staying = () => adding && h('p', { tid: 'ac-staying' }, `現在的帳號 ${P.account()} 會留在這台裝置，之後按一下就能切回來。`), back = () => adding && h('button', { class: 'plain', tid: 'ac-back', onclick: () => openAccount('mine') }, '回到我的帳號');
  const views = {
    in() {
      const u = userField(), p = pwField('密碼', 'ac-pw', 'current-password'), s = swap(), o = adding || playing() ? null : others(s);
      dialog(adding ? '登入其他帳號' : '登入', h('div', { class: 'ac' }, tabs(), staying(), o, o && h('h3', {}, '用帳號密碼登入'), form([u.box, p.box, showBox(p), s?.box], '登入', () => (userProblem(u.el.value) ? '帳號是 3 到 16 個英文、數字或底線' : !p.el.value ? '請輸入密碼' : s && !s.ok.checked ? '先勾選上面那一格，確認要換掉現在的戰績' : ''),
        async () => { const r = wear(await P.login(u.el.value, p.el.value, myPhoto())); if (r.ok) done('登入好了', `歡迎回來，${r.profile.name || P.account()}。戰績已經接到這台裝置。`); return r; }), h('button', { class: 'plain', tid: 'ac-forgot', onclick: () => openAccount('lost') }, '忘記密碼'), back()));
    },
    new() {
      if (adding) return another();
      const u = userField('3 到 16 個英文、數字或底線，不會公開'), p = pwField('密碼', 'ac-pw', 'new-password', NEW);
      dialog('註冊', h('div', { class: 'ac' }, tabs(), h('p', {}, P.hasRecord() ? '現在的戰績會存進這個帳號，換手機登入就能接著玩。' : '註冊後，換手機登入就能接著玩。不用留 email 或電話。'), form([u.box, p.box, showBox(p)], '註冊', () => userProblem(u.el.value) || passwordProblem(p.el.value, u.el.value),
        async () => { const r = await P.register(u.el.value, p.el.value); if (r.ok) safe('註冊好了', `帳號是 ${P.account()}。`); return r; })));
    },
    lost() {
      const c = field('救援碼', { tid: 'ac-rescue', autocomplete: 'off', maxlength: '24', placeholder: 'XXXX-XXXX-XXXX-XXXX' }, '你抄下來的那 16 個字'), p = pwField('新密碼', 'ac-pw', 'new-password', NEW), s = swap();
      dialog('忘記密碼', h('div', { class: 'ac' }, h('p', {}, '用救援碼設一組新密碼。其他裝置都會登出。'), form([c.box, p.box, showBox(p), s?.box], '改密碼並登入', () => (c.el.value.replace(/[^a-z0-9]/gi, '').length !== 16 ? '救援碼是 16 個英文和數字' : passwordProblem(p.el.value) || (s && !s.ok.checked ? '先勾選上面那一格，確認要換掉現在的戰績' : '')),
        async () => { const r = wear(await P.resetPassword(c.el.value, p.el.value, myPhoto())); if (r.ok) done('密碼改好了', `已經登入 ${P.account()}。`); return r; }), h('button', { class: 'plain', onclick: () => openAccount('in') }, '回到登入')));
    },
    mine() {
      dialog('我的帳號', h('div', { class: 'ac' }, h('p', { tid: 'ac-name' }, '已登入 ', h('b', {}, P.account())),
        playing() ? h('p', { tid: 'ac-playing' }, '在房間裡不能切換帳號，請先離開房間。') : [others(), msg, P.accountsFull() ? h('p', {}, '這台裝置記住的帳號滿了，要加新的請先移除一個。') : h('button', { class: 'primary', tid: 'ac-add', onclick: () => openAccount('in') }, P.savedAccounts().length ? '登入其他帳號' : '切換帳號')],
        h('button', { tid: 'ac-change', onclick: () => openAccount('change') }, '改密碼'), h('button', { tid: 'ac-logout', onclick: () => openAccount('out') }, '登出')));
    },
    change() {
      const me = h('input', { type: 'text', name: 'username', autocomplete: 'username', value: P.account(), hidden: true, readonly: true }), a = pwField('現在的密碼', 'ac-old', 'current-password'), b = pwField('新密碼', 'ac-pw', 'new-password', NEW);
      dialog('改密碼', h('div', { class: 'ac' }, h('p', {}, '改好之後，其他裝置都會登出。'), form([me, a.box, b.box, showBox(a, b)], '改密碼', () => (!a.el.value ? '請輸入現在的密碼' : passwordProblem(b.el.value, P.account())),
        async () => { const r = await P.changePassword(a.el.value, b.el.value); if (r.ok) done('密碼改好了', '其他裝置已經登出。'); else if (!P.account()) done('已登出', '這個帳號在別的裝置改過密碼，請重新登入。'); return r; })));
    },
    out() {
      const code = P.recoveryCode(), go = h('button', { class: 'primary', tid: 'ac-out-yes' }, '登出');
      go.onclick = async () => {
        go.disabled = true; say('正在存戰績…'); const r = await P.logout(go.dataset.force === '1').catch(() => ({ ok: false, pending: 1 })); go.disabled = false;
        if (r.ok) return done('登出了', '這台裝置現在是新的玩家。要接回戰績，再登入就好。');
        say('有戰績還沒存到雲端，現在登出會不見。連上網再試，或按「還是要登出」。'); go.dataset.force = '1'; go.textContent = '還是要登出';
      };
      dialog('要登出嗎？', h('div', { class: 'ac' }, h('p', {}, `戰績留在帳號 ${P.account()} 裡，再登入就會回來。`), P.savedAccounts().length > 0 && h('p', {}, '只會登出這一個，這台裝置記住的其他帳號還在。'), code && [h('p', {}, '登出後這台裝置就看不到救援碼了。忘記密碼時要靠它，先抄下來：'), h('p', { class: 'rescue', tid: 'ac-code' }, code)], msg, h('div', { class: 'row' }, h('button', { onclick: closeDialog }, '先不要'), go)));
    },
  };
  function another() {
    const n = field('名字', { tid: 'ac-name-new', name: 'nickname', autocomplete: 'off', maxlength: '10' }, '會上排行榜，建議用綽號'), u = userField('3 到 16 個英文、數字或底線，不會公開'), p = pwField('密碼', 'ac-pw', 'new-password', NEW);
    dialog('註冊新帳號', h('div', { class: 'ac' }, tabs(), staying(), h('p', {}, '新帳號的戰績從零開始。'), form([n.box, u.box, p.box, showBox(p)], '註冊', () => (!n.el.value.trim() ? '請輸入名字' : userProblem(u.el.value) || passwordProblem(p.el.value, u.el.value)),
      async () => { const r = wear(await P.registerAnother(u.el.value, p.el.value, n.el.value, myPhoto())); if (r.ok) safe('註冊好了', `現在是新帳號 ${P.account()}。`); return r; }), back()));
  }
  function safe(title, text) {
    const code = P.recoveryCode(); if (!code) return done(title, text);
    dialog(title, h('div', { class: 'ac' }, h('p', { tid: 'ac-done' }, text), h('p', {}, '忘記密碼時，只能用這組救援碼找回，請抄下來：'), h('p', { class: 'rescue', tid: 'ac-code' }, code), h('button', { class: 'primary', tid: 'ac-close', onclick: () => { P.markCodeSaved(); closeDialog(); } }, '抄好了')));
  }
  views[view]();
}
