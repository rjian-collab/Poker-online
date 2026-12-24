# P2P 撲克牌網站：共用規格（所有子代理必讀）

全站繁體中文（台灣用語）。Vite + 原生 JS ES modules，無框架。相依套件只有 `peerjs@1.5.5`、`vite`（dev: `peer`、測試工具）。
根目錄 `/home/claude/poker`。每個代理只改自己負責的檔案。總原始碼保持精簡（部署時要逐檔內嵌上傳）。

## 架構
- 星狀 P2P：房主瀏覽器是權威端，執行引擎；其他人用 WebRTC DataChannel（PeerJS）直連房主。
- PeerJS Cloud 只負責牽線。遊戲資料不經伺服器。Vercel 只放靜態檔。
- 房主只送每位玩家 `view(state, playerIndex)` 的結果，絕不送別人的手牌。

## 牌
字串：點數+花色，例 `"3C" "TD" "AH" "2S"`；點數 `A23456789TJQK`，花色 `C D H S`；鬼牌 `"X1" "X2"`。
兩副牌時加後綴 `"3C#2"`，保證 id 唯一。`src/engine/cards.js`（由 A 負責）匯出 `makeDeck({decks,jokers})`、`rankOf(id)`、`suitOf(id)`、`shuffle(arr, rng)`。吹牛引擎 import 它。
rng 預設用 `crypto.getRandomValues` 實作的不偏差亂數，測試可注入。

## 引擎介面（bigtwo.js 與 bluff.js 都 default export 此物件）
```js
{
  id: 'bigtwo' | 'bluff', name, minPlayers, maxPlayers,
  rules: [ { key, label, help, default, options:[{value,label,help}], showIf?: (rules)=>bool } ],
  presets: [ { id, label, help, rules:{key:value,...} } ],   // 地區/流派組合
  create({ playerCount, rules, rng, prev }) -> state,        // prev = 上一局結果 {winner, scores}，可為 null
  act(state, playerIndex, action, now) -> { ok:true, state, events:[] } | { ok:false, error:'中文原因' },  // 不改動輸入
  tick(state, now) -> { state, events } | null,              // 處理時限（吹牛的質疑窗）；沒事回 null
  view(state, playerIndex) -> view,                          // 可 JSON 序列化，不含他人手牌/蓋牌內容
  autoAct(state, playerIndex) -> action,                     // 斷線或逾時代打：合法且保守的動作
}
```
rules 的 value 一律是字串。state 必須可 JSON 序列化（房主重新整理時會存 sessionStorage 還原）。
events：`{type, player, text, ...}`，text 是中文玩家名用 `{p0}` `{p1}` 佔位，UI 會代換。

### view 共同欄位
`{ game, phase:'playing'|'over', turn, me, hand:[id], counts:[n], rules, log 不放, result?: { winner, order?, delta:[n], scores:[n], hands:[[id]] } }`

### 大老二
- 動作：`{type:'play', cards:[id]}`、`{type:'pass'}`
- view 另有：`table:{player,cards,combo:{type,label}, as?:{鬼牌id:代替的牌}}|null`、`dealer:座位編號`、`passed:[bool]`、`mustInclude:id|null`、`canPass:bool`
- 另匯出 `classify(cards, rules)`、`legalReason(view, cards)`（回 null 表合法，否則中文原因，UI 用來即時提示）、`suggest(view)`（回一組可出的牌或 null，給「提示」按鈕）。
- view 另有 `notices:[{type:'dealer'|'redeal'|'draw', text, player?, count?}]`：開局的發牌者、重洗與補牌訊息，只公開張數，第一輪結束後清空。Room 開局時也把它當 events 送出。文字同樣用 `{p0}` 佔位。
- 引擎另有 `fixedRules:[文字]`（可省略）：不投票的固定規則，規則頁、大廳摘要與 RULES.md 會列出。
- 2–4 人，每人 13 張（2 人局其餘不用）；3 人每人 17 張、餘 1 張給持梅花 3 者。首家為持最小牌者，且首手須含該張。
- 發牌由匯出的 `deal({playerCount, deckHasJokers, rng, dealer})` 負責，回 `{hands, takers, drawn:[n], redeals:{twos,left}}`：
  - create 每局用同一個 rng 隨機選發牌者，從下一家開始一張一張輪流發；重洗不換人，也不影響誰先出牌。
  - 補牌依據的牌（3C、3D）落在剩牌中就重洗；補完牌後有人拿到四張 2 也重洗。
  - 最多重洗 200 次，之後用固定的換牌方式保證條件成立，避免假 rng 造成無限迴圈。
  - `deckHasJokers`（54 張，規則 jokers 為 wild 時）：3 人每人 18 張不補；4 人每人 13 張，餘 2 張給持 3C、3D 者各 1 張，同一人持有兩張就得 2 張。
