// 家暮らし API 的 OpenAPI 3.0 規格，Swagger UI 在 /api/docs
// 新增或修改路由時，記得同步更新這裡（npm test 會檢查有沒有漏掉的路由）

const ref = name => ({ $ref: `#/components/schemas/${name}` });
const arr = name => ({ type: 'array', items: ref(name) });
const uuid = { type: 'string', format: 'uuid' };
const date = { type: 'string', format: 'date', example: '2026-10-25' };
const money = { type: 'number', example: 1200 };
const json = schema => ({ content: { 'application/json': { schema } } });
const ok = (schema, description = '成功') => ({ description, ...(schema ? json(schema) : {}) });
const body = (schema, required = true) => ({ required, ...json(schema) });
/** 可以帶檔案的表單（multipart/form-data），schema 再加上一個選填的檔案欄位 */
const formBody = (schema, field = 'photo', fieldSchema = { type: 'string', format: 'binary', description: '圖片，JPG/PNG/WEBP，最大 8MB' }) => ({
  required: false,
  content: { 'multipart/form-data': { schema: { ...schema, properties: { ...schema.properties, [field]: fieldSchema } } } },
});
const mediaFieldSchema = { type: 'string', format: 'binary', description: '圖片（JPG/PNG/WEBP）或影片（MP4/WEBM/MOV），最大 100MB' };
const errors = (...codes) => Object.fromEntries(codes.map(c => [c, { $ref: `#/components/responses/E${c}` }]));
const bookId = { name: 'bookId', in: 'path', required: true, schema: uuid, description: '帳本 ID' };
const idParam = (name = 'id', d = 'ID') => ({ name, in: 'path', required: true, schema: uuid, description: d });
const ROLE = {
  member: '帳本成員（任何角色）',
  editor: '記帳者以上（記帳者、管理者）',
  owner: '只有管理者',
};
const op = (tag, summary, { role, params = [], req, res = ok(), codes = [], description, query = [] } = {}) => ({
  tags: [tag],
  summary,
  description: [description, role && `**權限：${ROLE[role]}**`].filter(Boolean).join('\n\n') || undefined,
  parameters: [...params, ...query],
  ...(req ? { requestBody: req } : {}),
  responses: { ...(() => { const { status = 200, ...r } = res; return { [status]: r }; })(), ...errors(400, 401, ...codes) },
});
const created = schema => ({ status: 201, ...ok(schema, '已建立') });
const noContent = { status: 204, description: '已刪除' };

const color = { type: 'string', enum: ['brand', 'food', 'transport', 'home', 'shopping', 'care', 'baby', 'housing', 'other'] };
const role = { type: 'string', enum: ['owner', 'editor', 'viewer'], description: 'owner 管理者 / editor 記帳者 / viewer 檢視者' };
const txType = { type: 'string', enum: ['expense', 'income', 'transfer'] };
const currency = { type: 'string', pattern: '^[A-Z]{3}$', example: 'TWD' };

