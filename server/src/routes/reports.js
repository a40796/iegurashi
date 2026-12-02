import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { ah } from '../errors.js';
import { month, uuid } from '../validate.js';

const r = Router({ mergeParams: true });
// 所有金額換算成帳本主幣別：amount × 帳戶匯率
const RANGE = `t.date >= ($2 || '-01')::date AND t.date < (($2 || '-01')::date + interval '1 month')`;

/** 單月摘要：收支、預算使用、分類、成員 */
r.get('/summary', ah(async (req, res) => {
  const { month: m } = z.object({ month }).parse(req.query);
  const p = [req.bookId, m];
  const [tot, byCat, byMem, budgets, prior] = await Promise.all([
    query(`SELECT t.type, SUM(t.amount * a.rate)::numeric(18,2) AS total, COUNT(*)::int AS count
             FROM transactions t JOIN accounts a ON a.id = t.account_id
            WHERE t.book_id = $1 AND ${RANGE} GROUP BY t.type`, p),
    query(`SELECT t.category_id, SUM(t.amount * a.rate)::numeric(18,2) AS total, COUNT(*)::int AS count
             FROM transactions t JOIN accounts a ON a.id = t.account_id
            WHERE t.book_id = $1 AND ${RANGE} AND t.type = 'expense' GROUP BY t.category_id ORDER BY total DESC`, p),
    query(`SELECT t.member_id, SUM(t.amount * a.rate)::numeric(18,2) AS total
             FROM transactions t JOIN accounts a ON a.id = t.account_id
            WHERE t.book_id = $1 AND ${RANGE} AND t.type = 'expense' GROUP BY t.member_id ORDER BY total DESC`, p),
    query(`SELECT b.category_id, b.amount AS budget,
                  COALESCE((SELECT SUM(t.amount * a.rate) FROM transactions t JOIN accounts a ON a.id = t.account_id
                             WHERE t.book_id = $1 AND ${RANGE} AND t.type = 'expense' AND NOT t.is_fixed
                               AND t.category_id = b.category_id), 0)::numeric(18,2) AS used,
                  (SELECT COUNT(*) FROM transactions t WHERE t.book_id = $1 AND ${RANGE} AND t.type = 'expense'
                     AND NOT t.is_fixed AND t.category_id = b.category_id)::int AS count
             FROM budgets b WHERE b.book_id = $1`, p),
    query(`SELECT t.type, SUM(t.amount * a.rate)::numeric(18,2) AS total
             FROM transactions t JOIN accounts a ON a.id = t.account_id
            WHERE t.book_id = $1 AND t.date < ($2 || '-01')::date GROUP BY t.type`, p),
  ]);
  const get = type => tot.rows.find(x => x.type === type) || { total: 0, count: 0 };
  const getPrior = type => prior.rows.find(x => x.type === type)?.total || 0;
  res.json({
    month: m,
    income: get('income').total, incomeCount: get('income').count,
    expense: get('expense').total, expenseCount: get('expense').count,
    transfer: get('transfer').total, transferCount: get('transfer').count,
    priorBalance: getPrior('income') - getPrior('expense') - getPrior('transfer'),
    byCategory: byCat.rows, byMember: byMem.rows, budgets: budgets.rows,
  });
}));

/** 近 N 個月的支出趨勢，分固定與變動 */
r.get('/trend', ah(async (req, res) => {
  const f = z.object({ month, months: z.coerce.number().int().min(1).max(24).default(6), categoryId: uuid.optional() }).parse(req.query);
  const v = [req.bookId, f.month, f.months];
  let catSql = '';
  if (f.categoryId) { v.push(f.categoryId); catSql = `AND t.category_id = $${v.length}`; }
  const { rows } = await query(
    `WITH m AS (
       SELECT to_char(d, 'YYYY-MM') AS month, d AS start
         FROM generate_series(($2 || '-01')::date - (($3 - 1) || ' months')::interval, ($2 || '-01')::date, interval '1 month') d
     )
     SELECT m.month,
            COALESCE(SUM(CASE WHEN t.is_fixed THEN t.amount * a.rate END), 0)::numeric(18,2) AS fixed,
            COALESCE(SUM(CASE WHEN NOT t.is_fixed THEN t.amount * a.rate END), 0)::numeric(18,2) AS flex
       FROM m
       LEFT JOIN transactions t ON t.book_id = $1 AND t.type = 'expense' ${catSql}
             AND t.date >= m.start AND t.date < m.start + interval '1 month'
       LEFT JOIN accounts a ON a.id = t.account_id
      GROUP BY m.month ORDER BY m.month`, v);
  res.json(rows);
}));

export default r;
