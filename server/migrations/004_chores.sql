-- 家事分工看板
-- status：todo 待辦 / doing 進行中 / done 已完成
-- rotation：輪值名單（成員 id 依序排列），空陣列表示不輪值
-- is_recurring：完成後是否自動重置回待辦，並輪替給下一位（一次性任務完成後就留在「已完成」）
-- streak：連續完成次數，只有重複任務會累加
CREATE TABLE chores (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id      UUID NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,
  note         TEXT NOT NULL DEFAULT '',
  color        TEXT NOT NULL DEFAULT 'home',
  member_id    UUID REFERENCES members(id) ON DELETE SET NULL,
  rotation     UUID[] NOT NULL DEFAULT '{}',
  is_recurring BOOLEAN NOT NULL DEFAULT false,
  status       TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'doing', 'done')),
  streak       INT NOT NULL DEFAULT 0,
  last_done_at TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX chores_book_idx ON chores(book_id, status, created_at);
