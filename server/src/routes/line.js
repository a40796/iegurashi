import { lineEnabled, verifySignature } from '../services/lineApi.js';
import { handleEvent } from '../services/lineBot.js';

/**
 * POST /api/line/webhook
 * 需要原始 body 驗證簽章，所以在 app.js 用 express.raw 掛在 express.json 之前。
 * 先回 200 給 LINE，再在背景處理（AI 可能要跑好幾秒）。
 */
export function lineWebhook(req, res) {
  if (!lineEnabled()) return res.status(503).json({ error: 'LINE 尚未設定：請在 .env 填入 LINE_CHANNEL_SECRET 與 LINE_CHANNEL_ACCESS_TOKEN' });
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
  if (!verifySignature(raw, req.get('x-line-signature'))) return res.status(401).json({ error: '簽章不正確' });
  let payload;
  try { payload = JSON.parse(raw.toString('utf8')); } catch { return res.status(400).json({ error: '格式不正確' }); }
  res.status(200).json({ ok: true });
  for (const ev of payload.events || []) {
    handleEvent(ev).catch(e => console.error('LINE 事件處理失敗', e));
  }
}
