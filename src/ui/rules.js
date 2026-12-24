import { h, dialog } from './dom.js';
const HOW = {
  bigtwo: '輪流出比上一手更大的牌，最先出完手牌的人贏。3 最小、2 最大。可以出單張、對子或五張組合，三條、小順和兩對要看投票結果；沒有牌能壓，就按「不出」。其他人都不出時，由最後出牌的人重新領出。',
  bluff: '把牌蓋著打出去，再喊出點數。喊的可以是真的，也可以是假的。別人懷疑就按「抓！」翻牌：說謊的人收牌，抓錯的人收牌。最先出完手牌的人贏。',
};
const shown = (e, rules) => e.rules.filter(r => !r.showIf || r.showIf(rules));
const label = (r, v) => r.options.find(o => o.value === v)?.label ?? v;
const fixed = e => e.fixedRules?.length ? h('ul', { class: 'fixed' }, e.fixedRules.map(t => h('li', {}, t))) : null;
export function summary(e, rules) {
  return [h('dl', { class: 'summary' }, shown(e, rules).map(r => h('div', {}, h('dt', {}, r.label), h('dd', {}, label(r, rules[r.key]))))),
    fixed(e) && [h('h3', {}, '固定規則'), fixed(e)]];
}
export const showCurrent = (e, rules) => dialog(`本局規則：${e.name}`, h('p', {}, HOW[e.id]), summary(e, rules));
export function showGuide(engines) {
  dialog('規則說明', engines.map(e => h('section', { class: 'guide' },
    h('h3', {}, e.name), h('p', {}, `${e.minPlayers} 到 ${e.maxPlayers} 人。${HOW[e.id]}`),
    fixed(e) && [h('h4', {}, '固定規則（不用投票）'), fixed(e)],
    h('h4', {}, '各種玩法差在哪'),
    h('div', { class: 'scroll', tabindex: '0', role: 'region', 'aria-label': `${e.name}玩法比較表` }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, '規則'), e.presets.map(p => h('th', {}, p.label)))),
      h('tbody', {}, e.rules.map(r => h('tr', {}, h('th', {}, r.label), e.presets.map(p => h('td', {}, label(r, p.rules[r.key] ?? r.default)))))))),
    h('h4', {}, '每條規則的意思'),
    e.rules.map(r => h('details', {}, h('summary', {}, r.label), h('p', {}, r.help),
      h('ul', {}, r.options.map(o => h('li', {}, h('b', {}, o.label), o.help ? `：${o.help}` : ''))))))));
}
