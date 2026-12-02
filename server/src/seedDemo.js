// 建立示範帳號與帳本：demo@iegurashi.app / demo1234
// 用法：npm run seed:demo
import { pool, withTx } from './db.js';
import { hashPassword } from './auth.js';
import { DEFAULT_CATEGORIES } from './defaults.js';
import { createTransaction } from './services/ledger.js';

const EMAIL = 'demo@iegurashi.app';
const ym = (offset = 0) => { const d = new Date(); d.setMonth(d.getMonth() + offset, 1); return d.toISOString().slice(0, 7); };

await withTx(async db => {
  await db.query('DELETE FROM books WHERE id IN (SELECT book_id FROM members m JOIN users u ON u.id = m.user_id WHERE u.email = $1)', [EMAIL]);
  await db.query('DELETE FROM users WHERE email = $1', [EMAIL]);
  const { rows: [u] } = await db.query('INSERT INTO users (email, password_hash, name) VALUES ($1,$2,$3) RETURNING *', [EMAIL, await hashPassword('demo1234'), '小明']);
  const { rows: [b] } = await db.query("INSERT INTO books (name) VALUES ('示範家庭') RETURNING *");
  const M = async (name, color, role, userId = null) => (await db.query('INSERT INTO members (book_id, user_id, name, color, role) VALUES ($1,$2,$3,$4,$5) RETURNING id', [b.id, userId, name, color, role])).rows[0].id;
  const me = await M('小明', 'transport', 'owner', u.id);
  const hua = await M('小華', 'baby', 'editor');
  const A = async (name, type, opening, color, currency = 'TWD', rate = 1) => (await db.query('INSERT INTO accounts (book_id, name, type, opening, color, currency, rate) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id', [b.id, name, type, opening, color, currency, rate])).rows[0].id;
  const joint = await A('共同帳戶', 'bank', 180000, 'brand');
  const salary = await A('小明 薪轉戶', 'bank', 0, 'transport');
  const cash = await A('現金', 'cash', 5000, 'food');
  const usd = await A('美金帳戶', 'foreign', 3000, 'transport', 'USD', 32);
  const C = {};
  for (const [i, [n, icon, color, kind, fixed]] of DEFAULT_CATEGORIES.entries()) {
    C[n] = (await db.query('INSERT INTO categories (book_id, name, icon, color, kind, is_fixed, sort) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id', [b.id, n, icon, color, kind, !!fixed, i])).rows[0].id;
  }
  for (const [n, v] of [['餐飲', 10000], ['交通', 4000], ['居家', 5000], ['購物', 5000]]) await db.query('INSERT INTO budgets VALUES ($1,$2,$3)', [b.id, C[n], v]);
  const { rows: [rule] } = await db.query('INSERT INTO rules (book_id, name, member_id, category_id, account_id) VALUES ($1,$2,$3,$4,$5) RETURNING id', [b.id, '小明 每月薪資', me, C['薪資'], salary]);
  const items = [['expense', '房貸', 18000, C['居住'], null, false], ['expense', '水電瓦斯', 2100, C['居住'], null, false], ['transfer', '', 5000, null, cash, false], ['transfer', '', null, null, joint, true]];
  for (const [i, [kind, name, amount, cat, to, rest]] of items.entries()) {
    await db.query('INSERT INTO rule_items (rule_id, position, kind, name, amount, category_id, to_account_id, is_rest) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [rule.id, i, kind, name, amount, cat, to, rest]);
  }
  const tx = (o) => createTransaction(db, b.id, u.id, o);
  for (let k = -3; k <= 0; k++) {
    const m = ym(k);
    await tx({ type: 'income', amount: 62000, categoryId: C['薪資'], accountId: salary, memberId: me, date: `${m}-05`, applyRule: true, note: '薪資' });
    await tx({ type: 'expense', amount: 2490, categoryId: C['居住'], accountId: joint, memberId: me, date: `${m}-01`, note: '管理費' });
    const days = [[3, '餐飲', 460, '晚餐'], [4, '交通', 1000, '加油'], [6, '居家', 1254, '宜得利'], [8, '購物', 820, '日用品'], [9, '餐飲', 189, '麵包'], [12, '餐飲', 2300, '家庭聚餐']];
    for (const [d, c, v, n] of days) await tx({ type: 'expense', amount: v + k * 37, categoryId: C[c], accountId: joint, memberId: d % 2 ? me : hua, date: `${m}-${String(d).padStart(2, '0')}`, note: n });
  }
  await tx({ type: 'expense', amount: 45, categoryId: C['餐飲'], accountId: usd, memberId: me, date: `${ym()}-02`, note: '出差午餐' });
  await db.query('INSERT INTO goals (book_id, name, target, saved, deadline, account_id, color) VALUES ($1,$2,$3,$4,$5,$6,$7)', [b.id, '旅遊基金', 120000, 40000, `${new Date().getFullYear() + 1}-08-31`, joint, 'transport']);
  await db.query('INSERT INTO recurring (book_id, name, type, amount, is_approx, category_id, account_id, member_id, unit, day, next_date) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
    [b.id, '小明 薪資', 'income', 62000, true, C['薪資'], salary, me, 'm', 5, `${ym(1)}-05`]);
  await db.query('INSERT INTO recurring (book_id, name, type, amount, category_id, account_id, member_id, unit, day, next_date, auto, is_fixed) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,true,true)',
    [b.id, '管理費', 'expense', 2490, C['居住'], joint, me, 'm', 1, `${ym(1)}-01`]);
  await db.query("INSERT INTO invites (book_id, name, role, code, created_by) VALUES ($1,'阿嬤','viewer','DEMO2026',$2)", [b.id, u.id]);
});
console.log('已建立示範資料：demo@iegurashi.app / demo1234');
await pool.end();
