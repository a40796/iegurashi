# 家暮らし

[![Live Demo](https://img.shields.io/badge/demo-app.kansoapp.org-5B4FE8?style=flat-square)](https://app.kansoapp.org/#/)
[![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?style=flat-square&logo=node.js&logoColor=white)](server/package.json)
[![Vue 3](https://img.shields.io/badge/Vue-3-4FC08D?style=flat-square&logo=vue.js&logoColor=white)](client/package.json)
[![Quasar](https://img.shields.io/badge/Quasar-2-1976D2?style=flat-square&logo=quasar&logoColor=white)](client/package.json)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-13%2B-4169E1?style=flat-square&logo=postgresql&logoColor=white)](server/migrations)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](LICENSE)

一開始只是想記個帳，後來陸續把家事分工、購物清單、小孩的身高體重都塞進同一套系統，索性改名叫「家暮らし」，不再只是帳本。同一份前端可以打包成 **Web（PWA）**、**手機 App（Android / iOS）**、**桌面版**，共用同一套後端 API。

**🔗 線上體驗：[app.kansoapp.org](https://app.kansoapp.org/#/)**（註冊新帳號即可建立自己的帳本；本機跑的話可以用 `npm run seed:demo` 建一組帶示範資料的帳號）

技術上：Quasar 2 + Vue 3（Composition API）+ Pinia 前端，Node.js / Express / PostgreSQL 後端，JWT 驗證、zod 做輸入檢查。

| 部分 | 技術 |
|---|---|
| 前端 | Quasar 2 + Vue 3 + Pinia + Vue Router + axios |
| 手機 App | Quasar Capacitor 模式 |
| 桌面版 | Quasar Electron 模式 |
| 後端 | Node.js 20+ / Express 4 / zod / JWT |
| 資料庫 | PostgreSQL 13+ |

---

## 快速開始

```bash
docker compose up -d db        # 或接自己的 PostgreSQL
```

```bash
cd server
cp .env.example .env           # 記得改 JWT_SECRET
npm install
npm run migrate                # 建資料表
npm run seed:demo              # 選用：建一組示範帳號 demo@iegurashi.app / demo1234
npm run dev                    # http://localhost:3000
npm test                       # 整合測試，要先有資料庫
```

```bash
cd client
npm install
npm run dev                    # http://localhost:9000，API 會自動 proxy 到 3000
```

用示範帳號登入，或自己註冊、建一本新帳本。

---

## 三個平台，一份程式碼

手機 App 和桌面版不是在瀏覽器裡跑的，打包時一定要帶 `API_URL` 指定後端的完整網址，不然連不到伺服器。

**Web / PWA**
```bash
API_URL=https://api.你的網域 npm run build:pwa   # 輸出到 dist/pwa，丟任何靜態主機都能跑
```
加到手機主畫面後體驗跟原生 App 差不多，但只快取前端本身的檔案，資料一律即時向伺服器拿。

**Android / iOS**（需要 Android Studio，或 macOS + Xcode）
```bash
cd client/src-capacitor && npm install && cd ..
API_URL=https://api.你的網域 npm run dev:android    # 會開啟 Android Studio
npm run build:ios                                   # 要在 Mac 上跑
```
App ID、名稱在 `client/src-capacitor/capacitor.config.json` 改。手機上測本機 API 要用電腦的區網 IP，localhost 在手機上連不到。

**桌面版（Electron）**
```bash
API_URL=https://api.你的網域 npm run build:electron   # 輸出到 dist/electron/Packaged
```
會打包成執行當下那個作業系統的版本；要同時出 Windows 跟 macOS，可以在 CI 上用兩台機器各跑一次，或換 electron-builder。

**CORS**：`server/.env` 的 `CORS_ORIGINS` 預設已經含 Web 開發、Capacitor、桌面版（`null` 來源）需要的網域，正式上線記得把自己的網站網址加進去。

---

## 裡面有什麼

核心還是記帳：支出、收入、轉帳，帳戶支援多幣別跟匯率換算，分類、預算、存錢目標、定期收支都有。收入可以設分配規則——比如薪水入帳自動扣掉房租、轉一部分到共同帳戶；不想先設規則的話，記收入當下也能直接填要扣除的項目，一樣會變成查得到、刪得掉的正常紀錄。定期收支快到期還能推播 LINE 提醒（沒接 `LINE_CHANNEL_ACCESS_TOKEN` 的話邏輯照跑，只是不會真的送出）。

後來陸續加了幾個生活雜項：全家共用的購物清單、家事分工看板（可設輪值、累加連續打卡次數），還有寶寶成長紀錄——身高體重、打疫苗、里程碑都記在同一條時間軸上，可以附一張照片或一段影片，點了會放大檢視，身高體重會自動畫成成長曲線。媒體檔案存在伺服器本機的 `server/uploads/`，沒有接雲端硬碟。

權限分三級（管理者／記帳者／檢視者），帳本至少要留一個管理者；已經有交易紀錄的帳戶、分類、成員都刪不掉，只能封存，避免資料對不起來。

---

## 專案結構

```
server/
  migrations/              資料表、外鍵、CHECK 限制，依序執行
  src/services/ledger.js   餘額計算、套用分配規則、定期收支的日期推算
  src/services/notify.js   LINE 推播，沒設 token 時安靜略過
  src/jobs/                定期記帳、到期提醒的排程
  src/routes/              每個資源一個檔案
  src/openapi.js           API 規格，Swagger UI 用
  test/                    整合測試
client/
  src/stores/              auth、book（目前帳本與參考資料）
  src/components/TxDialog.vue   記帳用的主要視窗
  src/pages/               各功能頁面
  src-capacitor/ src-electron/ src-pwa/   各平台打包設定
```

## API 文件

後端跑起來後開 `http://localhost:3000/api/docs` 看 Swagger UI。用示範帳號登入拿 token，貼到右上角 Authorize，就能直接在網頁上試打 API。規格寫在 `server/src/openapi.js`，`npm test` 會順便檢查實際路由跟文件有沒有兜起來，漏寫或多寫都會噴錯。正式環境預設關掉文件，要開就設 `ENABLE_DOCS=true`。

所有 `/api/books/:bookId/*` 都要帶 `Authorization: Bearer <token>`，登入者還得是該帳本的成員：

| 操作 | 門檻 |
|---|---|
| 看交易、報表 | 任何成員 |
| 記帳、存目標、記入定期收支 | 記帳者以上 |
| 改帳戶、分類、成員、分配規則、定期收支設定 | 管理者 |

---

## 還沒做、之後可能會補的

- Access token 存在 LocalStorage，沒有 refresh token，也沒辦法單獨登出某一台裝置
- 忘記密碼、邀請信都還沒接 email 服務
- 登入、註冊沒有速率限制
- 多台 API 伺服器同時跑自動記帳排程可能會搶——目前用 `FOR UPDATE SKIP LOCKED` 擋重複記帳，但還不是真正的單一排程
- 匯率是手動輸入，沒接即時匯率 API
- 前端還沒有自動化測試
