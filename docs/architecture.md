# 家暮らし 系統架構

這份文件說明 家暮らし 怎麼把「一句話記帳」從手機一路送進資料庫，以及每一步背後的設計考量。圖都是 Mermaid，GitHub 上會直接畫出來。

- [1. 整體架構](#1-整體架構)
- [2. LINE 記帳：從一則訊息到一筆帳](#2-line-記帳從一則訊息到一筆帳)
- [3. 訊息分流：同一個機器人，三種意圖](#3-訊息分流同一個機器人三種意圖)
- [4. AI 的信任邊界：模型只負責理解](#4-ai-的信任邊界模型只負責理解)
- [5. 帳本問答與新增/修改：工具呼叫，不讓模型寫 SQL，也不讓模型直接寫入](#5-帳本問答與新增修改工具呼叫不讓模型寫-sql也不讓模型直接寫入)
- [6. 部署：一台家裡的 Mac](#6-部署一台家裡的-mac)
- [7. 設計決策一覽](#7-設計決策一覽)

---

## 1. 整體架構

一份 Quasar 程式碼打包成網頁、手機 App、桌面版；LINE 是第四個入口。所有入口都打同一個 Express 後端，AI 用的是自己架的 Gemma，不經過第三方 AI 服務。

```mermaid
flowchart TB
  PWA["🌐 Web / PWA"]
  APP["📱 Android / iOS<br/>Capacitor"]
  DESK["💻 桌面版<br/>Electron"]
  LINEAPP["💬 LINE App"]
  LINEP["LINE Platform<br/>Messaging API"]
  CF["☁️ Cloudflare<br/>DNS・HTTPS・Tunnel"]

  subgraph Home["🏠 家裡的 Mac（不開對外連接埠）"]
    API["Express API<br/>JWT・zod・角色權限"]
    WH["LINE Webhook<br/>HMAC 簽章驗證"]
    JOBS["排程<br/>定期收支・到期提醒"]
    DB[("PostgreSQL")]
    AI["自架 Gemma<br/>kotonoha + Ollama"]
  end

  PWA --> CF
  APP --> CF
  DESK --> CF
  LINEAPP --> LINEP
  LINEP -->|webhook| CF
  CF -->|Tunnel| API
  CF -->|Tunnel| WH
  API --> DB
  WH --> DB
  JOBS --> DB
  API -->|AI 記帳頁| AI
  WH -->|解析・問答・收據| AI
  WH -.->|reply / push| LINEP
  JOBS -.->|到期提醒| LINEP
```

| 層 | 技術 | 重點 |
|---|---|---|
| 前端 | Quasar 2、Vue 3、Pinia | 一份程式碼產出 PWA、Capacitor、Electron |
| 後端 | Node.js 20、Express 4、zod、JWT | 每本帳本依角色控管（管理者／記帳者／檢視者） |
| 資料庫 | PostgreSQL | migration 管理、外鍵 DEFERRABLE、CHECK 限制 |
| AI | 自架 Gemma（Ollama） | 結構化 JSON 輸出、工具呼叫、圖片辨識 |
| 通訊 | LINE Messaging API | Webhook、Quick Reply、Loading 動畫、Push |
| 部署 | Cloudflare Tunnel | 家用網路不需要固定 IP、不開防火牆 |

---

## 2. LINE 記帳：從一則訊息到一筆帳

使用者在 LINE 打「午餐 120」，到資料庫多一筆紀錄，中間經過這些步驟：

```mermaid
sequenceDiagram
  autonumber
  actor U as 使用者
  participant L as LINE Platform
  participant W as Webhook<br/>/api/line/webhook
  participant B as lineBot
  participant G as Gemma
  participant D as PostgreSQL

  U->>L: 「午餐 120」
  L->>W: POST events + x-line-signature
  W->>W: 用原始 body 算 HMAC-SHA256<br/>timingSafeEqual 比對
  W-->>L: 200 OK（先回應，避免 LINE 逾時重送）
  W->>B: 非同步處理事件
  B->>B: webhookEventId 去重
  B->>D: 依 LINE User ID 找綁定的成員與帳本
  alt 綁定多本帳本
    B-->>U: 「要記到哪一本？」Quick Reply 按鈕
    U->>B: 點選帳本（postback）
  end
  B->>L: 顯示「輸入中」動畫
  B->>G: 句子 + 這本帳本的分類／帳戶／成員名稱
  G-->>B: JSON：類型、金額、日期、分類名稱…
  B->>B: 名稱對回 ID、補帳戶、檢查金額與日期
  B-->>U: 草稿 +「確認記帳／取消」
  U->>B: 確認（postback）
  B->>D: 再檢查一次成員資格與角色<br/>交易內寫入（共用網頁版的 createTransaction）
  B-->>U: 「已記錄 1 筆」+「復原」（10 分鐘內）
  Note over B,U: AI 想太久、reply token 過期時，自動改用 push 送出
```

幾個刻意的細節：

- **先回 200 再處理**：Gemma 可能要好幾秒，LINE 等不到回應會重送；所以 webhook 立刻回應，事件丟到背景處理，再用 `webhookEventId` 擋掉重送。
- **簽章要用原始 body**：`express.json()` 解析後再序列化，空白或順序可能不同，簽章就對不上。所以 webhook 路由掛在 `express.json()` 之前，用 `express.raw()` 拿原始位元組。
- **按確認才寫入**：AI 的結果永遠是草稿。確認時再查一次權限，避免使用者在草稿和確認之間被降級或移出帳本。
- **reply 優先，push 備援**：reply 不算訊息額度；只有 reply token 過期時才用 push。

---

## 3. 訊息分流：同一個機器人，三種意圖

同一個聊天框要分辨「記帳」「問問題」「切換帳本」，綁定多本帳本時還要決定記到哪本：

```mermaid
flowchart TD
  M([收到訊息]) --> G{私訊？}
  G -- 群組 --> GX[請私訊我]
  G -- 是 --> BIND{已綁定成員？}
  BIND -- 否 --> NB[回覆 LINE User ID<br/>請管理者在網頁貼上]
  BIND -- 是 --> CMD{指令？}
  CMD -- 說明 / 帳本 / ID --> CMDR[回覆說明、帳本按鈕、User ID]
  CMD -- 否 --> MULTI{綁定兩本以上？}
  MULTI -- 否 --> RUN
  MULTI -- 是 --> PFX{"開頭是帳本名稱？<br/>例：Albert 牛排 200"}
  PFX -- 只有名稱 --> SW[切換帳本]
  PFX -- 名稱 + 內容 --> RUN
  PFX -- 否 --> Q{像問題？}
  Q -- 是 --> RUN
  Q -- 否 --> ASK[問：要記到哪一本？]
  ASK -- 點選 --> RUN
  RUN[[在選定的帳本處理]] --> T{類型}
  T -- 收據照片 --> RC[收據辨識 → 草稿]
  T -- 記帳句子 --> PE[解析 → 草稿]
  T -- 問題 --> QA["工具呼叫查帳 → 回答<br/>【帳本名】+ 改查其他帳本"]
  PE -. 看不出金額 .-> QA
  RC & PE --> CF[確認 → 寫入 → 可復原]
```

- 記帳一定要選帳本（記錯本很麻煩）；問問題直接查目前那本，回覆附「改查其他帳本」按鈕，少一次點擊。
- 英文帳本名稱可以直接接內容（`albert牛排200`）；中文名稱後面要空白或標點，避免帳本叫「家」時把「家樂福」吃掉。
- 檢視者走到記帳那一步會被擋下，只能問問題。

---

## 4. AI 的信任邊界：模型只負責理解

小模型會猜錯，所以模型的輸出從來不直接進資料庫：

```mermaid
flowchart LR
  subgraph Untrusted["模型輸出（不信任）"]
    J["JSON<br/>category: 餐費<br/>amount: 120元<br/>date: 115/12/7"]
  end
  subgraph Backend["後端檢查（信任）"]
    S1["JSON Schema<br/>結構化輸出"] --> S2["名稱 → ID<br/>完全相同 > 包含 > 字詞相近"]
    S2 --> S3["金額、日期正規化<br/>民國年 → 西元"]
    S3 --> S4["漏掉的段落<br/>拆句逐段重問"]
    S4 --> S5["補店家、補帳戶<br/>上次用的帳戶優先"]
  end
  subgraph Human["人"]
    H["使用者確認草稿"]
  end
  J --> S1
  S5 --> H --> DB[("寫入")]
```

例：模型回「餐費」，帳本裡只有「餐飲」，後端用字詞相近度對到「餐飲」；模型只抓到兩筆裡的一筆，後端把句子拆開，逐段重問。

---

## 5. 帳本問答與新增/修改：工具呼叫，不讓模型寫 SQL，也不讓模型直接寫入

「這個月餐飲花多少？」這類問題，模型只決定要用哪個工具、帶什麼參數；真正的查詢由後端用參數化 SQL 執行，而且限定在目前這本帳本。答案裡的數字都來自資料庫，不是模型算的。除了記帳本身（summary、transactions），同一套機制也擴展到預算、股票、資金分配筆記、購物清單、家事分工、寶寶成長、帳戶、定期收支——每個都是一個固定名稱的查詢工具。

```mermaid
sequenceDiagram
  autonumber
  participant U as 使用者
  participant B as 後端
  participant G as Gemma
  participant D as PostgreSQL

  U->>B: 這個月餐飲花多少？
  B->>G: 問題 + 可用工具（summary、transactions、budgets、stocks…）
  loop 最多 4 輪
    G-->>B: {"tool":"summary","args":{"category":"餐飲"}}
    B->>B: 工具與參數白名單，分類名稱對回 ID
    B->>D: 參數化 SQL（WHERE t.book_id = $1 …）
    D-->>B: 彙總結果
    B->>G: 工具結果
  end
  G-->>B: {"answer":"這個月餐飲花了 3,240 元"}
  B-->>U: 回答（網頁版可展開「查詢了哪些資料」）
```

**新增/修改一樣不信任模型**：想新增一筆股票紀錄、設定預算、購物清單加項目……模型只能從固定的動作清單（例如 `add_stock_entry`、`set_budget`）挑一個、填參數，從來沒有直接寫 SQL 或呼叫任意 API 的能力。後端把名稱對回 ID 後，產生的不是「已經寫入的結果」，而是一筆**還沒執行**的草稿：要呼叫哪個既有 REST API（method/url/body）。真正的寫入，是使用者在聊天視窗按下「確認」後，前端直接呼叫那個既有 API——跟手動在網頁上操作完全是同一條路徑，一樣會檢查角色權限、一樣會做 zod 驗證。模型從頭到尾不碰資料庫，也不會比一般使用者多出任何權限；檢視者問得到，但看不到可以確認的動作草稿。

```mermaid
flowchart LR
  U["股票加本金 5000"] --> G["Gemma<br/>action: add_stock_entry"]
  G --> R["後端把名稱對回 ID<br/>組出 method/url/body"]
  R --> C{"使用者確認"}
  C -->|確認| API["既有 REST API<br/>（角色檢查＋zod 驗證照常）"]
  API --> DB[("寫入")]
```

---

## 6. 部署：一台家裡的 Mac

```mermaid
flowchart LR
  I((Internet)) --> CF["Cloudflare<br/>app.kansoapp.org"]
  CF <-->|"cloudflared 主動往外連線<br/>家裡不用固定 IP、不開連接埠"| T["cloudflared"]
  subgraph Mac["MacBook Air"]
    T --> E["Express :3000<br/>API + 前端靜態檔"]
    E --> P[("PostgreSQL")]
    E --> K["kotonoha / Ollama<br/>Gemma"]
  end
```

- Express 同時提供 API 與打包好的前端，一個網域就能用。
- 密鑰（JWT、LINE、Gemma 帳密）只放在 `server/.env`，不進版本控制；前端拿不到。
- 沒設定 LINE 或 Gemma 時，相關功能會安靜停用，其他功能照常運作。

---

## 7. 設計決策一覽

| 問題 | 做法 |
|---|---|
| AI 會猜錯 | 模型只產生草稿；後端驗證、對應 ID；使用者確認才寫入；10 分鐘內可復原 |
| AI 會亂查 | 工具呼叫 + 白名單參數 + 參數化 SQL，範圍鎖在目前帳本 |
| AI 幫忙新增/修改資料 | 模型只能挑白名單裡的動作，產生 method/url/body 草稿；確認後呼叫既有 REST API，角色權限與 zod 驗證照常執行，模型不碰資料庫；檢視者看不到動作草稿 |
| 帳本隱私 | 自架 Gemma，資料與收據照片不送到第三方 AI |
| Webhook 偽造 | 原始 body HMAC-SHA256、`timingSafeEqual`；沒設 secret 時回 503 |
| LINE 重送 | 先回 200、背景處理、`webhookEventId` 去重 |
| AI 太慢 | Loading 動畫；reply token 過期改用 push |
| 多本帳本 | 記帳先選帳本；問題直接查並可一鍵改查；句首帳本名稱可跳過選擇 |
| 權限 | LINE 沿用網頁版角色；確認時重新檢查；封存成員立即失效 |
| 文件與實作脫節 | `npm test` 檢查每條路由都寫進 OpenAPI，缺了就失敗 |
| 外部服務難測 | 測試用假的 Gemma 與假的 LINE API，跑真的 PostgreSQL |
