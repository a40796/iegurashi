import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { pool } from './db.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

await pool.query('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, run_at TIMESTAMPTZ DEFAULT now())');
const done = new Set((await pool.query('SELECT name FROM schema_migrations')).rows.map(r => r.name));
for (const file of (await readdir(dir)).filter(f => f.endsWith('.sql')).sort()) {
  if (done.has(file)) continue;
  const sql = await readFile(path.join(dir, file), 'utf8');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(sql);
    await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
    await client.query('COMMIT');
    console.log('已執行', file);
  } catch (e) {
    await client.query('ROLLBACK');
    console.error('失敗', file, e.message);
    process.exit(1);
  } finally {
    client.release();
  }
}
console.log('資料庫已是最新版本');
await pool.end();
