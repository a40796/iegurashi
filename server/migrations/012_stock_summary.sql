-- 股票頁面：單純手動記錄的本金／支出，不綁定帳戶或交易，不分月份
CREATE TABLE stock_summary (
  book_id    UUID PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE,
  principal  NUMERIC(18,2) NOT NULL DEFAULT 0,
  expense    NUMERIC(18,2) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
