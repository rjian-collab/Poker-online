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
- 動作：`{type:'play', cards:[id], as?:{鬼牌id:代替的牌}}`、`{type:'pass'}`
  - `as`（選填）指定鬼牌代表的點數與花色：這手的每張鬼牌都要指定、不能是 2、不能和同一手其他牌重複，由引擎（房主端）驗證；省略時自動取最大。`legalReason(view, cards, as?)`、`reading(view, cards, as?)` 同樣接受。選擇畫面在 `src/ui/joker.js`：`jokerOutcomes(view, cards)` 有兩種以上結果才跳出來，用 `readingAs` 顯示每種選法。
  - 一條龍（`combo.type:'dragon'`，13 張，3 到 2 各一張、花色不限）：輪到自己隨時可出，壓過任何牌型（不受 bombs、fiveRank 限制），只有更大的一條龍能壓它：一般的比 2 的花色；13 張都同花色是清龍（`combo.label:'清龍'`、`combo.clean:true`，`type` 仍是 `dragon`），大於一般的，彼此比花色；一樣大不能壓。清龍大於一般由 `src/engine/bigtwo.js` 的 `CLEAN` 決定。鬼牌自動補成最大的（能湊清龍就湊），只能補缺的點數，2 要真牌。第一手仍須含梅花 3。匯出 `dragonIn(hand, mustInclude)`（回手上最大的一條）。`key` 是空字串。
  - 鐵支、同花順不能壓一張 2（一對 2 可以壓；鬼牌單出算黑桃 A，仍可壓）。
- view 另有：`table:{player,cards,combo:{type,label,key,clean?}, as?:{鬼牌id:代替的牌}}|null`、`dealer:座位編號`、`passed:[bool]`、`mustInclude:id|null`、`canPass:bool`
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
  - straight：tw（23456 最大、A2345 最小、中間依最大張，10JQKA 次大；點數順序相同比花色，23456 與 A2345 都看 2 的花色）／hk（A2345 最大、23456 次大、10JQKA 第三）／pure（2 不可入順，10JQKA 最大、34567 最小；A 不可當 1）。同花順、小順也照這項比大小
  - straightAllowed：不同花的五張順子能不能出（預設可以；選 no 時同花順仍可出）
  - miniStraight：小順，三張同花連號（預設不行）。只能壓小順，不和三條互壓；怪物牌依 bombs。tw：234 最大、QKA 次大、A23 最小；hk：A23、234、QKA 依序最大；pure：QKA 最大。點數相同比花色
  - jokers：不加（預設）／加 2 張百搭（wild）
    - 可當 2 以外的任一張牌（任何牌型裡都不能當 2），但不可和同一手的其他牌重複。`classify` 取最強的合法解讀；跟牌時取壓得過桌面的最強解讀，記在 `table.as`，之後比較都用它。
    - 單出當黑桃 A，要嚴格大於才壓得過（壓不過真的黑桃 A 和任何 2）。只有鬼牌的組合也不能當 2。mustInclude 要真牌；四張 2 重洗、lastTwo、計分的 2 都只看真的 2；計分時鬼牌算一張。
    - 領出時同一手可當三條或小順，取三條。
    - 另匯出 `reading(view, cards)`（合法時回牌型與 as）、`jokerText(as)`（「鬼牌當 ♠A」）。
  - twoPair：兩對加一張單張（預設不行）。只比大對子：點數→大對子最大花色；小對子與單張不看
  - flush：不可單獨出／花色優先／點數優先
  - triple：是否可出三條（單獨三張）
  - bombs：鐵支、同花順可壓任何牌型（台式）／只能壓五張牌（港式）；兩者都壓不了一張 2（只能壓五張牌時，本來就壓不了對）。同花順 > 鐵支
  - fiveRank：五張牌型能否跨牌型互壓（港式：兩對<順<花<葫蘆<鐵<同花順）／須同牌型（台式，僅怪物例外）
  - passLock：pass 後本輪不能再出／可再出
  - firstLead（後續局）：上局贏家先出／每局持最小牌者先出
  - lastTwo：是否禁止以 2 收尾（最後一手含 2 不算法；提供合法性處理避免卡死：若只剩 2，允許 pass，且自己有牌權又只剩 2 時放行）
  - scoring：一張一分／台式倍數（≥10 張×2、13 張×3；手中每張 2 再×2）／港式（<8 ×1、8–9 ×2、10–12 ×3、13 ×4）。輸家扣分，贏家得總和
