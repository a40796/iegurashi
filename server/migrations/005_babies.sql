-- 寶寶成長紀錄
CREATE TABLE babies (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id    UUID NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  birth_date DATE NOT NULL,
  color      TEXT NOT NULL DEFAULT 'baby',
  photo_path TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 單一時間軸記錄三種事件：量身高體重、打疫苗、里程碑（第一次會做的事）；
-- 每一筆都可以選填一張照片，天然就是「照片時間軸」
CREATE TABLE baby_events (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  baby_id    UUID NOT NULL REFERENCES babies(id) ON DELETE CASCADE,
  type       TEXT NOT NULL CHECK (type IN ('measurement', 'vaccine', 'milestone')),
  date       DATE NOT NULL,
  title      TEXT NOT NULL DEFAULT '',
  note       TEXT NOT NULL DEFAULT '',
  height_cm  NUMERIC(5,1) CHECK (height_cm IS NULL OR height_cm > 0),
  weight_kg  NUMERIC(5,2) CHECK (weight_kg IS NULL OR weight_kg > 0),
  head_cm    NUMERIC(5,1) CHECK (head_cm IS NULL OR head_cm > 0),
  photo_path TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX baby_events_baby_idx ON baby_events(baby_id, date);
