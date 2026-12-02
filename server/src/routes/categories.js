import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { ah, notFound } from '../errors.js';
import { requireRole } from '../bookAccess.js';
import { color, name, buildUpdate } from '../validate.js';

const r = Router({ mergeParams: true });
const icon = z.string().trim().min(1, '請輸入圖示文字').max(2);

r.get('/', ah(async (req, res) => {
  const { rows } = await query('SELECT * FROM categories WHERE book_id = $1 ORDER BY kind, sort, created_at', [req.bookId]);
  res.json(rows);
}));

r.post('/', requireRole('owner'), ah(async (req, res) => {
  const b = z.object({ name, kind: z.enum(['expense', 'income']), icon, color: color.default('other'), isFixed: z.boolean().default(false) }).parse(req.body);
  const { rows } = await query(
    `INSERT INTO categories (book_id, name, kind, icon, color, is_fixed, sort)
     VALUES ($1,$2,$3,$4,$5,$6,(SELECT COALESCE(MAX(sort),0)+1 FROM categories WHERE book_id = $1)) RETURNING *`,
    [req.bookId, b.name, b.kind, b.icon, b.color, b.kind === 'expense' && b.isFixed]
  );
  res.status(201).json(rows[0]);
}));

r.patch('/:id', requireRole('owner'), ah(async (req, res) => {
  const b = z.object({ name, icon, color, isFixed: z.boolean(), archived: z.boolean(), sort: z.number().int() }).partial().parse(req.body);
  const { sets, values } = buildUpdate(b, { name: 'name', icon: 'icon', color: 'color', isFixed: 'is_fixed', archived: 'archived', sort: 'sort' });
  if (!sets.length) return res.json({});
  values.push(req.params.id, req.bookId);
  const { rows } = await query(`UPDATE categories SET ${sets.join(', ')} WHERE id = $${values.length - 1} AND book_id = $${values.length} RETURNING *`, values);
  if (!rows.length) throw notFound('找不到分類');
  // 改成固定支出時，順便移除它的預算
  if (rows[0].is_fixed) await query('DELETE FROM budgets WHERE category_id = $1', [rows[0].id]);
  res.json(rows[0]);
}));

r.delete('/:id', requireRole('owner'), ah(async (req, res) => {
  const { rowCount } = await query('DELETE FROM categories WHERE id = $1 AND book_id = $2', [req.params.id, req.bookId]);
  if (!rowCount) throw notFound('找不到分類');
  res.status(204).end();
}));

export default r;
