-- 存錢目標的金額分配：把已存的錢拆成幾個細項方便追蹤用途，純粹是分類標籤，
-- 不會變成支出、也不會動到帳戶或 goals.saved 本身
CREATE TABLE goal_items (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  goal_id    UUID NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  amount     NUMERIC(18,2) NOT NULL CHECK (amount > 0),
  sort       INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX goal_items_goal_idx ON goal_items(goal_id);
