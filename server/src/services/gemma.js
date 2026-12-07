// 呼叫自架的 Gemma API（言の葉 kotonoha，https://github.com/a40796/gemma-api）
// 帳密只放在後端 .env，前端永遠拿不到；token 快取在記憶體，過期或 401 時自動重新登入
import { HttpError } from '../errors.js';

const cfg = () => ({
  url: (process.env.GEMMA_API_URL || '').replace(/\/$/, ''),
  username: process.env.GEMMA_USERNAME || '',
  password: process.env.GEMMA_PASSWORD || '',
  model: process.env.GEMMA_MODEL || '',
  timeoutMs: Number(process.env.GEMMA_TIMEOUT_MS) || 120000,
});

export const aiEnabled = () => {
  const c = cfg();
  return !!(c.url && c.username && c.password);
};

let cached = null; // { token, exp }
let pendingLogin = null;

async function login() {
  const c = cfg();
  const r = await fetch(`${c.url}/api/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: c.username, password: c.password }),
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw new HttpError(502, 'AI 服務登入失敗，請檢查 GEMMA_USERNAME / GEMMA_PASSWORD');
  const j = await r.json();
  const exp = j.expires_at ? Date.parse(j.expires_at) : Date.now() + 50 * 60 * 1000;
  cached = { token: j.token, exp };
  return cached.token;
}

async function token(force = false) {
  if (!force && cached && cached.exp - Date.now() > 60 * 1000) return cached.token;
  pendingLogin ||= login().finally(() => { pendingLogin = null; });
  return pendingLogin;
}

/** 測試用：清掉快取的 token */
export function resetGemmaToken() { cached = null; }

/**
 * 送一次對話給 Gemma，回傳模型的文字回答
 * @param {object} p
 * @param {string} [p.system]   額外的系統提示
 * @param {{role:string, content:string, images?:string[]}[]} p.messages  images 是 base64（不含 data: 前綴）
 * @param {'json'|object} [p.format]  要求模型輸出 JSON（舊版 kotonoha 會忽略，仍會從文字裡擷取 JSON）
 */
export async function gemmaChat({ system, messages, format, temperature = 0.1 }) {
  if (!aiEnabled()) throw new HttpError(503, 'AI 功能尚未設定，請在伺服器 .env 填入 GEMMA_API_URL、GEMMA_USERNAME、GEMMA_PASSWORD');
  const c = cfg();
  const body = {
    messages,
    system,
    web_search: false, // 記帳資料不需要上網
    stream: false,
    think: false,
    options: { temperature },
    ...(c.model ? { model: c.model } : {}),
    ...(format ? { format } : {}),
  };
  const send = async tk => fetch(`${c.url}/api/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${tk}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(c.timeoutMs),
  });
  let r;
  try {
    r = await send(await token());
    if (r.status === 401) r = await send(await token(true));
  } catch (e) {
    if (e instanceof HttpError) throw e;
    if (e.name === 'TimeoutError' || e.name === 'AbortError') throw new HttpError(504, 'AI 回應逾時，請稍後再試');
    throw new HttpError(502, '連不到 AI 服務，請確認 Gemma API 有在執行');
  }
  if (!r.ok) {
    let msg = '';
    try { msg = (await r.json())?.error?.message || ''; } catch { /* 不是 JSON */ }
    if (r.status === 429) throw new HttpError(429, 'AI 請求太頻繁，請稍後再試');
    throw new HttpError(502, `AI 服務回傳錯誤${msg ? `：${msg}` : `（${r.status}）`}`);
  }
  const j = await r.json();
  return String(j.reply ?? '');
}

/** 從模型回答裡取出第一個 JSON 物件（容忍 ```json 區塊或前後多餘文字） */
export function extractJson(text) {
  const s = String(text || '').replace(/```(?:json)?/gi, '');
  const start = s.indexOf('{');
  if (start < 0) return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < s.length; i++) {
    const ch = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) {
      try { return JSON.parse(s.slice(start, i + 1)); } catch { return null; }
    }
  }
  return null;
}
