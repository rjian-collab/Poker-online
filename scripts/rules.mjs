// 由引擎資料產生 RULES.md。執行：npm run rules
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import bigtwo from '../src/engine/bigtwo.js';
import bluff from '../src/engine/bluff.js';
import { FINISH } from '../src/engine/finish.js';

const INTRO = `# 撲克牌規則書

房主按「開始遊戲」後，大家先投票選遊戲，再投票選玩法，3 人以上再選有人出完後要不要繼續。一人一票，每輪 10 秒，倒數結束前都能改；沒選算廢票。票數一樣就隨機抽一個，全部廢票就用第一個選項。`;

const BIGTWO = `**目標**：最先把手牌出完。

**點數大小**：2 > A > K > Q > J > 10 > 9 > 8 > 7 > 6 > 5 > 4 > 3。點數相同時比花色。

**流程**
1. 有梅花 3 的人先出，第一手必須包含梅花 3。
2. 之後輪流出牌，要出同一種牌型，而且比上一手大；不想出或出不了就喊「不出」。
3. 其他人都不出時，最後出牌的人取得牌權，可以出任何牌型。
4. 有人出完手牌時，看投票結果：這局就結束，或其他人繼續打到只剩一人有牌。

**牌型**

| 牌型 | 內容 | 怎麼比大小 |
|---|---|---|
| 一張 | 1 張 | 先比點數，再比花色 |
| 配 | 2 張同點數 | 先比點數，再比最大的花色 |
| 小順 | 3 張同花色的連號（看玩法） | 234 最大、QKA 第二大、A23 最小，一樣再比花色 |
| 兩對 | 兩個配再加 1 張（看玩法） | 只比大的配：先比點數，再比那一配的最大花色；小配和單張不看 |
| 順 | 5 張連號（「不准出順子」不能出） | 23456 最大、10JQKA 第二大、A2345 最小，一樣再比花色（23456、A2345 看 2 的花色） |
| 胡 | 三條加一個配 | 比三條的點數 |
| 鐵支 | 4 張同點數再加 1 張 | 比四張的點數；壓不了一張 2 |
| 同花順 | 同花色的順 | 大於鐵支；彼此之間比順大小；壓不了一張 2 |
| 一條龍 | 13 張，3 到 2 每個點數各一張，花色不限 | 輪到你隨時可出，什麼都能壓，只有更大的一條龍能壓它；彼此之間比 2 的花色 |
| 清龍 | 13 張都同花色的一條龍 | 比一般的一條龍大；彼此之間比花色 |`;

const BLUFF = `**目標**：最先把手牌出完，而且最後一手過關。

**流程**
1. 輪到你時，把牌蓋著打出，並喊「幾張、幾點」。張數必須是真的，點數可以說謊。
2. 出牌後有一段質疑時間。覺得他說謊就按「抓！」，相信就按「相信」。
3. 有人抓就翻開剛才那幾張。說謊的話，出牌的人收牌，由質疑的人先出。誠實的話，質疑的人收牌，由出牌的人先出。
4. 沒人抓就換下一位，桌上的牌繼續累積。
5. 發完牌或收牌後，手上湊齊四張同點數的真牌就自動丟出遊戲。
6. 輪到你就一定要出牌，不能跳過。同點跟到底的玩法，有人喊「抓！」翻牌收牌後，才重新喊點數。`;

const list = (a) => a.map((t) => `- ${t}`).join('\n');
const section = (e, flow) => [
  `## ${e.name}（${e.minPlayers}–${e.maxPlayers} 人）`, flow,
  '### 固定規則', list(e.fixedRules),
  '### 可以投票的玩法', `| 玩法 | 差在哪 |\n|---|---|\n${e.modes.map((m) => `| ${m.label} | ${m.help} |`).join('\n')}`,
  '### 有鬼牌的玩法', list(e.jokerRules),
].join('\n\n');

const after = () => `## 有人出完後呢？\n\n3 人以上會多投這一輪；2 人局一律第一名就結束。「再來一局」沿用上次的選擇。\n\n| 選項 | 計分 |\n|---|---|\n${FINISH.map((f) => `| ${f.label} | ${f.help} |`).join('\n')}`;

export const build = () => [INTRO, after(), section(bigtwo, BIGTWO), section(bluff, BLUFF)].join('\n\n') + '\n';

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeFileSync(new URL('../RULES.md', import.meta.url), build());
  console.log('已更新 RULES.md');
}
