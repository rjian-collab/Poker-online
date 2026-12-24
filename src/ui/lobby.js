import { h, mount, toast, dialog } from './dom.js';
import { showGuide, summary } from './rules.js';
export function shareLink(code) { const u = new URL(location.href); u.searchParams.set('room', code); u.hash = ''; return u.href; }
async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast('已複製連結'); } catch { dialog('邀請連結', h('p', {}, '請長按選取後複製：'), h('p', { class: 'link' }, text)); }
}
async function qr(code) {
  const c = h('canvas', { role: 'img', 'aria-label': '邀請連結 QR code' });
  dialog(`房號 ${code}`, h('div', { class: 'qr' }, c, h('p', {}, '用手機相機掃描就能進房。')));
  try { const Q = (await import('qrcode')).default; await Q.toCanvas(c, shareLink(code), { width: 240, margin: 2 }); } catch { toast('QR code 產生失敗，請改用複製連結'); }
}
export function roomBar(app) {
  const code = app.lobby.code;
  return h('header', { class: 'bar' }, h('strong', { class: 'code', tid: 'room-code' }, code),
    h('button', { class: 'plain', onclick: () => copy(shareLink(code)) }, '複製連結'), h('button', { class: 'plain', onclick: () => qr(code) }, 'QR code'),
    h('button', { class: 'plain', onclick: () => app.leave() }, '離開'));
}
// 小字說明目前走哪條線
function netText(n) {
  const safe = '，資料已加密，經公開伺服器轉送';
  if (!n.host) return n.via === 'relay' ? `連線：備援線路${safe}` : '連線：直連';
  const used = [n.direct && `${n.direct} 人直連`, n.relay && `${n.relay} 人走備援線路`].filter(Boolean).join('、');
  return used ? `連線：${used}${n.relay ? safe : ''}` : `可用線路：${[n.canDirect && '直連', n.canRelay && '備援線路'].filter(Boolean).join('、')}`;
}
export const statusBar = app => app.status.state !== 'ok' ? h('p', { class: 'status', role: 'alert' }, app.status.text)
  : app.status.net && h('p', { class: 'net', tid: 'net' }, netText(app.status.net));
export function memberList(app) {
  const l = app.lobby, host = l.me === l.hostId;
  return h('ul', { class: 'members' }, l.members.filter(m => !m.gone).map(m => h('li', { class: m.connected ? '' : 'off' },
    h('b', {}, m.name), h('span', {}, [m.pid === l.me && '你', m.pid === l.hostId && '房主', !m.connected ? '斷線中' : l.phase === 'lobby' && (m.ready ? '投好了' : '投票中')].filter(Boolean).join('、')),
    host && m.pid !== l.me && h('button', { class: 'plain', 'aria-label': `移出 ${m.name}`, onclick: () => { if (confirm(`要把 ${m.name} 移出房間嗎？`)) app.send({ t: 'kick', pid: m.pid }); } }, '移出'))));
}
function choice(app, { tid, key, value, label, help, t }) {
  const l = app.lobby, who = t.voters[value] || [], mine = who.includes(l.me), lead = t.winner === value;
  const names = who.map(p => l.members.find(m => m.pid === p)?.name).filter(Boolean).join('、');
  return h('button', { tid, class: `choice${mine ? ' mine' : ''}${lead ? ' lead' : ''}`, 'aria-pressed': String(mine), onclick: () => app.send({ t: 'vote', key, value }) },
    h('span', { class: 'choice-top' }, h('b', {}, label), h('span', { class: 'votes' }, lead && h('em', {}, '目前採用'), ` ${t.counts[value]} 票`)),
    help && h('small', {}, help), names && h('small', { class: 'who' }, names));
}
export function renderLobby(app) {
  const l = app.lobby, me = l.members.find(m => m.pid === l.me), host = l.me === l.hostId;
  if (l.phase !== 'lobby') {
    mount(roomBar(app), statusBar(app), h('main', { class: 'waiting' }, h('h1', {}, '這局打完就換你'), h('p', {}, '牌局正在進行。下一局開始時，你會自動入座；人數超過上限時要再等一局。'), memberList(app)));
    return;
  }
  const e = app.engines.find(x => x.id === l.gameId), left = Math.max(0, app.forceAt - performance.now());
  mount(roomBar(app), statusBar(app), h('main', { class: 'lobby' },
    h('section', { class: 'people' }, h('h2', {}, `${l.members.length} 人在房裡`), memberList(app),
      l.members.length < 2 && h('p', {}, '把連結傳給朋友，他們一進來就能投票。')),
    h('section', { class: 'ballot' }, h('h2', {}, '玩哪個遊戲？'),
      h('div', { class: 'choices games' }, app.engines.map(g => choice(app, { tid: `vote-game-${g.id}`, key: 'game', value: g.id, label: g.name, help: `${g.minPlayers} 到 ${g.maxPlayers} 人`, t: l.gameTally }))),
      h('h2', {}, `${e.name}怎麼玩？`), h('p', {}, '選一套常見玩法，會一次投好所有規則。之後可以逐項改票。'),
      h('div', { class: 'choices presets' }, e.presets.map(p => h('button', { tid: `preset-${p.id}`, class: 'choice', onclick: () => { app.send({ t: 'vote', key: `${e.id}.preset`, value: p.id }); toast(`已投給「${p.label}」整套規則`); } }, h('b', {}, p.label), h('small', {}, p.help)))),
      e.rules.filter(r => !r.showIf || r.showIf(l.rules)).map(r => h('fieldset', {}, h('legend', {}, r.label), h('p', {}, r.help),
        l.tallies[r.key].tied && h('p', { class: 'tie' }, '平手：以房主的票為準，房主沒投就用預設。'),
        h('div', { class: 'choices' }, r.options.map(o => choice(app, { tid: `vote-${r.key}-${o.value}`, key: `${e.id}.${r.key}`, value: o.value, label: o.label, help: o.help, t: l.tallies[r.key] })))))),
    h('section', { class: 'final' }, h('h2', {}, `會這樣玩：${e.name}`), summary(e, l.rules), h('button', { class: 'plain', onclick: () => showGuide(app.engines) }, '規則說明'),
      host && h('p', { class: 'note' }, '你的裝置會負責發牌，技術上你能看到所有牌。牌局中請讓這個網頁保持開啟。'),
      !host && h('p', { class: 'note' }, '房主的裝置會負責發牌，技術上房主能看到所有牌，請由信任的人開房。'))),
  h('footer', { class: 'dock' }, h('p', {}, host ? (l.startError ? l.startError + (left > 0 && /投票完成/.test(l.startError) ? `，${Math.ceil(left / 1000)} 秒後可直接開始` : '') : '可以開始了') : me?.ready ? '等房主開始' : '投完票請按投票完成'),
    h('div', { class: 'row' }, h('button', { tid: 'ready', class: me?.ready ? '' : 'primary', 'aria-pressed': String(!!me?.ready), onclick: () => app.send({ t: 'ready', ready: !me?.ready }) }, me?.ready ? '改票' : '投票完成'),
      host && h('button', { tid: 'start', class: me?.ready ? 'primary' : '', disabled: !!l.startError, onclick: () => app.send({ t: 'start' }) }, '開始發牌'))));
}
