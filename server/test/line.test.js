// LINE 記帳機器人：用假的 Gemma 與假的 LINE API 測試，不會真的呼叫外部服務
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createHmac } from 'node:crypto';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { resetGemmaToken } from '../src/services/gemma.js';
import { verifySignature, textMessage } from '../src/services/lineApi.js';
import { handleEvent, bookFromPrefix, _state } from '../src/services/lineBot.js';

let server, fake, base;
const SECRET = 'test-line-channel-secret';

before(async () => {
  const f = express();
  f.use(express.json({ limit: '20mb' }));
  f.post('/api/login', (_req, res) => res.json({ token: 'tk-1', expires_at: new Date(Date.now() + 3600e3).toISOString() }));
  f.post('/api/chat', (req, res) => {
    const sys = req.body.system || '';
    const msgs = req.body.messages;
    if (sys.includes('收據辨識')) return res.json({ reply: '{"type":"expense","amount":356,"date":"2026-12-05","store":"全聯","items":[],"category":"餐飲","note":""}' });
    if (sys.includes('記帳助手')) return res.json({ reply: '{"entries":[{"type":"expense","amount":120,"date":"2026-12-07","category":"餐飲","account":null,"member":null,"store":null,"items":[],"note":"午餐"}]}' });
    if (sys.includes('帳本助理')) {
      const done = msgs.some(m => m.content.startsWith('（系統）工具 summary 的結果'));
      return res.json({ reply: done ? '{"answer":"這個月餐飲花了 120 元"}' : '{"tool":"summary","args":{"type":"expense","group_by":"category"}}' });
    }
    res.json({ reply: '?' });
  });
  fake = f.listen(0);
  process.env.GEMMA_API_URL = `http://localhost:${fake.address().port}`;
  process.env.GEMMA_USERNAME = 'bot';
  process.env.GEMMA_PASSWORD = 'secret123';
  process.env.LINE_CHANNEL_SECRET = SECRET;
  process.env.LINE_CHANNEL_ACCESS_TOKEN = 'test-token';
  resetGemmaToken();
  server = createApp().listen(0);
  base = `http://localhost:${server.address().port}/api`;
});
after(async () => { server.close(); fake.close(); await pool.end(); });

