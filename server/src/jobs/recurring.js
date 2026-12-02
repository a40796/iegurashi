import { pool } from '../db.js';
import { postRecurring } from '../services/ledger.js';

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** 把到期且開啟「自動記帳」的定期項目記成交易。漏掉的期數會補記，最多補 24 期 */
export async function runDueRecurring(asOf = today()) {
  const { rows } = await pool.query('SELECT id FROM recurring WHERE auto AND next_date <= $1', [asOf]);
  let posted = 0;
  for (const { id } of rows) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (let i = 0; i < 24; i++) {
        const { rows: [rec] } = await client.query('SELECT * FROM recurring WHERE id = $1 FOR UPDATE SKIP LOCKED', [id]);
        if (!rec || !rec.auto || rec.next_date > asOf) break;
        await postRecurring(client, rec.book_id, null, rec, { applyRule: true });
        posted++;
      }
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      console.error('自動記帳失敗', id, e.message); // 例如帳戶被封存，略過這筆，下次再試
    } finally {
      client.release();
    }
  }
  return posted;
}

export function startRecurringJob(intervalMin) {
  if (!intervalMin) return;
  const tick = () => runDueRecurring().then(n => n && console.log(`自動記帳 ${n} 筆`)).catch(console.error);
  tick();
  setInterval(tick, intervalMin * 60 * 1000).unref();
}
