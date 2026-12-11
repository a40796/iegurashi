// AI 記帳：聊天記帳解析、帳本問答（工具呼叫）、收據辨識
// 模型只負責「理解」，所有查詢都由後端用參數化 SQL 執行，並限定在目前這本帳本
import { query } from '../db.js';
import { badRequest } from '../errors.js';
import { gemmaChat, extractJson } from './gemma.js';
import { accountsWithBalance } from './ledger.js';

const TZ = process.env.TZ_NAME || 'Asia/Taipei';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const WEEK = '日一二三四五六';

/** 帳本時區的今天 YYYY-MM-DD */
export function todayIn(tz = TZ, now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
const weekdayOf = d => '週' + WEEK[new Date(d + 'T00:00:00Z').getUTCDay()];
const addDays = (d, n) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const monthEnd = m => { const [y, mm] = m.split('-').map(Number); return `${m}-${String(new Date(Date.UTC(y, mm, 0)).getUTCDate()).padStart(2, '0')}`; };

/** 日期正規化：接受 YYYY-MM-DD、YYYY/M/D、民國年（115/12/7），無效時回傳 null */
export function normalizeDate(v) {
  if (typeof v !== 'string') return null;
  const m = v.trim().match(/^(\d{2,4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
  if (!m) return null;
  let y = Number(m[1]);
  if (y < 1911) y += 1911; // 民國年
  const d = `${y}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  const t = new Date(d + 'T00:00:00Z');
  return Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== d ? null : d;
}

const toAmount = v => {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(/[^\d.]/g, ''));
  return Number.isFinite(n) && n > 0 && n < 1e12 ? Math.round(n * 100) / 100 : null;
};

/** 帳本的分類、帳戶、成員（給模型看名稱，給後端對應 ID） */
export async function bookContext(bookId) {
  const [cats, accs, mems] = await Promise.all([
    query('SELECT id, name, kind FROM categories WHERE book_id = $1 AND NOT archived ORDER BY kind, sort, created_at', [bookId]),
    query('SELECT id, name, type, currency FROM accounts WHERE book_id = $1 AND NOT archived ORDER BY sort, created_at', [bookId]),
    query('SELECT id, name FROM members WHERE book_id = $1 AND NOT archived ORDER BY created_at', [bookId]),
  ]);
  return { categories: cats.rows, accounts: accs.rows, members: mems.rows };
}

/** 依名稱找出最接近的項目：完全相同 > 互相包含 > 共同字數最多（例如「餐費」→「餐飲」） */
export function matchByName(list, name, { fuzzy = false } = {}) {
  if (!name || typeof name !== 'string') return null;
  const n = name.trim();
  if (!n) return null;
  const hit = list.find(x => x.name === n) || list.find(x => n.includes(x.name) || x.name.includes(n));
  if (hit || !fuzzy) return hit || null;
  let best = null, score = 0;
  for (const x of list) {
    const sc = [...new Set(x.name)].filter(ch => !'其他費用'.includes(ch) && n.includes(ch)).length;
    if (sc > score) { best = x; score = sc; }
  }
  return best;
}

// 模型沒填店家時，從原文找常見店家
const STORES = ['全聯', '家樂福', '好市多', 'Costco', '大潤發', '美廉社', '7-11', '7-ELEVEN', '統一超商', '全家', '萊爾富', 'OK超商', '屈臣氏', '康是美', '寶雅', '星巴克', '路易莎', '85度C', '麥當勞', '肯德基', '摩斯', '拿坡里', 'IKEA', '宜家', '無印良品', '大創', 'UNIQLO', '優衣庫', '蝦皮', 'momo', 'PChome', 'Uber Eats', 'foodpanda', '台灣大車隊', '中油', '台塑'];
function findStore(...texts) {
  const t = texts.filter(Boolean).join(' ');
  const hit = STORES.find(x => t.toLowerCase().includes(x.toLowerCase()));
  return hit || '';
}

// 模型挑不到分類時，用常見關鍵字對應到預設分類名稱
const CATEGORY_HINTS = [
  [/餐|飯|麵|食|飲|咖啡|奶茶|便當|早午|宵夜|菜|超市|全聯|超商|7-?11|全家/, '餐飲'],
  [/車|捷運|高鐵|台鐵|公車|油|停車|uber|計程|機票|悠遊/i, '交通'],
  [/房租|租金|管理費|房貸/, '居住'],
  [/水費|電費|瓦斯|網路|電信|日用|清潔|衛生紙/, '居家'],
  [/醫|藥|診|掛號|牙/, '醫療'],
  [/電影|遊戲|ktv|演唱會|訂閱|netflix/i, '娛樂'],
  [/衣|鞋|網購|蝦皮|momo|購物/i, '購物'],
];
function hintCategory(cats, ...texts) {
  const t = texts.filter(Boolean).join(' ');
  for (const [re, name] of CATEGORY_HINTS) if (re.test(t)) { const c = cats.find(x => x.name === name); if (c) return c; }
  return null;
}

/** 把模型給的欄位轉成可以直接送 POST /transactions 的草稿（不會存檔） */
export function toDraft(raw, ctx, { memberId, today, fallbackText = '' }) {
  const type = raw?.type === 'income' ? 'income' : 'expense';
  let amount = toAmount(raw?.amount ?? raw?.total);
  if (!amount) {
    // 模型沒抓到金額時，從原文找數字
    // 取最後一個數字，避免抓到「12/6」這類日期
    const nums = String(fallbackText).match(/\d[\d,]*(?:\.\d+)?/g);
    amount = nums ? toAmount(nums[nums.length - 1].replace(/,/g, '')) : null;
  }
  const cats = ctx.categories.filter(c => c.kind === type);
  const category = matchByName(cats, raw?.category, { fuzzy: true })
    || (type === 'expense' ? hintCategory(cats, raw?.category, raw?.note, raw?.store, fallbackText) : null)
    || cats.find(c => c.name === (type === 'income' ? '其他收入' : '其他'))
    || cats[0] || null;
  const account = matchByName(ctx.accounts, raw?.account);
  const member = matchByName(ctx.members, raw?.member) || ctx.members.find(m => m.id === memberId) || null;
  const store = (typeof raw?.store === 'string' && raw.store.trim() && raw.store.trim() !== 'null'
    ? raw.store.trim() : findStore(raw?.note, fallbackText)).slice(0, 40);
  const items = Array.isArray(raw?.items)
    ? raw.items.slice(0, 30).map(it => {
        if (typeof it === 'string') return { name: it.trim().slice(0, 40) };
        return { name: String(it?.name ?? '').trim().slice(0, 40), qty: toAmount(it?.qty) || undefined, price: toAmount(it?.price) || undefined };
      }).filter(it => it.name)
    : [];
  const baseNote = typeof raw?.note === 'string' ? (store ? raw.note.replace(store, '') : raw.note).trim() : '';
  const itemText = items.map(i => i.name).join('、');
  const note = [store, baseNote && baseNote !== store ? baseNote : '', !baseNote && itemText ? itemText : '']
    .filter(Boolean).join(' ').slice(0, 200);
  return {
    type,
    amount,
    date: normalizeDate(raw?.date) || today,
    categoryId: category?.id || null,
    categoryName: category?.name || null,
    accountId: account?.id || null,
    memberId: member?.id || null,
    note,
    store: store || null,
    items,
  };
}

const ctxLines = ctx => [
  `支出分類：${ctx.categories.filter(c => c.kind === 'expense').map(c => c.name).join('、') || '（無）'}`,
  `收入分類：${ctx.categories.filter(c => c.kind === 'income').map(c => c.name).join('、') || '（無）'}`,
  `帳戶：${ctx.accounts.map(a => a.name).join('、') || '（無）'}`,
  `成員：${ctx.members.map(m => m.name).join('、') || '（無）'}`,
].join('\n');

const DRAFT_SCHEMA = {
  type: 'object',
  properties: {
    type: { type: 'string', enum: ['expense', 'income'] },
    amount: { type: 'number' },
    date: { type: 'string' },
    category: { type: 'string' },
    account: { type: ['string', 'null'] },
    member: { type: ['string', 'null'] },
    store: { type: ['string', 'null'] },
    items: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, qty: { type: ['number', 'null'] }, price: { type: ['number', 'null'] } } } },
    note: { type: 'string' },
  },
  required: ['type', 'amount', 'date', 'category'],
};

// ---------- 1. 聊天記帳 ----------
const ENTRIES_SCHEMA = {
  type: 'object',
  properties: { entries: { type: 'array', minItems: 1, items: DRAFT_SCHEMA } },
  required: ['entries'],
};

const DATE_WORD_RE = /^(今天|昨天|昨日|前天|大前天|上週[一二三四五六日天]|這週[一二三四五六日天]|週[一二三四五六日天]|\d{1,2}\/\d{1,2}|\d{1,2}月\d{1,2}[日號])/;

/** 依「、，；換行」切成多段，只保留有數字的段落；第一段開頭的日期詞（例如「昨天」）套用到沒寫日期的後面幾段 */
export function splitEntries(text) {
  const parts = String(text).split(/[、，,；;\n]+|\s+(?:還有|然後|跟|和)\s*/).map(x => x.trim()).filter(x => /\d/.test(x));
  if (parts.length < 2) return [String(text).trim()];
  const lead = parts[0].match(DATE_WORD_RE)?.[0];
  return parts.map((p, i) => (i > 0 && lead && !DATE_WORD_RE.test(p) ? `${lead} ${p}` : p));
}

function parsePrompt(ctx, today) {
  return [
    '你是家庭記帳 App 的記帳助手。把使用者的話轉成記帳資料，只輸出 JSON，不要其他文字。',
    '一句話裡可能有好幾筆（用頓號、逗號、空白或「還有」隔開），每個金額都是獨立的一筆，全部放進 entries 陣列，不要漏掉。',
    `今天是 ${today}（${weekdayOf(today)}）。「昨天」「前天」「上週五」等請換算成 YYYY-MM-DD。開頭的日期適用到後面沒寫日期的每一筆。沒提到日期就用今天。`,
    ctxLines(ctx),
    '每筆的欄位：type（expense 支出 / income 收入）、amount（數字，不含幣別）、date（YYYY-MM-DD）、category（必須從上面同類型的分類名稱挑一個最接近的）、account（有提到才填，否則 null）、member（有提到是誰付的才填，否則 null）、store（店家或品牌，例如全聯、7-11、星巴克、momo；句子裡有就一定要填，沒有才 null）、items（品項陣列，每項 {name, qty, price}，沒有就 []）、note（做了什麼，不含店家，例如「買菜」「午餐」）。',
    `例：「昨天全聯買菜 486、午餐 150」→ {"entries":[{"type":"expense","amount":486,"date":"${addDays(today, -1)}","category":"餐飲","account":null,"member":null,"store":"全聯","items":[],"note":"買菜"},{"type":"expense","amount":150,"date":"${addDays(today, -1)}","category":"餐飲","account":null,"member":null,"store":null,"items":[],"note":"午餐"}]}`,
  ].join('\n');
}

async function callParse(ctx, today, text) {
  const reply = await gemmaChat({ system: parsePrompt(ctx, today), messages: [{ role: 'user', content: text }], format: ENTRIES_SCHEMA });
  const j = extractJson(reply) || {};
  // 容忍模型直接回單筆物件或陣列
  const list = Array.isArray(j.entries) ? j.entries : Array.isArray(j) ? j : (j.amount != null ? [j] : []);
  return list.filter(x => x && typeof x === 'object').slice(0, 20);
}

/** 一句話記帳：回傳一到多筆草稿（不存檔） */
export async function parseEntries({ bookId, memberId, text, today = todayIn() }) {
  const ctx = await bookContext(bookId);
  const segments = splitEntries(text);
  let raws = await callParse(ctx, today, text);
  let texts = raws.map((_, i) => (raws.length === segments.length ? segments[i] : ''));
  // 模型漏掉幾筆時，改成一段一段問，確保每個金額都有一筆
  if (segments.length > 1 && raws.length < segments.length) {
    const per = await Promise.all(segments.map(seg => callParse(ctx, today, seg).then(r => r[0] || {})));
    raws = per;
    texts = segments;
  }
  const drafts = raws.map((raw, i) => toDraft(raw, ctx, { memberId, today, fallbackText: texts[i] || (raws.length === 1 ? text : '') }))
    .filter(d => d.amount);
  if (!drafts.length) throw badRequest('看不出這筆的金額，請再說一次，例如「午餐 120 元」');
  return drafts;
}

// ---------- 2. 帳本問答（工具呼叫）＋動作（新增/修改其他頁面資料） ----------
const TOOL_DOC = `你可以使用下列「查詢工具」了解這本帳本目前的資料（金額都已換算成帳本主幣別）：
1. summary：交易加總統計
   args: {"from":"YYYY-MM-DD","to":"YYYY-MM-DD","type":"expense|income","group_by":"category|member|account|month|none","category":"分類名稱（選填）"}
2. transactions：列出交易明細
   args: {"from":"YYYY-MM-DD","to":"YYYY-MM-DD","type":"expense|income（選填）","category":"分類名稱（選填）","keyword":"備註關鍵字（選填）","order":"date|amount","limit":1-30}
3. budgets：各分類本月預算與已花多少，不需要 args
4. stocks：股票本金、支出、餘額與最近紀錄，不需要 args
5. fund_notes：資金分配筆記（現在累積的錢想怎麼分配），不需要 args
6. shopping：購物清單目前的項目，不需要 args
7. chores：家事分工列表與狀態，不需要 args
8. growth：寶寶列表與最近的成長紀錄，不需要 args
9. accounts：帳戶列表與餘額，不需要 args
10. recurring：定期收支列表，不需要 args

你也可以使用下列「動作」幫使用者新增或修改資料（只會先產生草稿給使用者確認，不會直接存檔）：
- set_budget {"category":"分類名稱","amount":數字}：設定分類的每月預算
- add_stock_entry {"kind":"principal|expense","name":"名稱（選填）","amount":數字,"date":"YYYY-MM-DD（選填，預設今天）"}：新增股票本金追加或支出
- add_fund_note {"name":"名稱","amount":數字}：資金分配筆記新增一項
- add_shopping_item {"name":"名稱","note":"備註（選填）"}：購物清單新增項目
- check_shopping_item {"name":"項目名稱"}：購物清單勾選完成
- add_chore {"name":"名稱","member":"成員名稱（選填）","isRecurring":true|false（選填）}：新增家事
- mark_chore_done {"name":"家事名稱"}：標記家事完成
- add_growth_event {"baby":"寶寶名稱（只有一個寶寶可省略）","type":"measurement|vaccine|milestone","title":"標題（疫苗/里程碑要填）","date":"YYYY-MM-DD（選填）","note":"備註（選填）","heightCm":數字,"weightKg":數字,"headCm":數字}：新增寶寶成長紀錄
- add_account {"name":"帳戶名稱","type":"bank|cash|credit|invest|foreign|other（選填，預設 bank）"}：新增帳戶

每次回覆只輸出一個 JSON 物件，三選一：
- 需要資料時：{"tool":"工具名稱","args":{...}}
- 要新增/修改資料時：{"action":"動作名稱","args":{...}}
- 可以回答時：{"answer":"用繁體中文、簡短口語地回答，金額加上千分位"}
不確定使用者要哪個項目、分類、成員或寶寶時，先用查詢工具看清楚目前有哪些，不要亂猜；不要捏造數字，數字一定要來自工具結果。`;

const TOOL_NAMES = ['summary', 'transactions', 'budgets', 'stocks', 'fund_notes', 'shopping', 'chores', 'growth', 'accounts', 'recurring'];
const ACTION_NAMES = ['set_budget', 'add_stock_entry', 'add_fund_note', 'add_shopping_item', 'check_shopping_item', 'add_chore', 'mark_chore_done', 'add_growth_event', 'add_account'];
const ACTION_LABELS = {
  set_budget: '設定預算', add_stock_entry: '新增股票紀錄', add_fund_note: '新增資金分配筆記',
  add_shopping_item: '新增購物項目', check_shopping_item: '勾選購物項目', add_chore: '新增家事',
  mark_chore_done: '完成家事', add_growth_event: '新增成長紀錄', add_account: '新增帳戶',
};

const ASK_SCHEMA = {
  type: 'object',
  properties: {
    tool: { type: 'string', enum: TOOL_NAMES },
    action: { type: 'string', enum: ACTION_NAMES },
    args: { type: 'object' },
    answer: { type: 'string' },
  },
};

/** 使用者是否在講預算／股票／資金分配筆記／購物清單／家事／寶寶成長／帳戶等其他頁面，而不是單純記一筆交易 */
const OTHER_ACTION_RE = /股票|預算|資金分配|存錢目標|購物清單|家事分工|輪值|寶寶|成長紀錄|打疫苗|量身高|量體重|量頭圍|里程碑|新增帳戶|定期收支/;
export const looksLikeOtherAction = text => OTHER_ACTION_RE.test(text);

function rangeArgs(a, today) {
  const month = today.slice(0, 7);
  let from = normalizeDate(a?.from) || `${month}-01`;
  let to = normalizeDate(a?.to) || monthEnd(month);
  if (from > to) [from, to] = [to, from];
  return { from, to };
}

const SUM = 'SUM(t.amount * a.rate)::numeric(18,2)';

async function runBudgetsTool(bookId, today) {
  const month = today.slice(0, 7);
  const { rows } = await query(
    `SELECT c.name AS category, b.amount AS budget,
            COALESCE((SELECT SUM(t.amount * a.rate) FROM transactions t JOIN accounts a ON a.id = t.account_id
                       WHERE t.book_id = b.book_id AND t.category_id = b.category_id AND t.date >= $2 AND t.date <= $3), 0)::numeric(18,2) AS spent
       FROM budgets b JOIN categories c ON c.id = b.category_id
      WHERE b.book_id = $1 ORDER BY c.sort, c.created_at`,
    [bookId, `${month}-01`, monthEnd(month)]);
  return { month, rows: rows.map(r => ({ category: r.category, budget: +r.budget, spent: +r.spent, remaining: +r.budget - +r.spent })) };
}
async function runStocksTool(bookId) {
  const entries = (await query('SELECT kind, name, amount, date FROM stock_entries WHERE book_id = $1 ORDER BY date DESC, created_at DESC LIMIT 20', [bookId])).rows;
  const totals = (await query('SELECT kind, COALESCE(SUM(amount),0)::numeric(18,2) AS total FROM stock_entries WHERE book_id = $1 GROUP BY kind', [bookId])).rows;
  const principal = +(totals.find(r => r.kind === 'principal')?.total || 0);
  const expense = +(totals.find(r => r.kind === 'expense')?.total || 0);
  return { principal, expense, balance: principal - expense, entries };
}
async function runFundNotesTool(bookId) {
  const { rows } = await query('SELECT name, amount FROM fund_notes WHERE book_id = $1 ORDER BY sort', [bookId]);
  return { rows, total: rows.reduce((s, r) => s + +r.amount, 0) };
}
async function runShoppingTool(bookId) {
  const { rows } = await query('SELECT name, note, checked FROM shopping_items WHERE book_id = $1 ORDER BY checked, created_at', [bookId]);
  return { rows };
}
async function runChoresTool(bookId) {
  const { rows } = await query(
    `SELECT c.name, c.status, c.streak, m.name AS member FROM chores c LEFT JOIN members m ON m.id = c.member_id
      WHERE c.book_id = $1 ORDER BY c.created_at`, [bookId]);
  return { rows };
}
async function runGrowthTool(bookId) {
  const babies = (await query('SELECT id, name, birth_date FROM babies WHERE book_id = $1 ORDER BY birth_date', [bookId])).rows;
  if (!babies.length) return { babies: [], recentEvents: [] };
  const events = (await query(
    `SELECT e.date, e.type, e.title, e.height_cm, e.weight_kg, e.head_cm, b.name AS baby
       FROM baby_events e JOIN babies b ON b.id = e.baby_id
      WHERE e.baby_id = ANY($1) ORDER BY e.date DESC, e.created_at DESC LIMIT 10`, [babies.map(b => b.id)])).rows;
  return { babies: babies.map(b => ({ name: b.name, birth_date: b.birth_date })), recentEvents: events };
}
async function runAccountsTool(bookId) {
  const rows = await accountsWithBalance({ query }, bookId);
  return { rows: rows.map(a => ({ name: a.name, type: a.type, currency: a.currency, balance: a.balance })) };
}
async function runRecurringTool(bookId) {
  const { rows } = await query(
    'SELECT name, type, amount, unit, day, month, next_date, auto FROM recurring WHERE book_id = $1 ORDER BY next_date', [bookId]);
  return { rows };
}

export async function runTool(bookId, ctx, name, args, today) {
  if (name === 'budgets') return runBudgetsTool(bookId, today);
  if (name === 'stocks') return runStocksTool(bookId);
  if (name === 'fund_notes') return runFundNotesTool(bookId);
  if (name === 'shopping') return runShoppingTool(bookId);
  if (name === 'chores') return runChoresTool(bookId);
  if (name === 'growth') return runGrowthTool(bookId);
  if (name === 'accounts') return runAccountsTool(bookId);
  if (name === 'recurring') return runRecurringTool(bookId);

  const { from, to } = rangeArgs(args, today);
  const type = args?.type === 'income' ? 'income' : args?.type === 'expense' ? 'expense' : null;
  const v = [bookId, from, to];
  const where = ['t.book_id = $1', 't.date >= $2', 't.date <= $3', "t.type <> 'transfer'"];
  if (type || name === 'summary') { v.push(type || 'expense'); where.push(`t.type = $${v.length}`); }
  if (args?.category) {
    const cat = matchByName(ctx.categories, args.category);
    if (!cat) return { from, to, error: `沒有「${args.category}」這個分類`, categories: ctx.categories.map(c => c.name) };
    v.push(cat.id); where.push(`t.category_id = $${v.length}`);
  }
  if (name === 'summary') {
    const g = ['category', 'member', 'account', 'month'].includes(args?.group_by) ? args.group_by : 'none';
    const key = {
      category: "COALESCE(c.name, '未分類')", member: "COALESCE(m.name, '未指定')", account: 'a.name', month: "to_char(t.date, 'YYYY-MM')", none: "'合計'",
    }[g];
    const { rows } = await query(
      `SELECT ${key} AS name, ${SUM} AS total, COUNT(*)::int AS count
         FROM transactions t JOIN accounts a ON a.id = t.account_id
         LEFT JOIN categories c ON c.id = t.category_id LEFT JOIN members m ON m.id = t.member_id
        WHERE ${where.join(' AND ')}
        GROUP BY 1 ORDER BY ${g === 'month' ? '1' : 'total DESC'} LIMIT 50`, v);
    const total = rows.reduce((s, r) => s + r.total, 0);
    return { from, to, type: type || 'expense', group_by: g, total: Math.round(total * 100) / 100, rows };
  }
  if (name === 'transactions') {
    if (args?.keyword) { v.push(`%${String(args.keyword).slice(0, 30)}%`); where.push(`t.note ILIKE $${v.length}`); }
    const limit = Math.min(Math.max(parseInt(args?.limit, 10) || 10, 1), 30);
    const order = args?.order === 'amount' ? 'base_amount DESC' : 't.date DESC, t.created_at DESC';
    v.push(limit);
    const { rows } = await query(
      `SELECT t.date, t.type, (t.amount * a.rate)::numeric(18,2) AS base_amount, COALESCE(c.name, '') AS category,
              t.note, a.name AS account, COALESCE(m.name, '') AS member
         FROM transactions t JOIN accounts a ON a.id = t.account_id
         LEFT JOIN categories c ON c.id = t.category_id LEFT JOIN members m ON m.id = t.member_id
        WHERE ${where.join(' AND ')}
        ORDER BY ${order} LIMIT $${v.length}`, v);
    return { from, to, count: rows.length, rows: rows.map(r => ({ ...r, amount: r.base_amount, base_amount: undefined })) };
  }
  return { error: `沒有 ${name} 這個工具，只能用 summary 或 transactions` };
}

/**
 * 把模型提出的「動作」轉成一個可以直接呼叫既有 REST API 的草稿（method/url/body），
 * 不會真的寫入資料庫；真正的寫入、權限檢查都留給使用者確認後呼叫的那個既有路由。
 */
async function resolveAction(bookId, name, args, today) {
  switch (name) {
    case 'set_budget': {
      const cats = (await query("SELECT id, name FROM categories WHERE book_id = $1 AND kind = 'expense' AND NOT is_fixed AND NOT archived", [bookId])).rows;
      const cat = matchByName(cats, args?.category, { fuzzy: true });
      if (!cat) return { error: `找不到可設預算的分類「${args?.category}」`, categories: cats.map(c => c.name) };
      const amount = toAmount(args?.amount);
      if (!amount) return { error: '金額不正確' };
      return { method: 'put', url: `/budgets/${cat.id}`, body: { amount }, summary: `設定「${cat.name}」每月預算為 ${amount}` };
    }
    case 'add_stock_entry': {
      const amount = toAmount(args?.amount);
      if (!amount) return { error: '金額不正確' };
      const kind = args?.kind === 'expense' ? 'expense' : 'principal';
      const date = normalizeDate(args?.date) || today;
      const name_ = String(args?.name || '').trim().slice(0, 200);
      return { method: 'post', url: '/stocks', body: { kind, name: name_, amount, date }, summary: `新增${kind === 'principal' ? '本金' : '支出'}：${name_ || (kind === 'principal' ? '本金' : '支出')} ${amount}` };
    }
    case 'add_fund_note': {
      const amount = toAmount(args?.amount);
      const name_ = String(args?.name || '').trim().slice(0, 60);
      if (!amount || !name_) return { error: '名稱和金額都要填' };
      const { rows } = await query('SELECT name, amount FROM fund_notes WHERE book_id = $1 ORDER BY sort', [bookId]);
      const items = [...rows.map(r => ({ name: r.name, amount: +r.amount })), { name: name_, amount }];
      return { method: 'put', url: '/fund-notes', body: { items }, summary: `分配新增「${name_}」${amount}` };
    }
    case 'add_shopping_item': {
      const name_ = String(args?.name || '').trim().slice(0, 60);
      if (!name_) return { error: '請提供項目名稱' };
      return { method: 'post', url: '/shopping', body: { name: name_, note: String(args?.note || '').slice(0, 80) }, summary: `購物清單新增「${name_}」` };
    }
    case 'check_shopping_item': {
      const items = (await query('SELECT id, name FROM shopping_items WHERE book_id = $1 AND NOT checked', [bookId])).rows;
      const item = matchByName(items, args?.name, { fuzzy: true });
      if (!item) return { error: `找不到還沒勾選的「${args?.name}」`, items: items.map(i => i.name) };
      return { method: 'patch', url: `/shopping/${item.id}`, body: { checked: true }, summary: `勾選「${item.name}」` };
    }
    case 'add_chore': {
      const name_ = String(args?.name || '').trim().slice(0, 60);
      if (!name_) return { error: '請提供家事名稱' };
      const mems = (await query('SELECT id, name FROM members WHERE book_id = $1 AND NOT archived', [bookId])).rows;
      const mem = args?.member ? matchByName(mems, args.member, { fuzzy: true }) : null;
      return { method: 'post', url: '/chores', body: { name: name_, memberId: mem?.id || null, isRecurring: !!args?.isRecurring }, summary: `新增家事「${name_}」${mem ? '，指派給 ' + mem.name : ''}` };
    }
    case 'mark_chore_done': {
      const chores = (await query("SELECT id, name FROM chores WHERE book_id = $1 AND status <> 'done'", [bookId])).rows;
      const chore = matchByName(chores, args?.name, { fuzzy: true });
      if (!chore) return { error: `找不到還沒完成的「${args?.name}」`, chores: chores.map(c => c.name) };
      return { method: 'patch', url: `/chores/${chore.id}`, body: { status: 'done' }, summary: `完成家事「${chore.name}」` };
    }
    case 'add_growth_event': {
      const babies = (await query('SELECT id, name FROM babies WHERE book_id = $1', [bookId])).rows;
      if (!babies.length) return { error: '還沒有寶寶資料，請先在寶寶成長紀錄頁面新增寶寶' };
      const baby = babies.length === 1 ? babies[0] : matchByName(babies, args?.baby, { fuzzy: true });
      if (!baby) return { error: `找不到寶寶「${args?.baby}」`, babies: babies.map(b => b.name) };
      const type = ['measurement', 'vaccine', 'milestone'].includes(args?.type) ? args.type : 'milestone';
      const title = String(args?.title || '').trim().slice(0, 60);
      if ((type === 'vaccine' || type === 'milestone') && !title) return { error: '請提供標題' };
      const body = { type, date: normalizeDate(args?.date) || today, title, note: String(args?.note || '').slice(0, 300) };
      if (toAmount(args?.heightCm)) body.heightCm = toAmount(args.heightCm);
      if (toAmount(args?.weightKg)) body.weightKg = toAmount(args.weightKg);
      if (toAmount(args?.headCm)) body.headCm = toAmount(args.headCm);
      return { method: 'post', url: `/babies/${baby.id}/events`, body, summary: `${baby.name} 新增${type === 'measurement' ? '量測' : type === 'vaccine' ? '疫苗' : '里程碑'}紀錄` };
    }
    case 'add_account': {
      const name_ = String(args?.name || '').trim().slice(0, 60);
      if (!name_) return { error: '請提供帳戶名稱' };
      const type = ['bank', 'cash', 'credit', 'invest', 'foreign', 'other'].includes(args?.type) ? args.type : 'bank';
      return { method: 'post', url: '/accounts', body: { name: name_, type }, summary: `新增帳戶「${name_}」` };
    }
    default:
      return { error: `沒有 ${name} 這個動作` };
  }
}

const MAX_TOOL_ROUNDS = 4;

export async function askLedger({ bookId, question, history = [], today = todayIn(), baseCurrency = 'TWD' }) {
  const ctx = await bookContext(bookId);
  const month = today.slice(0, 7);
  const system = [
    '你是家庭記帳 App 的帳本助理，根據使用者自己的記帳資料回答問題。',
    `今天是 ${today}（${weekdayOf(today)}），這個月是 ${month}-01 到 ${monthEnd(month)}。帳本主幣別是 ${baseCurrency}。`,
    ctxLines(ctx),
    TOOL_DOC,
  ].join('\n\n');
  const messages = history
    .filter(m => m && ['user', 'assistant'].includes(m.role) && typeof m.content === 'string')
    .slice(-6)
    .map(m => ({ role: m.role, content: m.content.slice(0, 1000) }));
  messages.push({ role: 'user', content: question });

  const calls = [];
  for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
    const last = round === MAX_TOOL_ROUNDS;
    if (last) messages.push({ role: 'user', content: '（系統）工具次數已用完，請根據上面的工具結果直接輸出 {"answer":"..."}。' });
    const reply = await gemmaChat({ system, messages, format: ASK_SCHEMA });
    const j = extractJson(reply);
    if (!j) return { answer: reply.trim() || '抱歉，我沒有理解這個問題，可以換個說法嗎？', calls };
    if (typeof j.answer === 'string' && j.answer.trim() && !j.tool && !j.action) return { answer: j.answer.trim(), calls };
    if (j.action && !last) {
      const result = await resolveAction(bookId, j.action, j.args || {}, today);
      if (!result.error) {
        const label = ACTION_LABELS[j.action] || j.action;
        return { answer: `${label}：${result.summary}（請在下面確認存檔）`, actionDraft: { action: j.action, label, ...result }, calls };
      }
      calls.push({ tool: j.action, args: j.args || {}, result });
      messages.push({ role: 'assistant', content: JSON.stringify({ action: j.action, args: j.args || {} }) });
      messages.push({ role: 'user', content: `（系統）動作 ${j.action} 失敗：\n${JSON.stringify(result).slice(0, 2000)}\n\n請根據錯誤修正參數再試一次，或輸出 {"answer":"..."}。` });
      continue;
    }
    if (!j.tool || last) return { answer: (j.answer || '').trim() || '抱歉，我查不到可以回答的資料。', calls };
    const result = await runTool(bookId, ctx, j.tool, j.args || {}, today);
    calls.push({ tool: j.tool, args: j.args || {}, result });
    messages.push({ role: 'assistant', content: JSON.stringify({ tool: j.tool, args: j.args || {} }) });
    messages.push({ role: 'user', content: `（系統）工具 ${j.tool} 的結果：\n${JSON.stringify(result).slice(0, 6000)}\n\n請繼續：需要更多資料就再呼叫工具，否則輸出 {"answer":"..."}。` });
  }
  return { answer: '抱歉，我查不到可以回答的資料。', calls };
}

// ---------- 3. 收據辨識 ----------
export async function readReceipt({ bookId, memberId, imageBase64, today = todayIn() }) {
  const ctx = await bookContext(bookId);
  const system = [
    '你是家庭記帳 App 的收據辨識助手。看圖片中的收據、發票或電子發票證明聯，只輸出 JSON，不要其他文字。',
    `今天是 ${today}。發票上的民國年請換算成西元（民國 115 年 = 2026 年）。看不清楚日期就用今天。`,
    ctxLines(ctx),
    'JSON 欄位：type 固定 "expense"、amount（總計/合計金額，數字）、date（YYYY-MM-DD）、store（店家名稱）、items（品項陣列，每項 {name, qty, price}）、category（從支出分類挑一個最接近的）、account（null）、member（null）、note（空字串）。',
    '如果圖片不是收據或發票，輸出 {"error":"不是收據"}。',
  ].join('\n');
  const reply = await gemmaChat({
    system,
    messages: [{ role: 'user', content: '請辨識這張收據。', images: [imageBase64] }],
    format: DRAFT_SCHEMA,
  });
  const raw = extractJson(reply) || {};
  if (raw.error) throw badRequest('這張圖看起來不是收據或發票，請換一張清楚的照片');
  const draft = toDraft({ ...raw, type: 'expense' }, ctx, { memberId, today });
  if (!draft.amount) throw badRequest('辨識不出總金額，請拍清楚一點，或直接手動輸入');
  return draft;
}

// ---------- 自動判斷：記帳還是提問 ----------
const QUESTION_RE = /[?？]|多少|幾[筆次元塊天個]|哪[一個些類裡天]|什麼|甚麼|嗎|呢|比較|統計|平均|總共|合計|最[多少高低大貴]|趨勢|排行|分析|如何|怎麼/;
export const looksLikeQuestion = text => QUESTION_RE.test(text) || !/\d|[一二兩三四五六七八九十百千萬]+\s*[元塊]/.test(text);
