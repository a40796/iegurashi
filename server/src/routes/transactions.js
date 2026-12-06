import { Router } from 'express';
import { z } from 'zod';
import { query, withTx } from '../db.js';
import { ah, badRequest, notFound } from '../errors.js';
import { requireRole } from '../bookAccess.js';
import { uuid, money, date, month, deductionItem } from '../validate.js';
import { createTransaction, replaceSalaryGroup } from '../services/ledger.js';

const r = Router({ mergeParams: true });

const txInput = z.object({
  type: z.enum(['expense', 'income', 'transfer']),
  amount: money,
  toAmount: money.optional().nullable(),
  categoryId: uuid.optional().nullable(),
  accountId: uuid,
  toAccountId: uuid.optional().nullable(),
  memberId: uuid.optional().nullable(),
  date,
  note: z.string().max(200).default(''),
  isFixed: z.boolean().optional(),
  applyRule: z.boolean().default(true),
  allocations: z.record(z.string(), z.coerce.number().min(0)).optional(),
  deductions: z.array(deductionItem).max(50).optional(),
  netOfDeductions: z.boolean().default(false),
});

const salaryGroupInput = z.object({
  amount: money,
  categoryId: uuid,
  accountId: uuid,
  memberId: uuid.optional().nullable(),
  date,
  note: z.string().max(200).default(''),
  deductions: z.array(deductionItem).max(50).default([]),
});

/** 薪資淨額紀錄整組（主筆＋細項）：查詢用來顯示明細、編輯用來重建 */
r.get('/group/:groupId', ah(async (req, res) => {
  const { rows } = await query(
    'SELECT * FROM transactions WHERE book_id = $1 AND group_id = $2 ORDER BY is_memo, created_at',
    [req.bookId, req.params.groupId]);
  if (!rows.length) throw notFound('找不到紀錄');
  res.json(rows);
}));

r.put('/group/:groupId/salary', requireRole('editor'), ah(async (req, res) => {
  const input = salaryGroupInput.parse(req.body);
  const updated = await withTx(db => replaceSalaryGroup(db, req.bookId, req.userId, req.params.groupId, input));
  res.json(updated);
}));

/** 查詢：?month=YYYY-MM 或 ?from=&to=，可再加 type / accountId / memberId / categoryId / q */
r.get('/', ah(async (req, res) => {
  const f = z.object({
    month: month.optional(), from: date.optional(), to: date.optional(),
    type: z.enum(['expense', 'income', 'transfer']).optional(),
    accountId: uuid.optional(), memberId: uuid.optional(), categoryId: uuid.optional(),
    q: z.string().max(50).optional(), limit: z.coerce.number().int().min(1).max(1000).default(500),
  }).parse(req.query);
  const where = ['t.book_id = $1'];
  const v = [req.bookId];
  const add = (sql, val) => { v.push(val); where.push(sql.replace('?', `$${v.length}`)); };
  if (f.month) { add("t.date >= (? || '-01')::date", f.month); add("t.date < ((? || '-01')::date + interval '1 month')", f.month); }
  if (f.from) add('t.date >= ?', f.from);
  if (f.to) add('t.date <= ?', f.to);
  if (f.type) add('t.type = ?', f.type);
  if (f.accountId) { v.push(f.accountId); where.push(`(t.account_id = $${v.length} OR t.to_account_id = $${v.length})`); }
  if (f.memberId) add('t.member_id = ?', f.memberId);
  if (f.categoryId) add('t.category_id = ?', f.categoryId);
  if (f.q) { v.push(`%${f.q}%`); where.push(`(t.note ILIKE $${v.length} OR t.amount::text LIKE $${v.length})`); }
  v.push(f.limit);
  const { rows } = await query(
    `SELECT t.*, (t.amount * a.rate)::numeric(18,2) AS base_amount, a.currency
       FROM transactions t JOIN accounts a ON a.id = t.account_id
      WHERE ${where.join(' AND ')}
      ORDER BY t.date DESC, t.created_at DESC LIMIT $${v.length}`, v);
  res.json(rows);
}));

r.post('/', requireRole('editor'), ah(async (req, res) => {
  const input = txInput.parse(req.body);
  const created = await withTx(db => createTransaction(db, req.bookId, req.userId, input));
  res.status(201).json(created);
}));

/** 編輯單筆（不重新套用分配規則） */
r.patch('/:id', requireRole('editor'), ah(async (req, res) => {
  const input = txInput.omit({ applyRule: true, allocations: true, deductions: true }).partial().parse(req.body);
  const row = await withTx(async db => {
    const cur = await db.query('SELECT * FROM transactions WHERE id = $1 AND book_id = $2 FOR UPDATE', [req.params.id, req.bookId]);
    if (!cur.rowCount) throw notFound('找不到交易');
    const t = cur.rows[0];
    if (input.type && input.type !== t.type) throw badRequest('不能更改交易類型，請刪除後重新新增');
    // 驗證：用 createTransaction 的規則檢查新值（在交易內試插入再刪除會太重，這裡做必要檢查）
    const accountId = input.accountId ?? t.account_id;
    const toAccountId = input.toAccountId ?? t.to_account_id;
    const accs = await db.query('SELECT id, currency, archived FROM accounts WHERE book_id = $1 AND id = ANY($2)', [req.bookId, [accountId, toAccountId].filter(Boolean)]);
    if (accs.rows.length !== [accountId, toAccountId].filter(Boolean).length) throw badRequest('帳戶不存在');
    if (t.type === 'transfer') {
      if (accountId === toAccountId) throw badRequest('轉出和轉入不能是同一個帳戶');
      const [a, b] = [accountId, toAccountId].map(id => accs.rows.find(x => x.id === id));
      if (a.currency !== b.currency && !((input.toAmount ?? t.to_amount) > 0)) throw badRequest(`不同幣別要填轉入金額（${b.currency}）`);
      if (a.currency === b.currency) input.toAmount = null;
    } else if (input.categoryId) {
      const c = await db.query('SELECT kind FROM categories WHERE id = $1 AND book_id = $2', [input.categoryId, req.bookId]);
      if (!c.rowCount || c.rows[0].kind !== t.type) throw badRequest('分類不正確');
    }
    const map = { amount: 'amount', toAmount: 'to_amount', categoryId: 'category_id', accountId: 'account_id', toAccountId: 'to_account_id', memberId: 'member_id', date: 'date', note: 'note', isFixed: 'is_fixed' };
    const sets = []; const v = [];
    for (const [k, col] of Object.entries(map)) if (input[k] !== undefined) { v.push(input[k]); sets.push(`${col} = $${v.length}`); }
    if (!sets.length) return t;
    v.push(t.id);
    const { rows } = await db.query(`UPDATE transactions SET ${sets.join(', ')}, updated_at = now() WHERE id = $${v.length} RETURNING *`, v);
    return rows[0];
  });
  res.json(row);
}));

/** ?group=true 會連同同一次分配產生的紀錄一起刪除 */
r.delete('/:id', requireRole('editor'), ah(async (req, res) => {
  const { rows } = await query('SELECT group_id FROM transactions WHERE id = $1 AND book_id = $2', [req.params.id, req.bookId]);
  if (!rows.length) throw notFound('找不到交易');
  if (req.query.group === 'true' && rows[0].group_id) {
    const d = await query('DELETE FROM transactions WHERE group_id = $1 AND book_id = $2', [rows[0].group_id, req.bookId]);
    return res.json({ deleted: d.rowCount });
  }
  await query('DELETE FROM transactions WHERE id = $1', [req.params.id]);
  res.json({ deleted: 1 });
}));

export default r;
