-- 家暮らし 初始資料結構
-- 金額一律 NUMERIC(18,2)，依帳戶幣別記錄；匯率換算成帳本主幣別（預設 TWD）

CREATE TABLE users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name          TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE books (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name          TEXT NOT NULL,
  base_currency CHAR(3) NOT NULL DEFAULT 'TWD',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 成員：可以綁定登入帳號（user_id），也可以只是名字（例如小孩）
CREATE TABLE members (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id    UUID NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  user_id    UUID REFERENCES users(id) ON DELETE SET NULL,
  name       TEXT NOT NULL,
  color      TEXT NOT NULL DEFAULT 'transport',
  role       TEXT NOT NULL DEFAULT 'editor' CHECK (role IN ('owner','editor','viewer')),
  archived   BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (book_id, user_id)
);
CREATE INDEX members_user_idx ON members(user_id);

CREATE TABLE invites (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id     UUID NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  email       TEXT,
  role        TEXT NOT NULL DEFAULT 'editor' CHECK (role IN ('owner','editor','viewer')),
  code        TEXT NOT NULL UNIQUE,
  created_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  accepted_at TIMESTAMPTZ
);

CREATE TABLE accounts (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id    UUID NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  type       TEXT NOT NULL DEFAULT 'bank' CHECK (type IN ('bank','cash','credit','invest','foreign','other')),
  currency   CHAR(3) NOT NULL DEFAULT 'TWD',
  rate       NUMERIC(18,6) NOT NULL DEFAULT 1 CHECK (rate > 0),
  opening    NUMERIC(18,2) NOT NULL DEFAULT 0,
  color      TEXT NOT NULL DEFAULT 'brand',
  note       TEXT NOT NULL DEFAULT '',
  archived   BOOLEAN NOT NULL DEFAULT false,
  sort       INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (book_id, name)
);

CREATE TABLE categories (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id    UUID NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  kind       TEXT NOT NULL CHECK (kind IN ('expense','income')),
  icon       TEXT NOT NULL,
  color      TEXT NOT NULL DEFAULT 'other',
  is_fixed   BOOLEAN NOT NULL DEFAULT false,
  archived   BOOLEAN NOT NULL DEFAULT false,
  sort       INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (book_id, kind, name)
);

CREATE TABLE transactions (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id       UUID NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  type          TEXT NOT NULL CHECK (type IN ('expense','income','transfer')),
  amount        NUMERIC(18,2) NOT NULL CHECK (amount > 0),
  to_amount     NUMERIC(18,2) CHECK (to_amount > 0),
  category_id   UUID REFERENCES categories(id) ON DELETE RESTRICT,
  account_id    UUID NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  to_account_id UUID REFERENCES accounts(id) ON DELETE RESTRICT,
  member_id     UUID REFERENCES members(id) ON DELETE RESTRICT,
  date          DATE NOT NULL,
  note          TEXT NOT NULL DEFAULT '',
  is_fixed      BOOLEAN NOT NULL DEFAULT false,
  group_id      UUID,            -- 同一次「收入＋分配規則」產生的紀錄
  recurring_id  UUID,            -- 由哪個定期項目產生
  created_by    UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((type = 'transfer' AND to_account_id IS NOT NULL AND category_id IS NULL AND to_account_id <> account_id)
      OR (type <> 'transfer' AND to_account_id IS NULL AND category_id IS NOT NULL))
);
CREATE INDEX tx_book_date_idx ON transactions(book_id, date DESC);
CREATE INDEX tx_account_idx   ON transactions(account_id);
CREATE INDEX tx_to_account_idx ON transactions(to_account_id);
CREATE INDEX tx_group_idx     ON transactions(group_id);

-- 預算：每個變動支出分類一個每月上限
CREATE TABLE budgets (
  book_id     UUID NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  category_id UUID NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  amount      NUMERIC(18,2) NOT NULL CHECK (amount > 0),
  PRIMARY KEY (book_id, category_id)
);

-- 存錢目標：保留在某個帳戶裡的錢
CREATE TABLE goals (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id    UUID NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  target     NUMERIC(18,2) NOT NULL CHECK (target > 0),
  saved      NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (saved >= 0),
  deadline   DATE NOT NULL,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  color      TEXT NOT NULL DEFAULT 'home',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 收入分配規則：某成員的某種收入入帳時，自動產生固定支出與轉帳
CREATE TABLE rules (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id     UUID NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  member_id   UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  category_id UUID NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  account_id  UUID NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (book_id, member_id, category_id)
);

CREATE TABLE rule_items (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_id       UUID NOT NULL REFERENCES rules(id) ON DELETE CASCADE,
  position      INT NOT NULL,
  kind          TEXT NOT NULL CHECK (kind IN ('expense','transfer')),
  name          TEXT NOT NULL DEFAULT '',
  amount        NUMERIC(18,2),
  category_id   UUID REFERENCES categories(id) ON DELETE RESTRICT,
  to_account_id UUID REFERENCES accounts(id) ON DELETE RESTRICT,
  is_rest       BOOLEAN NOT NULL DEFAULT false,
  CHECK ((kind = 'expense' AND category_id IS NOT NULL AND amount > 0 AND NOT is_rest)
      OR (kind = 'transfer' AND to_account_id IS NOT NULL AND (is_rest OR amount > 0)))
);
CREATE UNIQUE INDEX rule_items_one_rest ON rule_items(rule_id) WHERE is_rest;

CREATE TABLE recurring (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id       UUID NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  type          TEXT NOT NULL CHECK (type IN ('expense','income','transfer')),
  amount        NUMERIC(18,2) NOT NULL CHECK (amount > 0),
  is_approx     BOOLEAN NOT NULL DEFAULT false,
  category_id   UUID REFERENCES categories(id) ON DELETE RESTRICT,
  account_id    UUID NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  to_account_id UUID REFERENCES accounts(id) ON DELETE RESTRICT,
  member_id     UUID REFERENCES members(id) ON DELETE RESTRICT,
  unit          CHAR(1) NOT NULL CHECK (unit IN ('w','m','y')),
  month         INT CHECK (month BETWEEN 1 AND 12),
  day           INT NOT NULL CHECK (day BETWEEN 0 AND 31),
  next_date     DATE NOT NULL,
  auto          BOOLEAN NOT NULL DEFAULT false,
  is_fixed      BOOLEAN NOT NULL DEFAULT false,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((type = 'transfer' AND to_account_id IS NOT NULL AND category_id IS NULL)
      OR (type <> 'transfer' AND category_id IS NOT NULL))
);
CREATE INDEX recurring_due_idx ON recurring(next_date) WHERE auto;
