-- 購物清單：全家共用同一份清單
CREATE TABLE shopping_items (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id    UUID NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  note       TEXT NOT NULL DEFAULT '',
  checked    BOOLEAN NOT NULL DEFAULT false,
  checked_by UUID REFERENCES members(id) ON DELETE SET NULL,
  checked_at TIMESTAMPTZ,
  created_by UUID REFERENCES members(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX shopping_items_book_idx ON shopping_items(book_id, checked, created_at);

-- 訂閱／帳單到期提醒：沿用「定期收支」，加上提醒設定
-- remind_days_before：到期前幾天提醒，NULL 表示不提醒
-- last_reminded_date：最後一次提醒是哪一期的 next_date，避免同一期重複推播
ALTER TABLE recurring ADD COLUMN remind_days_before INT CHECK (remind_days_before BETWEEN 0 AND 60);
ALTER TABLE recurring ADD COLUMN last_reminded_date DATE;

-- 家人綁定 LINE 的 User ID，用來推播提醒
ALTER TABLE members ADD COLUMN line_user_id TEXT;
