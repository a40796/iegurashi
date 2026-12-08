// LINE 記帳機器人：文字記帳、收據照片、帳本問答。
// 身分：members.line_user_id（在網頁「設定 → 成員」填入）。權限跟網頁版一樣：檢視者只能問，不能記帳。
// 流程：AI 解析 → 回覆草稿並附「確認／取消」→ 按確認才寫入 → 10 分鐘內可以「復原」。
import { randomUUID } from 'node:crypto';
import { query, withTx } from '../db.js';
import { aiEnabled } from './gemma.js';
import { parseEntries, askLedger, readReceipt, looksLikeQuestion } from './aiLedger.js';
import { createTransaction } from './ledger.js';
import * as defaultApi from './lineApi.js';

const PENDING_TTL = 30 * 60 * 1000;
const UNDO_TTL = 10 * 60 * 1000;

// 暫存在記憶體：伺服器重新啟動後會清空（只影響還沒按確認的草稿，重新傳一次就好）
const pending = new Map();      // id -> { lineUserId, memberId, bookId, drafts, at }
const undoable = new Map();     // id -> { lineUserId, bookId, txIds, at }
const selectedBook = new Map(); // lineUserId -> memberId（綁定多本帳本時，目前用哪一本）
const lastAccount = new Map();  // `${lineUserId}:${bookId}` -> accountId
const history = new Map();      // lineUserId -> 最近幾輪問答，讓追問有上下文
const seenEvents = new Map();   // webhookEventId -> at（LINE 重送時不要重複處理）
const asking = new Map();       // id -> { lineUserId, text, imageId, at }（綁定多本帳本時，等使用者選帳本）

function sweep(now = Date.now()) {
  for (const [k, v] of pending) if (now - v.at > PENDING_TTL) pending.delete(k);
  for (const [k, v] of undoable) if (now - v.at > UNDO_TTL) undoable.delete(k);
  for (const [k, v] of asking) if (now - v.at > PENDING_TTL) asking.delete(k);
  for (const [k, at] of seenEvents) if (now - at > 10 * 60 * 1000) seenEvents.delete(k);
}

const HELP_RE = /^(說明|幫助|help|指令|\?|？)$/i;
const BOOKS_RE = /^(帳本|切換帳本|換帳本)$/;
const ID_RE = /^(我的)?\s*(id|ID|使用者\s*id|user\s*id)$/i;

const money = n => (Math.round(Math.abs(Number(n) || 0) * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });
const md = d => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;

export const HELP_TEXT = [
  '直接打字就能記帳，例如：',
  '・午餐 120',
  '・昨天全聯 486、加油 1000',
  '・薪水 50000（收入）',
  '',
  '也可以問問題：',
  '・這個月餐飲花多少？',
  '・上週最大筆的支出是什麼？',
  '',
  '傳收據或發票照片也可以記帳。',
  '',
  '有好幾本帳本時，每次都會問你要記到哪一本；',
  '句子前面加帳本名稱就不用再選，例如「Albert 牛排 200」。',
  '其他指令：「帳本」切換帳本、「ID」查自己的 LINE ID',
].join('\n');

export const NOT_BOUND_TEXT = [
  '你的 LINE 還沒綁定帳本。',
  '',
  '請帳本管理者到網頁版「設定 → 成員」，編輯你的成員資料，在「LINE User ID」貼上下面這串（下一則訊息可以直接複製）：',
].join('\n');

/** 一筆草稿的顯示文字 */
export function draftLine(d, i, names) {
  const sign = d.type === 'income' ? '+' : '−';
  const title = d.note || d.categoryName || (d.type === 'income' ? '收入' : '支出');
  const meta = [d.categoryName, names.account(d.accountId), names.member(d.memberId)].filter(Boolean).join('・');
  return `${i + 1}. ${md(d.date)} ${title} ${sign}${money(d.amount)}\n   ${meta}`;
}

async function membershipsOf(lineUserId) {
  const { rows } = await query(
    `SELECT m.id AS member_id, m.book_id, m.user_id, m.role, m.name AS member_name, b.name AS book_name, b.base_currency
       FROM members m JOIN books b ON b.id = m.book_id
      WHERE m.line_user_id = $1 AND NOT m.archived
      ORDER BY m.created_at`, [lineUserId]);
  return rows;
}

async function current(lineUserId) {
  const list = await membershipsOf(lineUserId);
  const sel = selectedBook.get(lineUserId);
  return { list, cur: list.find(x => x.member_id === sel) || list[0] || null };
}

