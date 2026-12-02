import { z } from 'zod';

export const uuid = z.string().uuid();
export const money = z.coerce.number().positive().max(1e15).transform(n => Math.round(n * 100) / 100);
export const moneySigned = z.coerce.number().min(-1e15).max(1e15).transform(n => Math.round(n * 100) / 100);
export const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '日期格式要是 YYYY-MM-DD');
export const month = z.string().regex(/^\d{4}-\d{2}$/, '月份格式要是 YYYY-MM');
export const color = z.enum(['brand', 'food', 'transport', 'home', 'shopping', 'care', 'baby', 'housing', 'other']);
export const role = z.enum(['owner', 'editor', 'viewer']);
export const currency = z.string().regex(/^[A-Z]{3}$/);
export const name = z.string().trim().min(1, '請輸入名稱').max(60);

/** 收入入帳時要扣除的一項（固定支出或轉帳），分配規則和臨時扣除共用同一個形狀 */
export const deductionItem = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('expense'), name: z.string().trim().min(1, '請輸入名稱').max(60), amount: money, categoryId: uuid }),
  z.object({ kind: z.literal('transfer'), toAccountId: uuid, amount: money.optional().nullable(), isRest: z.boolean().default(false) }),
]);

/** 把 camelCase 的 patch 物件轉成 SQL SET 子句 */
export function buildUpdate(patch, columns) {
  const sets = [];
  const values = [];
  for (const [key, col] of Object.entries(columns)) {
    if (patch[key] !== undefined) {
      values.push(patch[key]);
      sets.push(`${col} = $${values.length}`);
    }
  }
  return { sets, values };
}
