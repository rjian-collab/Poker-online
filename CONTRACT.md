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

# 第三版規格（與前文衝突時以這裡為準）

## 流程
`lobby`（等候室：只有玩家、邀請、房主按「開始遊戲」）→ `voting`（全螢幕投票）→ `playing` → `over`。
over 時房主可選「再來一局」（同玩法，直接洗牌發牌）或「重新投票」（直接進 voting）。

## 投票（像多人遊戲選地圖）
- 不再逐項投規則。每個遊戲提供 `modes: [{ id, label, help, rules }]`，一人一票選一張模式卡，可在倒數內改票。
- 兩輪：第 1 輪選遊戲（10 秒；人數只適合一個遊戲就跳過），第 2 輪選玩法（15 秒）。所有在線玩家都投了就提早 1.5 秒收尾。
- 平手：在平手的選項中**隨機**抽一個（房主端 rng），不再由房主決定。沒人投：第一個模式。
- 投票期間進房的人也能投。結果揭曉約 2.5 秒（平手時有輪盤式跳動動畫）後自動發牌。
- 大老二模式（全部以台灣玩法為底：23456 最大、怪物可壓任何牌、五張同類互壓、不出後這輪鎖住、台式計分、三條和同花不可單獨出）：
  classic「經典台灣」、twopair「開放兩對」、mini「開放小順」、fancy「兩對＋小順」、nostraight「不准出順子」、joker「鬼牌亂鬥」（兩對＋小順＋2 張百搭）
- 吹牛模式：classic「經典吹牛」（同點跟到底）、sequence「依序喊牌」（A 到 K 遞增）、joker「鬼牌吹牛」（同點＋2 張百搭）
- `rules` 仍留在引擎內部當設定（測試照用），但介面不再提供逐項投票或 presets。
- 房主送出：`{t:'vote', ...}` 併入 lobby 訊息：`vote: { round:1|2, kind:'game'|'mode', gameId, options:[{id,label,help}], votes:{optionId:[pid]}, remaining:毫秒, result: null|{id, tied:[id], startsIn:毫秒} }`。
- 客戶端：`{t:'vote', value, n}`；房主回 `{t:'ack', n}` 或 `{t:'nack', n, text}`。客戶端立即樂觀顯示自己的票，1.5 秒沒回應就重送，最多 4 次，再失敗要顯示明確錯誤。
- 房主收到來自未入座連線的任何訊息，不可靜默忽略：回 `{t:'rejoin'}`，客戶端自動重送 join。

## 大老二新規則
- 牌全部發完：2 人各 26（鬼牌局 27）、3 人各 17＋餘 1 補梅花 3 持有者（鬼牌局 18）、4 人各 13（鬼牌局餘 2 補梅花 3、方塊 3 持有者）。
- 每一局（含後續局）一律由持梅花 3 的人先出，第一手必須包含梅花 3。移除 firstLead。

## 房間訊息新增
lobby 帶 `roundNo`（每次發牌加 1）與 `modeId`、`modeLabel`，供牌桌判斷要不要播洗牌、發牌動畫。view 仍有 `dealer`。

## 視覺 token（src/style.css 的 :root，兩位開發者共用）
新背景：昏暗房間裡一張燈光照著的牌桌，墨綠絨布、深木邊、暖色吊燈光暈。不再用藍底茄芷袋條紋。
--room:#12181b; --felt:#0f5a4a; --felt-dark:#083a31; --wood:#5e3a22; --paper:#f7f1e3; --ink:#1d1b18; --gold:#e5b95c; --red:#c9213c; --line:#ffffff2e; --text:#f4efe4; --muted:#c3cbc4
內文對比至少 4.5:1；按鈕觸控高度至少 44px；prefers-reduced-motion 時動畫改為直接到位。