- presets：台灣通行、港式鋤大D、簡單新手
- 改了規則文字後執行 `npm run rules`，由引擎資料重新產生 RULES.md（測試會檢查兩者一致）。

### 吹牛
- 2–8 人，牌盡量平均發完。≥5 人（自動）用兩副牌，或由規則決定。
- 動作：`{type:'play', cards:[id], claim:'7'}`、`{type:'challenge'}`、`{type:'trust'}`（不質疑）
- 流程：出牌後進入質疑窗（state.window = {player, count, claim, until, trusted:[...]}）。所有可質疑者都 trust 或時間到就結束。先到先得。
- 宣稱張數 = 實際張數（overplay 不做）。
- 規則項目（至少）：
  - sequence：同點跟到底（中式吹牛：領出者喊點數，後面都跟同點；有人質疑翻牌收牌後才換新點數）／依序遞增 A→K（英美 BS）／相鄰點數（上或下一級）／上下或同點
  - 沒有「跳過」：輪到就只能出牌，任何玩法都一樣。舊房間或舊規則值帶的 `pass` 一律忽略，送 `{type:'pass'}` 會被拒絕；超時、斷線、退出、代打一律出一張牌
  - challenger：任何人／只有下家
  - penalty：輸家收整疊／輸家收整疊外加（抓錯者只收整疊）類的合理變體，至少兩種，且要簡單清楚
  - jokers：不用／2 張萬用（算任何點數，不算說謊）
  - decks：自動／1／2
  - maxCards：每次最多 4 張／不限（兩副牌時上限 8）
  - lastCard：最後一手可被質疑、過關才贏／最後一手出完自動翻牌
  - window：5 秒／8 秒／15 秒
- view 另有：`pile:n`、`lastPlay:{player,count,claim}|null`、`window`、`canChallenge`、`allowedClaims:[...]`、`reveal:{player,cards,claim,honest,challenger,loser}|null`（質疑後公開那幾張，保留到下一手）
- 質疑後誰先出：說謊被抓→質疑者先；誠實→出牌者（若已出完則他勝）先。
- 計分：第一名贏，其他人扣剩餘張數。
- presets：中式吹牛（同點）、英美 BS（遞增）、相鄰點數

## 網路協定（C 負責）
嗆聲（定義在 `src/taunt.js`）：client→host `taunt{code}` 或 `taunt{text}`；host→全桌 `taunt{pid,code|text}`。房主端限制：只在牌局中、入座的真人；`code` 限預設清單；`text` 清掉控制字元與換行後 20 字內；到下次輪到自己之前只能一則（出完牌的人改成牌權繞過座位時恢復）。身分以連線為準。不寫入紀錄、不存雲端。`lobby` 另帶 `tauntUsed:bool`（只說收件人自己用過了沒）。靜音是各裝置的本機設定（localStorage `rj-taunt-mute`）。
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
單張→「一張」，對子→「對」，兩對→「兩對」，三條→「三條」，小順→「小順」，順子→「順」，同花→「同花」，葫蘆→「胡」，鐵支→「鐵支」，同花順→「同花順」。

