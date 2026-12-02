# 家暮らし

全家一起生活的系統：記帳、家事分工、購物清單、寶寶成長紀錄都在這裡。一份前端程式碼同時輸出 **Web（含 PWA）**、**手機 App（Android / iOS）**、**桌面版（Windows / macOS / Linux）**，共用同一個 API。

| 部分 | 技術 |
|---|---|
| 前端 | Quasar 2 + Vue 3（Composition API）+ Pinia + Vue Router + axios |
| 手機 App | Quasar Capacitor 模式 |
| 桌面版 | Quasar Electron 模式 |
| 後端 | Node.js 20+ / Express 4 / zod 驗證 / JWT |
| 資料庫 | PostgreSQL 13+ |

`docs/prototype.html` 是互動原型，可以直接用瀏覽器開，畫面和流程都跟這個專案一致。

---

## 快速開始

### 1. 資料庫

```bash
docker compose up -d db        # 或使用你自己的 PostgreSQL
```

### 2. 後端

```bash
cd server
cp .env.example .env           # 修改 JWT_SECRET
npm install
npm run migrate                # 建立資料表
npm run seed:demo              # （選用）建立示範帳號 demo@iegurashi.app / demo1234
npm run dev                    # http://localhost:3000
npm test                       # 整合測試（需要資料庫）
```

### 3. 前端（Web）

```bash
cd client
npm install
npm run dev                    # http://localhost:9000，/api 會 proxy 到 3000
```

用示範帳號登入，或註冊新帳號後建立自己的帳本。

---

## 三種平台

前端是同一份程式碼，用不同模式打包。**手機 App 和桌面版不在瀏覽器裡跑，所以一定要用 `API_URL` 指定 API 的完整網址。**

### Web / PWA

```bash
API_URL=https://api.你的網域 npm run build:pwa   # 輸出 dist/pwa，放到任何靜態主機
```

PWA 可以「加入主畫面」，像 App 一樣全螢幕開啟。只快取 App 本身的檔案，帳務資料一律向伺服器取得最新的。

### Android / iOS（Capacitor）

需要：Android Studio（Android）、macOS + Xcode（iOS）。

```bash
cd client/src-capacitor && npm install && cd ..
API_URL=https://api.你的網域 npm run dev:android    # 開發，會開啟 Android Studio
API_URL=https://api.你的網域 npm run build:android  # 正式版
npm run build:ios                                   # 在 Mac 上執行
```

- App ID、名稱設定在 `client/src-capacitor/capacitor.config.json`
- 手機上測試本機 API 時，`API_URL` 要用電腦的區網 IP（例如 `http://192.168.1.10:3000`），不能用 localhost

### 桌面版（Electron）

```bash
API_URL=https://api.你的網域 npm run dev:electron     # 開發
API_URL=https://api.你的網域 npm run build:electron   # 輸出 dist/electron/Packaged
```

在哪個作業系統執行，就產生那個系統的版本。要同時出 Windows 與 macOS 安裝檔，可以改用 `electron-builder`（`quasar.config.js` 的 `electron.bundler`），或在 GitHub Actions 用三個作業系統分別打包。

### CORS

`server/.env` 的 `CORS_ORIGINS` 預設已包含：

| 來源 | 平台 |
|---|---|
| `http://localhost:9000` | Web 開發 |
| `capacitor://localhost` | iOS App |
| `https://localhost` | Android App |
| `null`（無來源） | 桌面版 |

正式上線時把你的網站網址加進去。

---

## 功能

- **帳號與多本帳本**：一個人可以有多本帳本（家庭帳、個人帳），每本的成員、帳戶、分類各自獨立
- **成員與權限**：管理者（全部）／記帳者（記帳、編輯交易、存入目標）／檢視者（只看）。用邀請碼讓家人加入；也可以新增不登入的成員（例如小孩）。帳本至少保留一位管理者
- **交易**：支出、收入、轉帳；可編輯、刪除；同一次分配產生的紀錄可以整組刪除
- **帳戶**：銀行、現金、信用卡、投資、外幣；期初餘額（可為負數）；**幣別與匯率**，不同幣別互轉要填實際入帳金額；總資產換算成主幣別
- **分類**：可增刪改，固定支出分類不計入預算
- **預算**：每個變動支出分類的每月上限，即時顯示剩餘與每日可花
- **存錢目標**：保留在帳戶裡的錢，存入不能超過帳戶可用金額
- **定期收支**：每週／每月／每年；開啟自動記帳時由伺服器到期自動記入（漏掉的期數會補記）；關閉時在總覽提醒，記入時可修改金額
- **訂閱／帳單到期提醒**：定期收支可設定「到期前 N 天」推播 LINE 給指定成員（沒指定就推播給所有綁定 LINE 的家人），同一期只會提醒一次。需要在 `.env` 設定 `LINE_CHANNEL_ACCESS_TOKEN`，沒設定時提醒邏輯照常運作，只是不會真的送出
- **購物清單**：全家共用同一份清單，新增、勾選、清空已勾選
- **家事分工看板**：待辦／進行中／已完成三欄看板；可指定負責人或設定輪值名單，重複任務完成打卡後自動輪替給下一位、重置回待辦，並累加連續達成次數
- **寶寶成長紀錄**：身高體重、打疫苗、里程碑都在同一條時間軸上，各自可以附一張照片或一段影片（最大 100MB），點縮圖可以放大檢視；身高、體重各自畫成長曲線。媒體檔案存在伺服器本機 `server/uploads/`，沒有接雲端硬碟
- **收入分配規則**：指定「某成員的某種收入」入帳時，在同一個資料庫交易內自動產生固定支出與轉帳；轉帳可設定固定金額或「剩下的全部」。新增收入時也可以不先存規則，直接在當下輸入要扣除的項目（一樣會產生可查找、可整組刪除的支出／轉帳紀錄）
- **報表**：單月收支、分類佔比、誰付的、近 6 個月支出趨勢（分固定與變動，可篩選分類）
- **封存而不是刪除**：被交易或規則使用的帳戶、分類、成員無法刪除（資料庫外鍵保護），改用封存

