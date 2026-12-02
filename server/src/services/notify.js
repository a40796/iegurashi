const LINE_PUSH_URL = 'https://api.line.me/v2/bot/message/push';

/**
 * 推播一則文字訊息給指定的 LINE 使用者。沒設定 LINE_CHANNEL_ACCESS_TOKEN 或沒有 lineUserId 時直接略過，
 * 讓提醒功能在還沒接 LINE 的環境下也能正常運作（只是不會真的送出）。
 */
export async function sendLineMessage(lineUserId, text) {
  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  if (!token || !lineUserId) return false;
  try {
    const res = await fetch(LINE_PUSH_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ to: lineUserId, messages: [{ type: 'text', text }] }),
    });
    if (!res.ok) console.error('LINE 推播失敗', res.status, await res.text());
    return res.ok;
  } catch (e) {
    console.error('LINE 推播失敗', e.message);
    return false;
  }
}
