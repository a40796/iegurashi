import { Router } from 'express';
import { z } from 'zod';
import { query, withTx } from '../db.js';
import { ah, badRequest, notFound } from '../errors.js';
import { requireRole } from '../bookAccess.js';
import { uuid, name, deductionItem } from '../validate.js';

const r = Router({ mergeParams: true });

const ruleInput = z.object({ name, memberId: uuid, categoryId: uuid, accountId: uuid, items: z.array(deductionItem).min(1, '至少要有一個項目').max(50) });

async function validate(db, bookId, b) {
  if (b.items.filter(i => i.kind === 'transfer' && i.isRest).length > 1) throw badRequest('只能有一筆「剩下的全部」');
  for (const i of b.items) {
    if (i.kind === 'transfer' && !i.isRest && !(i.amount > 0)) throw badRequest('轉帳需要金額，或設為剩下的全部');
    if (i.kind === 'transfer' && i.toAccountId === b.accountId) throw badRequest('不能轉入收入存入的同一個帳戶');
  }
  const cat = await db.query('SELECT kind FROM categories WHERE id = $1 AND book_id = $2', [b.categoryId, bookId]);
  if (!cat.rowCount || cat.rows[0].kind !== 'income') throw badRequest('規則要選收入分類');
  const ids = [b.accountId, ...b.items.filter(i => i.kind === 'transfer').map(i => i.toAccountId)];
  const accs = await db.query('SELECT id, currency FROM accounts WHERE book_id = $1 AND id = ANY($2)', [bookId, ids]);
  if (new Set(ids).size !== accs.rowCount) throw badRequest('帳戶不存在');
  const cur = accs.rows.find(a => a.id === b.accountId).currency;
  if (accs.rows.some(a => a.currency !== cur)) throw badRequest('分配規則裡的帳戶要是同一種幣別');
  const m = await db.query('SELECT 1 FROM members WHERE id = $1 AND book_id = $2', [b.memberId, bookId]);
  if (!m.rowCount) throw badRequest('成員不存在');
}

async function writeItems(db, ruleId, items) {
  await db.query('DELETE FROM rule_items WHERE rule_id = $1', [ruleId]);
  for (const [i, it] of items.entries()) {
    await db.query(
      `INSERT INTO rule_items (rule_id, position, kind, name, amount, category_id, to_account_id, is_rest)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [ruleId, i, it.kind, it.kind === 'expense' ? it.name : '', it.isRest ? null : it.amount,
       it.kind === 'expense' ? it.categoryId : null, it.kind === 'transfer' ? it.toAccountId : null, !!it.isRest]);
  }
}

async function load(db, id) {
  const { rows } = await db.query('SELECT * FROM rules WHERE id = $1', [id]);
  const items = await db.query('SELECT * FROM rule_items WHERE rule_id = $1 ORDER BY position', [id]);
  return { ...rows[0], items: items.rows };
}

r.get('/', ah(async (req, res) => {
  const rules = await query('SELECT * FROM rules WHERE book_id = $1 ORDER BY sort, created_at', [req.bookId]);
  const items = await query('SELECT ri.* FROM rule_items ri JOIN rules r ON r.id = ri.rule_id WHERE r.book_id = $1 ORDER BY position', [req.bookId]);
  res.json(rules.rows.map(rl => ({ ...rl, items: items.rows.filter(i => i.rule_id === rl.id) })));
}));

r.post('/', requireRole('owner'), ah(async (req, res) => {
  const b = ruleInput.parse(req.body);
  const rule = await withTx(async db => {
    await validate(db, req.bookId, b);
    const { rows } = await db.query(
      `INSERT INTO rules (book_id, name, member_id, category_id, account_id, sort)
       VALUES ($1,$2,$3,$4,$5,(SELECT COALESCE(MAX(sort),-1)+1 FROM rules WHERE book_id = $1)) RETURNING id`,
      [req.bookId, b.name, b.memberId, b.categoryId, b.accountId]);
    await writeItems(db, rows[0].id, b.items);
    return load(db, rows[0].id);
  });
  res.status(201).json(rule);
}));

/** 跟相鄰的規則交換順序 */
r.post('/:id/move', requireRole('owner'), ah(async (req, res) => {
  const b = z.object({ direction: z.union([z.literal(1), z.literal(-1)]) }).parse(req.body);
  await withTx(async db => {
    const cur = await db.query('SELECT id, sort FROM rules WHERE id = $1 AND book_id = $2 FOR UPDATE', [req.params.id, req.bookId]);
    if (!cur.rowCount) throw notFound('找不到規則');
    const neighbor = await db.query(
      `SELECT id, sort FROM rules WHERE book_id = $1 AND sort ${b.direction > 0 ? '>' : '<'} $2
       ORDER BY sort ${b.direction > 0 ? 'ASC' : 'DESC'} LIMIT 1 FOR UPDATE`,
      [req.bookId, cur.rows[0].sort]);
    if (!neighbor.rowCount) return;
    await db.query('UPDATE rules SET sort = $1 WHERE id = $2', [neighbor.rows[0].sort, cur.rows[0].id]);
    await db.query('UPDATE rules SET sort = $1 WHERE id = $2', [cur.rows[0].sort, neighbor.rows[0].id]);
  });
  const { rows } = await query('SELECT * FROM rules WHERE book_id = $1 ORDER BY sort, created_at', [req.bookId]);
  res.json(rows);
}));

r.put('/:id', requireRole('owner'), ah(async (req, res) => {
  const b = ruleInput.parse(req.body);
  const rule = await withTx(async db => {
    const cur = await db.query('SELECT 1 FROM rules WHERE id = $1 AND book_id = $2', [req.params.id, req.bookId]);
    if (!cur.rowCount) throw notFound('找不到規則');
    await validate(db, req.bookId, b);
    await db.query('UPDATE rules SET name=$1, member_id=$2, category_id=$3, account_id=$4 WHERE id=$5',
      [b.name, b.memberId, b.categoryId, b.accountId, req.params.id]);
    await writeItems(db, req.params.id, b.items);
    return load(db, req.params.id);
  });
  res.json(rule);
}));

r.delete('/:id', requireRole('owner'), ah(async (req, res) => {
  await query('DELETE FROM rules WHERE id = $1 AND book_id = $2', [req.params.id, req.bookId]);
  res.status(204).end();
}));

export default r;
