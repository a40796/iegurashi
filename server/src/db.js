import pg from 'pg';

// NUMERIC 轉成 JS number（金額最多 18 位、小數 2 位，在 Number 精度範圍內）
pg.types.setTypeParser(1700, v => (v === null ? null : parseFloat(v)));
// DATE 保持 'YYYY-MM-DD' 字串，避免時區位移
pg.types.setTypeParser(1082, v => v);

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 10 });

export const query = (text, params) => pool.query(text, params);

/** 在同一個資料庫交易中執行 fn(client)，失敗自動 rollback */
export async function withTx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
