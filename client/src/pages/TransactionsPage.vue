<template>
  <q-page class="page">
    <div class="page-head">
      <div class="t"><p>{{ monthLabel(book.month) }}，共 {{ txs.length }} 筆</p></div>
      <div class="head-actions"><MonthNav /></div>
    </div>

    <div class="row q-gutter-sm q-mb-md items-center">
      <q-input v-model="f.q" dense outlined clearable placeholder="搜尋備註或金額" class="col-12 col-md" debounce="250">
        <template #prepend><q-icon name="search" /></template>
      </q-input>
      <q-btn-toggle v-model="f.type" dense no-caps unelevated toggle-color="primary" class="col-auto"
        :options="[{ label: '全部', value: null }, { label: '支出', value: 'expense' }, { label: '收入', value: 'income' }, { label: '轉帳', value: 'transfer' }, { label: '薪資支出', value: 'salary' }]" />
      <q-select v-model="f.accountId" dense outlined clearable emit-value map-options :options="book.accounts.map(a => ({ label: a.name, value: a.id }))" label="帳戶" class="col" style="min-width: 130px" />
      <q-select v-model="f.memberId" dense outlined clearable emit-value map-options :options="book.members.map(m => ({ label: m.name, value: m.id }))" label="成員" class="col" style="min-width: 110px" />
      <q-select v-model="f.categoryId" dense outlined clearable emit-value map-options :options="book.categories.map(c => ({ label: c.name, value: c.id }))" label="分類" class="col" style="min-width: 110px" />
    </div>

    <div class="sumline">
      <span>收入 <b class="num text-income">+{{ fmt(totals.income) }}</b></span>
      <span>支出 <b class="num text-expense">−{{ fmt(totals.expense) }}</b></span>
      <span>{{ rows.length }} 筆</span>
    </div>

    <!-- 桌面：表格 -->
    <q-table v-if="$q.screen.gt.sm" flat bordered :rows="rows" :columns="columns" row-key="id" :pagination="{ rowsPerPage: 50 }"
      class="card" style="padding: 0" :loading="loading" no-data-label="沒有符合條件的交易" @row-click="(_, t) => open(t)">
      <template #body-cell-note="p"><q-td :props="p">{{ p.row.note }}<span v-if="p.row.is_fixed" class="tag q-ml-xs" style="--c: var(--c-housing)">固定</span></q-td></template>
      <template #body-cell-category="p"><q-td :props="p"><span class="tag" :style="{ '--c': cvar(catOf(p.row).color) }">{{ catOf(p.row).name }}</span></q-td></template>
      <template #body-cell-amount="p"><q-td :props="p" class="num text-weight-bold" :class="p.row.type === 'income' ? 'text-income' : p.row.type === 'transfer' ? 'text-transfer' : ''">{{ amountText(p.row) }}</q-td></template>
    </q-table>

    <!-- 手機：依日期分組 -->
    <div v-else class="card" style="padding: 6px">
      <template v-for="g in groups" :key="g.date">
        <div class="day-head"><span>{{ md(g.date) }} {{ weekday(g.date) }}</span></div>
        <TxRow v-for="t in g.items" :key="t.id" :tx="t" @open="open" />
      </template>
      <div v-if="!rows.length" class="empty">沒有符合條件的交易</div>
    </div>
  </q-page>
</template>

<script setup>
import { computed, reactive } from 'vue'
import { useBookStore } from 'stores/book'
import { useMonthData } from 'components/useMonthData'
import { cvar, fmt, fmtC, md, monthLabel, weekday } from 'src/utils/format'
import MonthNav from 'components/MonthNav.vue'
import TxRow from 'components/TxRow.vue'

const book = useBookStore()
const { txs, loading } = useMonthData({ summary: false })
const f = reactive({ q: '', type: null, accountId: null, memberId: null, categoryId: null })

const catOf = t => t.type === 'transfer' ? { name: '轉帳', color: 'transfer' } : book.cat(t.category_id)
const amountText = t => {
  const v = fmtC(t.amount, book.acc(t.account_id).currency, book.base)
  return t.type === 'income' ? '+' + v : t.type === 'expense' ? '−' + v : v
}
const rows = computed(() => txs.value.filter(t =>
  (!f.type || (f.type === 'salary' ? t.is_memo : t.type === f.type && !t.is_memo)) &&
  (!f.accountId || t.account_id === f.accountId || t.to_account_id === f.accountId) &&
  (!f.memberId || t.member_id === f.memberId) &&
  (!f.categoryId || t.category_id === f.categoryId) &&
  (!f.q || `${t.note} ${t.amount}`.toLowerCase().includes(f.q.toLowerCase()))))
const totals = computed(() => rows.value.reduce((s, t) => {
  if (t.type !== 'transfer') s[t.type] += t.base_amount
  return s
}, { income: 0, expense: 0 }))
const groups = computed(() => {
  const m = new Map()
  rows.value.forEach(t => { if (!m.has(t.date)) m.set(t.date, []); m.get(t.date).push(t) })
  return [...m].map(([date, items]) => ({ date, items }))
})
const columns = [
  { name: 'date', label: '日期', field: t => md(t.date), align: 'left', style: 'width: 64px' },
  { name: 'note', label: '項目', field: 'note', align: 'left' },
  { name: 'category', label: '分類', field: 'category_id', align: 'left' },
  { name: 'account', label: '帳戶', align: 'left', field: t => t.type === 'transfer' ? `${book.acc(t.account_id).name} → ${book.acc(t.to_account_id).name}` : book.acc(t.account_id).name, classes: 'text-muted' },
  { name: 'member', label: '成員', align: 'left', field: t => book.mem(t.member_id).name, classes: 'text-muted' },
  { name: 'amount', label: '金額', field: 'amount', align: 'right' },
]
function open (t) {
  if (t.group_id && (t.type === 'income' || t.is_memo)) { book.viewSalaryGroup(t.group_id); return }
  if (book.canEdit) book.openTx({ edit: t })
}
</script>

<style scoped>
.sumline { display: flex; gap: 24px; flex-wrap: wrap; background: var(--surface); border-radius: 12px; padding: 12px 16px; margin-bottom: 12px; font-size: 13px; color: var(--muted); }
.sumline b { font-size: 15px; margin-left: 4px; }
.day-head { color: var(--muted); font-size: 12px; font-weight: 700; padding: 10px 10px 2px; }
:deep(.q-table tbody tr) { cursor: pointer; }
@media (min-width: 1024px) {
  .page-head { align-items: center; }
  .page-head .head-actions { order: -1; }
  .page-head .t p { font-size: 15px; }
}
</style>