## 出牌字幕特效（大老二與吹牛都要，乙做；引擎事件由甲提供資料）
- play 事件帶 `combo:{type, key}`：key＝代表點數顯示文字。單張、對、三條、胡（取三張的點數）、鐵支取點數；順、小順、同花順取「最小到最大」如 `3–7`、`A–5`、`2–6`；兩對取大的那對在前如 `9、7`；同花取決定大小的最大張。鬼牌以代替後的牌計算。
- 字幕格式：`{名字}使用了 {key} {牌種}！`，例如「大華使用了 7 胡！」「小美使用了 K 對！」「你使用了 3–7 順！」。吹牛只能照喊的內容：`{名字}喊了 3 張 7！`，不可洩漏真假。
- 依稀有度分級，顏色與動畫都不同，越稀有越誇張但都要短：
  1 一張、對：白／米色，小字滑入，0.7 秒
  2 三條、小順、兩對：藍綠，帶掃光，0.9 秒
  3 順、同花：金色，牌依序點亮、光帶，1.1 秒
  4 胡：紫紅，牌撞擊合體、桌面震一下，1.3 秒
  5 鐵支：專屬動畫（`src/ui/forge.js`），淡壓暗、叫牌字停在畫面中央，2.4 秒；叫牌大字與狀聲詞用獨立小字型 `public/fonts/forge.woff2`（`tools/forge-font.py` 產生，附 OFL）
  6 同花順、一條龍：影片動畫（`src/ui/flush.js` 約 8.4 秒、`src/ui/dragon.js` 5.2 秒，看 2 的花色選龍：♠水、♥火、♦土、♣風；清龍固定是霧裡的白金龍，名字用細字型 `public/fonts/mist.woff2`、缺字才下載 `mist-more.woff2`，`tools/mist-font.py` 產生，附 OFL）；影片播不了時退回流動彩光、慢速特寫、粒子的字幕，2 秒
- 鐵支、同花順、一條龍在平板與電腦：背景延伸到整個畫面，牌、龍、花、字的大小不變；手機只下載小檔（電腦版影片檔名是 `*-wide.mp4`）。
- 特效不可擋住操作：pointer-events:none，下一手出來立刻讓位；閃爍頻率每秒不超過 3 次；prefers-reduced-motion 時只顯示靜態字幕。

## 整體美感
使用者明說「現在很醜」。目標是上架手遊等級：有深度的光影、統一的圖示與字體層級、有質感的木邊和絨布、按鈕像實體遊戲按鈕；不要網頁表單感、不要一排白底卡片。字體可用一套可自由商用的中文標題字型子集（只含介面用到的字，woff2，總量 150KB 內，附授權檔），內文用系統字。

# 第四版補充（與前文衝突時以這裡為準）

## 有人出完後呢（finish）
- 引擎規則 `finish: 'first'|'last'`，預設 first（第一名就結束，依剩牌計分）。共用程式在 `src/engine/finish.js`。
- last：出完的人排入 `state.order`，其他人繼續，剩一人有牌就結束，那人是末名。第 k 名得「人數 + 1 − 2k」分。`result.order` 是完整名次，winner 是第一名。
- 大老二補牌：發牌後補牌不進手牌，放在 `state.pending:[{player,card,for:'3C'|'3D'}]`，`state.starter` 是梅花 3 持有者；領完前 `turn` 是第一個待領的人，出牌／不出一律拒絕。動作 `{type:'claim'}` 只有待領的人能做、不看順序，領走自己的全部補牌；事件 `{type:'claim',player,count,text}`。view 給 `refill:[{player,for}]`（絕不含牌面）、`starter`、`fresh`（自己剛領到、還沒出過牌時）。房間：電腦照思考流程領；真人超過 `CLAIM_MS`（15 秒）、斷線過寬限或退出就自動領。
- 大老二：有人出完就直接清桌，下一位還在玩的人自由領出（不用壓那一手），`view.swept` 帶那一手給畫面演出。
- 吹牛：最後一手過關才算出完。出完者不能質疑，不算進全員相信與下家。
- `view.order`：已出完的座位，依名次。事件 `{type:'finish', player, rank, text}`。
- 投票第 3 輪 `kind:'finish'`，入座 3 人以上才問；2 人局一律 first。再來一局沿用。vote 帶 `final`，表示這輪結束後就發牌。lobby 帶 `finish`。

## 吹牛：湊齊四張要丟掉（固定規則）
- 發完牌後（從先出的人開始）與每次收牌後，手上每滿 4 張同點數真牌就公開丟出遊戲，進 `state.discard`。鬼牌不能湊。
- 事件 `{type:'quad', player, rank, cards, text}`；`view.gone:{點數:已丟張數}`。發牌時的事件放在 `view.notices`，第一手出牌後清空。
- 整個點數都湊齊丟光後不能再喊，遞增與相鄰會跳到下一個還在的點數。所有點數都丟光（只剩鬼牌）時不限制，避免卡住。
- 丟到沒有手牌就算出完，照 finish 處理。

