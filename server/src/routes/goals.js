import { Router } from 'express';
import { z } from 'zod';
import { query, withTx } from '../db.js';
import { ah, badRequest, notFound } from '../errors.js';
import { requireRole } from '../bookAccess.js';
import { uuid, money, date, color, name, buildUpdate } from '../validate.js';
import { accountBalance } from '../services/ledger.js';

const r = Router({ mergeParams: true });

async function checkAccount(bookId, id) {
  const a = await query('SELECT archived FROM accounts WHERE id = $1 AND book_id = $2', [id, bookId]);
  if (!a.rowCount || a.rows[0].archived) throw badRequest('帳戶不存在或已封存');
}

r.get('/', ah(async (req, res) => {
  const { rows } = await query('SELECT * FROM goals WHERE book_id = $1 ORDER BY created_at', [req.bookId]);
  res.json(rows);
}));

r.post('/', requireRole('owner'), ah(async (req, res) => {
  const b = z.object({ name, target: money, saved: z.coerce.number().min(0).default(0), deadline: date, accountId: uuid, color: color.default('home') }).parse(req.body);
  await checkAccount(req.bookId, b.accountId);
  const { rows } = await query(
    'INSERT INTO goals (book_id, name, target, saved, deadline, account_id, color) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *',
    [req.bookId, b.name, b.target, b.saved, b.deadline, b.accountId, b.color]);
  res.status(201).json(rows[0]);
}));

r.patch('/:id', requireRole('owner'), ah(async (req, res) => {
  const b = z.object({ name, target: money, deadline: date, accountId: uuid, color }).partial().parse(req.body);
  if (b.accountId) await checkAccount(req.bookId, b.accountId);
  const { sets, values } = buildUpdate(b, { name: 'name', target: 'target', deadline: 'deadline', accountId: 'account_id', color: 'color' });
  if (!sets.length) return res.json({});
  values.push(req.params.id, req.bookId);
  const { rows } = await query(`UPDATE goals SET ${sets.join(', ')} WHERE id = $${values.length - 1} AND book_id = $${values.length} RETURNING *`, values);
  if (!rows.length) throw notFound('找不到目標');
  res.json(rows[0]);
}));

r.delete('/:id', requireRole('owner'), ah(async (req, res) => {
  await query('DELETE FROM goals WHERE id = $1 AND book_id = $2', [req.params.id, req.bookId]);
  res.status(204).end();
}));

/** 存入（direction=1）或取出（direction=-1），存入不能超過帳戶可用金額 */
r.post('/:id/move', requireRole('editor'), ah(async (req, res) => {
  const b = z.object({ amount: money, direction: z.union([z.literal(1), z.literal(-1)]) }).parse(req.body);
  const goal = await withTx(async db => {
    const g = await db.query('SELECT * FROM goals WHERE id = $1 AND book_id = $2 FOR UPDATE', [req.params.id, req.bookId]);
    if (!g.rowCount) throw notFound('找不到目標');
    const goal = g.rows[0];
    if (b.direction > 0) {
      const a = await accountBalance(db, req.bookId, goal.account_id);
      const available = a.balance - a.reserved;
      if (b.amount > available) throw badRequest(`${a.name}可用金額只有 ${available}`);
    } else if (b.amount > goal.saved) throw badRequest(`這個目標只存了 ${goal.saved}`);
    const { rows } = await db.query('UPDATE goals SET saved = saved + $1 WHERE id = $2 RETURNING *', [b.amount * b.direction, goal.id]);
    return rows[0];
  });
  res.json(goal);
}));

export default r;
