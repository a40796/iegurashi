-- 股票頁面改成可以列出每一筆本金追加／支出細項，不分月份
CREATE TABLE stock_entries (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id    UUID NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('principal', 'expense')),
  name       TEXT NOT NULL DEFAULT '',
  amount     NUMERIC(18,2) NOT NULL CHECK (amount > 0),
  date       DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX stock_entries_book_idx ON stock_entries(book_id);