const schemas = {
  AiDraft: {
    type: 'object', description: 'AI 整理出來的記帳草稿，尚未存檔；確認後用 POST /books/{bookId}/transactions 存',
    properties: {
      type: { type: 'string', enum: ['expense', 'income'] }, amount: money, date,
      categoryId: { ...uuid, nullable: true }, categoryName: { type: 'string', nullable: true },
      accountId: { ...uuid, nullable: true, description: '使用者沒提到時為 null，前端用預設帳戶' },
      memberId: { ...uuid, nullable: true }, note: { type: 'string', example: '午餐' },
      store: { type: 'string', nullable: true }, items: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, qty: { type: 'number' }, price: { type: 'number' } } } },
    },
  },
  AiAnswer: {
    type: 'object',
    properties: {
      answer: { type: 'string', example: '這個月餐飲花了 8,450 元，共 32 筆。' },
      calls: { type: 'array', description: '模型呼叫過的查詢工具與結果', items: { type: 'object', properties: { tool: { type: 'string' }, args: { type: 'object' }, result: { type: 'object' } } } },
    },
  },
  Error: { type: 'object', properties: { error: { type: 'string', example: '資料格式不正確' }, details: {} } },
  AuthResult: { type: 'object', properties: { token: { type: 'string' }, user: ref('User') } },
  User: { type: 'object', properties: { id: uuid, email: { type: 'string' }, name: { type: 'string' } } },
  BookSummary: {
    type: 'object',
    properties: { id: uuid, name: { type: 'string' }, base_currency: currency, role, member_id: uuid, member_count: { type: 'integer' } },
  },
  Book: { type: 'object', properties: { id: uuid, name: { type: 'string' }, base_currency: currency, created_at: { type: 'string', format: 'date-time' } } },
  BookCreate: {
    type: 'object', required: ['name', 'myName'],
    properties: {
      name: { type: 'string', example: '王家的帳本' },
      myName: { type: 'string', example: '小明', description: '建立者在帳本裡的名字，會成為管理者' },
      otherMembers: { type: 'array', items: { type: 'string' }, example: ['小華'], description: '其他成員（先不綁帳號，之後可用邀請碼加入）' },
      accounts: {
        type: 'object', description: '要預先建立的帳戶',
        properties: { joint: { type: 'boolean', default: true }, salary: { type: 'boolean', default: false }, cash: { type: 'boolean', default: true }, credit: { type: 'boolean' }, invest: { type: 'boolean' } },
      },
    },
  },
  Me: { type: 'object', properties: { id: uuid, name: { type: 'string' }, role, base_currency: currency } },
  Member: {
    type: 'object',
    properties: {
      id: uuid, user_id: { ...uuid, nullable: true, description: '沒綁定帳號時為 null' }, name: { type: 'string' }, color, role, archived: { type: 'boolean' },
      line_user_id: { type: 'string', nullable: true, description: '綁定後可以收到到期提醒等推播' },
    },
  },
  MemberInput: {
    type: 'object',
    properties: {
      name: { type: 'string', example: '小寶' }, color, role, archived: { type: 'boolean' },
      lineUserId: { type: 'string', nullable: true, description: 'LINE 的 User ID，用來推播提醒' },
    },
  },
  Invite: { type: 'object', properties: { id: uuid, name: { type: 'string' }, email: { type: 'string', nullable: true }, role, code: { type: 'string', example: 'K7Q2M9AB' }, created_at: { type: 'string', format: 'date-time' } } },
  InviteInput: { type: 'object', required: ['name'], properties: { name: { type: 'string', example: '阿嬤' }, email: { type: 'string' }, role } },
  InviteInfo: { type: 'object', properties: { name: { type: 'string' }, role, book_name: { type: 'string' }, book_id: uuid } },
  Account: {
    type: 'object',
    properties: {
      id: uuid, name: { type: 'string' }, type: { type: 'string', enum: ['bank', 'cash', 'credit', 'invest', 'foreign', 'other'] },
      currency, rate: { type: 'number', description: '1 單位此幣別 = 多少主幣別' }, opening: money, color, note: { type: 'string' },
      archived: { type: 'boolean' }, sort: { type: 'integer' },
      balance: { type: 'number', description: '目前餘額（原幣）' }, reserved: { type: 'number', description: '保留給存錢目標的金額' },
    },
  },
  AccountInput: {
    type: 'object',
    properties: {
      name: { type: 'string', example: '日圓帳戶' }, type: { type: 'string', enum: ['bank', 'cash', 'credit', 'invest', 'foreign', 'other'] },
      currency: { ...currency, example: 'JPY' }, rate: { type: 'number', example: 0.21 }, opening: { type: 'number', description: '期初餘額，可為負數（信用卡欠款）' },
      color, note: { type: 'string' }, archived: { type: 'boolean' }, sort: { type: 'integer' },
    },
  },
  Category: { type: 'object', properties: { id: uuid, name: { type: 'string' }, kind: { type: 'string', enum: ['expense', 'income'] }, icon: { type: 'string', example: '食' }, color, is_fixed: { type: 'boolean' }, archived: { type: 'boolean' }, sort: { type: 'integer' } } },
  CategoryInput: { type: 'object', properties: { name: { type: 'string', example: '寵物' }, kind: { type: 'string', enum: ['expense', 'income'], description: '只有新增時可以設定' }, icon: { type: 'string', maxLength: 2, example: '寵' }, color, isFixed: { type: 'boolean', description: '固定支出，不計入預算' }, archived: { type: 'boolean' }, sort: { type: 'integer' } } },
  Transaction: {
    type: 'object',
    properties: {
      id: uuid, type: txType, amount: money, to_amount: { type: 'number', nullable: true, description: '跨幣別轉帳時，轉入帳戶實際收到的金額' },
      category_id: { ...uuid, nullable: true }, account_id: uuid, to_account_id: { ...uuid, nullable: true }, member_id: { ...uuid, nullable: true },
      date, note: { type: 'string' }, is_fixed: { type: 'boolean' },
      group_id: { ...uuid, nullable: true, description: '同一次「收入＋分配規則」產生的紀錄共用' },
      recurring_id: { ...uuid, nullable: true }, base_amount: { type: 'number', description: '換算成主幣別的金額（只在列表 API 回傳）' },
      currency: { ...currency, description: '帳戶幣別（只在列表 API 回傳）' },
    },
  },
  TransactionInput: {
    type: 'object', required: ['type', 'amount', 'accountId', 'date'],
    properties: {
      type: txType, amount: money, toAmount: { type: 'number', description: '跨幣別轉帳必填' },
      categoryId: { ...uuid, description: '支出、收入必填；轉帳不填' }, accountId: uuid, toAccountId: { ...uuid, description: '轉帳必填' },
      memberId: uuid, date, note: { type: 'string', example: '晚餐' }, isFixed: { type: 'boolean' },
      applyRule: { type: 'boolean', default: true, description: '收入時，若該成員該分類有分配規則就套用' },
      allocations: { type: 'object', additionalProperties: { type: 'number' }, description: '覆寫規則中轉帳項目的金額：{ 規則項目 ID: 金額 }' },
      deductions: { type: 'array', items: ref('DeductionItem'), maxItems: 50, description: '收入時，臨時輸入要扣除的固定支出／轉帳項目，不需要先建立分配規則；若有填就優先於 applyRule' },
    },
    example: { type: 'expense', amount: 516, categoryId: '00000000-0000-0000-0000-000000000000', accountId: '00000000-0000-0000-0000-000000000000', date: '2026-10-04', note: '大遠百晚餐' },
  },
  DeductionItem: {
    oneOf: [
      { type: 'object', title: '固定支出', required: ['kind', 'name', 'amount', 'categoryId'], properties: { kind: { type: 'string', enum: ['expense'] }, name: { type: 'string', example: '給媽媽零用錢' }, amount: money, categoryId: uuid } },
      { type: 'object', title: '轉帳', required: ['kind', 'toAccountId'], properties: { kind: { type: 'string', enum: ['transfer'] }, toAccountId: uuid, amount: { type: 'number', nullable: true }, isRest: { type: 'boolean' } } },
    ],
  },
  Budget: { type: 'object', properties: { category_id: uuid, amount: money } },
  FundNote: { type: 'object', properties: { id: uuid, name: { type: 'string' }, amount: money, sort: { type: 'integer' } } },
  FundNoteInput: {
    type: 'object', required: ['items'],
    properties: { items: { type: 'array', items: { type: 'object', required: ['name', 'amount'], properties: { name: { type: 'string', example: '出國用' }, amount: { type: 'number', example: 50000 } } } } },
  },
  StockEntry: { type: 'object', properties: { id: uuid, kind: { type: 'string', enum: ['principal', 'expense'] }, name: { type: 'string' }, amount: money, date } },
  StockEntryInput: {
    type: 'object', required: ['kind', 'amount', 'date'],
    properties: { kind: { type: 'string', enum: ['principal', 'expense'] }, name: { type: 'string', example: '買進台積電' }, amount: { type: 'number', example: 10000 }, date },
  },
  RuleItem: {
    type: 'object',
    properties: {
      id: uuid, rule_id: uuid, position: { type: 'integer' }, kind: { type: 'string', enum: ['expense', 'transfer'] }, name: { type: 'string' },
      amount: { type: 'number', nullable: true }, category_id: { ...uuid, nullable: true }, to_account_id: { ...uuid, nullable: true },
      is_rest: { type: 'boolean', description: '轉入剩下的全部（一條規則最多一筆）' },
    },
  },
  Rule: { type: 'object', properties: { id: uuid, name: { type: 'string' }, member_id: uuid, category_id: uuid, account_id: uuid, sort: { type: 'integer' }, items: arr('RuleItem') } },
  RuleInput: {
    type: 'object', required: ['name', 'memberId', 'categoryId', 'accountId', 'items'],
    properties: {
      name: { type: 'string', example: '小明 每月薪資' }, memberId: uuid, categoryId: { ...uuid, description: '收入分類' }, accountId: { ...uuid, description: '收入存入的帳戶' },
      items: { type: 'array', minItems: 1, items: ref('DeductionItem') },
    },
  },
  Recurring: {
    type: 'object',
    properties: {
      id: uuid, name: { type: 'string' }, type: txType, amount: money, is_approx: { type: 'boolean' }, category_id: { ...uuid, nullable: true },
      account_id: uuid, to_account_id: { ...uuid, nullable: true }, member_id: { ...uuid, nullable: true },
      unit: { type: 'string', enum: ['w', 'm', 'y'], description: 'w 每週 / m 每月 / y 每年' }, month: { type: 'integer', nullable: true },
      day: { type: 'integer', description: '每月、每年：1-31（小月會落在月底）；每週：0-6（0 是週日）' },
      next_date: date, auto: { type: 'boolean', description: '到期由伺服器自動記帳' }, is_fixed: { type: 'boolean' },
      remind_days_before: { type: 'integer', nullable: true, description: '到期前幾天推播提醒給相關成員（沒設定就不提醒）' },
      last_reminded_date: { ...date, nullable: true, description: '最後一次提醒對應的 next_date，避免同一期重複推播' },
    },
  },
  RecurringInput: {
    type: 'object', required: ['name', 'type', 'amount', 'accountId', 'unit', 'day', 'nextDate'],
    properties: {
      name: { type: 'string', example: '管理費' }, type: txType, amount: money, isApprox: { type: 'boolean' }, categoryId: uuid, accountId: uuid,
      toAccountId: uuid, memberId: uuid, unit: { type: 'string', enum: ['w', 'm', 'y'] }, month: { type: 'integer', minimum: 1, maximum: 12 },
      day: { type: 'integer', example: 1 }, nextDate: date, auto: { type: 'boolean' }, isFixed: { type: 'boolean' },
      remindDaysBefore: { type: 'integer', nullable: true, minimum: 0, maximum: 60, description: '到期前幾天提醒；不填表示不提醒。收款人是這筆的 memberId，沒指定就通知帳本裡所有已綁定 LINE 的成員' },
    },
  },
  ShoppingItem: {
    type: 'object',
    properties: {
      id: uuid, name: { type: 'string' }, note: { type: 'string' }, checked: { type: 'boolean' },
      checked_by: { ...uuid, nullable: true }, checked_at: { type: 'string', format: 'date-time', nullable: true },
      created_by: { ...uuid, nullable: true }, created_at: { type: 'string', format: 'date-time' },
    },
  },
  ShoppingItemInput: {
    type: 'object',
    properties: {
      name: { type: 'string', example: '雞蛋' }, note: { type: 'string', example: '2 盒' }, checked: { type: 'boolean' },
    },
  },
  Chore: {
    type: 'object',
    properties: {
      id: uuid, name: { type: 'string' }, note: { type: 'string' }, color,
      member_id: { ...uuid, nullable: true, description: '目前負責人' },
      rotation: { type: 'array', items: uuid, description: '輪值名單，依序排列；空陣列表示不輪值' },
      is_recurring: { type: 'boolean', description: '完成後自動重置回待辦，並輪替給下一位；一次性任務完成後留在已完成' },
      status: { type: 'string', enum: ['todo', 'doing', 'done'] },
      streak: { type: 'integer', description: '連續完成次數，只有重複任務會累加' },
      last_done_at: { type: 'string', format: 'date-time', nullable: true },
    },
  },
  ChoreInput: {
    type: 'object',
    properties: {
      name: { type: 'string', example: '倒垃圾' }, note: { type: 'string' }, color,
      memberId: { ...uuid, nullable: true }, rotation: { type: 'array', items: uuid, maxItems: 20 },
      isRecurring: { type: 'boolean' }, status: { type: 'string', enum: ['todo', 'doing', 'done'], description: '只有 PATCH 修改這個欄位，才能移動看板欄位' },
    },
  },
  Baby: {
    type: 'object',
    properties: { id: uuid, name: { type: 'string' }, birth_date: date, color, photo_path: { type: 'string', nullable: true } },
  },
  BabyEvent: {
    type: 'object',
    properties: {
      id: uuid, baby_id: uuid, type: { type: 'string', enum: ['measurement', 'vaccine', 'milestone'] }, date,
      title: { type: 'string' }, note: { type: 'string' },
      height_cm: { type: 'number', nullable: true }, weight_kg: { type: 'number', nullable: true }, head_cm: { type: 'number', nullable: true },
      media_path: { type: 'string', nullable: true }, media_type: { type: 'string', enum: ['image', 'video'] },
    },
  },
  PostRecurringInput: {
    type: 'object', description: '全部選填，用來覆寫這一期的內容（例如薪資每月不同）',
    properties: {
      amount: money, toAmount: { type: 'number' }, date, accountId: uuid, note: { type: 'string' }, applyRule: { type: 'boolean' },
      allocations: { type: 'object', additionalProperties: { type: 'number' } },
      deductions: { type: 'array', items: ref('DeductionItem'), maxItems: 50, description: '臨時輸入要扣除的項目，若有填就優先於 applyRule' },
    },
  },
  Summary: {
    type: 'object',
    properties: {
      month: { type: 'string', example: '2026-10' }, income: money, incomeCount: { type: 'integer' }, expense: money, expenseCount: { type: 'integer' },
      transfer: { ...money, description: '這個月所有轉帳交易的金額合計（不分方向）' }, transferCount: { type: 'integer' },
      priorBalance: { type: 'number', description: '這個月之前，所有月份的（收入−支出−轉帳）加總；不扣掉存錢目標已保留的金額' },
      byCategory: { type: 'array', items: { type: 'object', properties: { category_id: uuid, total: money, count: { type: 'integer' } } } },
      byMember: { type: 'array', items: { type: 'object', properties: { member_id: { ...uuid, nullable: true }, total: money } } },
      budgets: { type: 'array', items: { type: 'object', properties: { category_id: uuid, budget: money, used: money, count: { type: 'integer' } } } },
    },
    description: '所有金額已依帳戶匯率換算成主幣別',
  },
  TrendPoint: { type: 'object', properties: { month: { type: 'string', example: '2026-10' }, fixed: money, flex: money } },
  Bootstrap: {
    type: 'object',
    properties: {
      book: ref('Book'), me: ref('Me'), members: arr('Member'), accounts: arr('Account'), categories: arr('Category'),
      budgets: arr('Budget'), rules: arr('Rule'), recurring: arr('Recurring'),
      invites: { ...arr('Invite'), description: '只有管理者看得到' },
    },
  },
};

