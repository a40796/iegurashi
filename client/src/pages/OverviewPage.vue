<template>
  <q-page class="page">
    <div class="page-head">
      <div class="t"><p>{{ book.month === thisMonth() ? `今天 ${md(today())}，本月還有 ${left} 天` : '切換月份查看' }}</p><h1>{{ monthLabel(book.month) }}總覽</h1></div>
      <MonthNav />
      <q-btn v-if="book.canEdit && $q.screen.gt.sm" unelevated color="primary" no-caps icon="add" label="新增交易" @click="book.openTx()" />
    </div>

    <div class="grid grid-5 q-mb-md">
      <StatCard label="收入" color="income" value-color="income" :value="'+' + fmt(sum?.income)" :sub="`${sum?.incomeCount || 0} 筆`" />
      <StatCard label="支出" color="expense" :value="'−' + fmt(sum?.expense)" :sub="`${sum?.expenseCount || 0} 筆`" />
      <StatCard label="轉帳" color="transfer" :value="fmt(sum?.transfer)" :sub="`${sum?.transferCount || 0} 筆`" />
      <StatCard label="結餘" color="brand" :value="fmtS((sum?.income || 0) - (sum?.expense || 0) - (sum?.transfer || 0))" sub="收入減支出與轉帳（當月）">
        <router-link :to="{ name: 'goals' }" class="prior-link">之前累積 {{ fmtS(sum?.priorBalance || 0) }} <q-icon name="chevron_right" /></router-link>
      </StatCard>
      <div class="card quick">
        <div class="text-caption text-muted">快速新增</div>
        <div class="row q-gutter-sm q-mt-xs no-wrap">
          <button v-for="q in quick" :key="q.type" type="button" class="qt soft col" :style="{ '--c': cvar(q.color) }" :disabled="!book.canEdit" @click="book.openTx({ type: q.type })">
            <i>{{ q.sign }}</i>{{ q.label }}
          </button>
        </div>
      </div>
    </div>

    <div class="grid grid-overview">
      <div class="card">
        <div class="card-head"><h2>預算</h2><q-btn flat dense no-caps color="primary" label="管理預算" :to="{ name: 'budget' }" /></div>
        <template v-if="budgetTotal">
          <div class="row items-baseline q-gutter-x-sm"><b class="num" style="font-size: 22px">剩 {{ fmtS(budgetTotal - budgetUsed) }}</b>
            <span class="sub num">/ {{ fmt(budgetTotal) }}<template v-if="left">，每天約可花 {{ fmt(Math.max(0, budgetTotal - budgetUsed) / left) }}</template></span></div>
          <ProgressBar class="q-my-sm" :pct="budgetUsed / budgetTotal * 100" :height="10" />
          <div v-for="b in sum.budgets" :key="b.category_id" class="row items-center no-wrap q-py-xs q-gutter-x-sm">
            <CatIcon v-bind="book.cat(b.category_id)" :size="28" />
            <div class="col">
              <div class="row justify-between text-body2"><span>{{ book.cat(b.category_id).name }}</span>
                <b class="num" :class="{ 'text-warn': b.used >= b.budget }">{{ b.used >= b.budget ? '已用完' : '剩 ' + fmt(b.budget - b.used) }}</b></div>
              <ProgressBar :pct="b.used / b.budget * 100" :color="b.used >= b.budget ? 'warn' : book.cat(b.category_id).color" :height="6" />
            </div>
          </div>
        </template>
        <div v-else class="empty">還沒設定預算<div class="q-mt-sm"><q-btn outline no-caps color="primary" label="新增預算" :to="{ name: 'budget' }" /></div></div>
      </div>

      <div class="card" style="padding: 12px">
        <div class="card-head q-px-sm q-pt-sm"><h2>最近交易</h2><q-btn flat dense no-caps color="primary" label="全部明細" :to="{ name: 'transactions' }" /></div>
        <TxRow v-for="t in txs.slice(0, 7)" :key="t.id" :tx="t" @open="openEdit" />
        <div v-if="!txs.length" class="empty">這個月還沒有交易</div>
      </div>

      <div class="col-stack">
        <div class="card">
          <div class="card-head"><h2>即將到來</h2><q-btn flat dense no-caps color="primary" label="定期收支" :to="{ name: 'recurring' }" /></div>
          <div v-for="r in upcoming" :key="r.id" class="row items-center no-wrap q-py-xs q-gutter-x-sm">
            <span class="date-box num">{{ md(r.next_date) }}</span>
            <div class="col"><div class="text-body2 text-weight-medium ellipsis">{{ r.name }}</div>
              <div class="sub num">{{ r.type === 'income' ? '+' : r.type === 'expense' ? '−' : '' }}{{ r.is_approx ? '約 ' : '' }}{{ fmt(r.amount) }}</div></div>
            <q-btn v-if="book.canEdit" outline dense no-caps size="sm" color="primary" label="記入" @click="book.openTx({ recurring: r })" />
          </div>
          <div v-if="!upcoming.length" class="empty">45 天內沒有定期收支</div>
        </div>
        <div class="card">
          <div class="card-head"><h2>存錢目標</h2><q-btn flat dense no-caps color="primary" label="查看" :to="{ name: 'goals' }" /></div>
          <div v-for="g in book.goals" :key="g.id" class="q-mb-md">
            <div class="row justify-between text-weight-bold text-body2 q-mb-xs"><span>{{ g.name }}</span><span :style="{ color: cvar(g.color) }">{{ Math.round(g.saved / g.target * 100) }}%</span></div>
            <ProgressBar :pct="g.saved / g.target * 100" :color="g.color" />
            <div class="sub num q-mt-xs">{{ fmt(g.saved) }} / {{ fmt(g.target) }}</div>
          </div>
          <div v-if="!book.goals.length" class="empty">還沒有目標</div>
        </div>
      </div>
    </div>
  </q-page>
