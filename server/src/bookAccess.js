import { query } from './db.js';
import { forbidden, notFound } from './errors.js';

const LEVEL = { viewer: 1, editor: 2, owner: 3 };

/** 載入 :bookId，確認登入者是成員，並把角色放到 req.member */
export async function loadBook(req, _res, next) {
  try {
    const { rows } = await query(
      `SELECT m.id, m.name, m.role, b.base_currency
         FROM members m JOIN books b ON b.id = m.book_id
        WHERE m.book_id = $1 AND m.user_id = $2 AND NOT m.archived`,
      [req.params.bookId, req.userId]
    );
    if (!rows.length) return next(notFound('找不到帳本，或你不是這本帳本的成員'));
    req.bookId = req.params.bookId;
    req.member = rows[0];
    next();
  } catch (e) {
    next(e);
  }
}

const ROLE_NAME = { owner: '管理者', editor: '記帳者', viewer: '檢視者' };

/** requireRole('editor') 表示記帳者以上；requireRole('owner') 表示只有管理者 */
export const requireRole = min => (req, _res, next) => {
  if (LEVEL[req.member.role] >= LEVEL[min]) return next();
  next(forbidden(min === 'owner'
    ? `只有管理者可以修改這項設定，你目前是${ROLE_NAME[req.member.role]}`
    : '檢視者只能查看，不能新增或修改'));
};
