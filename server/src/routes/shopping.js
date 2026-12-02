import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { ah, notFound } from '../errors.js';
import { requireRole } from '../bookAccess.js';
import { name, buildUpdate } from '../validate.js';

const r = Router({ mergeParams: true });

r.get('/', ah(async (req, res) => {
  const { rows } = await query('SELECT * FROM shopping_items WHERE book_id = $1 ORDER BY checked, created_at', [req.bookId]);
  res.json(rows);
}));

r.post('/', requireRole('editor'), ah(async (req, res) => {
  const b = z.object({ name, note: z.string().trim().max(80).default('') }).parse(req.body);
  const { rows } = await query(
    'INSERT INTO shopping_items (book_id, name, note, created_by) VALUES ($1,$2,$3,$4) RETURNING *',
    [req.bookId, b.name, b.note, req.member.id]);
  res.status(201).json(rows[0]);
}));

r.patch('/:id', requireRole('editor'), ah(async (req, res) => {
  const b = z.object({ name, note: z.string().trim().max(80), checked: z.boolean() }).partial().parse(req.body);
  const { sets, values } = buildUpdate(b, { name: 'name', note: 'note' });
  if (b.checked !== undefined) {
    values.push(b.checked); sets.push(`checked = $${values.length}`);
    values.push(b.checked ? req.member.id : null); sets.push(`checked_by = $${values.length}`);
    values.push(b.checked ? new Date().toISOString() : null); sets.push(`checked_at = $${values.length}`);
  }
  if (!sets.length) return res.json({});
  values.push(req.params.id, req.bookId);
  const { rows } = await query(
    `UPDATE shopping_items SET ${sets.join(', ')} WHERE id = $${values.length - 1} AND book_id = $${values.length} RETURNING *`, values);
  if (!rows.length) throw notFound('找不到項目');
  res.json(rows[0]);
}));

/** 清掉所有已勾選的項目 */
r.delete('/checked', requireRole('editor'), ah(async (req, res) => {
  const d = await query('DELETE FROM shopping_items WHERE book_id = $1 AND checked', [req.bookId]);
  res.json({ deleted: d.rowCount });
}));

r.delete('/:id', requireRole('editor'), ah(async (req, res) => {
  const d = await query('DELETE FROM shopping_items WHERE id = $1 AND book_id = $2', [req.params.id, req.bookId]);
  if (!d.rowCount) throw notFound('找不到項目');
  res.status(204).end();
}));

export default r;
