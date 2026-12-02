import { Router } from 'express';
import { z } from 'zod';
import { query, withTx } from '../db.js';
import { ah, badRequest, notFound } from '../errors.js';
import { requireRole } from '../bookAccess.js';
import { uuid, money, date, name, deductionItem } from '../validate.js';
import { postRecurring } from '../services/ledger.js';

const r = Router({ mergeParams: true });

const recInput = z.object({
  name, type: z.enum(['expense', 'income', 'transfer']), amount: money, isApprox: z.boolean().default(false),
  categoryId: uuid.optional().nullable(), accountId: uuid, toAccountId: uuid.optional().nullable(), memberId: uuid.optional().nullable(),
  unit: z.enum(['w', 'm', 'y']), month: z.coerce.number().int().min(1).max(12).optional().nullable(),
  day: z.coerce.number().int().min(0).max(31), nextDate: date, auto: z.boolean().default(false), isFixed: z.boolean().default(false),
  remindDaysBefore: z.coerce.number().int().min(0).max(60).optional().nullable(),
}).superRefine((v, ctx) => {
  if (v.type === 'transfer' && !v.toAccountId) ctx.addIssue({ code: 'custom', path: ['toAccountId'], message: '請選擇轉入帳戶' });
  if (v.type === 'transfer' && v.toAccountId === v.accountId) ctx.addIssue({ code: 'custom', path: ['toAccountId'], message: '轉出和轉入不能相同' });
  if (v.type !== 'transfer' && !v.categoryId) ctx.addIssue({ code: 'custom', path: ['categoryId'], message: '請選擇分類' });
  if (v.unit === 'w' && v.day > 6) ctx.addIssue({ code: 'custom', path: ['day'], message: '每週要選星期幾（0-6）' });
  if (v.unit !== 'w' && v.day < 1) ctx.addIssue({ code: 'custom', path: ['day'], message: '日期要是 1-31' });
  if (v.unit === 'y' && !v.month) ctx.addIssue({ code: 'custom', path: ['month'], message: '每年要選月份' });
});

const cols = v => [v.name, v.type, v.amount, v.isApprox, v.type === 'transfer' ? null : v.categoryId, v.accountId,
  v.type === 'transfer' ? v.toAccountId : null, v.memberId || null, v.unit, v.unit === 'y' ? v.month : null, v.day, v.nextDate, v.auto,
  v.type === 'expense' && v.isFixed, v.remindDaysBefore ?? null];

async function checkRefs(bookId, v) {
  const ids = [v.accountId, v.toAccountId].filter(Boolean);
  const a = await query('SELECT id FROM accounts WHERE book_id = $1 AND id = ANY($2)', [bookId, ids]);
  if (a.rowCount !== ids.length) throw badRequest('帳戶不存在');
  if (v.categoryId) {
    const c = await query('SELECT kind FROM categories WHERE id = $1 AND book_id = $2', [v.categoryId, bookId]);
    if (!c.rowCount || c.rows[0].kind !== v.type) throw badRequest('分類不正確');
  }
}

r.get('/', ah(async (req, res) => {
  const { rows } = await query('SELECT * FROM recurring WHERE book_id = $1 ORDER BY next_date', [req.bookId]);
  res.json(rows);
}));

r.post('/', requireRole('owner'), ah(async (req, res) => {
  const v = recInput.parse(req.body);
  await checkRefs(req.bookId, v);
  const { rows } = await query(
    `INSERT INTO recurring (book_id, name, type, amount, is_approx, category_id, account_id, to_account_id, member_id, unit, month, day, next_date, auto, is_fixed, remind_days_before)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING *`, [req.bookId, ...cols(v)]);
  res.status(201).json(rows[0]);
}));

r.put('/:id', requireRole('owner'), ah(async (req, res) => {
  const v = recInput.parse(req.body);
  await checkRefs(req.bookId, v);
  const { rows } = await query(
    `UPDATE recurring SET name=$2, type=$3, amount=$4, is_approx=$5, category_id=$6, account_id=$7, to_account_id=$8, member_id=$9,
            unit=$10, month=$11, day=$12, next_date=$13, auto=$14, is_fixed=$15, remind_days_before=$16
      WHERE id = $1 AND book_id = $17 RETURNING *`, [req.params.id, ...cols(v), req.bookId]);
  if (!rows.length) throw notFound('找不到定期項目');
  res.json(rows[0]);
}));

/** 只切換自動記帳 */
r.patch('/:id', requireRole('owner'), ah(async (req, res) => {
  const { auto } = z.object({ auto: z.boolean() }).parse(req.body);
  const { rows } = await query('UPDATE recurring SET auto = $1 WHERE id = $2 AND book_id = $3 RETURNING *', [auto, req.params.id, req.bookId]);
  if (!rows.length) throw notFound('找不到定期項目');
  res.json(rows[0]);
}));

r.delete('/:id', requireRole('owner'), ah(async (req, res) => {
  await query('DELETE FROM recurring WHERE id = $1 AND book_id = $2', [req.params.id, req.bookId]);
  res.status(204).end();
}));

/** 記入：可覆寫金額、日期、分配金額（例如薪資每月不同） */
r.post('/:id/post', requireRole('editor'), ah(async (req, res) => {
  const o = z.object({
    amount: money.optional(), toAmount: money.optional(), date: date.optional(), accountId: uuid.optional(),
    note: z.string().max(200).optional(), applyRule: z.boolean().optional(), allocations: z.record(z.string(), z.coerce.number().min(0)).optional(),
    deductions: z.array(deductionItem).max(50).optional(),
  }).parse(req.body || {});
  const result = await withTx(async db => {
    const { rows } = await db.query('SELECT * FROM recurring WHERE id = $1 AND book_id = $2 FOR UPDATE', [req.params.id, req.bookId]);
    if (!rows.length) throw notFound('找不到定期項目');
    return postRecurring(db, req.bookId, req.userId, rows[0], o);
  });
  res.status(201).json(result);
}));

export default r;
