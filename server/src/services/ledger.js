import { randomUUID } from 'node:crypto';
import { badRequest, notFound } from '../errors.js';

const round2 = n => Math.round(n * 100) / 100;

/** 帳戶餘額（原幣）＋已保留給存錢目標的金額 */
export async function accountsWithBalance(db, bookId) {
  const { rows } = await db.query(
    `SELECT a.*,
            a.opening + COALESCE(f.flow, 0) AS balance,
            COALESCE(g.reserved, 0)          AS reserved
       FROM accounts a
       LEFT JOIN (
         SELECT acc_id, SUM(delta) AS flow FROM (
           SELECT account_id AS acc_id,
                  CASE WHEN type = 'income' THEN amount ELSE -amount END AS delta
             FROM transactions WHERE book_id = $1
           UNION ALL
           SELECT to_account_id, COALESCE(to_amount, amount)
             FROM transactions WHERE book_id = $1 AND type = 'transfer'
         ) x GROUP BY acc_id
       ) f ON f.acc_id = a.id
       LEFT JOIN (SELECT account_id, SUM(saved) AS reserved FROM goals WHERE book_id = $1 GROUP BY account_id) g
              ON g.account_id = a.id
      WHERE a.book_id = $1
      ORDER BY a.sort, a.created_at`,
    [bookId]
  );
  return rows;
}

export async function accountBalance(db, bookId, accountId) {
  const all = await accountsWithBalance(db, bookId);
  const a = all.find(x => x.id === accountId);
  if (!a) throw notFound('找不到帳戶');
  return a;
}

async function getAccount(db, bookId, id, label) {
  const { rows } = await db.query('SELECT * FROM accounts WHERE id = $1 AND book_id = $2', [id, bookId]);
  if (!rows.length) throw badRequest(`${label}不存在`);
  if (rows[0].archived) throw badRequest(`${label}已封存，不能使用`);
  return rows[0];
}

async function getCategory(db, bookId, id, kind) {
  const { rows } = await db.query('SELECT * FROM categories WHERE id = $1 AND book_id = $2', [id, bookId]);
  if (!rows.length) throw badRequest('分類不存在');
  if (rows[0].kind !== kind) throw badRequest(kind === 'income' ? '收入要選收入分類' : '支出要選支出分類');
  if (rows[0].archived) throw badRequest('分類已封存，不能使用');
  return rows[0];
}

async function getMember(db, bookId, id) {
  if (!id) return null;
  const { rows } = await db.query('SELECT * FROM members WHERE id = $1 AND book_id = $2', [id, bookId]);
  if (!rows.length) throw badRequest('成員不存在');
  return rows[0];
}

export async function getRule(db, bookId, memberId, categoryId) {
  const { rows } = await db.query(
    'SELECT * FROM rules WHERE book_id = $1 AND member_id = $2 AND category_id = $3',
    [bookId, memberId, categoryId]
  );
  if (!rows.length) return null;
  const items = await db.query('SELECT * FROM rule_items WHERE rule_id = $1 ORDER BY position', [rows[0].id]);
  return { ...rows[0], items: items.rows };
}

/**
 * 計算分配結果。items 可以來自已存檔的分配規則，也可以是新增交易時臨時輸入的扣除項目。
 * allocations 可以覆寫轉帳項目的金額：{ [項目 id]: amount }（只有存檔規則的項目才有 id）
 * 回傳每個項目最終金額，以及剩餘金額
 */
export function computeAllocation(items, amount, allocations = {}) {
  let used = 0;
  const lines = items.map(it => {
    if (it.kind === 'expense') {
      used += it.amount;
      return { item: it, amount: it.amount };
    }
    if (it.is_rest) return { item: it, amount: null };
    const v = it.id && allocations[it.id] !== undefined ? round2(+allocations[it.id]) : it.amount;
    if (!(v >= 0)) throw badRequest('分配金額不正確');
    used += v;
    return { item: it, amount: v };
  });
  const rest = round2(amount - used);
  if (rest < 0) throw badRequest(`分配金額超過入帳金額 ${Math.abs(rest)}`);
  for (const l of lines) if (l.amount === null) l.amount = rest;
  return { lines, rest, hasRest: items.some(i => i.is_rest) };
}

/** 把新增交易時臨時輸入的扣除項目，轉成跟分配規則項目一樣的形狀 */
function normalizeDeductions(items) {
  return items.map(it => ({
    kind: it.kind,
    name: it.kind === 'expense' ? it.name : '',
    amount: it.kind === 'transfer' && it.isRest ? null : it.amount,
    category_id: it.kind === 'expense' ? it.categoryId : null,
    to_account_id: it.kind === 'transfer' ? it.toAccountId : null,
    is_rest: it.kind === 'transfer' ? !!it.isRest : false,
  }));
}

/** 驗證臨時輸入的扣除項目（存檔規則的項目在建立規則時就驗證過了，不用再檢查） */
async function validateDeductions(db, bookId, account, items) {
  if (items.filter(i => i.is_rest).length > 1) throw badRequest('只能有一筆「剩下的全部」');
  for (const it of items) {
    if (it.kind === 'expense') {
      await getCategory(db, bookId, it.category_id, 'expense');
    } else {
      if (it.to_account_id === account.id) throw badRequest('不能轉入收入存入的同一個帳戶');
      const to = await getAccount(db, bookId, it.to_account_id, '轉入帳戶');
      if (to.currency !== account.currency) throw badRequest('扣除項目不支援轉到不同幣別的帳戶');
    }
  }
}

