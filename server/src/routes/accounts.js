import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { ah, notFound } from '../errors.js';
import { requireRole } from '../bookAccess.js';
import { color, currency, moneySigned, name, buildUpdate } from '../validate.js';
import { accountsWithBalance } from '../services/ledger.js';

const r = Router({ mergeParams: true });
const type = z.enum(['bank', 'cash', 'credit', 'invest', 'foreign', 'other']);
const fields = {
  name: name, type: type, currency: currency, rate: z.coerce.number().positive().max(1e6),
  opening: moneySigned, color: color, note: z.string().max(200), archived: z.boolean(), sort: z.number().int(),
};
const COLS = { name: 'name', type: 'type', currency: 'currency', rate: 'rate', opening: 'opening', color: 'color', note: 'note', archived: 'archived', sort: 'sort' };

r.get('/', ah(async (req, res) => res.json(await accountsWithBalance({ query }, req.bookId))));

r.post('/', requireRole('owner'), ah(async (req, res) => {
  const b = z.object(fields).partial().required({ name: true }).parse(req.body);
  if (!b.currency || b.currency === req.member.base_currency) b.rate = 1;
  const { rows } = await query(
    `INSERT INTO accounts (book_id, name, type, currency, rate, opening, color, note)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [req.bookId, b.name, b.type || 'bank', b.currency || 'TWD', b.rate || 1, b.opening || 0, b.color || 'brand', b.note || '']
  );
  res.status(201).json(rows[0]);
}));

r.patch('/:id', requireRole('owner'), ah(async (req, res) => {
  const b = z.object(fields).partial().parse(req.body);
  if (b.currency === req.member.base_currency) b.rate = 1;
  const { sets, values } = buildUpdate(b, COLS);
  if (!sets.length) return res.json({});
  values.push(req.params.id, req.bookId);
  const { rows } = await query(`UPDATE accounts SET ${sets.join(', ')} WHERE id = $${values.length - 1} AND book_id = $${values.length} RETURNING *`, values);
  if (!rows.length) throw notFound('找不到帳戶');
  res.json(rows[0]);
}));

/** 有交易、目標、規則或定期項目在用時，資料庫會擋下（409），前端提示改用封存 */
r.delete('/:id', requireRole('owner'), ah(async (req, res) => {
  const { rowCount } = await query('DELETE FROM accounts WHERE id = $1 AND book_id = $2', [req.params.id, req.bookId]);
  if (!rowCount) throw notFound('找不到帳戶');
  res.status(204).end();
}));

export default r;
