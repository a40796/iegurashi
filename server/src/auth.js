import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { HttpError } from './errors.js';

const secret = () => {
  const s = process.env.JWT_SECRET;
  if (!s || s.length < 16) throw new Error('JWT_SECRET 未設定或太短');
  return s;
};

export const hashPassword = pw => bcrypt.hash(pw, 10);
export const checkPassword = (pw, hash) => bcrypt.compare(pw, hash);

export const signToken = user =>
  jwt.sign({ sub: user.id, email: user.email }, secret(), { expiresIn: process.env.JWT_EXPIRES_IN || '30d' });

/** 驗證 Authorization: Bearer <token>。Web、手機 App、桌面版都用同一種方式 */
export function requireAuth(req, _res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return next(new HttpError(401, '請先登入'));
  try {
    const payload = jwt.verify(token, secret());
    req.userId = payload.sub;
    next();
  } catch {
    next(new HttpError(401, '登入已過期，請重新登入'));
  }
}