---

## 專案結構

```
server/
  migrations/001_init.sql     資料表、外鍵、CHECK 限制
  src/app.js                  路由組裝、CORS
  src/auth.js                 密碼雜湊、JWT
  src/bookAccess.js           帳本成員檢查、requireRole('editor' | 'owner')
  src/services/ledger.js      餘額計算、建立交易＋套用分配規則、定期日期計算
  src/services/notify.js      LINE 推播（沒設定 token 時優雅略過）
  src/jobs/recurring.js       到期自動記帳
  src/jobs/reminders.js       訂閱／帳單到期前推播提醒，同一期只提醒一次
  src/routes/                 auth、books、members（含邀請）、accounts、categories、
                              transactions、budgets、goals、rules、recurring、reports、shopping、chores、babies
  server/uploads/             上傳的照片（本機硬碟，.gitignore 排除內容，不進 git）
  src/openapi.js              OpenAPI 規格（Swagger UI 用）
  test/api.test.js            完整流程整合測試
  test/openapi.test.js        規格格式驗證、路由與文件一致性檢查
client/
  quasar.config.js            SPA / PWA / Capacitor / Electron 設定
  src/boot/api.js             axios、Bearer token、401 自動登出
  src/stores/                 auth、book（目前帳本與參考資料）
  src/layouts/MainLayout.vue  桌面左側導覽 / 手機底部分頁，自動切換
  src/components/TxDialog.vue 新增／編輯交易（含分配規則、跨幣別轉帳）
  src/pages/                  總覽、明細、預算、報表、帳戶、存錢目標、購物清單、家事分工、寶寶成長紀錄、
                              定期收支、設定、登入、建立帳本、加入帳本
  src-capacitor/ src-electron/ src-pwa/   各平台設定
```

## API 文件（Swagger UI）

後端啟動後打開 **http://localhost:3000/api/docs**

1. 展開「帳號」→ `POST /auth/login` → **Try it out**，用示範帳號登入
2. 複製回傳的 `token`，按右上角 **Authorize** 貼上（不用加 Bearer），重新整理後仍會保留
3. 執行 `GET /books` 取得帳本 ID，其他 API 的 `bookId` 填這個值

規格檔在 `/api/openapi.json`，可以匯入 Postman、Insomnia，或用 openapi-generator 產生前端型別。

- 規格寫在 `server/src/openapi.js`。新增或修改路由時要同步更新；`npm test` 會檢查實際路由和文件是否一致，漏寫或多寫都會失敗
- 正式環境（`NODE_ENV=production`）預設關閉文件，需要時設 `ENABLE_DOCS=true`

## API 摘要

所有 `/api/books/:bookId/*` 都需要 `Authorization: Bearer <token>`，且登入者必須是該帳本成員。

| 方法 | 路徑 | 權限 |
|---|---|---|
| POST | `/api/auth/register`、`/api/auth/login` | 公開 |
| GET/POST | `/api/books` | 登入 |
| GET | `/api/books/:id/bootstrap` | 成員 |
| GET/POST/PATCH/DELETE | `.../transactions` | 檢視者可讀，記帳者以上可寫 |
| POST | `.../goals/:id/move` | 記帳者以上 |
| POST | `.../recurring/:id/post` | 記帳者以上 |
| POST/PATCH/PUT/DELETE | `.../accounts`、`categories`、`members`、`invites`、`budgets`、`goals`、`rules`、`recurring` | 管理者 |
| GET | `.../reports/summary?month=`、`.../reports/trend?month=&months=&categoryId=` | 成員 |
| GET/POST | `/api/invites/:code`、`/api/invites/:code/accept` | 登入 |

---

## 上線前建議補強

1. **Refresh token**：目前是 30 天有效的 access token，存在 LocalStorage。手機 App 可改用 `@capacitor/preferences`，並加上 refresh token 與登出所有裝置
2. **寄送邀請信、忘記密碼**：需要 Email 服務（例如 SES、Resend）
3. **API 速率限制**：登入與註冊加 `express-rate-limit`
4. **自動記帳排程**：多台 API 伺服器時，改用單一排程（cron job 或 pg_cron）避免重複觸發；目前已用 `FOR UPDATE SKIP LOCKED` 防止同一筆重複記帳
5. **匯率**：目前手動輸入，可接匯率 API 定期更新；歷史交易都用目前匯率換算
6. **Excel 匯入**：把舊的記帳工作表轉成交易資料
7. **前端測試**：加 Vitest + Vue Test Utils，或用 Playwright 做端對端測試