</template>

<script setup>
import { computed } from 'vue'
import { useBookStore } from 'stores/book'
import { useMonthData } from 'components/useMonthData'
import { cvar, fmt, fmtS, md, monthLabel, thisMonth, today, daysLeft, addDays } from 'src/utils/format'
import MonthNav from 'components/MonthNav.vue'
import StatCard from 'components/StatCard.vue'
import ProgressBar from 'components/ProgressBar.vue'
import CatIcon from 'components/CatIcon.vue'
import TxRow from 'components/TxRow.vue'

const book = useBookStore()
const { sum, txs } = useMonthData()
const left = computed(() => daysLeft(book.month))
const quick = [
  { type: 'expense', label: '支出', sign: '−', color: 'expense' },
  { type: 'income', label: '收入', sign: '+', color: 'income' },
  { type: 'transfer', label: '轉帳', sign: '轉', color: 'transfer' },
  { type: 'salary', label: '薪資', sign: '+', color: 'income' },
]
const budgetTotal = computed(() => (sum.value?.budgets || []).reduce((s, b) => s + b.budget, 0))
const budgetUsed = computed(() => (sum.value?.budgets || []).reduce((s, b) => s + b.used, 0))
const upcoming = computed(() => book.recurring.filter(r => r.next_date <= addDays(today(), 45)).slice(0, 5))
function openEdit (t) { if (book.canEdit) book.openTx({ edit: t }) }
</script>

<style scoped>
.prior-link { display: flex; align-items: center; gap: 2px; margin-top: 8px; color: var(--c-brand); font-size: 12px; font-weight: 700; text-decoration: none; }
.prior-link .q-icon { font-size: 16px; }
.quick { padding: 14px; }
.qt { display: flex; flex-direction: column; align-items: center; gap: 6px; border: 0; border-radius: 12px; padding: 10px 4px; font: inherit; font-weight: 700;
  color: var(--c); font-size: 13px; cursor: pointer; }
.qt:disabled { opacity: .45; cursor: not-allowed; }
.qt i { display: grid; place-items: center; width: 30px; height: 30px; border-radius: 50%; background: var(--c); color: #fff; font-style: normal; }
.date-box { display: grid; place-items: center; width: 48px; height: 34px; border-radius: 8px; background: var(--bg); color: var(--muted); font-weight: 700; font-size: 12px; flex: none; }
@media (max-width: 1023px) { .quick { grid-column: 1 / -1; } }
</style>
