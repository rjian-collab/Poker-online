# 接手說明：「來一桌」撲克牌網站

給接手的 Claude（或人）看。內容是打包當下（2026-12-27）的狀態；開工前請先 `git fetch`，以 GitHub 上的實際狀況為準。

## 0. 接手後第一件事

查 GitHub Actions 這次測試的結果（交接時**仍在執行，結果未知**）：
https://github.com/rjian-collab/Poker-online/actions/runs/52066674137

如果**失敗**：正式站已經是新版（含同花順），要回報使用者，然後修正或退回。**退回前要先問使用者。**

## 1. 專案是什麼

- 多裝置 P2P 撲克牌網站，玩法有大老二、吹牛。
- Vite + 原生 JavaScript；連線用 PeerJS，MQTT 當備援。
- 正式站：https://poker-online-tau.vercel.app
- **push `main` 就會自動部署到正式站。**
- 玩家資料存在 Vercel Blob。**不要解密、不要印出任何環境變數。**
- 規則看 `RULES.md`，程式分工看 `CONTRACT.md`。

## 2. 分支

| 分支 | 內容 |
|---|---|
| `main` | 正式網站的程式 |
| `feature` | 已併入 `main` 的 `f61416b`，加上本檔案和 `handoff/`（動畫原始碼、預覽影片） |

`feature` 不會自己跟著 `main` 更新。要改網站程式，請從最新的 `origin/main` 開工；`handoff/` 不要併進 `main`。
儲存庫是**公開的**，任何人都看得到這裡的檔案。

## 3. 安裝與測試

```sh
npm ci
npm test           # 單元測試
npm run build
npm install --no-save playwright@1.63.0
node test/e2e.mjs          # 端對端
node test/profile-e2e.mjs  # 端對端（帳號、名片）
```

- 兩支 e2e **不要平行跑**。
- 瀏覽器：需要 Playwright 的 Chromium（`npx playwright install chromium`）。套件裝在別處時，用環境變數 `PLAYWRIGHT=套件路徑`。
- `.github/workflows/test.yml` 是使用者自己加的，**不要改**。它只在 push `main` 或手動觸發時跑。

## 4. 工作約定

1. 改畫面：**先出預覽**，使用者同意了才改正式程式。
2. 上線順序：**先 GitHub，再 Vercel**。
3. 回覆用**繁體中文**，寫給程式新手看得懂的程度。
4. 叫牌格式固定：「OOO使用了 [數字] [牌種]！」
5. 牌型名稱是「**同花順**」。
6. 不合格的動畫版本，自己先擋掉，只留**一張關鍵格截圖**報備。不合格指：看不出主體、畫風不一致或像貼紙、破圖、不合要求、手機上看不清。
7. 等待長時間工作時，**不要一直查看**，隔幾分鐘看一次即可（省 token）。
8. 主字型子集（`public/fonts/title.woff2`，用 `tools/font.py` 產生）上限 **153,600 bytes**。

## 5. 進度

### 已上線
- 鐵支「百鍊成鋼」動畫（字型 Shippori Mincho B1）
- 嗆聲彈出
- 鬼牌手選面板
- 順子 A2345 同點時比「2」的花色
- 一條龍規則（不限制出牌時機）。**正式站目前沒有一條龍的專屬動畫。**

### 同花順動畫：已上線（`main` 的 `f61416b`）
- 做法：影片（背景、花）＋網頁疊上實際打出的牌和叫牌字。整段約 8 秒、點一下可跳過、自己出牌顯示「你使用了」。
- Vercel 部署 `dpl_A5fys9pSLnPkYw2Ztdg86uduKWF8`：READY。
- 正式站只用 360×640 畫面實打過**紅心 9–K**：影片與 JSON 回應 200，console 沒有錯誤。其他花色沒有在正式站實打。
- **真的 iPhone、Safari、低耗電模式都沒測過。**
- 推送前的本機測試：`npm test`、`npm run build`、`e2e.mjs` 全過；`profile-e2e.mjs` 有 9 項通過，「帳號」「首頁」兩項因為本機測試被中止而**沒跑完**（不是檢查失敗）。
- GitHub Actions 的結果見第 0 節。
- 背景圖是 **Canva AI 生成**的（網站上要保留 AI 生成的註記）。

### 一條龍四條龍（水、火、風、土）
- 預覽已完成，**尚未上線，等使用者回饋**。
- 使用者提過的要求：四條龍周圍用不同元素、字體效果也不同；火龍要大片的卷狀火焰搭配火星、要飄逸。
- 已知缺點：火龍偏紅、偏滿。
- 若要上線，還需要：改成透明影片（含 iPhone 備援格式）、玩家名字改由網頁疊字（預覽裡寫死「王小胖」）。

