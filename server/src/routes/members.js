import { Router } from 'express';
import { z } from 'zod';
import { randomBytes } from 'node:crypto';
import { query, withTx } from '../db.js';
import { ah, badRequest, notFound } from '../errors.js';
import { requireRole } from '../bookAccess.js';
import { color, role, buildUpdate } from '../validate.js';
import { MEMBER_COLORS } from '../defaults.js';

/** /api/books/:bookId/members */
export const members = Router({ mergeParams: true });

members.get('/', ah(async (req, res) => {
  const { rows } = await query('SELECT id, user_id, name, color, role, archived, line_user_id FROM members WHERE book_id = $1 ORDER BY created_at', [req.bookId]);
  res.json(rows);
}));

/** 直接新增成員（不綁帳號，例如小孩） */
members.post('/', requireRole('owner'), ah(async (req, res) => {
  const body = z.object({ name: z.string().trim().min(1).max(40), color: color.default('other'), role: role.default('editor') }).parse(req.body);
  const { rows } = await query('INSERT INTO members (book_id, name, color, role) VALUES ($1,$2,$3,$4) RETURNING *', [req.bookId, body.name, body.color, body.role]);
  res.status(201).json(rows[0]);
}));

async function ownerCountAfter(db, bookId, memberId, patch) {
  const { rows } = await db.query('SELECT id, role, archived FROM members WHERE book_id = $1', [bookId]);
  return rows.filter(m => {
    const p = m.id === memberId ? { ...m, ...patch } : m;
    return p.role === 'owner' && !p.archived;
  }).length;
}

members.patch('/:id', requireRole('owner'), ah(async (req, res) => {
  const body = z.object({
    name: z.string().trim().min(1).max(40).optional(), color: color.optional(), role: role.optional(), archived: z.boolean().optional(),
    lineUserId: z.string().trim().max(60).optional().nullable(),
  }).parse(req.body);
  const row = await withTx(async db => {
    const cur = await db.query('SELECT * FROM members WHERE id = $1 AND book_id = $2 FOR UPDATE', [req.params.id, req.bookId]);
    if (!cur.rowCount) throw notFound('找不到成員');
    if ((await ownerCountAfter(db, req.bookId, req.params.id, body)) === 0) throw badRequest('帳本至少要有一位管理者');
    if (req.params.id === req.member.id && body.archived) throw badRequest('不能封存你自己');
    const { sets, values } = buildUpdate(body, { name: 'name', color: 'color', role: 'role', archived: 'archived', lineUserId: 'line_user_id' });
    if (!sets.length) return cur.rows[0];
    values.push(req.params.id);
    const { rows } = await db.query(`UPDATE members SET ${sets.join(', ')} WHERE id = $${values.length} RETURNING *`, values);
    return rows[0];
  });
  res.json(row);
}));

members.delete('/:id', requireRole('owner'), ah(async (req, res) => {
  if (req.params.id === req.member.id) throw badRequest('不能刪除你自己');
  await withTx(async db => {
    if ((await ownerCountAfter(db, req.bookId, req.params.id, { archived: true })) === 0) throw badRequest('不能刪除唯一的管理者');
    const r = await db.query('DELETE FROM members WHERE id = $1 AND book_id = $2', [req.params.id, req.bookId]);
    if (!r.rowCount) throw notFound('找不到成員');
  });
  res.status(204).end();
}));

/** /api/books/:bookId/invites（管理者） */
export const invites = Router({ mergeParams: true });
invites.use(requireRole('owner'));

invites.get('/', ah(async (req, res) => {
  const { rows } = await query('SELECT id, name, email, role, code, created_at FROM invites WHERE book_id = $1 AND accepted_at IS NULL ORDER BY created_at', [req.bookId]);
  res.json(rows);
}));

invites.post('/', ah(async (req, res) => {
  const body = z.object({
    name: z.string().trim().min(1, '請輸入名字').max(40),
    email: z.string().trim().email().optional().or(z.literal('')),
    role: role.default('editor'),
  }).parse(req.body);
  const code = randomBytes(6).toString('base64url').toUpperCase().replace(/[^A-Z0-9]/g, 'X').slice(0, 8);
  const { rows } = await query(
    'INSERT INTO invites (book_id, name, email, role, code, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, name, email, role, code, created_at',
    [req.bookId, body.name, body.email || null, body.role, code, req.userId]
  );
  res.status(201).json(rows[0]);
}));

invites.delete('/:id', ah(async (req, res) => {
  await query('DELETE FROM invites WHERE id = $1 AND book_id = $2', [req.params.id, req.bookId]);
  res.status(204).end();
}));

/** /api/invites/:code — 被邀請的人用邀請碼查看、接受 */
export const join = Router();

join.get('/:code', ah(async (req, res) => {
  const { rows } = await query(
    `SELECT i.name, i.role, b.name AS book_name, b.id AS book_id FROM invites i JOIN books b ON b.id = i.book_id
      WHERE i.code = $1 AND i.accepted_at IS NULL`, [req.params.code.toUpperCase()]);
  if (!rows.length) throw notFound('邀請碼不存在或已使用');
  res.json(rows[0]);
}));

join.post('/:code/accept', ah(async (req, res) => {
  const result = await withTx(async db => {
    const { rows } = await db.query('SELECT * FROM invites WHERE code = $1 AND accepted_at IS NULL FOR UPDATE', [req.params.code.toUpperCase()]);
    if (!rows.length) throw notFound('邀請碼不存在或已使用');
    const inv = rows[0];
    const already = await db.query('SELECT 1 FROM members WHERE book_id = $1 AND user_id = $2', [inv.book_id, req.userId]);
    if (already.rowCount) throw badRequest('你已經是這本帳本的成員');
    const count = await db.query('SELECT COUNT(*)::int AS n FROM members WHERE book_id = $1', [inv.book_id]);
    await db.query('INSERT INTO members (book_id, user_id, name, color, role) VALUES ($1,$2,$3,$4,$5)',
      [inv.book_id, req.userId, inv.name, MEMBER_COLORS[count.rows[0].n % MEMBER_COLORS.length], inv.role]);
    await db.query('UPDATE invites SET accepted_at = now() WHERE id = $1', [inv.id]);
    return { bookId: inv.book_id };
  });
  res.json(result);
}));