const errResp = (d, example) => ({ description: d, ...json({ ...ref('Error'), example: { error: example } }) });

export const openapi = {
  openapi: '3.0.3',
  info: {
    title: '家暮らし API',
    version: '1.0.0',
    description: [
      '全家一起記帳的 API，Web、手機 App、桌面版共用。',
      '',
      '**使用方式**',
      '1. 用 `POST /auth/login` 登入（示範帳號 `demo@iegurashi.app` / `demo1234`，需先執行 `npm run seed:demo`）',
      '2. 複製回傳的 `token`，按右上角 **Authorize** 貼上',
      '3. 用 `GET /books` 取得帳本 ID，填進其他 API 的 `bookId`',
      '',
      '金額依帳戶幣別記錄；報表與總計會用帳戶匯率換算成帳本主幣別。',
    ].join('\n'),
  },
  servers: [{ url: '/api', description: '目前的伺服器' }],
  security: [{ bearerAuth: [] }],
  tags: [
    { name: '帳號', description: '註冊、登入' },
    { name: 'LINE', description: 'LINE 記帳機器人' },
    { name: '帳本', description: '建立、切換、取得帳本資料' },
    { name: '成員與邀請' },
    { name: '帳戶' },
    { name: '分類' },
    { name: '交易', description: '支出、收入、轉帳' },
    { name: '預算' },
    { name: '資金分配筆記', description: '把現在累積的錢自由列幾項分配，純粹是自己的筆記' },
    { name: '股票', description: '單純手動記錄本金與支出，不分月份，也不綁定帳戶或交易' },
    { name: '分配規則', description: '收入入帳時自動產生固定支出與轉帳' },
    { name: '定期收支' },
    { name: '報表' },
    { name: 'AI 管家', description: '用自架的 Gemma 模型：一句話記帳、問帳本或其他頁面的問題、收據辨識，也能新增/修改其他頁面的資料（需確認）。需在伺服器設定 GEMMA_API_URL / GEMMA_USERNAME / GEMMA_PASSWORD' },
  ],
  components: {
    securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT', description: '貼上登入取得的 token（不用加 Bearer）' } },
    schemas,
    responses: {
      E400: errResp('資料格式不正確或不符合規則', '轉出和轉入不能是同一個帳戶'),
      E401: errResp('沒有登入或登入已過期', '請先登入'),
      E403: errResp('權限不足', '只有管理者可以修改這項設定，你目前是記帳者'),
      E404: errResp('找不到資料，或不是這本帳本的成員', '找不到帳本，或你不是這本帳本的成員'),
      E409: errResp('資料仍被使用，或名稱重複', '這筆資料還有其他紀錄在使用，不能刪除。可以改用「封存」'),
      E502: errResp('AI 服務回傳錯誤或連不到', '連不到 AI 服務，請確認 Gemma API 有在執行'),
      E503: errResp('AI 功能尚未設定', 'AI 功能尚未設定，請在伺服器 .env 填入 GEMMA_API_URL、GEMMA_USERNAME、GEMMA_PASSWORD'),
    },
  },
  paths: {
    '/line/webhook': {
      post: {
        ...op('LINE', 'LINE Messaging API webhook', {
          description: '由 LINE 平台呼叫，不需要登入，但必須帶正確的 `x-line-signature`（用 Channel secret 簽章）。收到後先回 200，再在背景用 AI 處理文字記帳、收據照片與帳本問答。',
          res: ok({ type: 'object', properties: { ok: { type: 'boolean' } } }),
          codes: [],
        }),
        security: [],
        parameters: [{ name: 'x-line-signature', in: 'header', required: true, schema: { type: 'string' } }],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { destination: { type: 'string' }, events: { type: 'array', items: { type: 'object' } } } } } } },
      },
    },
    '/health': { get: { ...op('帳號', '健康檢查'), security: [], responses: { 200: ok({ type: 'object', properties: { ok: { type: 'boolean' } } }) } } },
    '/auth/register': {
      post: {
        ...op('帳號', '註冊', {
          req: body({ type: 'object', required: ['email', 'password', 'name'], properties: { email: { type: 'string', example: 'me@example.com' }, password: { type: 'string', minLength: 8, example: 'password123' }, name: { type: 'string', example: '小明' } } }),
          res: created(ref('AuthResult')),
        }),
        security: [],
      },
    },
    '/auth/login': {
      post: {
        ...op('帳號', '登入', {
          req: body({ type: 'object', required: ['email', 'password'], properties: { email: { type: 'string', example: 'demo@iegurashi.app' }, password: { type: 'string', example: 'demo1234' } } }),
          res: ok(ref('AuthResult')),
        }),
        security: [],
      },
    },
    '/auth/me': { get: op('帳號', '目前登入的使用者', { res: ok(ref('User')) }) },

    '/books': {
      get: op('帳本', '我參與的帳本', { res: ok(arr('BookSummary')) }),
      post: op('帳本', '建立帳本', { description: '建立者成為管理者，並建立預設分類與勾選的帳戶', req: body(ref('BookCreate')), res: created(ref('Book')) }),
    },
    '/books/{bookId}': {
      patch: op('帳本', '帳本改名', { role: 'owner', params: [bookId], req: body({ type: 'object', required: ['name'], properties: { name: { type: 'string' } } }), res: ok(ref('Book')), codes: [403, 404] }),
      delete: op('帳本', '刪除帳本', { role: 'owner', params: [bookId], description: '連同所有交易、帳戶、規則一起刪除，無法復原', res: noContent, codes: [403, 404] }),
    },
    '/books/{bookId}/bootstrap': {
      get: op('帳本', '一次取回帳本的所有參考資料', { role: 'member', params: [bookId], description: '前端啟動或資料變動後呼叫，包含帳戶餘額', res: ok(ref('Bootstrap')), codes: [404] }),
    },

    '/books/{bookId}/members': {
      get: op('成員與邀請', '成員列表', { role: 'member', params: [bookId], res: ok(arr('Member')), codes: [404] }),
      post: op('成員與邀請', '直接新增成員（不綁帳號，例如小孩）', { role: 'owner', params: [bookId], req: body(ref('MemberInput')), res: created(ref('Member')), codes: [403, 404] }),
    },
    '/books/{bookId}/members/{id}': {
      patch: op('成員與邀請', '修改成員', { role: 'owner', params: [bookId, idParam()], description: '帳本至少要保留一位管理者', req: body(ref('MemberInput')), res: ok(ref('Member')), codes: [403, 404] }),
      delete: op('成員與邀請', '刪除成員', { role: 'owner', params: [bookId, idParam()], description: '有交易紀錄的成員不能刪除（409），請改用封存', res: noContent, codes: [403, 404, 409] }),
    },
    '/books/{bookId}/invites': {
      get: op('成員與邀請', '等待加入的邀請', { role: 'owner', params: [bookId], res: ok(arr('Invite')), codes: [403, 404] }),
      post: op('成員與邀請', '建立邀請', { role: 'owner', params: [bookId], description: '回傳邀請碼，對方登入後用 `POST /invites/{code}/accept` 加入', req: body(ref('InviteInput')), res: created(ref('Invite')), codes: [403, 404] }),
    },
    '/books/{bookId}/invites/{id}': {
      delete: op('成員與邀請', '取消邀請', { role: 'owner', params: [bookId, idParam()], res: noContent, codes: [403, 404] }),
    },
    '/invites/{code}': {
      get: op('成員與邀請', '用邀請碼查詢帳本', { params: [{ name: 'code', in: 'path', required: true, schema: { type: 'string' }, example: 'DEMO2026' }], res: ok(ref('InviteInfo')), codes: [404] }),
    },
    '/invites/{code}/accept': {
      post: op('成員與邀請', '接受邀請，加入帳本', { params: [{ name: 'code', in: 'path', required: true, schema: { type: 'string' } }], description: '每個邀請碼只能使用一次', res: ok({ type: 'object', properties: { bookId: uuid } }), codes: [404] }),
    },

    '/books/{bookId}/accounts': {
      get: op('帳戶', '帳戶列表（含餘額）', { role: 'member', params: [bookId], res: ok(arr('Account')), codes: [404] }),
      post: op('帳戶', '新增帳戶', { role: 'owner', params: [bookId], description: '幣別與主幣別相同時，匯率自動設為 1', req: body({ ...ref('AccountInput') }), res: created(ref('Account')), codes: [403, 404, 409] }),
    },
    '/books/{bookId}/accounts/{id}': {
      patch: op('帳戶', '修改或封存帳戶', { role: 'owner', params: [bookId, idParam()], req: body(ref('AccountInput')), res: ok(ref('Account')), codes: [403, 404, 409] }),
      delete: op('帳戶', '刪除帳戶', { role: 'owner', params: [bookId, idParam()], description: '有交易、目標、規則或定期項目使用時不能刪除（409），請改用封存', res: noContent, codes: [403, 404, 409] }),
    },

    '/books/{bookId}/categories': {
      get: op('分類', '分類列表', { role: 'member', params: [bookId], res: ok(arr('Category')), codes: [404] }),
      post: op('分類', '新增分類', { role: 'owner', params: [bookId], req: body(ref('CategoryInput')), res: created(ref('Category')), codes: [403, 404, 409] }),
    },
    '/books/{bookId}/categories/{id}': {
      patch: op('分類', '修改或封存分類', { role: 'owner', params: [bookId, idParam()], description: '改成固定支出時，會一併移除該分類的預算', req: body(ref('CategoryInput')), res: ok(ref('Category')), codes: [403, 404, 409] }),
      delete: op('分類', '刪除分類', { role: 'owner', params: [bookId, idParam()], description: '有交易使用時不能刪除（409），請改用封存', res: noContent, codes: [403, 404, 409] }),
    },

    '/books/{bookId}/transactions': {
      get: op('交易', '查詢交易', {
        role: 'member', params: [bookId], res: ok(arr('Transaction')), codes: [404],
        query: [
          { name: 'month', in: 'query', schema: { type: 'string', example: '2026-10' } },
          { name: 'from', in: 'query', schema: date }, { name: 'to', in: 'query', schema: date },
          { name: 'type', in: 'query', schema: txType },
          { name: 'accountId', in: 'query', schema: uuid, description: '轉出或轉入是這個帳戶都會列出' },
          { name: 'memberId', in: 'query', schema: uuid }, { name: 'categoryId', in: 'query', schema: uuid },
          { name: 'q', in: 'query', schema: { type: 'string' }, description: '搜尋備註或金額' },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 500, maximum: 1000 } },
        ],
      }),
      post: op('交易', '新增交易', {
        role: 'editor', params: [bookId], req: body(ref('TransactionInput')), codes: [403, 404],
        description: '收入且符合分配規則時，會在同一個資料庫交易內一起產生固定支出與轉帳，回傳所有建立的紀錄。跨幣別轉帳必須填 `toAmount`。',
        res: created(arr('Transaction')),
      }),
    },
    '/books/{bookId}/transactions/{id}': {
      patch: op('交易', '修改交易', { role: 'editor', params: [bookId, idParam()], description: '不能改類型；不會重新套用分配規則', req: body(ref('TransactionInput')), res: ok(ref('Transaction')), codes: [403, 404] }),
      delete: op('交易', '刪除交易', {
        role: 'editor', params: [bookId, idParam()], codes: [403, 404],
        query: [{ name: 'group', in: 'query', schema: { type: 'boolean' }, description: 'true 時連同同一次分配產生的紀錄一起刪除' }],
        res: ok({ type: 'object', properties: { deleted: { type: 'integer' } } }),
      }),
    },

    '/books/{bookId}/budgets': {
      get: op('預算', '預算列表', { role: 'member', params: [bookId], res: ok(arr('Budget')), codes: [404] }),
    },
    '/books/{bookId}/budgets/{categoryId}': {
      put: op('預算', '設定分類的每月預算', { role: 'owner', params: [bookId, idParam('categoryId', '分類 ID')], description: '只有變動支出分類可以設定', req: body({ type: 'object', required: ['amount'], properties: { amount: money } }), res: ok(ref('Budget')), codes: [403, 404] }),
      delete: op('預算', '移除預算', { role: 'owner', params: [bookId, idParam('categoryId', '分類 ID')], res: noContent, codes: [403, 404] }),
    },

    '/books/{bookId}/fund-notes': {
      get: op('資金分配筆記', '筆記列表', { role: 'member', params: [bookId], res: ok(arr('FundNote')), codes: [404] }),
      put: op('資金分配筆記', '整份覆蓋', {
        role: 'editor', params: [bookId], codes: [403, 404],
        description: '純粹是自己的筆記，不會變成支出或收入，也不會動到帳戶的錢；總額不能超過目前所有帳戶加起來的錢',
        req: body(ref('FundNoteInput')), res: ok(arr('FundNote')),
      }),
    },

    '/books/{bookId}/stocks': {
      get: op('股票', '本金／支出細項列表', { role: 'member', params: [bookId], res: ok(arr('StockEntry')), codes: [404] }),
      post: op('股票', '新增一筆本金追加或支出', {
        role: 'editor', params: [bookId], codes: [403, 404],
        description: '單純手動記錄，不分月份、不綁定帳戶或交易',
        req: body(ref('StockEntryInput')), res: created(ref('StockEntry')),
      }),
    },
    '/books/{bookId}/stocks/{id}': {
      patch: op('股票', '修改細項', { role: 'editor', params: [bookId, idParam()], req: body(ref('StockEntryInput')), res: ok(ref('StockEntry')), codes: [403, 404] }),
      delete: op('股票', '刪除細項', { role: 'editor', params: [bookId, idParam()], res: noContent, codes: [403, 404] }),
    },

    '/books/{bookId}/rules': {
      get: op('分配規則', '規則列表', { role: 'member', params: [bookId], res: ok(arr('Rule')), codes: [404] }),
      post: op('分配規則', '新增規則', { role: 'owner', params: [bookId], description: '每位成員的每種收入只能有一條規則；「剩下的全部」最多一筆；所有帳戶要同幣別', req: body(ref('RuleInput')), res: created(ref('Rule')), codes: [403, 404, 409] }),
    },
    '/books/{bookId}/rules/{id}': {
      put: op('分配規則', '修改規則（整條取代）', { role: 'owner', params: [bookId, idParam()], req: body(ref('RuleInput')), res: ok(ref('Rule')), codes: [403, 404, 409] }),
      delete: op('分配規則', '刪除規則', { role: 'owner', params: [bookId, idParam()], res: noContent, codes: [403, 404] }),
    },
    '/books/{bookId}/rules/{id}/move': {
      post: op('分配規則', '跟相鄰規則交換順序', {
        role: 'owner', params: [bookId, idParam()], codes: [403, 404],
        req: body({ type: 'object', required: ['direction'], properties: { direction: { type: 'integer', enum: [1, -1] } } }),
        res: ok(arr('Rule')),
      }),
    },

    '/books/{bookId}/recurring': {
      get: op('定期收支', '定期項目列表', { role: 'member', params: [bookId], res: ok(arr('Recurring')), codes: [404] }),
      post: op('定期收支', '新增定期項目', { role: 'owner', params: [bookId], req: body(ref('RecurringInput')), res: created(ref('Recurring')), codes: [403, 404] }),
    },
    '/books/{bookId}/recurring/{id}': {
      put: op('定期收支', '修改定期項目', { role: 'owner', params: [bookId, idParam()], req: body(ref('RecurringInput')), res: ok(ref('Recurring')), codes: [403, 404] }),
      patch: op('定期收支', '切換自動記帳', { role: 'owner', params: [bookId, idParam()], req: body({ type: 'object', required: ['auto'], properties: { auto: { type: 'boolean' } } }), res: ok(ref('Recurring')), codes: [403, 404] }),
      delete: op('定期收支', '刪除定期項目', { role: 'owner', params: [bookId, idParam()], description: '已記入的交易不受影響', res: noContent, codes: [403, 404] }),
    },
    '/books/{bookId}/recurring/{id}/post': {
      post: op('定期收支', '記入這一期', {
        role: 'editor', params: [bookId, idParam()], codes: [403, 404],
        description: '建立交易（收入會套用分配規則），並把下次日期往後推一期',
        req: body(ref('PostRecurringInput'), false),
        res: created({ type: 'object', properties: { created: arr('Transaction'), next: date } }),
      }),
    },

    '/books/{bookId}/shopping': {
      get: op('購物清單', '清單列表', { role: 'member', params: [bookId], description: '未勾選排在前面，已勾選排在後面', res: ok(arr('ShoppingItem')), codes: [404] }),
      post: op('購物清單', '新增項目', { role: 'editor', params: [bookId], req: body(ref('ShoppingItemInput')), res: created(ref('ShoppingItem')), codes: [403, 404] }),
    },
    '/books/{bookId}/shopping/checked': {
      delete: op('購物清單', '清掉所有已勾選的項目', { role: 'editor', params: [bookId], res: ok({ type: 'object', properties: { deleted: { type: 'integer' } } }), codes: [403, 404] }),
    },
    '/books/{bookId}/shopping/{id}': {
      patch: op('購物清單', '修改項目或切換勾選', { role: 'editor', params: [bookId, idParam()], req: body(ref('ShoppingItemInput')), res: ok(ref('ShoppingItem')), codes: [403, 404] }),
      delete: op('購物清單', '刪除項目', { role: 'editor', params: [bookId, idParam()], res: noContent, codes: [403, 404] }),
    },

    '/books/{bookId}/chores': {
      get: op('家事分工', '看板列表', { role: 'member', params: [bookId], description: '前端依 status 分成待辦／進行中／已完成三欄', res: ok(arr('Chore')), codes: [404] }),
      post: op('家事分工', '新增家事', { role: 'editor', params: [bookId], req: body(ref('ChoreInput')), res: created(ref('Chore')), codes: [403, 404] }),
    },
    '/books/{bookId}/chores/{id}': {
      patch: op('家事分工', '修改家事或移動看板欄位', {
        role: 'editor', params: [bookId, idParam()], codes: [403, 404],
        description: '把 status 改成 done 會記錄完成、累加連續次數；如果是重複任務，會立刻輪替給下一位並重置回 todo',
        req: body(ref('ChoreInput')), res: ok(ref('Chore')),
      }),
      delete: op('家事分工', '刪除家事', { role: 'editor', params: [bookId, idParam()], res: noContent, codes: [403, 404] }),
    },

    '/books/{bookId}/babies': {
      get: op('寶寶成長紀錄', '寶寶列表', { role: 'member', params: [bookId], res: ok(arr('Baby')), codes: [404] }),
      post: op('寶寶成長紀錄', '新增寶寶', {
        role: 'editor', params: [bookId], codes: [403, 404],
        req: formBody({ type: 'object', required: ['name', 'birthDate'], properties: { name: { type: 'string', example: '甯甯' }, birthDate: date, color } }),
        res: created(ref('Baby')),
      }),
    },
    '/books/{bookId}/babies/{id}': {
      patch: op('寶寶成長紀錄', '修改寶寶資料或照片', {
        role: 'editor', params: [bookId, idParam()], codes: [403, 404],
        req: formBody({ type: 'object', properties: { name: { type: 'string' }, birthDate: date, color } }),
        res: ok(ref('Baby')),
      }),
      delete: op('寶寶成長紀錄', '刪除寶寶', { role: 'owner', params: [bookId, idParam()], description: '會連同所有成長紀錄與照片一起刪除', res: noContent, codes: [403, 404] }),
    },
    '/books/{bookId}/babies/{babyId}/events': {
      get: op('寶寶成長紀錄', '時間軸列表', {
        role: 'member', params: [bookId, idParam('babyId', '寶寶 ID')], description: '依日期排序；量身高體重、打疫苗、里程碑都在同一條時間軸上',
        res: ok(arr('BabyEvent')), codes: [404],
      }),
      post: op('寶寶成長紀錄', '新增一筆紀錄', {
        role: 'editor', params: [bookId, idParam('babyId', '寶寶 ID')], codes: [403, 404],
        description: 'type=measurement 可填身高體重頭圍；vaccine、milestone 要填 title；任何一種都可以選填一張照片或影片',
        req: formBody({
          type: 'object', required: ['type', 'date'],
          properties: {
            type: { type: 'string', enum: ['measurement', 'vaccine', 'milestone'] }, date, title: { type: 'string' }, note: { type: 'string' },
            heightCm: { type: 'number' }, weightKg: { type: 'number' }, headCm: { type: 'number' },
          },
        }, 'media', mediaFieldSchema),
        res: created(ref('BabyEvent')),
      }),
    },
    '/books/{bookId}/babies/{babyId}/events/{id}': {
      patch: op('寶寶成長紀錄', '修改一筆紀錄', {
        role: 'editor', params: [bookId, idParam('babyId', '寶寶 ID'), idParam()], codes: [403, 404],
        description: '傳 removePhoto=true 可以只刪掉附件但保留其他欄位',
        req: formBody({
          type: 'object',
          properties: {
            type: { type: 'string', enum: ['measurement', 'vaccine', 'milestone'] }, date, title: { type: 'string' }, note: { type: 'string' },
            heightCm: { type: 'number' }, weightKg: { type: 'number' }, headCm: { type: 'number' }, removePhoto: { type: 'boolean' },
          },
        }, 'media', mediaFieldSchema),
        res: ok(ref('BabyEvent')),
      }),
      delete: op('寶寶成長紀錄', '刪除一筆紀錄', { role: 'editor', params: [bookId, idParam('babyId', '寶寶 ID'), idParam()], res: noContent, codes: [403, 404] }),
    },

    '/books/{bookId}/ai/status': {
      get: op('AI 管家', 'AI 功能是否已設定', { role: 'member', params: [bookId], res: ok({ type: 'object', properties: { enabled: { type: 'boolean' } } }), codes: [404] }),
    },
    '/books/{bookId}/ai/parse': {
      post: op('AI 管家', '一句話整理成記帳草稿（可多筆）', {
        role: 'editor', params: [bookId], codes: [403, 404, 502, 503],
        description: '例如「午餐 120 元」「昨天全聯買菜 486、午餐 150」。一句話有幾個金額就回傳幾筆草稿，不會存檔。',
        req: body({ type: 'object', required: ['text'], properties: { text: { type: 'string', example: '昨天全聯買菜 486、午餐 150' } } }),
        res: ok({ type: 'object', properties: { drafts: arr('AiDraft') } }),
      }),
    },
    '/books/{bookId}/ai/ask': {
      post: op('AI 管家', '問帳本問題', {
        role: 'member', params: [bookId], codes: [404, 502, 503],
        description: '模型會呼叫 summary / transactions / budgets / stocks / fund_notes / shopping / chores / growth / accounts / recurring 等工具查詢這本帳本，再用文字回答',
        req: body({ type: 'object', required: ['question'], properties: { question: { type: 'string', example: '這個月餐費花多少' }, history: { type: 'array', items: { type: 'object', properties: { role: { type: 'string', enum: ['user', 'assistant'] }, content: { type: 'string' } } } } } }),
        res: ok(ref('AiAnswer')),
      }),
    },
    '/books/{bookId}/ai/message': {
      post: op('AI 管家', '聊天框（自動判斷記帳、查詢其他頁面，或新增/修改其他頁面資料）', {
        role: 'member', params: [bookId], codes: [404, 502, 503],
        description: '看起來像記帳（有金額、不是問句）時回傳 `kind: drafts`（一到多筆）。問預算／股票／資金分配筆記／購物清單／家事分工／寶寶成長／帳戶／定期收支等問題，或要新增/修改這些資料時，回傳 `kind: answer`；如果是要新增/修改資料，會多帶一個 `actionDraft`（method/url/body），前端確認後直接呼叫該既有 API 存檔，`kind` 會是 `action`。檢視者看不到可以新增/修改的動作草稿。',
        req: body({ type: 'object', required: ['text'], properties: { text: { type: 'string' }, history: { type: 'array', items: { type: 'object' } } } }),
        res: ok({
          type: 'object',
          properties: {
            kind: { type: 'string', enum: ['drafts', 'answer', 'action'] }, drafts: arr('AiDraft'), answer: { type: 'string' },
            actionDraft: { type: 'object', properties: { action: { type: 'string' }, label: { type: 'string' }, method: { type: 'string' }, url: { type: 'string' }, body: { type: 'object' }, summary: { type: 'string' } } },
            calls: { type: 'array', items: { type: 'object' } },
          },
        }),
      }),
    },
    '/books/{bookId}/ai/receipt': {
      post: op('AI 管家', '收據／發票照片辨識', {
        role: 'editor', params: [bookId], codes: [403, 404, 502, 503],
        description: '上傳照片（欄位 photo），回傳金額、日期、店家、品項的草稿，不會存檔。照片不會存到伺服器。',
        req: { required: true, content: { 'multipart/form-data': { schema: { type: 'object', required: ['photo'], properties: { photo: { type: 'string', format: 'binary', description: 'JPG/PNG/WEBP，最大 8MB' } } } } } },
        res: ok(ref('AiDraft')),
      }),
    },
    '/books/{bookId}/reports/summary': {
      get: op('報表', '單月摘要', {
        role: 'member', params: [bookId], res: ok(ref('Summary')), codes: [404],
        query: [{ name: 'month', in: 'query', required: true, schema: { type: 'string', example: '2026-10' } }],
      }),
    },
    '/books/{bookId}/reports/trend': {
      get: op('報表', '近幾個月的支出趨勢', {
        role: 'member', params: [bookId], res: ok(arr('TrendPoint')), codes: [404],
        description: '分成固定支出與變動支出，沒有資料的月份為 0',
        query: [
          { name: 'month', in: 'query', required: true, schema: { type: 'string', example: '2026-10' }, description: '最後一個月' },
          { name: 'months', in: 'query', schema: { type: 'integer', default: 6, maximum: 24 } },
          { name: 'categoryId', in: 'query', schema: uuid, description: '只看某個分類' },
        ],
      }),
    },
  },
};
