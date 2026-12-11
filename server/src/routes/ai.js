import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { ah, badRequest } from '../errors.js';
import { requireRole } from '../bookAccess.js';
import { aiEnabled } from '../services/gemma.js';
import { parseEntries, askLedger, readReceipt, looksLikeQuestion, looksLikeOtherAction } from '../services/aiLedger.js';

const r = Router({ mergeParams: true });

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
// 收據照片只在記憶體裡轉成 base64 送給 AI，不存到硬碟
const receiptUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(IMAGE_TYPES.includes(file.mimetype) ? null : badRequest('只接受 JPG / PNG / WEBP 圖片'), IMAGE_TYPES.includes(file.mimetype)),
});

const text = z.string().trim().min(1, '請輸入內容').max(500);
const history = z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(2000) })).max(20).default([]);

r.get('/status', (_req, res) => res.json({ enabled: aiEnabled() }));

/** 一句話記帳（可以一次多筆）：回傳草稿，不存檔；使用者確認後用 POST /transactions 存 */
r.post('/parse', requireRole('editor'), ah(async (req, res) => {
  const body = z.object({ text }).parse(req.body);
  res.json({ drafts: await parseEntries({ bookId: req.bookId, memberId: req.member.id, text: body.text }) });
}));

/** 問帳本問題：模型透過工具查詢這本帳本後回答 */
r.post('/ask', ah(async (req, res) => {
  const body = z.object({ question: text, history }).parse(req.body);
  res.json(await askLedger({ bookId: req.bookId, question: body.question, history: body.history, baseCurrency: req.member.base_currency }));
}));

/** 聊天框：自動判斷是記帳、問其他頁面的資料，還是單純提問 */
r.post('/message', ah(async (req, res) => {
  const body = z.object({ text, history }).parse(req.body);
  const canEdit = req.member.role !== 'viewer';
  if (!looksLikeQuestion(body.text) && !looksLikeOtherAction(body.text) && canEdit) {
    try {
      const drafts = await parseEntries({ bookId: req.bookId, memberId: req.member.id, text: body.text });
      return res.json({ kind: 'drafts', drafts });
    } catch (e) {
      if (e.status !== 400) throw e; // 解析不出金額時當成問題處理
    }
  }
  const out = await askLedger({ bookId: req.bookId, question: body.text, history: body.history, baseCurrency: req.member.base_currency });
  // 沒有編輯權限時，不提供可以新增/修改資料的動作草稿，只留文字回答
  if (out.actionDraft && !canEdit) return res.json({ kind: 'answer', answer: out.answer, calls: out.calls });
  res.json({ kind: out.actionDraft ? 'action' : 'answer', ...out });
}));

/** 收據／發票照片辨識：回傳草稿，不存檔 */
r.post('/receipt', requireRole('editor'), receiptUpload.single('photo'), ah(async (req, res) => {
  if (!req.file) throw badRequest('請上傳收據照片（欄位名稱 photo）');
  res.json(await readReceipt({ bookId: req.bookId, memberId: req.member.id, imageBase64: req.file.buffer.toString('base64') }));
}));

export default r;