## 退出這局、不退房
- 玩家端 → 房主：`quit-game`、`resume-game`；房主限定 `end-game`（牌局中）、`cancel-vote`（投票中）。
- 退出者 `member.quit`，由系統每 0.7 秒代打一步，質疑窗一律相信。他的 view 沒有任何手牌，並帶 `quit:true`。下一局、重新投票、回等候室時清除。
- 在座的人全部退出或離開就作廢。作廢與 `end-game` 都不計分，累計分數回到上一局結束時（`d.kept`）。

投票每輪改為 **10 秒**（使用者 2026-12-24 23:50 指定），畫面上方固定顯示倒數條。

# 第五版：AI 電腦玩家、玩家 ID、戰績與成就

使用者的選擇：雲端存檔；AI 用於「人不夠時補位」「單人練習」「可選難度」（**不**要用 AI 接手斷線或退出的人，那部分維持現狀）；戰績同房可見，再加全體排行榜。

## AI（甲）
- `src/ai/index.js`：`decide(view, level, rng) -> action`。**只能用該座位的 view**（公開資訊＋自己的手牌），不可碰 state 或別人的牌。level：easy／normal／hard。在房主裝置本機執行，不連任何外部服務。
- 大老二內建的玩法（2～4 人、兩種結束方式）「困難」都用自學 AI：`src/ai/bigtwo-net.js`（輸入、網路計算、往後試打）。網路有四個，由 `which()` 決定用哪個，用到才下載，各約 790 KB～1.2 MB：`bigtwo-net-weights.js`（4 人經典、第一名就結束）、`-last.js`（4 人經典、打到剩一人）、`-joker.js`（鬼牌亂鬥）、`-all.js`（其他）。都由訓練專案的 `big2_export.py` 產生，不要手改。原本的困難改當「普通」。改過規則的局（例如能單出三條）照舊用原本的打法。`runner.js` 先等 `warmup()` 下載，最多 3 秒，載不到就用原本的困難。鬼牌要代替哪張由 AI 用 `as` 指定。輸入來自 `view.memory.by`（各家出過的牌）和 `shy`（各家在多小的單張、對子前喊過不出）。改動大老二規則或事件時，要重跑 `test/bigtwo-net.test.js`。
- 吹牛「困難」在 4 人、一副牌、經典玩法、第一名出完就結束時，改用自學 AI：`src/ai/bluff-net.js`（輸入、網路計算、挑牌）與 `src/ai/bluff-net-weights.js`（由訓練專案的 `export.py` 產生，不要手改）。其他玩法 `learned()` 回 null，照舊用 `bluff.js` 的打法。它的輸入從 `view.memory.log`（全桌公開事件，只留點數）和 `laid`（自己每手出過的點數）重算，順序與數值要和訓練時完全一致；改動引擎的吹牛事件或規則時，要重跑 `test/bluff-net.test.js`。
- 成員加 `bot: 'easy'|'normal'|'hard'`。電腦有名字與頭像，座位顯示「電腦」與難度小牌；不投票、不算在「所有人都投了」裡、不觸發廢票；不能當房主。
- 等候室房主按「加入電腦」選難度；玩家名單可移除。人數滿時有真人進來，下一局由真人取代最後加入的電腦。全部真人離開或退出，牌局作廢（電腦不算真人）。
- 首頁「單人練習」：選遊戲、玩法、難度、對手人數，直接開局，不連網也能玩；沿用同一個 Room 與牌桌。
- 出手延遲 0.7–1.8 秒，看起來像在思考；質疑窗也有自然的反應時間。困難級的運算不可卡住畫面（單次主執行緒阻塞 50ms 以內，必要時用 Worker 或分段）。

