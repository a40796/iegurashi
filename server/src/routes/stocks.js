import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { ah, notFound } from '../errors.js';
import { requireRole } from '../bookAccess.js';
import { money, date, buildUpdate } from '../validate.js';

const r = Router({ mergeParams: true });
const kind = z.enum(['principal', 'expense']);
const fields = { kind, name: z.string().max(200).default(''), amount: money, date };
const COLS = { kind: 'kind', name: 'name', amount: 'amount', date: 'date' };

/** 單純手動記錄每一筆本金追加／支出細項，不分月份，也不綁定帳戶或交易 */
r.get('/', ah(async (req, res) => {
  const { rows } = await query('SELECT * FROM stock_entries WHERE book_id = $1 ORDER BY date DESC, created_at DESC', [req.bookId]);
  res.json(rows);
}));

r.post('/', requireRole('editor'), ah(async (req, res) => {
  const b = z.object(fields).parse(req.body);
  const { rows } = await query(
    'INSERT INTO stock_entries (book_id, kind, name, amount, date) VALUES ($1,$2,$3,$4,$5) RETURNING *',
    [req.bookId, b.kind, b.name, b.amount, b.date]);
  res.status(201).json(rows[0]);
}));

r.patch('/:id', requireRole('editor'), ah(async (req, res) => {
  const b = z.object(fields).partial().parse(req.body);
  const { sets, values } = buildUpdate(b, COLS);
  if (!sets.length) return res.json({});
  values.push(req.params.id, req.bookId);
  const { rows } = await query(`UPDATE stock_entries SET ${sets.join(', ')} WHERE id = $${values.length - 1} AND book_id = $${values.length} RETURNING *`, values);
  if (!rows.length) throw notFound('找不到紀錄');
  res.json(rows[0]);
}));

r.delete('/:id', requireRole('editor'), ah(async (req, res) => {
  const { rowCount } = await query('DELETE FROM stock_entries WHERE id = $1 AND book_id = $2', [req.params.id, req.bookId]);
  if (!rowCount) throw notFound('找不到紀錄');
  res.status(204).end();
}));

export default r;
