# 家暮らし

[![Live Demo](https://img.shields.io/badge/demo-app.kansoapp.org-5B4FE8?style=flat-square)](https://app.kansoapp.org/#/)
[![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?style=flat-square&logo=node.js&logoColor=white)](server/package.json)
[![Vue 3](https://img.shields.io/badge/Vue-3-4FC08D?style=flat-square&logo=vue.js&logoColor=white)](client/package.json)
[![Quasar](https://img.shields.io/badge/Quasar-2-1976D2?style=flat-square&logo=quasar&logoColor=white)](client/package.json)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-13%2B-4169E1?style=flat-square&logo=postgresql&logoColor=white)](server/migrations)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](LICENSE)

最初是一套記帳工具，後來逐步納入家事分工、購物清單、孩子的成長紀錄等功能，因此更名為「家暮らし」，定位為一套完整的家庭生活管理系統。同一份前端程式碼可打包為 **Web（PWA）**、**行動應用程式（Android / iOS）**、**桌面應用程式**，並共用同一套後端 API。

**🔗 線上體驗：[app.kansoapp.org](https://app.kansoapp.org/#/)**（註冊新帳號即可建立自己的帳本；本機執行時可使用 `npm run seed:demo` 建立一組含示範資料的帳號）

**🆕 [AI 管家](#-ai-管家不只記帳)**：打一句話記帳、問帳本或預算／股票／購物清單／家事分工等其他頁面的問題、拍收據自動辨識，也能幫忙新增或修改這些頁面的資料（確認才存檔），全部由自架的 Gemma 模型處理，帳本不用交給第三方 AI 服務。任何頁面右下角（手機版在右上角）都有機器人圖示可以隨時叫出來。

**🆕 [LINE 記帳](#-line-記帳不用打開-app)**：在 LINE 傳「午餐 120」或一張收據照片，確認後就入帳；全家共用一個官方帳號，各自記在自己名下。

**📐 [系統架構與設計說明](docs/architecture.md)**：完整流程圖、AI 的信任邊界、Webhook 安全性與各項設計決策。

前端採用 Quasar 2 + Vue 3（Composition API）+ Pinia，後端採用 Node.js / Express / PostgreSQL，並以 JWT 處理身分驗證、zod 進行輸入驗證。

| 部分 | 技術 |
|---|---|
| 前端 | Quasar 2 + Vue 3 + Pinia + Vue Router + axios |
| 手機 App | Quasar Capacitor 模式 |
| 桌面版 | Quasar Electron 模式 |
| 後端 | Node.js 20+ / Express 4 / zod / JWT |
| 資料庫 | PostgreSQL 13+ |

---

## 🏗️ 系統架構

```mermaid
flowchart LR
  subgraph C["使用者端（同一份 Quasar 程式碼）"]
    W["🌐 Web / PWA"]
    M["📱 iOS / Android"]
    D["💻 桌面版"]
  end
  L["💬 LINE"] --> LP["LINE Platform"]
  C -->|HTTPS| CF["☁️ Cloudflare Tunnel"]
  LP -->|Webhook| CF
  CF --> E["Express API"]
  E --> P[("PostgreSQL")]
  E --> G["🤖 自架 Gemma"]
  E -.->|回覆・提醒| LP
```

所有入口共用同一套 API 與權限；AI 跑在自己的機器上；整套系統部署在家裡的一台 Mac，透過 Cloudflare Tunnel 對外，不需要固定 IP。各環節的細節與設計理由請見 **[docs/architecture.md](docs/architecture.md)**。

---

## ✨ AI 管家：不只記帳

家暮らし 串接自架的 Gemma 模型（[言の葉 kotonoha](https://github.com/a40796/gemma-api)，跑在自己電腦上的 Ollama），不用把帳本交給任何雲端 AI 服務。任何頁面右下角（手機版右上角）的機器人圖示都能叫出同一個聊天視窗：

| | |
|---|---|
| 💬 **一句話記帳** | 輸入「昨天全聯買菜 486、午餐 150」，自動拆成兩筆，整理出日期、分類、金額、店家。每筆都先給你確認，按「確認儲存」或「全部儲存」才會入帳，也能點「修改」打開原本的記帳視窗調整。 |
| 📊 **問帳本或其他頁面** | 「這個月餐費花多少」「哪類最花錢」，也能問預算、股票、資金分配筆記、購物清單、家事分工、寶寶成長、帳戶、定期收支。模型只決定要查什麼，實際查詢由後端用參數化 SQL 在你的帳本裡執行，答案的數字都來自真實資料，不是模型猜的。可以展開「查詢了哪些資料」看它查了什麼。 |
| ✅ **新增或修改其他頁面的資料** | 「股票加本金 5000」「購物清單加牛奶」「設定餐飲預算 8000」。模型只會整理出一筆動作草稿（要呼叫哪個既有 API、帶什麼參數），顯示摘要給你確認，按「確認」才會真的呼叫那個 API 存檔；檢視者看不到這個動作草稿，只能查詢。 |
| 🧾 **拍收據辨識** | 拍發票或收據，自動抓出總金額、日期、店家和品項，民國年自動換成西元。照片在手機上先縮小再上傳，伺服器只在記憶體裡處理，不會存檔。 |

<p>
  <img src="docs/images/ai-chat-mockup.svg" alt="設計稿：一句話記兩筆、新增股票、問這個月哪類最花錢" width="64%">
  <img src="docs/images/ai-mobile-mockup.svg" alt="設計稿：手機版任何頁面右上角的機器人圖示叫出 AI 管家" width="30%">
</p>
<img src="docs/images/ai-receipt-mockup.svg" alt="設計稿：收據辨識出金額、日期、店家與品項" width="64%">

<sub>以上為示意設計稿，非真實帳本畫面或資料。</sub>

**怎麼運作**：模型只負責「理解」，從不直接碰資料庫。

```mermaid
flowchart LR
  U["一句話／問題／收據"] --> G["Gemma<br/>結構化 JSON"]
  G --> V["後端檢查<br/>名稱對 ID・金額日期正規化<br/>漏掉的段落重問"]
  V --> C{"使用者確認"}
  C -->|確認| DB[("寫入")]
  G -.->|"問帳本或其他頁面：只能呼叫白名單工具"| Q["參數化 SQL<br/>限定目前帳本"]
  Q -.-> G
  G -.->|"要新增/修改：只能提出白名單動作"| A["動作草稿<br/>method/url/body"]
  A -.->|確認| DB
```

- **隱私**：記帳資料與收據照片只在你自己的伺服器和自己的 GPU 之間流動；送給模型時固定關閉網路搜尋。
- **可靠**：要求模型輸出 JSON Schema（Ollama structured output），後端再做一次檢查：分類對不到時用字詞相近度與常見關鍵字對應；模型漏掉某一筆時，會把句子拆段逐段重問；店家沒填時從常見店家名稱補上。
- **新增/修改一樣不信任模型**：模型只能從固定的動作清單挑一個、填參數；後端把名稱對回 ID 後，產生的是一筆呼叫既有 REST API 的草稿（method/url/body），確認後才真的呼叫那個 API——權限檢查、資料驗證都還是那個 API 原本就有的，模型本身從頭到尾不碰資料庫。
- **權限沿用帳本設定**：記帳者以上才能記帳、辨識收據、新增修改其他頁面的資料，檢視者只能查詢和問問題。

**啟用方式**：在 `server/.env` 填入下面三項後重啟（沒填時 AI 頁面會顯示尚未設定，其他功能不受影響）。

```bash
GEMMA_API_URL=https://ai.你的網域     # kotonoha 的網址
GEMMA_USERNAME=...                   # kotonoha 帳號
GEMMA_PASSWORD=...
```

API 在 `/api/books/{bookId}/ai/*`（`parse`、`ask`、`message`、`receipt`、`status`），詳見 Swagger 文件的「AI 管家」分類。收據辨識需要 kotonoha 支援圖片的版本與有視覺能力的模型（例如 gemma4）。

---

## 💬 LINE 記帳：不用打開 App

全家加同一個 LINE 官方帳號就能記帳。AI 解析和網頁版共用同一套程式，權限也跟網頁版一樣。

| 傳什麼 | 會發生什麼 |
|---|---|
| `午餐 120`、`昨天全聯 486、加油 1000` | 回覆草稿，按「確認記帳」才入帳；10 分鐘內可以「復原」 |
| 收據或發票照片 | 辨識金額、日期、店家，一樣先給草稿 |
| `這個月餐飲花多少？` | 直接回答，數字來自資料庫 |
| 綁定好幾本帳本時 | 記帳前先問「要記到哪一本？」；問問題直接查並可一鍵改查別本；句首寫帳本名稱（`Albert 牛排 200`）就不用選 |

```mermaid
sequenceDiagram
  autonumber
  actor U as 使用者
  participant L as LINE
  participant S as 家暮らし
  participant G as Gemma
  participant D as PostgreSQL
  U->>L: 午餐 120
  L->>S: Webhook（HMAC 簽章）
  S-->>L: 200（先回應，背景處理）
  S->>G: 句子 + 這本帳本的分類與帳戶
  G-->>S: JSON 草稿
  S->>S: 驗證、對應 ID
  S-->>U: 草稿 + 確認／取消
  U->>S: 確認
  S->>D: 交易內寫入（重新檢查權限）
  S-->>U: 已記錄 + 復原
```

**實作重點**
- **安全**：用原始 body 驗證 `x-line-signature`（HMAC-SHA256 + `timingSafeEqual`），所以 webhook 掛在 `express.json()` 之前。
- **可靠**：先回 200 避免 LINE 逾時重送，再用 `webhookEventId` 去重；AI 想太久、reply token 過期時自動改用 push。
- **不怕 AI 猜錯**：一律先給草稿，按確認才寫入，寫入前重新檢查成員資格與角色，10 分鐘內可復原。
- **綁定**：在網頁「設定 → 成員」填入 LINE User ID（機器人會告訴你自己的 ID），不需要額外的資料表。

**啟用方式**：在 LINE Developers 建立 Messaging API channel，把 Webhook URL 設為 `https://你的網域/api/line/webhook`，並在 `server/.env` 填入：

```bash
LINE_CHANNEL_ACCESS_TOKEN=...   # Messaging API 分頁的 long-lived token（也用於到期提醒）
LINE_CHANNEL_SECRET=...         # Basic settings 分頁的 Channel secret
```

---

## 快速開始

```bash
docker compose up -d db        # 或使用現有的 PostgreSQL
```

```bash
cd server
cp .env.example .env           # 請記得修改 JWT_SECRET
npm install
npm run migrate                # 建立資料表
npm run seed:demo              # 選用：建立一組示範帳號 demo@iegurashi.app / demo1234
npm run dev                    # http://localhost:3000
npm test                       # 整合測試，執行前請先準備好資料庫
```

```bash
cd client
npm install
npm run dev                    # http://localhost:9000，API 請求會自動轉送至 3000 埠
```

可使用示範帳號登入，或自行註冊並建立新的帳本。

---

## 三個平台，一份程式碼

行動應用程式與桌面應用程式並非執行於瀏覽器環境，因此打包時務必透過 `API_URL` 指定後端的完整網址，否則將無法連接伺服器。

**Web / PWA**
```bash
API_URL=https://api.你的網域 npm run build:pwa   # 輸出至 dist/pwa，可部署於任何靜態主機
```
加入手機主畫面後，使用體驗接近原生應用程式；僅前端檔案會被快取，資料仍會即時向伺服器取得。

**Android / iOS**（需要 Android Studio，或 macOS + Xcode）
```bash
cd client/src-capacitor && npm install && cd ..
API_URL=https://api.你的網域 npm run dev:android    # 將開啟 Android Studio
npm run build:ios                                   # 需於 Mac 上執行
```
App ID 與名稱可於 `client/src-capacitor/capacitor.config.json` 調整。若在裝置上測試本機 API，請使用電腦的區域網路 IP，手機無法透過 localhost 連線。

**桌面應用程式（Electron）**
```bash
API_URL=https://api.你的網域 npm run build:electron   # 輸出至 dist/electron/Packaged
```
打包結果對應執行當下的作業系統；若需同時產出 Windows 與 macOS 版本，可於 CI 使用兩台不同作業系統的機器各自執行，或改用 electron-builder。

**CORS**：`server/.env` 的 `CORS_ORIGINS` 預設已包含 Web 開發、Capacitor、桌面應用程式（`null` 來源）所需的網域；正式上線時請記得加入實際網站網址。

---

## 功能說明

核心功能為記帳：支出、收入、轉帳皆可記錄，帳戶支援多幣別與匯率換算，並提供分類、預算、儲蓄目標（資金分配筆記）與定期收支等功能。收入可設定分配規則，例如薪資入帳時自動扣除房租、轉入部分金額至共同帳戶；若未預先設定規則，亦可於記錄收入時直接填寫扣除項目，同樣會形成可查詢、可刪除的正常紀錄。定期收支即將到期時，系統可透過 LINE 推播提醒（若未設定 `LINE_CHANNEL_ACCESS_TOKEN`，邏輯仍會正常運作，僅不會實際發送訊息）。股票頁面是獨立的手動記錄，單純列出每一筆本金追加與支出細項，不分月份、不綁定任何帳戶或交易。

系統亦涵蓋多項家庭生活功能：全家共用的購物清單、可設定輪值與連續打卡次數的家事分工看板，以及寶寶成長紀錄——身高體重、疫苗接種、重要里程碑皆記錄於同一條時間軸上，並可附加照片或影片、點擊後放大檢視，身高體重資料會自動生成成長曲線圖。媒體檔案儲存於伺服器本機的 `server/uploads/`，目前未串接雲端儲存服務。

權限分為三級（管理者／記帳者／檢視者），每本帳本至少須保留一位管理者；已有交易紀錄的帳戶、分類與成員將無法刪除，僅能封存，以確保資料的一致性。

---

## 專案結構

```
server/
  migrations/              資料表、外鍵、CHECK 限制，依序執行
  src/services/ledger.js   餘額計算、套用分配規則、定期收支的日期推算
  src/services/notify.js   LINE 推播，沒設 token 時安靜略過
  src/services/gemma.js    呼叫自架 Gemma（kotonoha），token 快取與自動重新登入
  src/services/aiLedger.js AI 管家：一句話記帳解析、各頁面問答的工具呼叫、新增/修改動作草稿、收據辨識
  src/services/lineBot.js  LINE 記帳：訊息分流、草稿確認、復原、多帳本選擇
  src/services/lineApi.js  LINE Messaging API：簽章驗證、reply／push、Quick Reply
  src/routes/line.js       LINE Webhook 入口
  src/jobs/                定期記帳、到期提醒的排程
  src/routes/              每個資源一個檔案
  src/openapi.js           API 規格，Swagger UI 用
  test/                    整合測試（假的 Gemma 與 LINE，真的 PostgreSQL）
docs/
  architecture.md          系統架構、流程圖與設計決策
client/
  src/stores/              auth、book（目前帳本與參考資料）
  src/components/TxDialog.vue   記帳用的主要視窗
  src/components/AiChat.vue     AI 管家的聊天內容，AiPage.vue 與任何頁面的浮動視窗共用
  src/pages/               各功能頁面（AiPage.vue 是 AI 管家的完整頁面）
  src-capacitor/ src-electron/ src-pwa/   各平台打包設定
```

## API 文件

後端啟動後，可開啟 `http://localhost:3000/api/docs` 查看 Swagger UI。使用示範帳號登入取得 token 後，貼至右上角的 Authorize 欄位，即可於網頁上直接測試 API。規格定義於 `server/src/openapi.js`，`npm test` 會同時檢查實際路由與文件是否一致，若有缺漏將會報錯。正式環境預設關閉文件功能，如需開啟請設定 `ENABLE_DOCS=true`。

所有 `/api/books/:bookId/*` 路由皆須帶上 `Authorization: Bearer <token>`，且使用者必須為該帳本的成員：

| 操作 | 門檻 |
|---|---|
| 看交易、報表 | 任何成員 |
| 記帳、存目標、記入定期收支 | 記帳者以上 |
| 改帳戶、分類、成員、分配規則、定期收支設定 | 管理者 |