## 玩家檔案（乙）
- 儲存：Vercel Blob（私人），單一檔 `db.json`，條件式寫入（ETag／ifMatch）失敗就重讀重試。免費額度每月寫 2,000、讀 10,000，**一局最多一次寫入**，暖機中的函式用記憶體快取，排行榜回應加 CDN 快取。db 內自行累計當月寫入數，超過 1,700 時回 `{ok:false, later:true}`，客戶端留在本機待送。
- 身分：客戶端產生玩家 ID（顯示為 `名字#1234`，內部另有不可猜的 id）與救援碼（16 碼、分組、排除易混字元）。伺服器只存救援碼的雜湊。換裝置輸入救援碼找回。沒有密碼、email 或任何個資。
- 票券：`POST /api/profile {op:'ticket'}` 用伺服器密鑰簽出 12 小時有效的票券（無狀態，不寫入）。密鑰第一次啟動時隨機產生並存在 db 內，絕不外送。玩家把票券（不是救援碼）交給房主，局終房主一次送出整局報告；伺服器驗證每張票券、以 gameId 去重。
- 排行榜只計「至少兩位不同真人」的牌局，單人練習只算個人紀錄與部分成就，且先累積在本機、合併後才上傳（最多每 10 分鐘一次）。
- 玩家可選「不上排行榜」與「刪除我的資料」。
- 沒網路或雲端失敗時，牌局完全不受影響，戰績先存本機待送。
- 限制輸入大小、型別、名字長度，每 IP 速率限制（記憶體），名字一律用 textContent 顯示。

