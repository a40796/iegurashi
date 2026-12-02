-- 成長時間軸的附件從只能放照片，改成可以放照片或影片
ALTER TABLE baby_events RENAME COLUMN photo_path TO media_path;
ALTER TABLE baby_events ADD COLUMN media_type TEXT NOT NULL DEFAULT 'image' CHECK (media_type IN ('image', 'video'));
