import { ZodError } from 'zod';

export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}
export const badRequest = (msg, details) => new HttpError(400, msg, details);
export const forbidden = (msg = '沒有權限') => new HttpError(403, msg);
export const notFound = (msg = '找不到資料') => new HttpError(404, msg);
export const conflict = (msg, details) => new HttpError(409, msg, details);

/** 包裝 async route，錯誤交給 errorHandler */
export const ah = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export function errorHandler(err, req, res, _next) {
  if (err.name === 'MulterError') {
    return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? '圖片太大，最多 8MB' : '圖片上傳失敗' });
  }
  if (err instanceof ZodError) {
    return res.status(400).json({
      error: '資料格式不正確',
      details: err.issues.map(i => ({ path: i.path.join('.'), message: i.message })),
    });
  }
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, details: err.details });
  }
  // PostgreSQL 錯誤碼
  if (err.code === '23503' || err.code === '23001') {
    return res.status(409).json({ error: '這筆資料還有其他紀錄在使用，不能刪除。可以改用「封存」' });
  }
  if (err.code === '23505') {
    return res.status(409).json({ error: '名稱重複，請換一個名稱' });
  }
  if (err.code === '23514') {
    return res.status(400).json({ error: '資料不符合規則', details: err.constraint });
  }
  console.error(err);
  res.status(500).json({ error: '伺服器發生錯誤' });
}
