import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { runDueRecurring } from '../src/jobs/recurring.js';
import { runDueReminders } from '../src/jobs/reminders.js';
import { uploadsRoot } from '../src/services/uploads.js';

let server, base;
before(async () => {
  server = createApp().listen(0);
  base = `http://localhost:${server.address().port}/api`;
});
after(async () => { server.close(); await pool.end(); });

const call = async (method, path, token, body) => {
  const res = await fetch(base + path, {
    method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
};
/** multipart/form-data 請求，給上傳照片的端點用 */
const callForm = async (method, path, token, fields = {}, file = false) => {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v !== undefined) form.append(k, v);
  if (file) {
    const { field = 'photo', name = 'photo.jpg', type = 'image/jpeg', data = 'fake-media-bytes' } = file === true ? {} : file;
    form.append(field, new Blob([data], { type }), name);
  }
  const res = await fetch(base + path, { method, headers: token ? { authorization: `Bearer ${token}` } : {}, body: form });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
};
const uniq = Math.random().toString(36).slice(2, 8);

test('完整流程：註冊、建帳本、記帳、規則、外幣、權限、報表', async () => {
  // 註冊與登入
  const reg = await call('POST', '/auth/register', null, { email: `owner-${uniq}@test.tw`, password: 'password123', name: '小明' });
  assert.equal(reg.status, 201);
  const T = reg.body.token;
  assert.equal((await call('POST', '/auth/login', null, { email: `owner-${uniq}@test.tw`, password: 'wrong' })).status, 401);
  assert.equal((await call('GET', '/books', null)).status, 401);

  // 建帳本
  const book = await call('POST', '/books', T, { name: '測試家', myName: '小明', otherMembers: ['小華'], accounts: { joint: true, salary: true, cash: true } });
  assert.equal(book.status, 201);
  const B = `/books/${book.body.id}`;
  let boot = (await call('GET', `${B}/bootstrap`, T)).body;
  assert.equal(boot.me.role, 'owner');
  assert.equal(boot.members.length, 2);
  assert.equal(boot.accounts.length, 4); // 共同帳戶、兩個薪轉戶、現金
  const acc = n => boot.accounts.find(a => a.name === n).id;
  const cat = n => boot.categories.find(c => c.name === n).id;
  const me = boot.me.id;
  const hua = boot.members.find(m => m.name === '小華').id;

  // 期初餘額
  await call('PATCH', `${B}/accounts/${acc('共同帳戶')}`, T, { opening: 10000 });

  // 支出
  let r = await call('POST', `${B}/transactions`, T, { type: 'expense', amount: 500, categoryId: cat('餐飲'), accountId: acc('共同帳戶'), memberId: me, date: '2026-10-04', note: '晚餐' });
  assert.equal(r.status, 201);
  // 錯誤：收入分類拿來記支出
  r = await call('POST', `${B}/transactions`, T, { type: 'expense', amount: 1, categoryId: cat('薪資'), accountId: acc('共同帳戶'), date: '2026-10-04' });
  assert.equal(r.status, 400);
  // 錯誤：同帳戶轉帳
  r = await call('POST', `${B}/transactions`, T, { type: 'transfer', amount: 1, accountId: acc('現金'), toAccountId: acc('現金'), date: '2026-10-04' });
  assert.equal(r.status, 400);

  // 分配規則：小明的薪資 → 房租 15000（固定）、轉現金 5000、剩下轉共同帳戶
  r = await call('POST', `${B}/rules`, T, { name: '小明薪資', memberId: me, categoryId: cat('薪資'), accountId: acc('小明 薪轉戶'), items: [
    { kind: 'expense', name: '房租', amount: 15000, categoryId: cat('居住') },
    { kind: 'transfer', toAccountId: acc('現金'), amount: 5000 },
    { kind: 'transfer', toAccountId: acc('共同帳戶'), isRest: true },
  ] });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const rule = r.body;
  // 兩筆「剩下的全部」要擋
  r = await call('PUT', `${B}/rules/${rule.id}`, T, { name: 'x', memberId: me, categoryId: cat('薪資'), accountId: acc('小明 薪轉戶'), items: [
    { kind: 'transfer', toAccountId: acc('現金'), isRest: true }, { kind: 'transfer', toAccountId: acc('共同帳戶'), isRest: true }] });
  assert.equal(r.status, 400);

  // 記薪資並套用規則，現金改成 6000
  const cashItem = rule.items.find(i => i.kind === 'transfer' && !i.is_rest).id;
  r = await call('POST', `${B}/transactions`, T, { type: 'income', amount: 50000, categoryId: cat('薪資'), accountId: acc('小明 薪轉戶'), memberId: me, date: '2026-10-25', applyRule: true, allocations: { [cashItem]: 6000 } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.length, 4); // 收入、房租、轉現金、轉共同
  const rest = r.body.find(t => t.type === 'transfer' && t.amount === 29000);
  assert.ok(rest, '剩下的全部應該是 50000-15000-6000=29000');
  // 分配超過入帳
  r = await call('POST', `${B}/transactions`, T, { type: 'income', amount: 10000, categoryId: cat('薪資'), accountId: acc('小明 薪轉戶'), memberId: me, date: '2026-10-25', applyRule: true });
  assert.equal(r.status, 400);

  // 外幣帳戶與跨幣別轉帳
  r = await call('POST', `${B}/accounts`, T, { name: '日圓帳戶', type: 'foreign', currency: 'JPY', rate: 0.21 });
  assert.equal(r.status, 201);
  const jpy = r.body.id;
  r = await call('POST', `${B}/transactions`, T, { type: 'transfer', amount: 2100, accountId: acc('共同帳戶'), toAccountId: jpy, date: '2026-10-05' });
  assert.equal(r.status, 400, '跨幣別沒填轉入金額要擋');
  r = await call('POST', `${B}/transactions`, T, { type: 'transfer', amount: 2100, toAmount: 10000, accountId: acc('共同帳戶'), toAccountId: jpy, date: '2026-10-05' });
  assert.equal(r.status, 201);
  // 在日圓帳戶花 2000 日圓吃飯
  await call('POST', `${B}/transactions`, T, { type: 'expense', amount: 2000, categoryId: cat('餐飲'), accountId: jpy, memberId: me, date: '2026-10-06' });

  boot = (await call('GET', `${B}/bootstrap`, T)).body;
  const bal = n => boot.accounts.find(a => a.name === n).balance;
  assert.equal(bal('共同帳戶'), 10000 - 500 + 29000 - 2100);
  assert.equal(bal('小明 薪轉戶'), 0);
  assert.equal(bal('現金'), 6000);
  assert.equal(bal('日圓帳戶'), 8000);

  // 預算與報表（日圓支出換算成 420 台幣）
  assert.equal((await call('PUT', `${B}/budgets/${cat('餐飲')}`, T, { amount: 10000 })).status, 200);
  assert.equal((await call('PUT', `${B}/budgets/${cat('居住')}`, T, { amount: 10000 })).status, 400, '固定支出不能設預算');
  const sum = (await call('GET', `${B}/reports/summary?month=2026-10`, T)).body;
  assert.equal(sum.income, 50000);
  assert.equal(sum.expense, 500 + 15000 + 420);
  assert.equal(sum.transfer, 6000 + 29000 + 2100, '結餘要能扣掉轉帳：薪資規則轉現金、轉共同帳戶，加上跨幣別轉去日圓帳戶');
  assert.equal(sum.priorBalance, 0, '10 月以前還沒有任何交易');
  assert.equal(sum.budgets.find(b => b.category_id === cat('餐飲')).used, 920);
  const sumNov = (await call('GET', `${B}/reports/summary?month=2026-11`, T)).body;
  assert.equal(sumNov.priorBalance, 50000 - (500 + 15000 + 420) - (6000 + 29000 + 2100), '11 月的「之前累積結餘」要等於 10 月的（收入−支出−轉帳）');
  const trend = (await call('GET', `${B}/reports/trend?month=2026-10&months=3`, T)).body;
  assert.deepEqual(trend.map(t => t.month), ['2026-08', '2026-09', '2026-10']);
  assert.equal(trend[2].fixed, 15000);

  // 臨時扣除：小華沒有分配規則，直接在這筆交易裡輸入要扣除的項目
  r = await call('POST', `${B}/transactions`, T, { type: 'income', amount: 8000, categoryId: cat('薪資'), accountId: acc('共同帳戶'), memberId: hua, date: '2026-10-25', deductions: [
    { kind: 'expense', name: '給媽媽零用錢', amount: 2000, categoryId: cat('餐飲') },
    { kind: 'transfer', toAccountId: acc('現金'), isRest: true },
  ] });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.length, 3, JSON.stringify(r.body)); // 收入、零用錢支出、轉現金
  const adhocRest = r.body.find(x => x.type === 'transfer' && x.amount === 6000);
  assert.ok(adhocRest, '沒有規則時，剩下的全部應該是 8000-2000=6000');
  assert.equal(r.body[0].group_id, adhocRest.group_id, '臨時扣除也要同一個 group_id，才能整組刪除');
  // 轉入同一個帳戶要擋
  const badAdhoc = await call('POST', `${B}/transactions`, T, { type: 'income', amount: 1000, categoryId: cat('薪資'), accountId: acc('共同帳戶'), memberId: hua, date: '2026-10-25', deductions: [
    { kind: 'transfer', toAccountId: acc('共同帳戶'), amount: 500 },
  ] });
  assert.equal(badAdhoc.status, 400);
  // 整組刪除：連同臨時扣除產生的紀錄一起刪掉
  const del = await call('DELETE', `${B}/transactions/${r.body[0].id}?group=true`, T);
  assert.equal(del.body.deleted, 3);

  // 存錢目標：存入不能超過可用金額
  r = await call('POST', `${B}/goals`, T, { name: '旅遊', target: 100000, deadline: '2027-06-30', accountId: acc('共同帳戶') });
  const goal = r.body.id;
  assert.equal((await call('POST', `${B}/goals/${goal}/move`, T, { amount: 999999, direction: 1 })).status, 400);
  assert.equal((await call('POST', `${B}/goals/${goal}/move`, T, { amount: 20000, direction: 1 })).status, 200);
  assert.equal((await call('POST', `${B}/goals/${goal}/move`, T, { amount: 30000, direction: -1 })).status, 400);

  // 定期收支：自動記帳的管理費，補記兩期
  r = await call('POST', `${B}/recurring`, T, { name: '管理費', type: 'expense', amount: 2490, categoryId: cat('居住'), accountId: acc('共同帳戶'), memberId: me, unit: 'm', day: 31, nextDate: '2026-08-31', auto: true });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const posted = await runDueRecurring('2026-10-01');
  assert.ok(posted >= 2);
  const recs = (await call('GET', `${B}/recurring`, T)).body;
  assert.equal(recs.find(x => x.name === '管理費').next_date, '2026-10-31', '8/31 → 9/30 → 10/31');
  // 手動記入（薪資每月不同，覆寫金額）
  r = await call('POST', `${B}/recurring`, T, { name: '小明薪資', type: 'income', amount: 50000, isApprox: true, categoryId: cat('薪資'), accountId: acc('小明 薪轉戶'), memberId: me, unit: 'm', day: 25, nextDate: '2026-11-25' });
  r = await call('POST', `${B}/recurring/${r.body.id}/post`, T, { amount: 52000 });
  assert.equal(r.status, 201);
  assert.equal(r.body.next, '2026-12-25');
  assert.equal(r.body.created.find(t => t.type === 'transfer' && t.to_account_id === acc('共同帳戶')).amount, 32000);

  // 購物清單：全家共用，勾選的排到後面，清空已勾選
  r = await call('POST', `${B}/shopping`, T, { name: '雞蛋', note: '2 盒' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const eggItem = r.body.id;
  assert.equal((await call('POST', `${B}/shopping`, T, { name: '牛奶' })).status, 201);
  let shop = (await call('GET', `${B}/shopping`, T)).body;
  assert.equal(shop.length, 2);
  assert.ok(shop.every(x => !x.checked));
  r = await call('PATCH', `${B}/shopping/${eggItem}`, T, { checked: true });
  assert.equal(r.status, 200);
  assert.equal(r.body.checked, true);
  assert.ok(r.body.checked_by, '勾選要記錄是誰勾的');
  shop = (await call('GET', `${B}/shopping`, T)).body;
  assert.equal(shop.at(-1).id, eggItem, '已勾選的要排到最後面');
  assert.equal((await call('DELETE', `${B}/shopping/checked`, T)).body.deleted, 1);
  shop = (await call('GET', `${B}/shopping`, T)).body;
  assert.equal(shop.length, 1);

  // 訂閱／帳單提醒：到期前幾天才推播，而且同一期只推播一次
  r = await call('POST', `${B}/recurring`, T,
    { name: 'Netflix', type: 'expense', amount: 390, categoryId: cat('居住'), accountId: acc('共同帳戶'), unit: 'm', day: 5, nextDate: '2026-11-05', remindDaysBefore: 3 });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.remind_days_before, 3);
  const netflixId = r.body.id;
  const recLast = async () => (await call('GET', `${B}/recurring`, T)).body.find(x => x.id === netflixId).last_reminded_date;
  assert.equal(await runDueReminders('2026-10-30'), 0, '還有 6 天，還沒進入提醒窗口');
  assert.equal(await recLast(), null);
  assert.equal(await runDueReminders('2026-11-03'), 1, '還有 2 天，在「3 天前」的提醒窗口內');
  assert.equal(await recLast(), '2026-11-05', '提醒過後要記錄這一期的 next_date');
  assert.equal(await runDueReminders('2026-11-04'), 0, '同一期已經提醒過，不會重複推播');

  // 成員可以綁定 LINE User ID，用來收推播（沒設定 LINE_CHANNEL_ACCESS_TOKEN 時 sendLineMessage 會優雅略過，不影響測試）
  r = await call('PATCH', `${B}/members/${me}`, T, { lineUserId: 'Uabc123' });
  assert.equal(r.status, 200);
  assert.equal(r.body.line_user_id, 'Uabc123');

  // 家事分工看板：重複任務完成後要輪替給下一位、重置回待辦；一次性任務完成後留在已完成
  r = await call('POST', `${B}/chores`, T, { name: '倒垃圾', memberId: me, rotation: [me, hua], isRecurring: true });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const trashId = r.body.id;
  assert.equal(r.body.status, 'todo');
  assert.deepEqual(r.body.rotation, [me, hua]);

  r = await call('PATCH', `${B}/chores/${trashId}`, T, { status: 'doing' });
  assert.equal(r.status, 200);
  assert.equal(r.body.status, 'doing');

  r = await call('PATCH', `${B}/chores/${trashId}`, T, { status: 'done' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, 'todo', '重複任務完成後要立刻回到待辦');
  assert.equal(r.body.streak, 1);
  assert.ok(r.body.last_done_at);
  assert.equal(r.body.member_id, hua, '輪值名單裡，小明做完換小華');

  r = await call('PATCH', `${B}/chores/${trashId}`, T, { status: 'done' });
  assert.equal(r.body.streak, 2);
  assert.equal(r.body.member_id, me, '小華做完換回小明，輪值要繞回去');

  // 一次性任務：完成後留在已完成，不會重置
  r = await call('POST', `${B}/chores`, T, { name: '洗窗戶', memberId: me });
  assert.equal(r.status, 201);
  const windowId = r.body.id;
  r = await call('PATCH', `${B}/chores/${windowId}`, T, { status: 'done' });
  assert.equal(r.body.status, 'done');
  assert.equal(r.body.streak, 1);
  assert.equal((await call('DELETE', `${B}/chores/${windowId}`, T)).status, 204);
  // 輪值名單裡的成員要存在
  assert.equal((await call('POST', `${B}/chores`, T, { name: 'x', rotation: ['00000000-0000-0000-0000-000000000000'] })).status, 400);

  // 寶寶成長紀錄：寶寶資料、照片上傳、成長時間軸（量身高體重／打疫苗／里程碑都在同一條時間軸上）
  r = await callForm('POST', `${B}/babies`, T, { name: '甯甯', birthDate: '2026-01-15' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const babyId = r.body.id;
  assert.equal(r.body.color, 'baby', '沒填顏色要用預設值');
  assert.equal(r.body.photo_path, null);

  // 修改寶寶資料順便補一張大頭照
  r = await callForm('PATCH', `${B}/babies/${babyId}`, T, { name: '甯甯' }, true);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.photo_path?.startsWith('/uploads/growth/'), '要回傳照片的網址');
  const babyPhotoFile = path.join(uploadsRoot, r.body.photo_path.replace('/uploads/', ''));
  assert.ok(existsSync(babyPhotoFile), '照片要真的寫到硬碟上');

  // 量身高體重（不附照片）
  r = await callForm('POST', `${B}/babies/${babyId}/events`, T, { type: 'measurement', date: '2026-02-15', heightCm: '58.5', weightKg: '5.2' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.height_cm, 58.5);
  assert.equal(r.body.weight_kg, 5.2);

  // 打疫苗一定要填名稱
  assert.equal((await callForm('POST', `${B}/babies/${babyId}/events`, T, { type: 'vaccine', date: '2026-02-20' })).status, 400);
  r = await callForm('POST', `${B}/babies/${babyId}/events`, T, { type: 'vaccine', date: '2026-02-20', title: '五合一疫苗' });
  assert.equal(r.status, 201);

  // 里程碑可以附一張照片，天然就是照片時間軸
  r = await callForm('POST', `${B}/babies/${babyId}/events`, T, { type: 'milestone', date: '2026-03-01', title: '第一次翻身' }, { field: 'media' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const milestoneId = r.body.id;
  assert.ok(r.body.media_path?.startsWith('/uploads/growth/'));
  assert.equal(r.body.media_type, 'image');

  // 也可以附一段影片
  r = await callForm('POST', `${B}/babies/${babyId}/events`, T, { type: 'milestone', date: '2026-03-10', title: '第一次走路' },
    { field: 'media', name: 'first-steps.mp4', type: 'video/mp4', data: 'fake-video-bytes' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const videoId = r.body.id;
  assert.ok(r.body.media_path?.startsWith('/uploads/growth/'));
  assert.equal(r.body.media_type, 'video');
  const videoFile = path.join(uploadsRoot, r.body.media_path.replace('/uploads/', ''));
  assert.ok(existsSync(videoFile), '影片要真的寫到硬碟上');
  // 不接受的格式要擋下來
  assert.equal((await callForm('POST', `${B}/babies/${babyId}/events`, T, { type: 'milestone', date: '2026-03-11', title: 'x' },
    { field: 'media', name: 'x.gif', type: 'image/gif' })).status, 400, '不在白名單的格式要擋下來');

  const timeline = (await call('GET', `${B}/babies/${babyId}/events`, T)).body;
  assert.equal(timeline.length, 4);
  assert.deepEqual(timeline.map(e => e.date), ['2026-02-15', '2026-02-20', '2026-03-01', '2026-03-10'], '時間軸要照日期排序');

  // 只拿掉附件，保留其他欄位
  r = await callForm('PATCH', `${B}/babies/${babyId}/events/${milestoneId}`, T, { removePhoto: 'true' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.media_path, null);
  assert.equal(r.body.title, '第一次翻身', '只刪附件，其他欄位不受影響');

  assert.equal((await call('DELETE', `${B}/babies/${babyId}/events/${milestoneId}`, T)).status, 204);
  assert.equal((await call('DELETE', `${B}/babies/${babyId}/events/${videoId}`, T)).status, 204);
  assert.ok(!existsSync(videoFile), '刪除紀錄要把影片檔案也刪掉');
  assert.equal((await call('GET', `${B}/babies/${babyId}/events`, T)).body.length, 2);

  // 找不到的寶寶 id 要回 404，不是其他奇怪的錯誤
  assert.equal((await call('GET', `${B}/babies/00000000-0000-0000-0000-000000000000/events`, T)).status, 404);

  // 刪除寶寶要連同成長紀錄與照片一起刪掉（真的從硬碟上消失），限管理者
  assert.equal((await call('DELETE', `${B}/babies/${babyId}`, T)).status, 204);
  assert.equal((await call('GET', `${B}/babies`, T)).body.length, 0);
  assert.ok(!existsSync(babyPhotoFile), '刪除寶寶要把照片檔案也刪掉');

  // 刪除整本帳本是資料庫連鎖刪除，不會經過上面那個刪除路由，要另外確認照片檔案也有清掉
  r = await callForm('POST', `${B}/babies`, T, { name: '小寶', birthDate: '2026-05-01' }, true);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const bookDeletePhotoFile = path.join(uploadsRoot, r.body.photo_path.replace('/uploads/', ''));
  assert.ok(existsSync(bookDeletePhotoFile));

  // 刪除被使用的帳戶 → 409，封存可以
  assert.equal((await call('DELETE', `${B}/accounts/${acc('現金')}`, T)).status, 409);
  assert.equal((await call('PATCH', `${B}/accounts/${acc('現金')}`, T, { archived: true })).status, 200);
  r = await call('POST', `${B}/transactions`, T, { type: 'expense', amount: 1, categoryId: cat('餐飲'), accountId: acc('現金'), date: '2026-10-07' });
  assert.equal(r.status, 400, '封存的帳戶不能記帳');

  // 唯一管理者不能降級
  assert.equal((await call('PATCH', `${B}/members/${me}`, T, { role: 'editor' })).status, 400);

  // 邀請：第二個使用者以檢視者加入
  const inv = await call('POST', `${B}/invites`, T, { name: '阿嬤', role: 'viewer' });
  assert.equal(inv.status, 201);
  const reg2 = await call('POST', '/auth/register', null, { email: `viewer-${uniq}@test.tw`, password: 'password123', name: '阿嬤' });
  const T2 = reg2.body.token;
  assert.equal((await call('GET', `${B}/bootstrap`, T2)).status, 404, '還沒加入看不到');
  assert.equal((await call('GET', `/invites/${inv.body.code}`, T2)).body.book_name, '測試家');
  assert.equal((await call('POST', `/invites/${inv.body.code}/accept`, T2)).status, 200);
  assert.equal((await call('POST', `/invites/${inv.body.code}/accept`, T2)).status, 404, '邀請碼只能用一次');
  const vboot = (await call('GET', `${B}/bootstrap`, T2)).body;
  assert.equal(vboot.me.role, 'viewer');
  assert.equal(vboot.invites.length, 0, '非管理者看不到邀請');
  assert.equal((await call('POST', `${B}/transactions`, T2, { type: 'expense', amount: 1, categoryId: cat('餐飲'), accountId: acc('共同帳戶'), date: '2026-10-07' })).status, 403);
  assert.equal((await call('POST', `${B}/categories`, T2, { name: 'x', kind: 'expense', icon: 'x' })).status, 403);
  assert.equal((await call('GET', `${B}/transactions?month=2026-10`, T2)).status, 200);
  assert.equal((await call('POST', `${B}/shopping`, T2, { name: 'x' })).status, 403, '檢視者不能新增購物項目');
  assert.equal((await call('POST', `${B}/chores`, T2, { name: 'x' })).status, 403, '檢視者不能新增家事');
  assert.equal((await callForm('POST', `${B}/babies`, T2, { name: 'x', birthDate: '2026-01-01' })).status, 403, '檢視者不能新增寶寶');

  // 群組刪除：刪掉薪資那一組
  const list = (await call('GET', `${B}/transactions?month=2026-10&type=income`, T)).body;
  const salary = list.find(t => t.amount === 50000);
  r = await call('DELETE', `${B}/transactions/${salary.id}?group=true`, T);
  assert.equal(r.body.deleted, 4);

  // 刪除整本帳本（有規則、定期、目標、交易）要能成功
  assert.equal((await call('DELETE', B, T2)).status, 403, '檢視者不能刪帳本');
  assert.equal((await call('DELETE', B, T)).status, 204);
  assert.equal((await call('GET', `${B}/bootstrap`, T)).status, 404);
  assert.ok(!existsSync(bookDeletePhotoFile), '刪帳本是資料庫連鎖刪除，但照片檔案也要被清掉，不能變成孤兒檔案');
});
