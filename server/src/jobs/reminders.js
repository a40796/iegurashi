import { pool } from '../db.js';
import { sendLineMessage } from '../services/notify.js';

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * 找出到期前要提醒的定期收支（訂閱、帳單），推播給相關成員。
 * 每一期只提醒一次：送出後把 last_reminded_date 設成這一期的 next_date，
 * 等 next_date 往後推進到下一期，才會再次符合條件。
 */
export async function runDueReminders(asOf = today()) {
  const { rows } = await pool.query(
    `SELECT r.*, b.name AS book_name
       FROM recurring r JOIN books b ON b.id = r.book_id
      WHERE r.remind_days_before IS NOT NULL
        AND (r.next_date - r.remind_days_before) <= $1::date
        AND (r.last_reminded_date IS NULL OR r.last_reminded_date < r.next_date)`,
    [asOf]
  );
  for (const rec of rows) {
    const targets = rec.member_id
      ? await pool.query('SELECT line_user_id FROM members WHERE id = $1 AND line_user_id IS NOT NULL', [rec.member_id])
      : await pool.query('SELECT line_user_id FROM members WHERE book_id = $1 AND NOT archived AND line_user_id IS NOT NULL', [rec.book_id]);
    const daysLeft = Math.round((new Date(rec.next_date) - new Date(asOf)) / 86400000);
    const when = daysLeft <= 0 ? '今天到期' : `還有 ${daysLeft} 天到期`;
    const text = `【${rec.book_name}】${rec.name} ${when}，${rec.is_approx ? '約 ' : ''}${rec.amount} 元`;
    for (const { line_user_id } of targets.rows) await sendLineMessage(line_user_id, text);
    await pool.query('UPDATE recurring SET last_reminded_date = $1 WHERE id = $2', [rec.next_date, rec.id]);
  }
  return rows.length;
}

export function startReminderJob(intervalMin) {
  if (!intervalMin) return;
  const tick = () => runDueReminders().then(n => n && console.log(`送出 ${n} 筆到期提醒`)).catch(console.error);
  tick();
  setInterval(tick, intervalMin * 60 * 1000).unref();
}
