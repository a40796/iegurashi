-- 資金分配筆記：把目前所有帳戶加起來的錢，自由列出幾項打算怎麼用，純粹是自己給自己的筆記，
-- 不會變成支出或收入，也不綁定任何存錢目標；整個帳本共用一份清單
CREATE TABLE fund_notes (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id    UUID NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  amount     NUMERIC(18,2) NOT NULL CHECK (amount > 0),
  sort       INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX fund_notes_book_idx ON fund_notes(book_id);
