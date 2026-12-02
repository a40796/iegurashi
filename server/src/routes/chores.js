import { Router } from 'express';
import { z } from 'zod';
import { query, withTx } from '../db.js';
import { ah, badRequest, notFound } from '../errors.js';
import { requireRole } from '../bookAccess.js';
import { uuid, name, color } from '../validate.js';

const r = Router({ mergeParams: true });

async function checkMembers(bookId, ids) {
  if (!ids.length) return;
  const uniq = [...new Set(ids)];
  const m = await query('SELECT id FROM members WHERE book_id = $1 AND id = ANY($2)', [bookId, uniq]);
  if (m.rowCount !== uniq.length) throw badRequest('成員不存在');
}

r.get('/', ah(async (req, res) => {
  const { rows } = await query('SELECT * FROM chores WHERE book_id = $1 ORDER BY created_at', [req.bookId]);
  res.json(rows);
}));

r.post('/', requireRole('editor'), ah(async (req, res) => {
  const b = z.object({
    name, note: z.string().trim().max(80).default(''), color: color.default('home'),
    memberId: uuid.optional().nullable(), rotation: z.array(uuid).max(20).default([]), isRecurring: z.boolean().default(false),
  }).parse(req.body);
  await checkMembers(req.bookId, [...b.rotation, ...(b.memberId ? [b.memberId] : [])]);
  const { rows } = await query(
    'INSERT INTO chores (book_id, name, note, color, member_id, rotation, is_recurring) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *',
    [req.bookId, b.name, b.note, b.color, b.memberId || null, b.rotation, b.isRecurring]);
  res.status(201).json(rows[0]);
}));

/**
 * 修改家事，或是移動看板欄位（status）。
 * 從非 done 變成 done 時：累加連續達成次數、記錄完成時間；
 * 如果是重複任務，立刻重置回 todo，並輪替給輪值名單裡的下一位。
 */
r.patch('/:id', requireRole('editor'), ah(async (req, res) => {
  const b = z.object({
    name, note: z.string().trim().max(80), color, memberId: uuid.nullable(),
    rotation: z.array(uuid).max(20), isRecurring: z.boolean(), status: z.enum(['todo', 'doing', 'done']),
  }).partial().parse(req.body);

  const row = await withTx(async db => {
    const cur = await db.query('SELECT * FROM chores WHERE id = $1 AND book_id = $2 FOR UPDATE', [req.params.id, req.bookId]);
    if (!cur.rowCount) throw notFound('找不到家事');
    const chore = cur.rows[0];

    const memberId0 = b.memberId !== undefined ? b.memberId : chore.member_id;
    const rotation = b.rotation ?? chore.rotation;
    await checkMembers(req.bookId, [...rotation, ...(memberId0 ? [memberId0] : [])]);

    const name_ = b.name ?? chore.name;
    const note = b.note ?? chore.note;
    const color_ = b.color ?? chore.color;
    const isRecurring = b.isRecurring ?? chore.is_recurring;
    let memberId = memberId0;
    let status = b.status ?? chore.status;
    let streak = chore.streak;
    let lastDoneAt = chore.last_done_at;

    if (status === 'done' && chore.status !== 'done') {
      streak += 1;
      lastDoneAt = new Date().toISOString();
      if (isRecurring) {
        if (rotation.length) {
          const idx = rotation.indexOf(memberId);
          memberId = rotation[(idx + 1) % rotation.length];
        }
        status = 'todo'; // 重複任務完成後立刻回到待辦，等下一輪
      }
    }

    const { rows } = await db.query(
      `UPDATE chores SET name=$1, note=$2, color=$3, member_id=$4, rotation=$5, is_recurring=$6, status=$7, streak=$8, last_done_at=$9
        WHERE id = $10 AND book_id = $11 RETURNING *`,
      [name_, note, color_, memberId, rotation, isRecurring, status, streak, lastDoneAt, req.params.id, req.bookId]);
    return rows[0];
  });
  res.json(row);
}));

r.delete('/:id', requireRole('editor'), ah(async (req, res) => {
  const d = await query('DELETE FROM chores WHERE id = $1 AND book_id = $2', [req.params.id, req.bookId]);
  if (!d.rowCount) throw notFound('找不到家事');
  res.status(204).end();
}));

export default r;
