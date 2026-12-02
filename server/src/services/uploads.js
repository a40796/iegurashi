import { randomUUID } from 'node:crypto';
import { unlink } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import { badRequest } from '../errors.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const uploadsRoot = path.resolve(__dirname, '../../uploads');

const IMAGE_EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const VIDEO_EXT = { 'video/mp4': '.mp4', 'video/webm': '.webm', 'video/quicktime': '.mov' };
const MEDIA_EXT = { ...IMAGE_EXT, ...VIDEO_EXT };

/** 存照片用的 multer 設定：只收常見圖片格式、單檔最多 8MB、檔名用亂數（不信任使用者傳來的檔名） */
export function photoUpload(subdir) {
  const dir = path.join(uploadsRoot, subdir);
  return multer({
    storage: multer.diskStorage({
      destination: dir,
      filename: (_req, file, cb) => cb(null, randomUUID() + (IMAGE_EXT[file.mimetype] || '')),
    }),
    limits: { fileSize: 8 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => cb(IMAGE_EXT[file.mimetype] ? null : badRequest('只接受 JPG / PNG / WEBP 圖片'), !!IMAGE_EXT[file.mimetype]),
  });
}

/** 存照片或影片用的 multer 設定：單檔最多 100MB（影片比照片大很多） */
export function mediaUpload(subdir) {
  const dir = path.join(uploadsRoot, subdir);
  return multer({
    storage: multer.diskStorage({
      destination: dir,
      filename: (_req, file, cb) => cb(null, randomUUID() + (MEDIA_EXT[file.mimetype] || '')),
    }),
    limits: { fileSize: 100 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => cb(MEDIA_EXT[file.mimetype] ? null : badRequest('只接受 JPG / PNG / WEBP 圖片，或 MP4 / WEBM / MOV 影片'), !!MEDIA_EXT[file.mimetype]),
  });
}

/** 依 mimetype 判斷存成圖片還是影片 */
export const mediaType = mimetype => (VIDEO_EXT[mimetype] ? 'video' : 'image');

export const urlFor = (subdir, filename) => `/uploads/${subdir}/${filename}`;

/** 刪除舊照片檔案；檔案不存在就略過 */
export async function removePhoto(urlPath) {
  if (!urlPath) return;
  try {
    await unlink(path.join(uploadsRoot, urlPath.replace(/^\/uploads\//, '')));
  } catch {
    // 檔案本來就不存在，不算錯誤
  }
}