const INSERT_TX = `INSERT INTO transactions
  (book_id, type, amount, to_amount, category_id, account_id, to_account_id, member_id, date, note,
   is_fixed, group_id, recurring_id, created_by)
  VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`;

/**
 * 新增交易。收入且 applyRule=true 時，套用該成員該分類的分配規則，
 * 在同一個資料庫交易內產生固定支出與轉帳。
 */
export async function createTransaction(db, bookId, userId, input) {
  const { type, amount, date, note = '', memberId = null, recurringId = null } = input;
  const account = await getAccount(db, bookId, input.accountId, type === 'transfer' ? '轉出帳戶' : '帳戶');
  await getMember(db, bookId, memberId);

  if (type === 'transfer') {
    const to = await getAccount(db, bookId, input.toAccountId, '轉入帳戶');
    if (to.id === account.id) throw badRequest('轉出和轉入不能是同一個帳戶');
    const crossCurrency = to.currency !== account.currency;
    if (crossCurrency && !(input.toAmount > 0)) throw badRequest(`不同幣別要填轉入金額（${to.currency}）`);
    const { rows } = await db.query(INSERT_TX, [
      bookId, 'transfer', amount, crossCurrency ? input.toAmount : null, null, account.id, to.id,
      memberId, date, note, false, null, recurringId, userId,
    ]);
    return rows;
  }

  const category = await getCategory(db, bookId, input.categoryId, type);
  const isFixed = type === 'expense' && (category.is_fixed || !!input.isFixed);

  let items = null;
  if (type === 'income' && Array.isArray(input.deductions) && input.deductions.length) {
    items = normalizeDeductions(input.deductions);
    await validateDeductions(db, bookId, account, items);
  } else if (type === 'income' && input.applyRule && memberId) {
    const rule = await getRule(db, bookId, memberId, category.id);
    if (rule) items = rule.items;
  }
  const groupId = items ? randomUUID() : null;

  const created = [];
  const main = await db.query(INSERT_TX, [
    bookId, type, amount, null, category.id, account.id, null, memberId, date,
    note || category.name, isFixed, groupId, recurringId, userId,
  ]);
  created.push(main.rows[0]);

  if (items) {
    const { lines } = computeAllocation(items, amount, input.allocations);
    for (const { item, amount: v } of lines) {
      if (!(v > 0)) continue;
      if (item.kind === 'expense') {
        const r = await db.query(INSERT_TX, [
          bookId, 'expense', v, null, item.category_id, account.id, null, memberId, date,
          item.name, true, groupId, recurringId, userId,
        ]);
        created.push(r.rows[0]);
      } else {
        const to = await getAccount(db, bookId, item.to_account_id, '規則裡的轉入帳戶');
        if (to.id === account.id) continue;
        if (to.currency !== account.currency) throw badRequest('分配規則不支援轉到不同幣別的帳戶');
        const r = await db.query(INSERT_TX, [
          bookId, 'transfer', v, null, null, account.id, to.id, memberId, date,
          `轉入${to.name}`, false, groupId, recurringId, userId,
        ]);
        created.push(r.rows[0]);
      }
    }
  }
  return created;
}

const pad = n => String(n).padStart(2, '0');
const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m: 1-12

/** 依頻率算出下一次日期（每月 31 號遇到小月會落在月底） */
export function nextDate(rec, from = rec.next_date) {
  const [y, m, d] = from.split('-').map(Number);
  if (rec.unit === 'w') {
    const dt = new Date(Date.UTC(y, m - 1, d + 7));
    return dt.toISOString().slice(0, 10);
  }
  if (rec.unit === 'y') {
    const mm = rec.month || m;
    return `${y + 1}-${pad(mm)}-${pad(Math.min(rec.day, daysIn(y + 1, mm)))}`;
  }
  const ny = m === 12 ? y + 1 : y;
  const nm = m === 12 ? 1 : m + 1;
  return `${ny}-${pad(nm)}-${pad(Math.min(rec.day, daysIn(ny, nm)))}`;
}

/** 把定期項目記成交易，並推進下次日期 */
export async function postRecurring(db, bookId, userId, rec, overrides = {}) {
  const input = {
    type: rec.type,
    amount: overrides.amount ?? rec.amount,
    toAmount: overrides.toAmount,
    accountId: overrides.accountId ?? rec.account_id,
    toAccountId: overrides.toAccountId ?? rec.to_account_id,
    categoryId: overrides.categoryId ?? rec.category_id,
    memberId: overrides.memberId ?? rec.member_id,
    date: overrides.date ?? rec.next_date,
    note: overrides.note ?? rec.name,
    isFixed: rec.is_fixed,
    applyRule: overrides.applyRule ?? true,
    allocations: overrides.allocations,
    deductions: overrides.deductions,
    recurringId: rec.id,
  };
  const created = await createTransaction(db, bookId, userId, input);
  const next = nextDate(rec);
  await db.query('UPDATE recurring SET next_date = $1 WHERE id = $2', [next, rec.id]);
  return { created, next };
}