- 花色固定用台式 ♣<♦<♥<♠，不投票。
- 固定不允許 JQKA2、QKA23、KA234 當順子，KA2 當小順。
- 規則項目（至少）：
  - straight：tw（23456 最大、A2345 最小、中間依最大張，10JQKA 次大）／hk（A2345 最大、23456 次大、10JQKA 第三）／pure（2 不可入順，10JQKA 最大、34567 最小；A 不可當 1）。同花順、小順也照這項比大小
  - straightAllowed：不同花的五張順子能不能出（預設可以；選 no 時同花順仍可出）
  - miniStraight：小順，三張同花連號（預設不行）。只能壓小順，不和三條互壓；怪物牌依 bombs。tw：234 最大、QKA 次大、A23 最小；hk：A23、234、QKA 依序最大；pure：QKA 最大。點數相同比花色
  - jokers：不加（預設）／加 2 張百搭（wild）
    - 可當任一張牌，但不可和同一手的其他牌重複。`classify` 取最強的合法解讀；跟牌時取壓得過桌面的最強解讀，記在 `table.as`，之後比較都用它。
    - 單出當最大的 2，要嚴格大於才壓得過。mustInclude 要真牌；四張 2 重洗、lastTwo、計分的 2 都只看真的 2；計分時鬼牌算一張。
    - 領出時同一手可當三條或小順，取三條。
    - 另匯出 `reading(view, cards)`（合法時回牌型與 as）、`jokerText(as)`（「鬼牌當 ♠2」）。
  - twoPair：兩對加一張單張（預設不行）。比大對子點數→小對子點數→大對子最大花色
  - flush：不可單獨出／花色優先／點數優先
  - triple：是否可出三條（單獨三張）
  - bombs：鐵支、同花順可壓任何牌型（台式）／只能壓五張牌（港式）。同花順 > 鐵支
  - fiveRank：五張牌型能否跨牌型互壓（港式：兩對<順<花<葫蘆<鐵<同花順）／須同牌型（台式，僅怪物例外）
  - passLock：pass 後本輪不能再出／可再出
  - firstLead（後續局）：上局贏家先出／每局持最小牌者先出
  - lastTwo：是否禁止以 2 收尾（最後一手含 2 不算法；提供合法性處理避免卡死：若只剩 2，允許 pass，且自己有牌權又只剩 2 時放行）
  - scoring：一張一分／台式倍數（≥10 張×2、13 張×3；手中每張 2 再×2）／港式（<8 ×1、8–9 ×2、10–12 ×3、13 ×4）。輸家扣分，贏家得總和
- presets：台灣通行、港式鋤大D、簡單新手
- 改了規則文字後執行 `npm run rules`，由引擎資料重新產生 RULES.md（測試會檢查兩者一致）。

