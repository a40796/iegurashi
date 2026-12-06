import { Router } from 'express';
import { z } from 'zod';
import { query, withTx } from '../db.js';
import { ah, badRequest } from '../errors.js';
import { requireRole } from '../bookAccess.js';
import { name, money } from '../validate.js';
import { accountsWithBalance } from '../services/ledger.js';

const r = Router({ mergeParams: true });

r.get('/', ah(async (req, res) => {
  const { rows } = await query('SELECT * FROM fund_notes WHERE book_id = $1 ORDER BY sort', [req.bookId]);
  res.json(rows);
}));

/**
 * 整份覆蓋（先刪再建）。純粹是筆記，不影響帳戶或任何交易，
 * 但總額不能超過目前所有帳戶加起來的錢，避免筆記脫離現實。
 */
r.put('/', requireRole('editor'), ah(async (req, res) => {
  const b = z.object({ items: z.array(z.object({ name, amount: money })).max(50) }).parse(req.body);
  const rows = await withTx(async db => {
    const accounts = await accountsWithBalance(db, req.bookId);
    const total = accounts.reduce((s, a) => s + a.balance * a.rate, 0);
    const sum = b.items.reduce((s, i) => s + i.amount, 0);
    if (sum > total) throw badRequest(`分配總額 ${Math.round(sum)} 超過目前所有帳戶加起來的 ${Math.round(total)}`);
    await db.query('DELETE FROM fund_notes WHERE book_id = $1', [req.bookId]);
    for (const [i, it] of b.items.entries()) {
      await db.query('INSERT INTO fund_notes (book_id, name, amount, sort) VALUES ($1,$2,$3,$4)', [req.bookId, it.name, it.amount, i]);
    }
    const { rows } = await db.query('SELECT * FROM fund_notes WHERE book_id = $1 ORDER BY sort', [req.bookId]);
    return rows;
  });
  res.json(rows);
}));

export default r;