async function bookNames(bookId) {
  const [a, m] = await Promise.all([
    query('SELECT id, name, currency FROM accounts WHERE book_id = $1 AND NOT archived ORDER BY sort, created_at', [bookId]),
    query('SELECT id, name FROM members WHERE book_id = $1', [bookId]),
  ]);
  return {
    accounts: a.rows,
    account: id => a.rows.find(x => x.id === id)?.name || '',
    member: id => m.rows.find(x => x.id === id)?.name || '',
  };
}

/**
 * 句子開頭是帳本名稱時，這一句改記到那本（不改變目前選的帳本）。
 * 例：「Albert 牛排 200」「家用：午餐 120」「Albert牛排200」。
 * 中文帳本名稱後面要有空白或標點，避免「家」吃掉「家樂福」。
 */
export function bookFromPrefix(list, text) {
  const lower = text.toLowerCase();
  const hits = list
    .filter(m => m.book_name && lower.startsWith(m.book_name.toLowerCase()))
    .sort((a, b) => b.book_name.length - a.book_name.length);
  for (const m of hits) {
    const after = text.slice(m.book_name.length);
    const sep = /^[\s:：,，、]/.test(after);
    const asciiEdge = /[A-Za-z0-9]$/.test(m.book_name) && /^[^A-Za-z0-9]/.test(after);
    if (after === '' || sep || asciiEdge) return { member: m, rest: after.replace(/^[\s:：,，、]+/, '') };
  }
  return null;
}

/** 沒指定帳戶時：這個 LINE 使用者上次用的帳戶 > 主幣別的第一個帳戶 */
function pickAccount(accounts, lineUserId, bookId, baseCurrency) {
  const last = lastAccount.get(`${lineUserId}:${bookId}`);
  return accounts.find(a => a.id === last)
    || accounts.find(a => a.currency === baseCurrency)
    || accounts[0] || null;
}

async function draftsMessage(lineUserId, cur, drafts, api) {
  const names = await bookNames(cur.book_id);
  if (!names.accounts.length) return api.textMessage('這本帳本還沒有帳戶，請先到網頁版新增帳戶。');
  const fallback = pickAccount(names.accounts, lineUserId, cur.book_id, cur.base_currency);
  const filled = drafts.map(d => ({ ...d, accountId: d.accountId || fallback.id, memberId: d.memberId || cur.member_id }));
  const id = randomUUID().slice(0, 8);
  pending.set(id, { lineUserId, memberId: cur.member_id, bookId: cur.book_id, drafts: filled, at: Date.now() });
  const lines = filled.map((d, i) => draftLine(d, i, names)).join('\n');
  return api.textMessage(
    `要記這 ${filled.length} 筆嗎？（${cur.book_name}）\n\n${lines}\n\n要修改的話，按取消後重新打一次，或到網頁版編輯。`,
    [{ label: '確認記帳', data: `c:${id}` }, { label: '取消', data: `x:${id}` }],
  );
}

async function confirmDrafts(lineUserId, id, api) {
  const p = pending.get(id);
  if (!p || p.lineUserId !== lineUserId) return api.textMessage('這筆已經處理過或過期了，請重新傳一次。');
  const m = (await membershipsOf(lineUserId)).find(x => x.member_id === p.memberId);
  if (!m) return api.textMessage('你已經不是這本帳本的成員了。');
  if (m.role === 'viewer') return api.textMessage('檢視者只能查看，不能記帳。');
  pending.delete(id);
  const created = await withTx(async db => {
    const ids = [];
    for (const d of p.drafts) {
      const rows = await createTransaction(db, p.bookId, m.user_id, {
        type: d.type, amount: d.amount, date: d.date, note: d.note || '',
        categoryId: d.categoryId, accountId: d.accountId, memberId: d.memberId,
      });
      ids.push(...rows.map(r => r.id));
    }
    return ids;
  });
  lastAccount.set(`${lineUserId}:${p.bookId}`, p.drafts[p.drafts.length - 1].accountId);
  undoable.set(id, { lineUserId, bookId: p.bookId, txIds: created, at: Date.now() });
  const expense = p.drafts.filter(d => d.type === 'expense').reduce((s, d) => s + d.amount, 0);
  const income = p.drafts.filter(d => d.type === 'income').reduce((s, d) => s + d.amount, 0);
  const total = [expense && `支出 ${money(expense)}`, income && `收入 ${money(income)}`].filter(Boolean).join('、');
  return api.textMessage(`已記錄 ${p.drafts.length} 筆（${total}）。\n10 分鐘內可以復原。`, [{ label: '復原', data: `u:${id}` }]);
}

