ALTER TABLE rules ADD COLUMN sort INT NOT NULL DEFAULT 0;

UPDATE rules r SET sort = sub.rn
FROM (SELECT id, ROW_NUMBER() OVER (PARTITION BY book_id ORDER BY created_at) - 1 AS rn FROM rules) sub
WHERE r.id = sub.id;