## 6. `handoff/` 裡有什麼

```
handoff/
  restore.sh            把原始碼放回腳本寫死的路徑並編譯
  anim/dragon-water/    水龍
  anim/dragons/         火、風、土龍
  anim/flush/ground/    同花順 3D 場景（MP4／GIF 預覽版）
  anim/flush/render/    同花順網頁版用的畫格與軌跡、驗收腳本
  anim/flush/tools/     底圖處理、轉場、網頁版編碼
  anim/flush/anime-dl/  Canva AI 生成的背景原圖（公開前已移除檔案內的作者姓名等資訊，畫面沒變）
  anim/flush/table/     轉場用的牌桌截圖（測試用假名）
  previews/             目前最新版預覽（dragons、flush、features）
  licenses/             牌面圖片來源與授權
```

## 7. 重跑動畫

### 需要的環境
腳本裡寫死了 `/home/claude/...` 路徑，以 Linux 為準。

- Python 3：`pip install numpy opencv-python-headless pillow cairocffi`（`cairocffi` 需要系統的 cairo 函式庫）
- `gcc`、`ffmpeg`
- 字型：系統套件 `fonts-noto-cjk`（腳本讀 `/usr/share/fonts/opentype/noto/`，沒有放進儲存庫）
- Node.js 22；同花順另需 `three@0.188.0`（`restore.sh` 會裝）和 Playwright
  - `capture.mjs`、`web-capture.mjs`、`play.mjs` 從 `/opt/npm-tools/node_modules` 載入 Playwright。沒有這個資料夾時，改檔案裡的 `createRequire(...)` 那一行。
  - `play.mjs` 指定瀏覽器 `/opt/pw-browsers/chromium`，路徑不同要改。

先在專案根目錄執行一次（會覆蓋 `/home/claude/` 底下同名的動畫資料夾）：

```sh
sh handoff/restore.sh
```

### 水龍
```sh
cd /home/claude/anim-ink
python3 render.py 1.9 3.3   # 只算第 1.9、3.3 秒，輸出 t1.9.png、t3.3.png
sh out.sh                   # 全部重算，輸出 GIF、關鍵格 PNG、透明 webm/webp
```

### 火、風、土龍
```sh
cd /home/claude/anim-elements
ELEM=fire python3 render.py 3.3   # 單張試算，輸出 fire/test/t3.3.png
sh st.sh                          # 三條龍全部畫格
for e in fire wind earth; do python3 out.py $e; done   # 轉成 GIF 和 PNG 到 /home/claude/out
python3 review.py                 # 檢查用的總覽圖
```

### 同花順（預覽 MP4／GIF）
花名與花色：`peach`=黑桃櫻花、`peony`=紅心牡丹、`hydra`=方塊繡球、`plum`=梅花梅。
```sh
cd /home/claude/photo3/ground
for k in peach peony hydra plum; do node capture.mjs $k 360 640 12; done
sh run_outro.sh            # 接上收回牌桌轉場，輸出到 out-new/
```
`sheet.py` 會用 `/home/claude/out/` 裡的四支 GIF 拼對照圖（先把 `out-new/` 的 GIF 複製過去）。

### 同花順（網頁版素材）
```sh
cd /home/claude/flush-render
for k in peach peony hydra plum; do node web-capture.mjs $k 24; done
python3 occ.py             # 檢查牌有沒有被花擋住
python3 /home/claude/photo3-tools/encode_web.py . /tmp/flush-out
```
- `encode_web.py` 是打包時**重建**的（原本的編碼指令沒有存檔）。打包當下用它重跑，產出的 4 支 mp4 和 4 個 json 與後來上線的版本逐位元組相同；換一台電腦、換 ffmpeg 版本，mp4 可能略有差異。
- `record.mjs`、`try.mjs`、`edge.mjs`、`edge2.mjs`、`rules.mjs` 是網頁版的驗收腳本，需要先啟動網站（`play.mjs` 預設 `http://127.0.0.1:5391/`），要用含 `flush.js` 的程式（`f61416b` 之後）。

### 底圖（一般不用重跑，成品已附上）
`ground/prep.py`、`prep2.py`、`prep3.py` 從 `anime-dl/` 做出人物與花簇去背圖和背景；`tools/abg.py` 裁切、柔化背景。重跑會蓋掉現有成品。

## 8. 換帳號後要做的事

1. 用新的 Claude 帳號連接 GitHub（授權 `rjian-collab/Poker-online`）。
2. 需要管理部署時，再連接 Vercel。
3. 對新的 Claude 說：「**請讀 feature 分支的 HANDOFF.md 接手**」。

舊帳號工作環境裡、沒有放進本分支的檔案不會跟過去。