async function undo(lineUserId, id, api) {
  const u = undoable.get(id);
  if (!u || u.lineUserId !== lineUserId || Date.now() - u.at > UNDO_TTL) return api.textMessage('已經超過 10 分鐘，不能復原了，請到網頁版刪除。');
  undoable.delete(id);
  const { rowCount } = await query('DELETE FROM transactions WHERE book_id = $1 AND id = ANY($2)', [u.bookId, u.txIds]);
  return api.textMessage(`已復原，刪除了 ${rowCount} 筆。`);
}

function remember(lineUserId, role, content) {
  const h = history.get(lineUserId) || [];
  h.push({ role, content: String(content).slice(0, 1000) });
  history.set(lineUserId, h.slice(-6));
}

/** 回答問題。綁定多本帳本時，標出查的是哪本，並附上「改查其他帳本」的按鈕 */
async function answer(lineUserId, cur, text, api, list = []) {
  const out = await askLedger({ bookId: cur.book_id, question: text, history: history.get(lineUserId) || [], baseCurrency: cur.base_currency });
  remember(lineUserId, 'user', text);
  remember(lineUserId, 'assistant', out.answer);
  const others = list.filter(m => m.member_id !== cur.member_id);
  if (!others.length) return api.textMessage(out.answer);
  const id = randomUUID().slice(0, 8);
  asking.set(id, { lineUserId, text, imageId: null, at: Date.now() });
  return api.textMessage(`【${cur.book_name}】\n${out.answer}`,
    others.map(m => ({ label: `查 ${m.book_name}`, data: `k:${id}:${m.member_id}`, displayText: `改查 ${m.book_name}` })));
}

/** 在指定帳本處理一句話或一張收據照片：記帳草稿，或回答問題 */
async function processInBook(lineUserId, cur, text, imageId, api, list = []) {
  if (!aiEnabled()) return api.textMessage('AI 功能還沒設定好，目前不能用 LINE 記帳。');
  const canEdit = cur.role !== 'viewer';
  api.startLoading(lineUserId, 60);

  if (imageId) {
    if (!canEdit) return api.textMessage('檢視者只能查看，不能記帳。');
    const base64 = await api.getContentBase64(imageId);
    const draft = await readReceipt({ bookId: cur.book_id, memberId: cur.member_id, imageBase64: base64 });
    return draftsMessage(lineUserId, cur, [draft], api);
  }
  if (canEdit && !looksLikeQuestion(text)) {
    try {
      const drafts = await parseEntries({ bookId: cur.book_id, memberId: cur.member_id, text });
      return await draftsMessage(lineUserId, cur, drafts, api);
    } catch (e) {
      if (e.status !== 400) throw e; // 看不出金額時，當成問題回答
    }
  }
  return answer(lineUserId, cur, text, api, list);
}