## 檔案分工
- 甲：src/ai/*、src/room.js、src/main.js、src/ui/lobby.js、src/ui/practice.js、test/ai.test.js、test/room.test.js、test/e2e.mjs 的 AI 情境
- 乙：api/profile.js、src/profile.js、src/achievements.js、src/ui/profile.js、src/ui/profile.css、src/ui/home.js、test/profile.test.js、test/profile-e2e.mjs
- 乙需要在 room.js、main.js、lobby.js、table.js、scene.js 接線時，只用小範圍 Edit，不可整檔覆寫；甲先給出 Room 的 `onOver(report)` 掛鉤與成員 `ticket`、`profile` 欄位（join 訊息帶 `ticket` 與公開摘要）。

## 玩家名片（丙；使用者指定「好看的名片與動畫，參考荒野亂鬥和其他 MOBA 的名片設計」）
只借鏡類型慣例（大角色、斜切構圖、分級外框、稱號、徽章展示欄、對戰登場），圖案、圖示、名稱、版面全部原創，不使用任何遊戲的角色、標誌、字型或素材。
- 資料介面（乙提供，丙先用假資料）：
  `Profile = { id, tag:'名字#1234', name, avatar:'a1', level, xp, xpNext, title:'稱號id', frame:'ab|ac', badges:[成就id 最多3], stats:{ games, wins, winRate, streak, bestStreak, bigtwo:{games,wins,...}, bluff:{games,wins,caught,fooled,...} }, achievements:{id:{at,progress}}, unlocked:{titles:[],frames:[]} }`
- `src/ui/card3.js`：`playerCard(profile, { size:'full'|'banner', animate }) -> Element`
  - full：直式大名片（320×474）：照片（寬高約 10:9）、最多 3 枚徽章、名字、等級・稱號、勝場／勝率／最高連勝。可拖曳傾斜、點一下翻面看詳細戰績與徽章。
  - banner：橫式，用於排行榜、首頁。
  - 名片框兩款可切換（profile.frame）：`ab` 邊緣光＋雙細線、文字置中；`ac` 邊緣光＋內凹角＋淡金細線、文字靠左。材質是雲母底加毛玻璃。沒有段位。舊存檔的 `theme` 忽略，舊的段位外框值視為 `ab`。
  - 模糊與光暈不做動畫；省電模式拿掉模糊層。
- `src/ui/intro.js`：`playIntro(app, profiles)`：投票結束、洗牌前播 2.5 秒登場，各家 banner 從兩側斜切飛入、停頓、收回到座位；可點擊跳過；電腦玩家也有名片。中途接回不播。
- 勝利時結算面板上方出現贏家名片的勝利動畫；升級、解鎖成就各有演出（成就通知從上方滑入，稀有度分色，多個依序播放）。
- 名片編輯畫面：換頭像（現有 8 個，順便完成先前預留的選角）、稱號、名片框、展示徽章；未解鎖的顯示條件。
- 2 款名片框、12 個稱號、24 個以上成就圖示（SVG，同一套風格）。
- 效能標準照第四版（390x844@3x 合成層：閒置 40MB、峰值 90MB 以下；閒置不重繪；lite、prefers-reduced-motion 有靜態版）。
- 檔案分工補充：丙負責 src/ui/card3.js、src/ui/intro.js、src/ui/profile.js（名片編輯與檢視、排行榜畫面）、src/ui/profile.css、src/ui/badges.js、public/ 內的新圖；乙改為只負責 api/profile.js、src/profile.js、src/achievements.js、src/ui/home.js 與接線。
- 成就清單（id、名稱、說明、稀有度 1–6、目標數）由乙在 src/achievements.js 定義並**最先完成**，丙依此畫圖示。

## 戰績資料與接線（乙；甲、丙請看）
- `src/achievements.js`（已完成）：`ACHIEVEMENTS`（27 個，含 rarity 1–6、goal、hidden、solo）、`RARITY`、`TITLES`、`FRAMES`、`needText(need)`、`normalize(raw)`（外來資料一律先過它）、`newProfile({id,name,avatar})`、`applyReport(profile, report, pid) → { profile, unlocked, levelUp, items, xpGain, win, ranked }`。`celebrate(result)` 收到的就是這個物件。別人的公開檔案沒有 id，其餘欄位相同；隱藏成就未解鎖時不要顯示說明。
- `src/tally.js`（乙）：房主端的每局事實統計（`newTally`、`feed`、`makeReport`、`reportFor`）。甲已在 Room 接好，先前說要改用 stats.js 的那段作廢。
- `src/profile.js`（乙）：`getProfile()`、`onChange(fn)`、`publicProfile()`、`updateCard({name,avatar,title,frame,badges,hide})`、`fetchLeaderboard()`、`recover(code)`、`deleteMe()`、`recoveryCode()`、`syncState()`。畫面（丙）只透過這些存取資料。

### 甲已接好（乙不用再改 room.js 的 deal、apply、tick、after）
- `new Room({ ..., onOver, practice })`：每局恰好呼叫一次，用的就是乙的 `newTally`／`feed`／`makeReport`，另加 `practice`、`players[].ticket`、`rank`、`stats`。先記 `d.reported` 才呼叫，重新整理不會重複；作廢不呼叫。
- `room.join(token, name, now, { ticket, profile })`、`room.setIdentity(pid, { ticket, profile })`。ticket 上限 2048 個可見 ASCII 字元，profile 是純 JSON、上限 2500 字元；lobby 的 `members[]` 有 `bot`、`profile`，沒有 ticket。profile.avatar 合法時會變成座位頭像。profile 是玩家自報的，畫面顯示前要過 `normalize`。
- main.js：`app.ident = () => ({ ticket, profile })`、`app.onOver = report => {}` 由乙指定；票券或名片更新後呼叫 `app.sendIdent()`。單人練習也走 `app.onOver`，`report.practice` 為 true。

### 乙的接線（src/career.js；甲、丙請看）
- `src/career.js`：`wire(app)`（main.js 開機呼叫）、`myCard()`（首頁自己的 banner）、`openSeat(pid)`（點座位看名片）、`profiles(lobby)`（給 `playIntro` 的檔案陣列，依座位順序，每筆另有 `bot`）、`show()`（局終演出）、`askCode()`（救援碼提示）。
- 丙的匯出要符合：`celebrate(result)` 回 Promise，全部播完才 resolve；`playIntro(app, profiles)` 回 Promise，播完或跳過就 resolve；`playerCard()` 收到的檔案可能有 `bot:'easy'|'normal'|'hard'|null`、`guest:true`（沒有檔案的真人）。`openProfile(app, profile)` 的 profile 有 id 就是自己（可編輯），沒有 id 是別人（只能看）。編輯畫面請放：救援碼（`recoveryCode()`）、輸入救援碼找回（`recover(code)`）、「不上排行榜」（`updateCard({hide})`）、「刪除我的資料」（`deleteMe()`，要再確認一次，並說明備份檔最多會再保留 7 次每日備份）、「排行榜會顯示你的名字，建議用綽號」。
- 給甲：投票後第一局會先播約 2.5 秒登場再洗牌發牌（約 3 秒），再來一局只有洗牌發牌。電腦的第一手請等這段播完再出（投票後 6 秒、再來一局 3.5 秒），否則會打斷動畫。
- 甲的 `src/ui/practice.js` 匯出 `openPractice(app)`，首頁按鈕會呼叫它。

### 電腦玩家與單人練習（甲，已完成）
- `src/ai/index.js`：`decide(view, level, rng, effort?, late?)`、`think(...)`（產生器，可分段）、`LEVELS`。`bigtwo.js`、`bluff.js` 是兩套打法；`memory.js` 由 Room 累積公開事件（`d.memory`，只在有電腦時），`recall(i)` 只多給本人「自己打出去的是哪幾張」，放在 `view.memory`；`runner.js` 在瀏覽器主執行緒每段約 4 毫秒分段算，不用 Worker。
- Room：`addBot(by, level)`、`setBot(by, pid, level)`、`kick` 移除、`startPractice(pid, { game, mode, level, bots, finish }, now)`；建構子多 `brain`、`pace`、`practice`。lobby 帶 `practice` 與 `members[].bot`。訊息：房主 `bot-add {level}`、`bot-set {pid, level}`。
- 座位不夠時真人優先，電腦照加入順序，最後加入的先讓位；讓位的電腦留在名單上，有空位就回來。人數上限只看真人，電腦再多也不擋大老二。
- 局面編號 `room.spot`：思考結果回來時編號變了就丟掉。有人按「相信」不算新局面。
- 出手前會等演出播完（`DEAL_MS`、`INTRO_MS`、`SHOW_MS`）。改動畫長度時要一起改。
- 單人練習存在 localStorage `rj-practice`，沒有房號、不開任何連線。`?botpace=0.05` 讓電腦動快，只在本機網址有效。
- 強度量測：`node test/arena.mjs 400`。

### 帳號登入（乙；選用）
- 規則在 `src/account.js`（伺服器與畫面共用），畫面 `src/ui/account.js` 的 `openAccount(view?)`。`src/profile.js` 新增 `account()`、`hasRecord()`、`register(user, pw)`、`login(user, pw)`、`changePassword(old, pw)`、`resetPassword(救援碼, pw)`、`logout(force)`、`takeNotice()`。
- 憑證：沒有帳號用 id＋救援碼；註冊或登入後用 id＋裝置金鑰（伺服器只存雜湊，最多 5 台）。改密碼後其他金鑰失效，那台裝置收到 `logout` 就換成新玩家。用帳號登入的裝置沒有救援碼，`recoveryCode()` 回空字串。
- 切換帳號：`savedAccounts()`、`switchAccount(id)`、`registerAnother(user, pw, name)`、`forgetAccount(id)`、`accountsFull()`。其他帳號的裝置金鑰存在 localStorage `rj-accounts`（最多 4 個，不含現在這個，沒有密碼）；登出不會留在裡面。換之前先向雲端確認金鑰有效，也要把現在的戰績存完，失敗就留在原帳號。頭像照片跟著帳號走。在房間裡（含單人練習）不能切換。
- 換身分一律走 `become()`：還沒送出的牌局會帶著舊身分的票券繼續補送。
- 名字同步：`setName`、`updateCard({name})` 把新名字放進 `card.name`，約 8 秒後用 `save` 存上雲端；`took()` 收到雲端版本時，這台沒有待存的名字就換成雲端的（寫回 `rj-name`）。票券帶 `keep`，不會改既有存檔的名字，免得別台裝置的舊名字蓋回來。`wake()`（開網頁、回到畫面、恢復連線、打開自己的名片，30 秒內不重複）用 `get` 加 `fresh` 拿最新的；伺服器每天只多讀 `LIMITS.sync` 次，用完就看 5 分鐘快取。
- 頭像照片（登入帳號才有）：`photo-set { photo: dataURL|null }`、`photo-get { v }`，只有本人能用。每張圖是私人 Blob 裡的一個 `photo/亂數.json`，存檔只記 `pic: { v, f }`；檔名 `f` 不可回傳。換圖順序是先寫新圖、再改存檔、最後刪舊圖；刪帳號、被淘汰時由 `commit` 一起刪。要刪的檔名和存檔一起寫進 `trash`，刪失敗或沒收到回應時，重試或下次存檔會補刪；存檔可能還指著的檔案絕不刪，寧可多佔空間。
- 照片的客戶端狀態：`pic`（已同步的版本）、`picOut`（等著上傳或移除）、`cloud`（雲端版本）。`photoPicked()` 只在使用者親手換圖時呼叫；沒登入時選的、改版前就有的圖**絕不自動上傳**，要按「存到雲端」（`savePhoto()`）。雲端已有圖時以雲端為準。登出、被遠端登出、用救援碼換身分時，原帳號的照片一定從這台裝置拿掉；`logout()` 會先補存，存不了回 `photo: true`，畫面要先提醒。
- 玩家存檔多了 `u`、`pw`、`dev`、`pic`；改寫 `d.players[id]` 時一定要保留（`...extraOf(p)`），否則帳號會不見。

## 上傳的圖片（甲；名片請用這裡的介面）
- `src/ui/photo.js`：
  - `photoOf(member)`：給有 `pid` 的物件（`lobby.members[]` 那筆、`profiles()` 或 `cardOf()` 的結果）或直接給 pid，回 `data:image/webp|jpeg;base64,…` 字串，沒有圖、還沒收到、或被我隱藏時回 `null`。電腦玩家一定是 `null`。
  - `myPhoto()`：自己的圖或 `null`，不在房間裡也能用（首頁名片、「我的名片」用這個，因為自己的 profile 沒有 pid）。
  - `onPhoto(fn) → 取消函式`：圖有變時呼叫 `fn(pid)`；`fn(null)` 表示自己的圖變了但不在房間裡。在房間裡改自己的圖，pid 就是自己的 pid。
- 圖固定 256×256 方形，小於 24KB。只能指派給 `img.src`，不可進 innerHTML。登入帳號時會存到雲端（見「帳號登入」），但排行榜沒有這張圖，一律用小人。
- `setPhoto()` 是使用者親手換圖；換帳號、雲端同步來的圖用 `wearPhoto()`，不會再送回雲端。
- 小圓頭像用 `avatar(id, pid)`：有給 pid 就會自動換成照片並跟著更新，不用自己監聽。
- 拖曳換圖：`dropZone(dialog, () => 可以放的元素[], say, done)`，視窗開著時才監聽，關掉就收。別人的名片給空陣列，只擋瀏覽器跳去開圖。只收檔案，不去抓網址。
- 傳送規則寫在 `src/photos.js` 開頭。圖不在 Room 狀態、存檔或廣播裡。

# 離線玩（沒有網際網路，同一個熱點或 Wi-Fi）
- 網頁存在裝置裡：`src/sw.js`（內容由 vite.config.js 的 `offline()` 在建置時補上版本與檔案清單）。只在正式建置有效，`npm run dev` 沒有。影片不預先下載，用 Wi-Fi 時在背景補存。
- 身分：每台裝置一張固定的 WebRTC 憑證（`src/lan/known.js`，IndexedDB `rj-lan`），指紋就是身分。連線時用 `{t:'card',id,fp}` 交給房主，房主以 `{t:'cards',list}` 發給全桌；線上、離線都會交換。各自存在自己的 `localStorage['rj-known']`，不上傳。60 天沒同桌就清掉，加了好友的不清。
- 連線：`src/lan/peer.js` 做出和 PeerJS 相同介面的物件，交給 net.js 的 `lan` 參數，房間、投票、牌局完全共用。沒有備援線路。
- 三種加入：認得的人掃房主 QR code 一次（`#L=`）、輸入個人短碼（8 字以上，和 6 碼房號共用輸入框）、不認得的人互掃。前兩種靠改寫 SDP 的 ice-ufrag／ice-pwd；瀏覽器不准改時自動只剩互掃。
- 房主要允許過相機（或麥克風），瀏覽器才會給真實的區網位址。
- 房主重新整理後，玩家要重掃一次；玩家自己重新整理會自動接回。
- 測試：`npm run build` 後執行 `node test/offline-e2e.mjs`。
- Android 17 起，Chrome 沒有「附近的裝置」權限就連不到區網裝置，瀏覽器不會提示；`src/lan/device.js` 用 client hints 問真正的 Android 版本並提醒，連不上時把敲門次數記進診斷資料。
- 熱點要在網頁打開之前就開好，Chrome 才列得出熱點的位址；順序反了就重新整理。
