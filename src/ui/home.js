import { h, mount } from './dom.js';
import { showGuide } from './rules.js';
import { card } from './cards.js';
import { AVATARS, avatar } from './avatars.js';
import { accountLink, myCard, openLeaderboard } from '../career.js';
import { openPractice } from './practice.js';
import { offlineEntry } from './offline.js';
import './table.css';
export function renderHome(app) {
  const name = h('input', { tid: 'name', id: 'name', maxlength: '10', autocomplete: 'nickname', placeholder: '例如：阿明', value: app.name, onchange: () => { if (name.value.trim()) app.takeName(name.value); } }); // 打完就算改名，不用等開房
  const code = h('input', { tid: 'join-code', id: 'code', maxlength: '14', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', placeholder: '6 碼房號', value: app.wanted });
  const join = h('form', { class: 'join', onsubmit: e => { e.preventDefault(); app.join(name.value, code.value); } },
    h('label', { for: 'code' }, app.wanted ? '朋友邀你進這間房' : '朋友已經開好房了'),
    h('div', { class: 'row' }, code, h('button', { tid: 'join-room', class: app.wanted ? 'primary' : '' }, '進房')));
  const make = h('div', { class: 'make' },
    h('button', { tid: 'create-room', class: app.wanted ? '' : 'primary', onclick: () => app.create(name.value) }, '開新房間'),
    h('p', { class: 'note' }, '房主的裝置會負責發牌，技術上房主能看到所有牌，請由信任的人開房。'));
  mount(h('main', { class: 'home' },
    h('div', { class: 'scene' }, h('div', { class: 'crew' }, AVATARS.slice(1, 6).map(a => avatar(a.id))), h('h1', {}, '來一桌'), h('div', { class: 'deal' }, ['3C', '7D', 'JS', 'AH', '2S'].map((c, i) => { const el = card(c), x = i - 2; el.style.setProperty('--r', `${x * 9}deg`); el.style.setProperty('--y', `${x * x * 5}px`); return el; }))),
    h('div', { class: 'entry' }, myCard(),
      h('p', { class: 'lead' }, '和朋友玩大老二或吹牛。開房、傳連結，規則由全桌投票決定。'),
      h('div', { class: 'name-row' }, h('label', { for: 'name' }, '你的名字', h('small', { class: 'hint' }, '會上排行榜，建議用綽號')), accountLink()), name,
      app.wanted ? [join, make] : [make, join], offlineEntry(app, () => name.value, [make, join]),
      h('div', { class: 'row side' }, h('button', { tid: 'practice', onclick: () => { if (name.value.trim()) app.takeName(name.value); openPractice(app); } }, '單人練習'), h('button', { tid: 'leaderboard', onclick: () => openLeaderboard(app) }, '排行榜')),
      h('button', { class: 'plain', onclick: () => showGuide(app.engines) }, '先看規則說明'))));
}