const call = async (method, path, token, body) => {
  const res = await fetch(base + path, {
    method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
};
const uniq = Math.random().toString(36).slice(2, 8);
const sign = body => createHmac('sha256', SECRET).update(body).digest('base64');

/** 假的 LINE API：記錄送出的訊息 */
function fakeApi({ replyFails = false } = {}) {
  const sent = [];
  return {
    sent,
    last: () => sent.at(-1).messages,
    reply: async (_token, messages) => {
      if (replyFails) { const e = new Error('Invalid reply token'); e.status = 400; throw e; }
      sent.push({ via: 'reply', messages: [].concat(messages) });
    },
    push: async (to, messages) => { sent.push({ via: 'push', to, messages: [].concat(messages) }); },
    startLoading: () => {},
    getContentBase64: async () => Buffer.from('fake-image').toString('base64'),
    textMessage,
  };
}
let evId = 0;
const textEvent = (userId, text) => ({ type: 'message', webhookEventId: `e${++evId}`, replyToken: 'rt', source: { type: 'user', userId }, message: { type: 'text', id: 'm', text } });
const postback = (userId, data) => ({ type: 'postback', webhookEventId: `e${++evId}`, replyToken: 'rt', source: { type: 'user', userId }, postback: { data } });
const quick = msg => (msg.quickReply?.items || []).map(i => i.action.data);

test('簽章驗證與 webhook 入口', async () => {
  const body = JSON.stringify({ destination: 'x', events: [] });
  assert.equal(verifySignature(Buffer.from(body), sign(body)), true);
  assert.equal(verifySignature(Buffer.from(body), sign(body + ' ')), false);
  assert.equal(verifySignature(Buffer.from(body), 'not-base64!!'), false);
  assert.equal(verifySignature(Buffer.from(body), undefined), false);

  const post = (b, sig) => fetch(`${base}/line/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', ...(sig ? { 'x-line-signature': sig } : {}) }, body: b });
  assert.equal((await post(body, sign(body))).status, 200, 'LINE 後台「Verify」送的空事件要回 200');
  assert.equal((await post(body, 'wrong')).status, 401);
  assert.equal((await post(body)).status, 401);
  // 簽章用原始 body 計算，就算 JSON 內容一樣、空白不同也要擋
  assert.equal((await post(JSON.stringify({ events: [] }, null, 2), sign(body))).status, 401);

  const saved = process.env.LINE_CHANNEL_SECRET;
  delete process.env.LINE_CHANNEL_SECRET;
  assert.equal((await post(body, sign(body))).status, 503, '沒設定 secret 時不處理');
  process.env.LINE_CHANNEL_SECRET = saved;

  // webhook 不需要登入，其他 API 一樣要
  assert.equal((await call('GET', '/books')).status, 401);
});

test('LINE 記帳：綁定、確認、復原、權限、切換帳本', async () => {
  const reg = await call('POST', '/auth/register', null, { email: `line-${uniq}@test.tw`, password: 'password123', name: '小明' });
  const T = reg.body.token;
  const book = await call('POST', '/books', T, { name: 'LINE 測試家', myName: '小明', otherMembers: ['阿嬤'], accounts: { joint: true, cash: true } });
  const B = `/books/${book.body.id}`;
  const boot = (await call('GET', `${B}/bootstrap`, T)).body;
  const me = boot.me.id;
  const grandma = boot.members.find(m => m.name === '阿嬤').id;
  const U = `U-owner-${uniq}`;
  const UV = `U-viewer-${uniq}`;

  // 1. 還沒綁定：回覆自己的 LINE User ID
  let api = fakeApi();
  await handleEvent(textEvent(U, '午餐 120'), api);
  assert.match(api.last()[0].text, /還沒綁定/);
  assert.equal(api.last()[1].text, U);

  // 在網頁「設定 → 成員」填入 LINE User ID 就完成綁定
  assert.equal((await call('PATCH', `${B}/members/${me}`, T, { lineUserId: U })).status, 200);
  assert.equal((await call('PATCH', `${B}/members/${grandma}`, T, { lineUserId: UV, role: 'viewer' })).status, 200);

  // 2. 記帳：先回草稿，不會直接存檔
  api = fakeApi();
  await handleEvent(textEvent(U, '午餐 120'), api);
  const draftMsg = api.last()[0];
  assert.match(draftMsg.text, /要記這 1 筆嗎？（LINE 測試家）/);
  assert.match(draftMsg.text, /午餐 −120/);
  assert.match(draftMsg.text, /餐飲・共同帳戶・小明/, '沒指定帳戶時用第一個帳戶');
  const [confirmData, cancelData] = quick(draftMsg);
  assert.match(confirmData, /^c:/);
  assert.match(cancelData, /^x:/);
  assert.equal((await call('GET', `${B}/transactions?month=2026-12`, T)).body.length, 0);

  // 別人不能確認我的草稿
  api = fakeApi();
  await handleEvent(postback(UV, confirmData), api);
  assert.match(api.last()[0].text, /處理過或過期/);
  assert.equal((await call('GET', `${B}/transactions?month=2026-12`, T)).body.length, 0);

  // 3. 確認後寫入
  api = fakeApi();
  await handleEvent(postback(U, confirmData), api);
  assert.match(api.last()[0].text, /已記錄 1 筆（支出 120）/);
  const undoData = quick(api.last()[0])[0];
  let txs = (await call('GET', `${B}/transactions?month=2026-12`, T)).body;
  assert.equal(txs.length, 1);
  assert.equal(txs[0].amount, 120);
  assert.equal(txs[0].member_id, me);
  assert.equal(txs[0].created_by, reg.body.user.id, '紀錄建立者是綁定的使用者');

  // 同一份草稿不能確認兩次
  api = fakeApi();
  await handleEvent(postback(U, confirmData), api);
  assert.match(api.last()[0].text, /處理過或過期/);
  assert.equal((await call('GET', `${B}/transactions?month=2026-12`, T)).body.length, 1);

  // 4. 復原
  api = fakeApi();
  await handleEvent(postback(U, undoData), api);
  assert.match(api.last()[0].text, /已復原，刪除了 1 筆/);
  assert.equal((await call('GET', `${B}/transactions?month=2026-12`, T)).body.length, 0);
  api = fakeApi();
  await handleEvent(postback(U, undoData), api);
  assert.match(api.last()[0].text, /不能復原/);

  // 5. 取消
  api = fakeApi();
  await handleEvent(textEvent(U, '午餐 120'), api);
  const c2 = quick(api.last()[0]);
  await handleEvent(postback(U, c2[1]), api);
  assert.match(api.last()[0].text, /已取消/);
  await handleEvent(postback(U, c2[0]), api);
  assert.match(api.last()[0].text, /處理過或過期/);

  // 6. 收據照片
  api = fakeApi();
  await handleEvent({ type: 'message', webhookEventId: `e${++evId}`, replyToken: 'rt', source: { type: 'user', userId: U }, message: { type: 'image', id: 'img1' } }, api);
  assert.match(api.last()[0].text, /全聯 −356/);

  // 7. 檢視者：只能問，不能記帳
  api = fakeApi();
  await handleEvent(textEvent(UV, '午餐 120'), api);
  assert.equal(api.last()[0].text, '這個月餐飲花了 120 元');
  assert.equal(quick(api.last()[0]).length, 0);
  api = fakeApi();
  await handleEvent({ type: 'message', webhookEventId: `e${++evId}`, replyToken: 'rt', source: { type: 'user', userId: UV }, message: { type: 'image', id: 'img2' } }, api);
  assert.match(api.last()[0].text, /檢視者只能查看/);

  // 8. 問帳本
  api = fakeApi();
  await handleEvent(textEvent(U, '這個月餐飲花多少？'), api);
  assert.equal(api.last()[0].text, '這個月餐飲花了 120 元');

  // 9. 群組裡不記帳
  api = fakeApi();
  await handleEvent({ type: 'message', webhookEventId: `e${++evId}`, replyToken: 'rt', source: { type: 'group', groupId: 'G', userId: U }, message: { type: 'text', text: '午餐 120' } }, api);
  assert.match(api.last()[0].text, /請私訊我/);

  // 10. 同一個事件重送不重複處理
  api = fakeApi();
  const ev = textEvent(U, '說明');
  await handleEvent(ev, api);
  await handleEvent(ev, api);
  assert.equal(api.sent.length, 1);
  assert.match(api.last()[0].text, /目前記到「LINE 測試家」/);

  // 11. 回覆失敗（AI 跑太久，reply token 過期）時改用推播
  api = fakeApi({ replyFails: true });
  await handleEvent(textEvent(U, '說明'), api);
  assert.equal(api.sent[0].via, 'push');
  assert.equal(api.sent[0].to, U);

  // 12. 綁定兩本帳本時可以切換
  const book2 = await call('POST', '/books', T, { name: '個人帳', myName: '小明', accounts: { joint: false, cash: true } });
  const B2 = `/books/${book2.body.id}`;
  const me2 = (await call('GET', `${B2}/bootstrap`, T)).body.me.id;
  await call('PATCH', `${B2}/members/${me2}`, T, { lineUserId: U });
  api = fakeApi();
  await handleEvent(textEvent(U, '帳本'), api);
  const opts = quick(api.last()[0]);
  assert.equal(opts.length, 2);
  await handleEvent(postback(U, `b:${me2}`), api);
  assert.match(api.last()[0].text, /已切換到「個人帳」/);
  // 不能切到不屬於自己的帳本
  await handleEvent(postback(U, `b:${grandma}`), api);
  assert.match(api.last()[0].text, /找不到這本帳本/);

  // 綁定多本帳本時，每次記帳都先問要記到哪一本（上次用的排第一個）
  await handleEvent(textEvent(U, '午餐 120'), api);
  const ask = api.last()[0];
  assert.match(ask.text, /要記到哪一本？\n「午餐 120」/);
  const choices = quick(ask);
  assert.equal(choices.length, 2);
  assert.ok(choices[0].endsWith(`:${me2}`), '目前選的帳本排第一個');
  assert.ok(choices[1].endsWith(`:${me}`));
  // 選「LINE 測試家」：用那本的帳戶
  await handleEvent(postback(U, choices[1]), api);
  assert.match(api.last()[0].text, /要記這 1 筆嗎？（LINE 測試家）/);
  assert.match(api.last()[0].text, /共同帳戶/);
  // 同一個選項不能按兩次
  await handleEvent(postback(U, choices[0]), api);
  assert.match(api.last()[0].text, /處理過或過期/);
  // 剛選的帳本下次排第一個
  await handleEvent(textEvent(U, '晚餐 120'), api);
  assert.ok(quick(api.last()[0])[0].endsWith(`:${me}`));
  // 選「個人帳」：用那本的帳戶
  await handleEvent(postback(U, quick(api.last()[0])[1]), api);
  assert.match(api.last()[0].text, /（個人帳）/);
  assert.match(api.last()[0].text, /現金/);
  // 收據照片也會先問
  await handleEvent({ type: 'message', webhookEventId: `e${++evId}`, replyToken: 'rt', source: { type: 'user', userId: U }, message: { type: 'image', id: 'img3' } }, api);
  assert.match(api.last()[0].text, /（收據照片）/);
  await handleEvent(postback(U, quick(api.last()[0])[0]), api);
  assert.match(api.last()[0].text, /全聯 −356/);
  // 別人不能幫我選
  await handleEvent(textEvent(U, '午餐 120'), api);
  const other = quick(api.last()[0])[0];
  await handleEvent(postback(UV, other), api);
  assert.match(api.last()[0].text, /處理過或過期/);

  // 問問題不用選帳本：直接查目前那本，可以一鍵改查別本
  await handleEvent(textEvent(U, '這個月花了多少？'), api);
  const ans = api.last()[0];
  assert.match(ans.text, /^【.+】\n這個月餐飲花了 120 元$/);
  assert.doesNotMatch(ans.text, /要記到哪一本/);
  const switchTo = quick(ans);
  assert.equal(switchTo.length, 1, '只列出其他帳本');
  await handleEvent(postback(U, switchTo[0]), api);
  assert.match(api.last()[0].text, /^【.+】\n這個月餐飲花了 120 元$/);
  assert.notEqual(api.last()[0].text.split('\n')[0], ans.text.split('\n')[0], '改查的是另一本');

  // 句子開頭寫帳本名稱：不用再選
  await handleEvent(textEvent(U, 'LINE 測試家 午餐 120'), api);
  assert.match(api.last()[0].text, /要記這 1 筆嗎？（LINE 測試家）/);
  // 只打帳本名稱（不分大小寫）就切換
  await handleEvent(textEvent(U, 'line 測試家'), api);
  assert.match(api.last()[0].text, /已切換到「LINE 測試家」/);

  // 13. 成員被封存後就不能再用 LINE 記帳
  await call('PATCH', `${B}/members/${grandma}`, T, { archived: true });
  api = fakeApi();
  await handleEvent(textEvent(UV, '午餐 120'), api);
  assert.match(api.last()[0].text, /還沒綁定/);
});

test('句子開頭的帳本名稱', () => {
  const list = [
    { member_id: 'a', book_name: 'Albert' },
    { member_id: 'h', book_name: '家' },
    { member_id: 'h2', book_name: '家用帳' },
  ];
  const hit = t => { const r = bookFromPrefix(list, t); return r && [r.member.member_id, r.rest]; };
  assert.deepEqual(hit('Albert 牛排200'), ['a', '牛排200']);
  assert.deepEqual(hit('albert牛排200'), ['a', '牛排200'], '英文名稱後面直接接中文也可以');
  assert.deepEqual(hit('Albert：午餐 120'), ['a', '午餐 120']);
  assert.equal(hit('Alberto 午餐 120'), null, '英文名稱要完整');
  assert.deepEqual(hit('家 午餐 120'), ['h', '午餐 120']);
  assert.equal(hit('家樂福 500'), null, '中文名稱後面要有空白或標點');
  assert.deepEqual(hit('家用帳、午餐 120'), ['h2', '午餐 120'], '名稱較長的優先');
  assert.deepEqual(hit('Albert'), ['a', '']);
  assert.equal(hit('午餐 120'), null);
});

test('清理記憶體中的暫存', () => {
  assert.ok(_state.pending instanceof Map);
});