/** 處理一個 LINE webhook 事件。api 可以替換，方便測試 */
export async function handleEvent(event, api = defaultApi) {
  sweep();
  if (event.webhookEventId) {
    if (seenEvents.has(event.webhookEventId)) return;
    seenEvents.set(event.webhookEventId, Date.now());
  }
  const src = event.source || {};
  const lineUserId = src.userId;
  const send = async messages => {
    if (!event.replyToken) return;
    try {
      await api.reply(event.replyToken, messages);
    } catch (e) {
      // reply token 過期（AI 跑太久）時改用推播
      if (lineUserId && e.status === 400) await api.push(lineUserId, messages).catch(err => console.error('LINE 推播失敗', err.message));
      else console.error('LINE 回覆失敗', e.message);
    }
  };

  if (src.type !== 'user') {
    if (event.type === 'message') await send(api.textMessage('請私訊我記帳，群組裡不會記錄。'));
    return;
  }
  if (event.type === 'follow') {
    const { cur } = await current(lineUserId);
    return send(cur
      ? api.textMessage(`歡迎回來！目前記到「${cur.book_name}」。\n\n${HELP_TEXT}`)
      : [api.textMessage(`歡迎使用家暮らし記帳機器人！\n\n${NOT_BOUND_TEXT}`), api.textMessage(lineUserId)]);
  }
  if (event.type !== 'message' && event.type !== 'postback') return;

  try {
    const { list, cur } = await current(lineUserId);
    const text = event.type === 'message' && event.message?.type === 'text' ? event.message.text.trim() : '';

    if (text && ID_RE.test(text)) return send([api.textMessage('你的 LINE User ID 是（下一則可以直接複製）：'), api.textMessage(lineUserId)]);
    if (!cur) return send([api.textMessage(NOT_BOUND_TEXT), api.textMessage(lineUserId)]);

    if (event.type === 'postback') {
      const [kind, id, extra] = String(event.postback?.data || '').split(':');
      if (kind === 'c') return send(await confirmDrafts(lineUserId, id, api));
      if (kind === 'x') { pending.delete(id); return send(api.textMessage('已取消，沒有記錄。')); }
      if (kind === 'u') return send(await undo(lineUserId, id, api));
      if (kind === 'b') {
        const m = list.find(x => x.member_id === id);
        if (!m) return send(api.textMessage('找不到這本帳本。'));
        selectedBook.set(lineUserId, m.member_id);
        history.delete(lineUserId);
        return send(api.textMessage(`已切換到「${m.book_name}」，之後記帳都會記到這本。`));
      }
      if (kind === 'k') {
        // 選好帳本：用那本帳本的分類、帳戶處理剛剛那句話或那張照片
        const a = asking.get(id);
        const m = list.find(x => x.member_id === extra);
        if (!a || a.lineUserId !== lineUserId) return send(api.textMessage('這則已經處理過或過期了，請重新傳一次。'));
        if (!m) return send(api.textMessage('找不到這本帳本。'));
        asking.delete(id);
        selectedBook.set(lineUserId, m.member_id); // 下次把這本排在第一個
        return send(await processInBook(lineUserId, m, a.text, a.imageId, api, list));
      }
      return;
    }

    if (text && HELP_RE.test(text)) return send(api.textMessage(`目前記到「${cur.book_name}」。\n\n${HELP_TEXT}`));
    if (text && BOOKS_RE.test(text)) {
      if (list.length < 2) return send(api.textMessage(`你只綁定了一本帳本：「${cur.book_name}」。`));
      return send(api.textMessage(`目前記到「${cur.book_name}」，要切換到哪一本？`,
        list.map(m => ({ label: m.book_name, data: `b:${m.member_id}`, displayText: `切換到 ${m.book_name}` }))));
    }

    const imageId = event.message?.type === 'image' ? event.message.id : null;
    if (!text && !imageId) return send(api.textMessage('目前支援文字和收據照片。'));

    if (list.length > 1) {
      // 「Albert 牛排 200」：開頭是帳本名稱就直接記到那本；只打帳本名稱就切換
      const hit = text ? bookFromPrefix(list, text) : null;
      if (hit && !hit.rest) {
        selectedBook.set(lineUserId, hit.member.member_id);
        history.delete(lineUserId);
        return send(api.textMessage(`已切換到「${hit.member.book_name}」。`));
      }
      if (hit) return send(await processInBook(lineUserId, hit.member, hit.rest, null, api, list));

      // 問問題不用先選：直接查目前的帳本，回覆裡可以一鍵改查其他帳本
      if (text && looksLikeQuestion(text)) return send(await processInBook(lineUserId, cur, text, null, api, list));

      // 記帳沒寫帳本：先問要記到哪一本（上次用的排第一個）
      const id = randomUUID().slice(0, 8);
      asking.set(id, { lineUserId, text, imageId, at: Date.now() });
      const ordered = [cur, ...list.filter(m => m.member_id !== cur.member_id)];
      const preview = imageId ? '（收據照片）' : `「${text.length > 40 ? `${text.slice(0, 40)}…` : text}」`;
      return send(api.textMessage(`要記到哪一本？\n${preview}`,
        ordered.map(m => ({ label: m.book_name, data: `k:${id}:${m.member_id}`, displayText: `記到 ${m.book_name}` }))));
    }
    return send(await processInBook(lineUserId, cur, text, imageId, api));
  } catch (e) {
    console.error('LINE 事件處理失敗', e);
    const msg = e.status && e.status < 500 ? e.message : (e.message?.includes('AI') ? e.message : '處理時發生錯誤，請稍後再試。');
    return send(api.textMessage(msg));
  }
}

/** 測試用 */
export const _state = { pending, undoable, selectedBook, lastAccount, history, seenEvents, asking };
