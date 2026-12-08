// LINE Messaging API 的最小封裝：簽章驗證、回覆、推播、載入動畫、下載圖片
import { createHmac, timingSafeEqual } from 'node:crypto';

const API = 'https://api.line.me/v2/bot';
const DATA_API = 'https://api-data.line.me/v2/bot';
const token = () => process.env.LINE_CHANNEL_ACCESS_TOKEN || '';

export const lineEnabled = () => !!(process.env.LINE_CHANNEL_SECRET && token());

/** 驗證 webhook 是 LINE 送來的：用 Channel secret 對原始 body 做 HMAC-SHA256，跟 x-line-signature 比對 */
export function verifySignature(rawBody, signature, secret = process.env.LINE_CHANNEL_SECRET) {
  if (!secret || !signature || !rawBody) return false;
  const expected = createHmac('sha256', secret).update(rawBody).digest();
  let given;
  try { given = Buffer.from(String(signature), 'base64'); } catch { return false; }
  return given.length === expected.length && timingSafeEqual(given, expected);
}

async function call(url, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token()}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    const err = new Error(`LINE API ${res.status} ${text}`);
    err.status = res.status;
    throw err;
  }
  return res;
}

/** 回覆訊息（免費、不佔推播額度）；reply token 只能用一次且有時效 */
export const reply = (replyToken, messages) => call(`${API}/message/reply`, { replyToken, messages: [].concat(messages).slice(0, 5) });

/** 主動推播（會佔用 LINE 官方帳號的每月訊息額度，只在回覆失敗時當備援） */
export const push = (to, messages) => call(`${API}/message/push`, { to, messages: [].concat(messages).slice(0, 5) });

/** 在一對一聊天顯示「輸入中」動畫，AI 處理比較久時讓使用者知道有在跑 */
export const startLoading = (chatId, seconds = 60) =>
  call(`${API}/chat/loading/start`, { chatId, loadingSeconds: Math.min(60, Math.max(5, Math.round(seconds / 5) * 5)) }).catch(() => {});

/** 下載使用者傳來的圖片，回傳 base64（不含 data: 前綴） */
export async function getContentBase64(messageId) {
  const res = await fetch(`${DATA_API}/message/${encodeURIComponent(messageId)}/content`, {
    headers: { authorization: `Bearer ${token()}` },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`下載圖片失敗 ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > 8 * 1024 * 1024) throw new Error('圖片太大');
  return buf.toString('base64');
}

/** 文字訊息（可附快速回覆按鈕）。LINE 單則文字上限 5000 字 */
export function textMessage(text, quickReplies = []) {
  const msg = { type: 'text', text: String(text).slice(0, 4900) };
  if (quickReplies.length) {
    msg.quickReply = {
      items: quickReplies.slice(0, 13).map(q => ({
        type: 'action',
        action: q.data
          ? { type: 'postback', label: q.label.slice(0, 20), data: q.data, displayText: q.displayText || q.label }
          : { type: 'message', label: q.label.slice(0, 20), text: q.text || q.label },
      })),
    };
  }
  return msg;
}
