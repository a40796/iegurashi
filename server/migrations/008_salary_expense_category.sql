-- 薪資細項（稅金、保費等）要用專門的分類，跟一般支出分開看
INSERT INTO categories (book_id, name, icon, color, kind, is_fixed, sort)
SELECT b.id, '薪資支出', '扣', 'other', 'expense', true,
       COALESCE((SELECT MAX(sort) + 1 FROM categories c2 WHERE c2.book_id = b.id), 0)
  FROM books b
 WHERE NOT EXISTS (
   SELECT 1 FROM categories c WHERE c.book_id = b.id AND c.kind = 'expense' AND c.name = '薪資支出'
 );
