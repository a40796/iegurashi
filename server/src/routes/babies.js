import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { ah, badRequest, notFound } from '../errors.js';
import { requireRole } from '../bookAccess.js';
import { name, date, color } from '../validate.js';
import { photoUpload, mediaUpload, mediaType, urlFor, removePhoto } from '../services/uploads.js';

const r = Router({ mergeParams: true });
const upload = photoUpload('growth');
const media = mediaUpload('growth');

async function checkBaby(bookId, babyId) {
  const b = await query('SELECT 1 FROM babies WHERE id = $1 AND book_id = $2', [babyId, bookId]);
  if (!b.rowCount) throw notFound('找不到寶寶');
}

r.get('/', ah(async (req, res) => {
  const { rows } = await query('SELECT * FROM babies WHERE book_id = $1 ORDER BY birth_date', [req.bookId]);
  res.json(rows);
}));

r.post('/', requireRole('editor'), upload.single('photo'), ah(async (req, res) => {
  const b = z.object({ name, birthDate: date, color: color.default('baby') }).parse(req.body);
  const photoPath = req.file ? urlFor('growth', req.file.filename) : null;
  const { rows } = await query(
    'INSERT INTO babies (book_id, name, birth_date, color, photo_path) VALUES ($1,$2,$3,$4,$5) RETURNING *',
    [req.bookId, b.name, b.birthDate, b.color, photoPath]);
  res.status(201).json(rows[0]);
}));

r.patch('/:id', requireRole('editor'), upload.single('photo'), ah(async (req, res) => {
  const b = z.object({ name, birthDate: date, color }).partial().parse(req.body);
  const cur = await query('SELECT * FROM babies WHERE id = $1 AND book_id = $2', [req.params.id, req.bookId]);
  if (!cur.rowCount) throw notFound('找不到寶寶');
  const baby = cur.rows[0];
  let photoPath = baby.photo_path;
  if (req.file) {
    await removePhoto(baby.photo_path);
    photoPath = urlFor('growth', req.file.filename);
  }
  const { rows } = await query(
    'UPDATE babies SET name=$1, birth_date=$2, color=$3, photo_path=$4 WHERE id = $5 AND book_id = $6 RETURNING *',
    [b.name ?? baby.name, b.birthDate ?? baby.birth_date, b.color ?? baby.color, photoPath, req.params.id, req.bookId]);
  res.json(rows[0]);
}));

/** 刪除寶寶會連同所有成長紀錄與照片一起刪掉，比較重，限管理者 */
r.delete('/:id', requireRole('owner'), ah(async (req, res) => {
  const cur = await query('SELECT * FROM babies WHERE id = $1 AND book_id = $2', [req.params.id, req.bookId]);
  if (!cur.rowCount) throw notFound('找不到寶寶');
  const evs = await query('SELECT media_path FROM baby_events WHERE baby_id = $1 AND media_path IS NOT NULL', [req.params.id]);
  await query('DELETE FROM babies WHERE id = $1', [req.params.id]);
  await Promise.all([removePhoto(cur.rows[0].photo_path), ...evs.rows.map(e => removePhoto(e.media_path))]);
  res.status(204).end();
}));

// ── 成長時間軸：量身高體重、打疫苗、里程碑，都在同一條時間軸上 ──

const eventInput = z.object({
  type: z.enum(['measurement', 'vaccine', 'milestone']),
  date,
  title: z.string().trim().max(60).default(''),
  note: z.string().trim().max(300).default(''),
  heightCm: z.coerce.number().positive().max(999).optional(),
  weightKg: z.coerce.number().positive().max(999).optional(),
  headCm: z.coerce.number().positive().max(999).optional(),
});
const cols = b => [b.type, b.date, b.title, b.note, b.heightCm ?? null, b.weightKg ?? null, b.headCm ?? null];

r.get('/:babyId/events', ah(async (req, res) => {
  await checkBaby(req.bookId, req.params.babyId);
  const { rows } = await query('SELECT * FROM baby_events WHERE baby_id = $1 ORDER BY date, created_at', [req.params.babyId]);
  res.json(rows);
}));

r.post('/:babyId/events', requireRole('editor'), media.single('media'), ah(async (req, res) => {
  await checkBaby(req.bookId, req.params.babyId);
  const b = eventInput.parse(req.body);
  if (b.type === 'vaccine' && !b.title) throw badRequest('請輸入疫苗名稱');
  if (b.type === 'milestone' && !b.title) throw badRequest('請輸入里程碑標題');
  const mediaPath = req.file ? urlFor('growth', req.file.filename) : null;
  const mediaKind = req.file ? mediaType(req.file.mimetype) : 'image';
  const { rows } = await query(
    `INSERT INTO baby_events (baby_id, type, date, title, note, height_cm, weight_kg, head_cm, media_path, media_type)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
    [req.params.babyId, ...cols(b), mediaPath, mediaKind]);
  res.status(201).json(rows[0]);
}));

r.patch('/:babyId/events/:id', requireRole('editor'), media.single('media'), ah(async (req, res) => {
  await checkBaby(req.bookId, req.params.babyId);
  const b = eventInput.partial().extend({ removePhoto: z.coerce.boolean().optional() }).parse(req.body);
  const cur = await query('SELECT * FROM baby_events WHERE id = $1 AND baby_id = $2', [req.params.id, req.params.babyId]);
  if (!cur.rowCount) throw notFound('找不到紀錄');
  const ev = cur.rows[0];
  let mediaPath = ev.media_path;
  let mediaKind = ev.media_type;
  if (req.file) {
    await removePhoto(ev.media_path);
    mediaPath = urlFor('growth', req.file.filename);
    mediaKind = mediaType(req.file.mimetype);
  } else if (b.removePhoto) {
    await removePhoto(ev.media_path);
    mediaPath = null;
    mediaKind = 'image';
  }
  const { rows } = await query(
    `UPDATE baby_events SET type=$1, date=$2, title=$3, note=$4, height_cm=$5, weight_kg=$6, head_cm=$7, media_path=$8, media_type=$9
      WHERE id = $10 AND baby_id = $11 RETURNING *`,
    [
      b.type ?? ev.type, b.date ?? ev.date, b.title ?? ev.title, b.note ?? ev.note,
      b.heightCm ?? ev.height_cm, b.weightKg ?? ev.weight_kg, b.headCm ?? ev.head_cm,
      mediaPath, mediaKind, req.params.id, req.params.babyId,
    ]);
  res.json(rows[0]);
}));

r.delete('/:babyId/events/:id', requireRole('editor'), ah(async (req, res) => {
  await checkBaby(req.bookId, req.params.babyId);
  const d = await query('DELETE FROM baby_events WHERE id = $1 AND baby_id = $2 RETURNING media_path', [req.params.id, req.params.babyId]);
  if (!d.rowCount) throw notFound('找不到紀錄');
  await removePhoto(d.rows[0].media_path);
  res.status(204).end();
}));

export default r;
