import { h, mount, toast } from './dom.js';
import { card, back, face, tone, cardName, rankText, sortHand } from './cards.js';
import { roomBar, statusBar, memberList } from './lobby.js';
import { showCurrent } from './rules.js';
import { jokerText, legalReason, reading, suggest } from '../engine/bigtwo.js';

function handEl(app, v) {
  const cards = sortHand(v.hand, v.game, app.sort), W = Math.min(innerWidth, 1000) - 32, wide = innerWidth >= 700;
  const cw = wide ? 78 : 58, min = wide ? 36 : 30, per = Math.max(1, Math.floor((W - cw) / min) + 1), rows = Math.ceil(cards.length / per) || 1, size = Math.ceil(cards.length / rows);
  return h('div', { class: 'hand', role: 'group', 'aria-label': `你的手牌，${cards.length} 張` }, Array.from({ length: rows }, (_, r) => {
    const row = cards.slice(r * size, (r + 1) * size), step = row.length > 1 ? Math.min(cw * .72, (W - cw) / (row.length - 1)) : cw;
    return h('div', { class: 'hand-row', style: `--step:${step}px` }, row.map((id, i) => {
      const x = i - (row.length - 1) / 2, on = app.selected.has(id);
      return h('button', { tid: 'hand-card', 'data-card': id, class: `card ${tone(id)}${on ? ' on' : ''}`, 'aria-pressed': String(on), 'aria-label': cardName(id), style: `--r:${x * .9}deg;--y:${x * x * .45}px`,
        onclick: () => { on ? app.selected.delete(id) : app.selected.add(id); app.render(); } }, ...face(id));
    }));
  }));
}
function seats(app, v, name) {
  const n = v.counts.length;
  return h('ol', { class: 'seats' }, Array.from({ length: n - 1 }, (_, k) => (v.me + k + 1) % n).map(i => {
    const m = app.lobby.members.find(x => x.pid === app.lobby.seats[i]), turn = v.phase === 'playing' && v.turn === i && !v.window;
    return h('li', { class: `${turn ? 'turn' : ''}${m?.connected ? '' : ' off'}`, 'aria-current': turn ? 'true' : null }, h('b', {}, name(i)), v.dealer === i && h('small', { class: 'dealer', tid: 'dealer' }, '發牌者'), h('span', { class: 'left' }, String(v.counts[i]), h('small', {}, '張')),
      h('small', {}, !m?.connected ? '斷線，稍後代打' : turn ? '輪到他們' : v.passed?.[i] ? '不出' : ''));
  }));
}
function middle(app, v, name) {
  if (v.game === 'bigtwo') return [v.table
    ? [h('p', {}, `${name(v.table.player)}出了${v.table.combo?.label || ''}`), h('div', { class: 'played' }, v.table.cards.map(c => card(c))), v.table.as && h('p', { tid: 'joker-as' }, jokerText(v.table.as))]
    : h('p', { class: 'big' }, v.turn === v.me ? '你先出，什麼牌型都可以' : `等${name(v.turn)}領出`),
    v.notices?.length > 0 && h('ul', { class: 'notices', tid: 'notices' }, v.notices.map(x => h('li', {}, x.text.replace(/\{p(\d+)\}/g, (_, i) => name(+i)))))];
  const p = v.lastPlay, r = v.reveal;
  return [
    r && h('div', { class: `reveal ${r.honest ? 'honest' : 'lie'}` }, h('p', { class: 'big' }, r.honest ? `${name(r.player)}說的是真的` : `${name(r.player)}在吹牛！`), h('div', { class: 'played' }, r.cards.map(c => card(c))), h('p', {}, r.loser === null || r.loser === undefined ? '' : `${name(r.loser)}收牌`)),
    !r && p && [h('p', {}, `${name(p.player)}說`), h('p', { class: 'claim' }, `${p.count} 張 ${rankText(p.claim)}`)],
    !r && !p && h('p', { class: 'big' }, v.turn === v.me ? '你先出，選牌再喊點數' : `等${name(v.turn)}先出`),
    h('div', { class: 'pile' }, v.pile > 0 && Array.from({ length: Math.min(5, v.pile) }, back), h('span', {}, `桌上 ${v.pile} 張`)),
    v.window && h('div', { class: 'timer' }, h('i', {}), h('span', {})),
  ];
}
function controls(app, v) {
  const act = action => app.send({ t: 'act', action }), sel = [...app.selected], mine = v.turn === v.me;
  const pass = h('button', { tid: 'pass', disabled: !mine || !v.canPass || !!v.window, onclick: () => act({ type: 'pass' }) }, v.game === 'bluff' ? '跳過' : '不出');
  const sort = h('button', { class: 'plain', onclick: () => { app.sort = app.sort === 'rank' ? 'suit' : 'rank'; app.render(); } }, app.sort === 'rank' ? '改依花色排' : '改依點數排');
  if (v.game === 'bigtwo') {
    const why = !mine ? '還沒輪到你' : !sel.length ? '輪到你了，請選牌' : legalReason(v, sel), as = why ? '' : jokerText(reading(v, sel)?.as);
    return [h('p', { class: 'why', role: 'status' }, why || (as ? `可以出，${as}` : '可以出')), h('div', { class: 'row' }, sort,
      h('button', { tid: 'hint', disabled: !mine, onclick: () => { const s = suggest(v); app.selected = new Set(s || []); app.render(); if (!s) toast('沒有能出的牌，可以按「不出」'); } }, '提示'), pass,
      h('button', { tid: 'play', class: 'primary', disabled: !!why, onclick: () => act({ type: 'play', cards: sel }) }, sel.length ? `出 ${sel.length} 張` : '出牌'))];
  }
  if (v.window) {
    const trusted = v.window.trusted?.includes(v.me);
    return [h('p', { class: 'why', role: 'status' }, v.canChallenge && !trusted ? '你相信嗎？' : v.window.player === v.me ? '看有沒有人要抓你' : trusted ? '你選擇相信，等其他人' : '等其他人決定'),
      v.canChallenge && !trusted && h('div', { class: 'row duel' }, h('button', { tid: 'trust', onclick: () => act({ type: 'trust' }) }, '相信'), h('button', { tid: 'challenge', class: 'danger', onclick: () => act({ type: 'challenge' }) }, '抓！'))];
  }
  const claims = v.allowedClaims || [];
  if (!claims.includes(app.claim)) app.claim = claims.length === 1 ? claims[0] : null;
  const why = !mine ? '還沒輪到你' : !sel.length ? '輪到你了，選幾張蓋著出' : !app.claim ? '選一個要喊的點數' : `會喊「${sel.length} 張 ${rankText(app.claim)}」`;
  return [h('p', { class: 'why', role: 'status' }, why),
    mine && h('div', { class: 'claims', role: 'group', 'aria-label': '要喊的點數' }, claims.map(c => h('button', { tid: `claim-${c}`, class: c === app.claim ? 'on' : '', 'aria-pressed': String(c === app.claim), onclick: () => { app.claim = c; app.render(); } }, rankText(c)))),
    h('div', { class: 'row' }, sort, pass, h('button', { tid: 'play', class: 'primary', disabled: !mine || !sel.length || !app.claim, onclick: () => act({ type: 'play', cards: sel, claim: app.claim }) }, '蓋牌出'))];
}
function over(app, v, name) {
  const r = v.result, host = app.lobby.me === app.lobby.hostId, order = r.scores.map((_, i) => i).sort((a, b) => r.delta[b] - r.delta[a]);
  return h('section', { class: 'over' }, h('h1', {}, r.winner === v.me ? '你贏了' : `${name(r.winner)}贏了`),
    h('table', {}, h('thead', {}, h('tr', {}, ['玩家', '這局', '累計'].map(t => h('th', {}, t)))), h('tbody', {}, order.map(i => h('tr', {}, h('th', {}, name(i)), h('td', {}, `${r.delta[i] > 0 ? '+' : ''}${r.delta[i]}`), h('td', {}, String(r.scores[i])))))),
    r.hands && h('details', {}, h('summary', {}, '看大家剩的牌'), order.filter(i => r.hands[i]?.length).map(i => h('div', {}, h('p', {}, name(i)), h('div', { class: 'played small' }, sortHand(r.hands[i], v.game, 'rank').map(c => card(c)))))),
    host ? h('div', { class: 'row' }, h('button', { tid: 'revote', onclick: () => app.send({ t: 'revote' }) }, '重新投票'), h('button', { tid: 'rematch', class: 'primary', onclick: () => app.send({ t: 'rematch' }) }, '再來一局')) : h('p', {}, '等房主決定再來一局，或重新投票。'));
}
export function renderTable(app) {
  const v = app.view, e = app.engines.find(x => x.id === v.game), name = i => app.seatName(i);
  for (const c of app.selected) if (!v.hand.includes(c)) app.selected.delete(c);
  const mine = v.phase === 'playing' && v.turn === v.me && !v.window;
  mount(roomBar(app), statusBar(app), h('main', { class: `table${mine ? ' my-turn' : ''}` }, seats(app, v, name),
    h('section', { class: 'cloth felt' }, v.phase === 'over' ? over(app, v, name) : middle(app, v, name)),
    h('div', { class: 'under' }, h('ul', { class: 'log', 'aria-live': 'polite' }, app.log.slice(-2).map(t => h('li', {}, t))), h('button', { class: 'plain', onclick: () => showCurrent(e, app.lobby.rules) }, '本局規則')),
    app.lobby.me === app.lobby.hostId && v.phase === 'playing' && !v.window && v.turn !== v.me && h('button', { tid: 'nudge', class: 'nudge', hidden: performance.now() < app.nudgeAt, onclick: () => app.send({ t: 'nudge' }) }, `幫 ${name(v.turn)} 代打這一手`),
    v.phase === 'playing' ? [v.dealer === v.me && h('p', { class: 'dealer mine', tid: 'dealer' }, '你是這局的發牌者'), handEl(app, v), h('section', { class: 'controls' }, controls(app, v))] : memberList(app)));
  app.paintTimer();
}