## 分工
- 甲：src/engine/*、src/room.js、src/main.js、src/net.js、src/relay.js、src/ui/lobby.js、src/ui/vote.js、src/ui/vote.css、src/ui/rules.js、scripts/rules.mjs、RULES.md、test/*（e2e 的流程部分）
- 乙：src/ui/table.js、src/ui/hand.js、src/ui/motion.js、src/ui/cards.*、src/ui/home.js、src/ui/dom.js、src/style.css、src/ui/table.css

# 第三版補充（使用者 17:28–17:35 追加；與前文衝突時以這裡為準）

## 全程同一張牌桌
等候室、投票、牌局、結算都在同一個牌桌場景裡，不切換成表單頁。玩家圍坐桌邊，自己在下方。
- 乙提供 `src/ui/scene.js`：
  - `getScene(app)`：第一次呼叫時把場景掛到 #app（持久），之後回傳同一個 `{ root, center, hud, dock, seatEl(pid) , update(app) }`。center＝桌面中央容器，hud＝上方房號列，dock＝下方操作區。
  - `update(app)` 依 app.lobby.members／seats 更新座位（名字、連線、房主、準備狀態、輪到誰）。
  - `destroyScene()`：回首頁時清掉。
- 甲的 lobby.js、vote.js 只往 center／dock 放內容並就地更新；乙的 table.js 也用同一場景。phase 切換時各自清掉自己放的節點。
- 每個座位是「角色位」：有頭像框與姿勢區。member 帶 `avatar`（字串 id，現在由 pid 決定預設值，甲在 room.js 加欄位並驗證），乙在 `src/ui/avatars.js` 用 SVG 畫至少 8 個原創角色半身像（風格一致、彼此好辨認、不用任何既有角色）。先不做選角介面，但資料與畫面都預留，之後只要加選單和一則 `avatar` 訊息。

## 投票
- 每輪固定 **5 秒**；時間到還沒選的人算**廢票**，揭曉時在該玩家座位上顯示「廢票」。全部廢票→第一個選項。所有人都投了可提早 1 秒收尾。
- 選項卡直接攤在桌面中央，像開局選地圖。每張卡用**會動的圖解**說明玩法（循環小動畫，用真牌面）：例如「開放兩對」是 7 7、9 9 兩對滑到一起再補上 K；「不准出順子」是 5 張連號排好後被蓋上紅色叉；「鬼牌亂鬥」是鬼牌翻一下變成缺的那張。文字只留名稱和一句短說明，5 秒內看得懂。
- 玩家投票時，從座位飛一枚籌碼（帶頭像）到卡上。揭曉後得票卡飛到桌中央放大，接著變成牌堆開始洗牌。

## 用語（全站與規則書統一，台灣玩家習慣）
單張→「一張」，對子→「配」，兩對→「兩對」，三條→「三條」，小順→「小順」，順子→「順」，同花→「同花」，葫蘆→「胡」，鐵支→「鐵支」，同花順→「同花順」。

## 出牌字幕特效（大老二與吹牛都要，乙做；引擎事件由甲提供資料）
- play 事件帶 `combo:{type, key}`：key＝代表點數顯示文字。單張、配、三條、胡（取三張的點數）、鐵支取點數；順、小順、同花順取「最小到最大」如 `3–7`、`A–5`、`2–6`；兩對取大的那對在前如 `9、7`；同花取決定大小的最大張。鬼牌以代替後的牌計算。
- 字幕格式：`{名字}使用了 {key} {牌種}！`，例如「大華使用了 7 胡！」「小美使用了 K 配！」「你使用了 3–7 順！」。吹牛只能照喊的內容：`{名字}喊了 3 張 7！`，不可洩漏真假。
- 依稀有度分級，顏色與動畫都不同，越稀有越誇張但都要短：
  1 一張、配：白／米色，小字滑入，0.7 秒
  2 三條、小順、兩對：藍綠，帶掃光，0.9 秒
  3 順、同花：金色，牌依序點亮、光帶，1.1 秒
  4 胡：紫紅，牌撞擊合體、桌面震一下，1.3 秒
  5 鐵支：橘紅火花、畫面短暫壓暗、大字，1.6 秒
  6 同花順：流動彩光、慢速特寫、粒子，2 秒
- 特效不可擋住操作：pointer-events:none，下一手出來立刻讓位；閃爍頻率每秒不超過 3 次；prefers-reduced-motion 時只顯示靜態字幕。

## 整體美感
使用者明說「現在很醜」。目標是上架手遊等級：有深度的光影、統一的圖示與字體層級、有質感的木邊和絨布、按鈕像實體遊戲按鈕；不要網頁表單感、不要一排白底卡片。字體可用一套可自由商用的中文標題字型子集（只含介面用到的字，woff2，總量 150KB 內，附授權檔），內文用系統字。

# 第四版補充（與前文衝突時以這裡為準）

## 有人出完後呢（finish）
- 引擎規則 `finish: 'first'|'last'`，預設 first（第一名就結束，依剩牌計分）。共用程式在 `src/engine/finish.js`。
- last：出完的人排入 `state.order`，其他人繼續，剩一人有牌就結束，那人是末名。第 k 名得「人數 + 1 − 2k」分。`result.order` 是完整名次，winner 是第一名。
- 大老二：出完者的最後一手留在桌上照常可壓；都不出就由他的下一位接手。若其他人這輪都已不出，引擎直接清桌，`view.swept` 帶那一手給畫面演出。
- 吹牛：最後一手過關才算出完。出完者不能質疑，不算進全員相信、全員跳過與下家。
- `view.order`：已出完的座位，依名次。事件 `{type:'finish', player, rank, text}`。
- 投票第 3 輪 `kind:'finish'`，入座 3 人以上才問；2 人局一律 first。再來一局沿用。vote 帶 `final`，表示這輪結束後就發牌。lobby 帶 `finish`。

## 吹牛：湊齊四張要丟掉（固定規則）
- 發完牌後（從先出的人開始）與每次收牌後，手上每滿 4 張同點數真牌就公開丟出遊戲，進 `state.discard`。鬼牌不能湊。
- 事件 `{type:'quad', player, rank, cards, text}`；`view.gone:{點數:已丟張數}`。發牌時的事件放在 `view.notices`，第一手出牌後清空。
- 整個點數都湊齊丟光後不能再喊，遞增與相鄰會跳到下一個還在的點數。所有點數都丟光（只剩鬼牌）時不限制，避免卡住。因「大家都跳過」而移出的牌是蓋著的，不算進 gone。
- 丟到沒有手牌就算出完，照 finish 處理。

## 退出這局、不退房
- 玩家端 → 房主：`quit-game`、`resume-game`；房主限定 `end-game`（牌局中）、`cancel-vote`（投票中）。
- 退出者 `member.quit`，由系統每 0.7 秒代打一步，質疑窗一律相信。他的 view 沒有任何手牌，並帶 `quit:true`。下一局、重新投票、回等候室時清除。
- 在座的人全部退出或離開就作廢。作廢與 `end-game` 都不計分，累計分數回到上一局結束時（`d.kept`）。

投票每輪改為 **10 秒**（使用者 2026-12-24 23:50 指定），畫面上方固定顯示倒數條。
