// AI 記帳：用假的 kotonoha 伺服器測試，不需要真的 Gemma
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { resetGemmaToken, extractJson } from '../src/services/gemma.js';
import { normalizeDate, looksLikeQuestion, splitEntries } from '../src/services/aiLedger.js';

let server, fake, base;
const seen = []; // 假 AI 收到的請求
let loginCount = 0;

before(async () => {
  // 假的 kotonoha：/api/login 發 token，/api/chat 依系統提示回固定 JSON
  const f = express();
  f.use(express.json({ limit: '20mb' }));
  f.post('/api/login', (req, res) => {
    loginCount++;
    if (req.body.username !== 'bot' || req.body.password !== 'secret123') return res.status(401).json({ error: { code: 'invalid_credentials' } });
    res.json({ token: 'tk-' + loginCount, expires_at: new Date(Date.now() + 3600e3).toISOString() });
  });
  f.post('/api/chat', (req, res) => {
    if (!String(req.headers.authorization).startsWith('Bearer tk-')) return res.status(401).json({ error: { code: 'invalid_token' } });
    seen.push(req.body);
    const sys = req.body.system || '';
    const msgs = req.body.messages;
    const lastUser = msgs[msgs.length - 1].content;
    if (sys.includes('收據辨識')) {
      return res.json({ reply: '```json\n{"type":"expense","amount":"NT$356","date":"115/12/05","store":"全聯福利中心","items":[{"name":"鮮乳","qty":1,"price":96},{"name":"雞蛋","qty":1,"price":260}],"category":"餐飲","account":null,"member":null,"note":""}\n```' });
    }
    if (sys.includes('記帳助手')) {
      // 模擬真實 gemma4 的毛病：多筆只回第一筆、店家留空（店家寫在備註裡）
      if (lastUser.startsWith('昨天全聯買菜 486、午餐 150')) return res.json({ reply: '{"entries":[{"type":"expense","amount":486,"date":"2026-12-06","category":"餐飲","store":null,"note":"全聯買菜"}]}' });
      if (lastUser === '昨天全聯買菜 486') return res.json({ reply: '{"entries":[{"type":"expense","amount":486,"date":"2026-12-06","category":"餐飲","store":null,"note":"全聯買菜"}]}' });
      if (lastUser === '昨天 午餐 150') return res.json({ reply: '{"type":"expense","amount":150,"date":"2026-12-06","category":"餐飲","note":"午餐"}' });
      if (lastUser.includes('早餐')) return res.json({ reply: '{"entries":[{"type":"expense","amount":60,"date":"2026-12-07","category":"餐飲","store":"7-11","note":"7-11早餐"},{"type":"expense","amount":35,"date":"2026-12-07","category":"交通","store":null,"note":"捷運"}]}' });
      if (lastUser.includes('全聯')) return res.json({ reply: '{"entries":[{"type":"expense","amount":856,"date":"2026-12-06","category":"居家","account":"現金","member":"小華","store":"全聯","items":[],"note":"買菜"}]}' });
      return res.json({ reply: '{"type":"expense","amount":120,"date":"2026-12-07","category":"餐費","account":null,"member":null,"store":null,"items":[],"note":"午餐"}' });
    }
    if (sys.includes('帳本助理')) {
      const toolResult = msgs.find(m => m.content.startsWith('（系統）工具 summary 的結果'));
      if (!toolResult) return res.json({ reply: '{"tool":"summary","args":{"from":"2026-10-01","to":"2026-10-31","type":"expense","group_by":"category"}}' });
      const data = extractJson(toolResult.content);
      const top = data.rows[0];
      return res.json({ reply: JSON.stringify({ answer: `10 月最花錢的是${top.name}，共 ${top.total} 元` }) });
    }
    res.json({ reply: '?' });
  });
  fake = f.listen(0);
  process.env.GEMMA_API_URL = `http://localhost:${fake.address().port}`;
  process.env.GEMMA_USERNAME = 'bot';
  process.env.GEMMA_PASSWORD = 'secret123';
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

test('工具函式：日期、JSON 擷取、問句判斷', () => {
  assert.equal(normalizeDate('115/12/05'), '2026-12-05');
  assert.equal(normalizeDate('2026/1/9'), '2026-01-09');
  assert.equal(normalizeDate('2026-02-30'), null);
  assert.equal(normalizeDate('昨天'), null);
  assert.deepEqual(extractJson('好的：```json\n{"a":{"b":"}"}}\n```'), { a: { b: '}' } });
  assert.equal(extractJson('沒有 JSON'), null);
  assert.equal(looksLikeQuestion('午餐 120 元'), false);
  assert.equal(looksLikeQuestion('昨天全聯買菜 856'), false);
  assert.equal(looksLikeQuestion('這個月餐費花多少'), true);
  assert.equal(looksLikeQuestion('哪類最花錢'), true);
  assert.deepEqual(splitEntries('昨天全聯買菜 486、午餐 150'), ['昨天全聯買菜 486', '昨天 午餐 150']);
  assert.deepEqual(splitEntries('午餐 120 元'), ['午餐 120 元']);
  assert.deepEqual(splitEntries('早餐 60 還有 捷運 35'), ['早餐 60', '捷運 35']);
});

test('AI 記帳：一句話記帳、帳本問答、收據辨識、權限', async () => {
  const reg = await call('POST', '/auth/register', null, { email: `ai-${uniq}@test.tw`, password: 'password123', name: '小明' });
  const T = reg.body.token;
  const book = await call('POST', '/books', T, { name: 'AI 測試家', myName: '小明', otherMembers: ['小華'], accounts: { joint: true, cash: true } });
  const B = `/books/${book.body.id}`;
  const boot = (await call('GET', `${B}/bootstrap`, T)).body;
  const cat = n => boot.categories.find(c => c.name === n).id;
  const acc = n => boot.accounts.find(a => a.name === n).id;

  assert.deepEqual((await call('GET', `${B}/ai/status`, T)).body, { enabled: true });

  // 1. 聊天記帳：模型給了不存在的分類「餐費」，要對應到最接近的「餐飲」
  let r = await call('POST', `${B}/ai/parse`, T, { text: '午餐 120 元' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.drafts.length, 1);
  const p = r.body.drafts[0];
  assert.equal(p.amount, 120);
  assert.equal(p.categoryId, cat('餐飲'));
  assert.equal(p.memberId, boot.me.id);
  assert.equal(p.note, '午餐');
  assert.equal(p.accountId, null);
  assert.equal(seen.at(-1).web_search, false, '記帳不應該上網搜尋');
  assert.ok(!JSON.stringify(seen.at(-1)).includes('secret123'), '帳密不能送進對話內容');

  // 草稿不會自動存檔
  assert.equal((await call('GET', `${B}/transactions?month=2026-12`, T)).body.length, 0);

  // 聊天框自動判斷為記帳，帳戶、成員、店家都對應到
  // 一句多筆：模型只回一筆時，逐段重問，日期詞套用到後面；店家從備註補回來
  r = await call('POST', `${B}/ai/parse`, T, { text: '昨天全聯買菜 486、午餐 150' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.drafts.map(x => [x.amount, x.date, x.store, x.note]), [
    [486, '2026-12-06', '全聯', '全聯 買菜'],
    [150, '2026-12-06', null, '午餐'],
  ]);
  // 模型自己就回多筆時直接用
  r = await call('POST', `${B}/ai/message`, T, { text: '7-11 早餐 60、捷運 35' });
  assert.equal(r.body.kind, 'drafts');
  assert.deepEqual(r.body.drafts.map(x => [x.amount, x.store, x.note, x.categoryId]), [
    [60, '7-11', '7-11 早餐', cat('餐飲')],
    [35, null, '捷運', cat('交通')],
  ]);

  r = await call('POST', `${B}/ai/message`, T, { text: '昨天全聯買菜 856 用現金 小華付的' });
  assert.equal(r.body.kind, 'drafts');
  assert.equal(r.body.drafts.length, 1);
  r.body.draft = r.body.drafts[0];
  assert.equal(r.body.draft.amount, 856);
  assert.equal(r.body.draft.accountId, acc('現金'));
  assert.equal(r.body.draft.memberId, boot.members.find(m => m.name === '小華').id);
  assert.equal(r.body.draft.note, '全聯 買菜');

  // 確認後用一般 API 存檔
  const d = r.body.draft;
  r = await call('POST', `${B}/transactions`, T, { type: d.type, amount: d.amount, categoryId: d.categoryId, accountId: d.accountId, memberId: d.memberId, date: '2026-10-06', note: d.note });
  assert.equal(r.status, 201);
  await call('POST', `${B}/transactions`, T, { type: 'expense', amount: 300, categoryId: cat('餐飲'), accountId: acc('現金'), date: '2026-10-07', note: '晚餐' });

  // 2. 帳本問答：模型先呼叫 summary 工具，再用工具結果回答
  r = await call('POST', `${B}/ai/message`, T, { text: '10 月哪類最花錢？' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.kind, 'answer');
  assert.equal(r.body.calls[0].tool, 'summary');
  assert.equal(r.body.calls[0].result.total, 1156);
  assert.equal(r.body.calls[0].result.rows[0].name, '居家');
  assert.match(r.body.answer, /居家，共 856 元/);

  // 3. 收據：民國年換算、金額去掉幣別、品項寫進備註、圖片以 base64 傳給 AI
  const form = new FormData();
  form.append('photo', new Blob([Buffer.from('fake-jpeg-bytes')], { type: 'image/jpeg' }), 'r.jpg');
  let res = await fetch(`${base}${B}/ai/receipt`, { method: 'POST', headers: { authorization: `Bearer ${T}` }, body: form });
  const rc = await res.json();
  assert.equal(res.status, 200, JSON.stringify(rc));
  assert.equal(rc.amount, 356);
  assert.equal(rc.date, '2026-12-05');
  assert.equal(rc.store, '全聯福利中心');
  assert.equal(rc.items.length, 2);
  assert.equal(rc.note, '全聯福利中心 鮮乳、雞蛋');
  assert.deepEqual(seen.at(-1).messages[0].images, [Buffer.from('fake-jpeg-bytes').toString('base64')]);

  // 非圖片檔案會被拒絕
  const bad = new FormData();
  bad.append('photo', new Blob(['x'], { type: 'text/plain' }), 'a.txt');
  res = await fetch(`${base}${B}/ai/receipt`, { method: 'POST', headers: { authorization: `Bearer ${T}` }, body: bad });
  assert.equal(res.status, 400);

  // 不是成員不能用
  const other = await call('POST', '/auth/register', null, { email: `ai2-${uniq}@test.tw`, password: 'password123', name: '路人' });
  assert.equal((await call('POST', `${B}/ai/ask`, other.body.token, { question: '花多少' })).status, 404);

  // 4. token 失效時自動重新登入
  const before = loginCount;
  resetGemmaToken();
  assert.equal((await call('POST', `${B}/ai/parse`, T, { text: '午餐 120 元' })).status, 200);
  assert.equal(loginCount, before + 1);
});

test('AI 未設定時回 503', async () => {
  const saved = process.env.GEMMA_API_URL;
  delete process.env.GEMMA_API_URL;
  try {
    const reg = await call('POST', '/auth/register', null, { email: `ai3-${uniq}@test.tw`, password: 'password123', name: '小美' });
    const book = await call('POST', '/books', reg.body.token, { name: '家', myName: '小美' });
    const B = `/books/${book.body.id}`;
    assert.deepEqual((await call('GET', `${B}/ai/status`, reg.body.token)).body, { enabled: false });
    assert.equal((await call('POST', `${B}/ai/parse`, reg.body.token, { text: '午餐 120' })).status, 503);
  } finally {
    process.env.GEMMA_API_URL = saved;
  }
});
