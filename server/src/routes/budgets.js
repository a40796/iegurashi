import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { ah, badRequest } from '../errors.js';
import { requireRole } from '../bookAccess.js';
import { money } from '../validate.js';

const r = Router({ mergeParams: true });

r.get('/', ah(async (req, res) => {
  const { rows } = await query('SELECT category_id, amount FROM budgets WHERE book_id = $1', [req.bookId]);
  res.json(rows);
}));

/** 設定或更新某分類的每月預算 */
r.put('/:categoryId', requireRole('owner'), ah(async (req, res) => {
  const { amount } = z.object({ amount: money }).parse(req.body);
  const c = await query('SELECT kind, is_fixed FROM categories WHERE id = $1 AND book_id = $2', [req.params.categoryId, req.bookId]);
  if (!c.rowCount) throw badRequest('分類不存在');
  if (c.rows[0].kind !== 'expense' || c.rows[0].is_fixed) throw badRequest('只有變動支出分類可以設定預算');
  const { rows } = await query(
    `INSERT INTO budgets (book_id, category_id, amount) VALUES ($1,$2,$3)
     ON CONFLICT (book_id, category_id) DO UPDATE SET amount = EXCLUDED.amount RETURNING category_id, amount`,
    [req.bookId, req.params.categoryId, amount]);
  res.json(rows[0]);
}));

r.delete('/:categoryId', requireRole('owner'), ah(async (req, res) => {
  await query('DELETE FROM budgets WHERE book_id = $1 AND category_id = $2', [req.bookId, req.params.categoryId]);
  res.status(204).end();
}));

export default r;