### 吹牛
- 2–8 人，牌盡量平均發完。≥5 人（自動）用兩副牌，或由規則決定。
- 動作：`{type:'play', cards:[id], claim:'7'}`、`{type:'pass'}`、`{type:'challenge'}`、`{type:'trust'}`（不質疑）
- 流程：出牌後進入質疑窗（state.window = {player, count, claim, until, trusted:[...]}）。所有可質疑者都 trust 或時間到就結束。先到先得。
- 宣稱張數 = 實際張數（overplay 不做）。
- 規則項目（至少）：
  - sequence：同點跟到底（中式吹牛：領出者喊點數，後面都跟同點，可 pass，全部 pass 則清牌堆並由最後出牌者換新點數）／依序遞增 A→K（英美 BS）／相鄰點數（上或下一級）／上下或同點
  - pass：可否跳過（同點模式一律可，其他模式由此決定；預設不可）
  - challenger：任何人／只有下家
  - penalty：輸家收整疊／輸家收整疊外加（抓錯者只收整疊）類的合理變體，至少兩種，且要簡單清楚
  - jokers：不用／2 張萬用（算任何點數，不算說謊）
  - decks：自動／1／2
  - maxCards：每次最多 4 張／不限（兩副牌時上限 8）
  - lastCard：最後一手可被質疑、過關才贏／最後一手出完自動翻牌
  - window：5 秒／8 秒／15 秒
- view 另有：`pile:n`、`lastPlay:{player,count,claim}|null`、`window`、`canChallenge`、`canPass`、`allowedClaims:[...]`、`reveal:{player,cards,claim,honest,challenger,loser}|null`（質疑後公開那幾張，保留到下一手）
- 質疑後誰先出：說謊被抓→質疑者先；誠實→出牌者（若已出完則他勝）先。
- 計分：第一名贏，其他人扣剩餘張數。
- presets：中式吹牛（同點）、英美 BS（遞增）、相鄰點數

## 網路協定（C 負責）
房號 6 碼（排除易混字元），peer id = `rjpoker-v1-<房號>`。網址 `/?room=XXXXXX`，附 QR code（可用小型套件 `qrcode`）與複製連結。
client→host：`join{name,token}` `vote{key,value}` `ready{ready}` `act{action}` `ping`
host→client：`lobby{...}` `view{...}` `events[...]` `error{text}` `kicked`
- token 存 sessionStorage 供重連，重連要回到原座位。client 心跳與自動重連；斷線的玩家輪到時寬限 20 秒後 autoAct。
- 房主端一律驗證：發送者身分以連線綁定的座位為準，不信訊息內自稱的玩家編號；所有欄位驗證型別、長度；名字用 textContent 顯示。
- 房主重新整理：以同 peer id 重開並還原狀態（PeerJS 可能要重試幾秒）。房主離開：玩家看到清楚說明。
- 遊戲中途進來的人在大廳等下一局。
- `?peerhost=localhost&peerport=9000` 僅在 hostname 是 localhost/127.0.0.1 時生效，供測試用本機 PeerServer。

## 規則投票（C 負責）
進入房間即進入投票：
1. 第一題投「玩哪個遊戲」；接著顯示該遊戲的規則（依目前票數領先的遊戲）。
2. 可先一鍵套用 preset（等於把自己的票一次投好），再逐項改票。
3. 每項即時顯示各選項得票數、誰投了、目前領先者；每個規則有白話說明。
4. 平手→房主那一票優先；房主沒投→用 default。沒人投→default。
5. 每人按「投票完成」；全員完成（且人數符合）後房主可開始。房主可在 60 秒後強制開始，避免有人掛網。
6. 開局前顯示最終規則摘要；遊戲中可隨時查看「本局規則」。每局結束可「再來一局（同規則）」或「重新投票」。

## 介面（C 負責）
先讀 skill `frontend-design:frontend-design`。手機直向 360px 起優先，平板桌機也要好看。手牌重疊扇形，點選抬起；觸控目標足夠大。
大老二：依點數/花色排序切換、提示、出牌、不出，出牌鈕即時顯示不合法原因。吹牛：選牌、選宣稱點數、質疑「抓！」與「相信」按鈕、倒數條、翻牌結果。
要有「規則說明」頁（用 rules 資料生成，並列各流派差異）。紅黑花色除顏色外要有符號。支援 prefers-reduced-motion。牌面用 CSS/SVG 自繪，不載外部圖。

## 備援線路
直連（WebRTC）約 4 秒不通就改走 MQTT 轉送：三個公開 broker，加上同網域 `/api/mqtt`（443 埠，Vercel 函式，最後一道備援）。全部訊息端對端加密，協定見 `src/relay.js` 開頭註解。
