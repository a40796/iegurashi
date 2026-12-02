-- 修正：刪除整本帳本時，連鎖刪除（帳本 → 規則 → 規則項目）過程中，
-- 原本的 ON DELETE RESTRICT 會在中途立即檢查而失敗。
-- 改成 NO ACTION + DEFERRABLE INITIALLY DEFERRED：等交易提交時才檢查，
-- 那時帳本底下的資料都已刪除，所以會通過。
-- 單獨刪除仍在使用中的帳戶、分類、成員時，提交時一樣會被擋下（錯誤碼 23503）。
DO $$
DECLARE
  r RECORD;
  def TEXT;
BEGIN
  FOR r IN
    SELECT c.conname, c.conrelid::regclass AS tbl, pg_get_constraintdef(c.oid) AS def
      FROM pg_constraint c
     WHERE c.contype = 'f' AND c.confdeltype IN ('r', 'a') AND NOT c.condeferrable
       AND c.conrelid::regclass::text IN ('transactions', 'goals', 'rules', 'rule_items', 'recurring')
  LOOP
    def := replace(r.def, ' ON DELETE RESTRICT', '');
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', r.tbl, r.conname);
    EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I %s DEFERRABLE INITIALLY DEFERRED', r.tbl, r.conname, def);
  END LOOP;
END $$;
