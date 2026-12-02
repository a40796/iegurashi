import { Router } from 'express';
import { z } from 'zod';
import { query, withTx } from '../db.js';
import { ah } from '../errors.js';
import { loadBook, requireRole } from '../bookAccess.js';
import { name } from '../validate.js';
import { DEFAULT_CATEGORIES, MEMBER_COLORS } from '../defaults.js';
import { accountsWithBalance } from '../services/ledger.js';
import { removePhoto } from '../services/uploads.js';

const r = Router();

/** 我參與的所有帳本 */
r.get('/', ah(async (req, res) => {
  const { rows } = await query(
    `SELECT b.id, b.name, b.base_currency, m.role, m.id AS member_id,
            (SELECT COUNT(*) FROM members x WHERE x.book_id = b.id AND NOT x.archived)::int AS member_count
       FROM books b JOIN members m ON m.book_id = b.id
      WHERE m.user_id = $1 AND NOT m.archived
      ORDER BY b.created_at`,
    [req.userId]
  );
  res.json(rows);
}));

/** 建立帳本：建立者是管理者，其他成員先以名字加入，之後可以邀請綁定帳號 */
r.post('/', ah(async (req, res) => {
  const body = z.object({
    name,
    myName: z.string().trim().min(1).max(40),
    otherMembers: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
    accounts: z.object({
      joint: z.boolean().default(true), salary: z.boolean().default(false), cash: z.boolean().default(true),
      credit: z.boolean().default(false), invest: z.boolean().default(false),
    }).default({}),
  }).parse(req.body);

  const book = await withTx(async db => {
    const { rows: [b] } = await db.query('INSERT INTO books (name) VALUES ($1) RETURNING *', [body.name]);
    const members = [];
    const all = [body.myName, ...body.otherMembers];
    for (let i = 0; i < all.length; i++) {
      const { rows: [m] } = await db.query(
        'INSERT INTO members (book_id, user_id, name, color, role) VALUES ($1,$2,$3,$4,$5) RETURNING *',
        [b.id, i === 0 ? req.userId : null, all[i], MEMBER_COLORS[i % MEMBER_COLORS.length], i === 0 ? 'owner' : 'editor']
      );
      members.push(m);
    }
    const acc = [];
    if (body.accounts.joint) acc.push(['共同帳戶', 'bank', 'brand']);
    if (body.accounts.salary) members.forEach(m => acc.push([`${m.name} 薪轉戶`, 'bank', m.color]));
    if (body.accounts.cash) acc.push(['現金', 'cash', 'food']);
    if (body.accounts.credit) acc.push(['信用卡', 'credit', 'shopping']);
    if (body.accounts.invest) acc.push(['證券戶', 'invest', 'shopping']);
    for (const [i, [n, t, c]] of acc.entries()) {
      await db.query('INSERT INTO accounts (book_id, name, type, color, sort) VALUES ($1,$2,$3,$4,$5)', [b.id, n, t, c, i]);
    }
    for (const [i, [n, icon, color, kind, fixed]] of DEFAULT_CATEGORIES.entries()) {
      await db.query(
        'INSERT INTO categories (book_id, name, icon, color, kind, is_fixed, sort) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [b.id, n, icon, color, kind, !!fixed, i]
      );
    }
    return b;
  });
  res.status(201).json(book);
}));

/** 一次取回帳本的所有參考資料，前端啟動時用 */
r.get('/:bookId/bootstrap', loadBook, ah(async (req, res) => {
  const id = req.bookId;
  const [book, members, accounts, categories, budgets, goals, rules, items, recurring, invites] = await Promise.all([
    query('SELECT * FROM books WHERE id = $1', [id]),
    query('SELECT id, user_id, name, color, role, archived, line_user_id FROM members WHERE book_id = $1 ORDER BY created_at', [id]),
    accountsWithBalance({ query }, id),
    query('SELECT * FROM categories WHERE book_id = $1 ORDER BY kind, sort, created_at', [id]),
    query('SELECT category_id, amount FROM budgets WHERE book_id = $1', [id]),
    query('SELECT * FROM goals WHERE book_id = $1 ORDER BY created_at', [id]),
    query('SELECT * FROM rules WHERE book_id = $1 ORDER BY created_at', [id]),
    query('SELECT ri.* FROM rule_items ri JOIN rules r ON r.id = ri.rule_id WHERE r.book_id = $1 ORDER BY ri.position', [id]),
    query('SELECT * FROM recurring WHERE book_id = $1 ORDER BY next_date', [id]),
    req.member.role === 'owner'
      ? query('SELECT id, name, email, role, code, created_at FROM invites WHERE book_id = $1 AND accepted_at IS NULL ORDER BY created_at', [id])
      : Promise.resolve({ rows: [] }),
  ]);
  res.json({
    book: book.rows[0],
    me: req.member,
    members: members.rows,
    accounts,
    categories: categories.rows,
    budgets: budgets.rows,
    goals: goals.rows,
    rules: rules.rows.map(rl => ({ ...rl, items: items.rows.filter(i => i.rule_id === rl.id) })),
    recurring: recurring.rows,
    invites: invites.rows,
  });
}));

r.patch('/:bookId', loadBook, requireRole('owner'), ah(async (req, res) => {
  const body = z.object({ name }).parse(req.body);
  const { rows } = await query('UPDATE books SET name = $1 WHERE id = $2 RETURNING *', [body.name, req.bookId]);
  res.json(rows[0]);
}));

/** 刪除帳本會連鎖刪除寶寶與成長紀錄，照片是存在硬碟上的檔案，資料庫的連鎖刪除不會順便清掉，要自己找出來刪 */
r.delete('/:bookId', loadBook, requireRole('owner'), ah(async (req, res) => {
  const photos = await query(
    `SELECT photo_path FROM babies WHERE book_id = $1 AND photo_path IS NOT NULL
     UNION ALL
     SELECT e.media_path FROM baby_events e JOIN babies b ON b.id = e.baby_id WHERE b.book_id = $1 AND e.media_path IS NOT NULL`,
    [req.bookId]);
  await query('DELETE FROM books WHERE id = $1', [req.bookId]);
  await Promise.all(photos.rows.map(p => removePhoto(p.photo_path)));
  res.status(204).end();
}));

export default r;
