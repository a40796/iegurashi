-- 薪資淨額模式：扣除細項只是明細，不是真的從帳戶扣錢（例如稅金、保費等本來就沒入帳的項目），
-- 入帳的收入只記淨額。is_memo 的交易仍可查詢、刪除，只是不計入帳戶餘額。
ALTER TABLE transactions ADD COLUMN is_memo BOOLEAN NOT NULL DEFAULT false;
