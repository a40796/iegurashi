import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { ah, badRequest, HttpError } from '../errors.js';
import { hashPassword, checkPassword, signToken, requireAuth } from '../auth.js';

const r = Router();
const publicUser = u => ({ id: u.id, email: u.email, name: u.name });

r.post('/register', ah(async (req, res) => {
  const body = z.object({
    email: z.string().trim().toLowerCase().email('Email 格式不正確'),
    password: z.string().min(8, '密碼至少 8 個字元').max(100),
    name: z.string().trim().min(1, '請輸入名字').max(40),
  }).parse(req.body);
  const exists = await query('SELECT 1 FROM users WHERE email = $1', [body.email]);
  if (exists.rowCount) throw badRequest('這個 Email 已經註冊過，請直接登入');
  const { rows } = await query(
    'INSERT INTO users (email, password_hash, name) VALUES ($1,$2,$3) RETURNING *',
    [body.email, await hashPassword(body.password), body.name]
  );
  res.status(201).json({ token: signToken(rows[0]), user: publicUser(rows[0]) });
}));

r.post('/login', ah(async (req, res) => {
  const body = z.object({ email: z.string().trim().toLowerCase(), password: z.string() }).parse(req.body);
  const { rows } = await query('SELECT * FROM users WHERE email = $1', [body.email]);
  if (!rows.length || !(await checkPassword(body.password, rows[0].password_hash))) {
    throw new HttpError(401, 'Email 或密碼不正確');
  }
  res.json({ token: signToken(rows[0]), user: publicUser(rows[0]) });
}));

r.get('/me', requireAuth, ah(async (req, res) => {
  const { rows } = await query('SELECT * FROM users WHERE id = $1', [req.userId]);
  if (!rows.length) throw new HttpError(401, '帳號不存在');
  res.json(publicUser(rows[0]));
}));

export default r;
