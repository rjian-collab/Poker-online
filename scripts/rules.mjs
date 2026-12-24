// 由引擎資料產生 RULES.md。執行：npm run rules
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import bigtwo from '../src/engine/bigtwo.js';
import bluff from '../src/engine/bluff.js';

const INTRO = `# 撲克牌規則書

每一項「可投票規則」都會在進房後由大家投票決定。標示「預設」的選項，會在沒有人投票時採用。平手時以房主的票為準；房主沒投，或投的不是領先選項，就用預設。`;

// 引擎資料沒有的流程說明
const BIGTWO = `**目標**：最先把手牌出完。

**點數大小**：2 > A > K > Q > J > 10 > 9 > 8 > 7 > 6 > 5 > 4 > 3。點數相同時比花色。

**發牌**：每局隨機選一人發牌，從他的下一家開始輪流發。2 人或 4 人局每人 13 張（2 人局其餘的牌不用）。3 人局每人 17 張，剩下的 1 張補給有梅花 3 的人。加鬼牌時的張數看下面的固定規則。

**流程**
1. 第一局由拿最小牌的人先出，而且第一手必須包含那張牌。
2. 之後輪流出牌，要出同一種牌型，而且比上一手大；不想出或出不了就喊「不出」。
3. 其他人都不出時，最後出牌的人取得牌權，可以出任何牌型。
4. 有人出完手牌，這局就結束並計分。

**牌型**

| 牌型 | 內容 | 怎麼比大小 |
|---|---|---|
| 單張 | 1 張 | 先比點數，再比花色 |
| 對子 | 2 張同點數 | 先比點數，再比最大的花色 |
| 三條 | 3 張同點數（看規則） | 比點數 |
| 小順 | 3 張同花色的連號（看規則） | 看「順子大小」規則，一樣再比花色 |
| 兩對 | 兩個對子加 1 張單張（看規則） | 先比大的對子，再比小的對子，最後比大對子的花色 |
| 順子 | 5 張連號（看規則） | 看「順子大小」規則 |
| 同花 | 5 張同花色（看規則） | 看「同花」規則 |
| 葫蘆 | 三條加一對 | 比三條的點數 |
| 鐵支 | 4 張同點數加 1 張單張 | 比四張的點數 |
| 同花順 | 同花色的順子 | 大於鐵支；彼此之間比順子大小 |`;

const BLUFF = `**目標**：最先把手牌出完，而且最後一手過關。

**發牌**：把牌盡量平均發完，有人可能多一張。

**流程**
1. 輪到你時，把牌蓋著打出，並喊「幾張、幾點」。張數必須是真的，點數可以說謊。
2. 出牌後有一段質疑時間。覺得他說謊就按「抓！」，相信就按「相信」。
3. 有人抓就翻開剛才那幾張。說謊的話，出牌的人收牌，由質疑的人先出。誠實的話，質疑的人收牌，由出牌的人先出。
4. 沒人抓就換下一位，桌上的牌繼續累積。
5. 有人出完並過關就結束。其他人依剩餘張數扣分，贏家得到總和。`;

const label = (r, v) => r.options.find((o) => o.value === v).label;
/** fixedCell：規則因 showIf 不用投票時，比較表要寫的字；notes：補在規則說明後面的話。 */
function section(e, flow, { fixedCell = {}, notes = {} } = {}) {
  const cell = (r, p) => (r.showIf && !r.showIf(p.rules) ? fixedCell[r.key] ?? '不適用' : label(r, p.rules[r.key] ?? r.default));
  const row = (cells) => `| ${cells.join(' | ')} |`;
  return [
    `## ${e.name}（${e.minPlayers}–${e.maxPlayers} 人）`, flow,
    ...(e.fixedRules?.length ? ['### 固定規則（不用投票）', e.fixedRules.map((t) => `- ${t}`).join('\n')] : []),
    '### 流派比較',
    [row(['規則', ...e.presets.map((p) => p.label)]), `|${'---|'.repeat(e.presets.length + 1)}`,
      ...e.rules.map((r) => row([r.label, ...e.presets.map((p) => cell(r, p))]))].join('\n'),
    '### 可投票的規則',
    ...e.rules.map((r) => `**${r.label}**：${r.help}${notes[r.key] ?? ''}\n\n`
      + r.options.map((o) => `- ${o.label}${o.value === r.default ? '（預設）' : ''}：${o.help}`).join('\n')),
  ].join('\n\n');
}

export const build = () => [INTRO, section(bigtwo, BIGTWO), section(bluff, BLUFF, {
  fixedCell: { pass: '可以跳過（固定）' }, notes: { pass: '「同點跟到底」一定可以跳過，不用投這項。' },
})].join('\n\n') + '\n';

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeFileSync(new URL('../RULES.md', import.meta.url), build());
  console.log('已更新 RULES.md');
}
