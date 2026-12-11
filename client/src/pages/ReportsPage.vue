<template>
  <q-page class="page">
    <div class="page-head">
      <div class="t"><p>{{ monthLabel(shiftMonth(book.month, -5)) }} 到 {{ monthLabel(book.month) }}</p></div>
      <div class="head-actions"><MonthNav /></div>
    </div>
    <div class="grid grid-4 q-mb-md">
      <StatCard label="本月支出" color="expense" :value="fmt(sum?.expense)" :sub="monthLabel(book.month)" />
      <StatCard label="本月收入" color="income" value-color="income" :value="fmt(sum?.income)" sub="不含轉帳" />
      <StatCard label="近 6 個月平均支出" color="food" :value="fmt(avg)" :sub="`${withData} 個月有資料`" />
      <StatCard label="本月最大分類" :value="top ? book.cat(top.category_id).name : '—'" :sub="top ? `${fmt(top.total)}，佔 ${Math.round(top.total / (sum.expense || 1) * 100)}%` : '本月還沒有支出'" />
    </div>
    <div class="grid grid-main">
      <div class="card">
        <div class="card-head"><h2>每月支出</h2>
          <q-select v-model="categoryId" dense outlined clearable emit-value map-options label="所有分類" style="min-width: 150px"
            :options="book.categories.filter(c => c.kind === 'expense').map(c => ({ label: c.name, value: c.id }))" /></div>
        <div class="chart">
          <div v-for="d in trend" :key="d.month" class="c">
            <small class="num">{{ Math.round((d.fixed + d.flex) / 1000) }}k</small>
            <div class="stack" :style="{ height: (d.fixed + d.flex) / max * 100 + '%' }">
              <span v-if="d.fixed" :style="{ flex: d.fixed, background: 'var(--c-housing)' }" />
              <span :style="{ flex: d.flex || 0.0001, background: 'var(--c-food)' }" />
            </div>
            <small>{{ +d.month.slice(5) }} 月</small>
          </div>
        </div>
        <div class="row q-gutter-md text-caption text-muted q-mt-sm">
          <span><span class="dot" style="--c: var(--c-food)" /> 變動支出</span><span><span class="dot" style="--c: var(--c-housing)" /> 固定支出</span>
        </div>
      </div>
      <div class="col-stack">
        <div class="card">
          <h2 class="q-mb-sm">{{ +book.month.slice(5) }} 月分類</h2>
          <template v-if="sum?.byCategory.length">
            <div class="stackbar q-mb-sm"><span v-for="c in sum.byCategory" :key="c.category_id" :style="{ flex: c.total, background: cvar(book.cat(c.category_id).color) }" /></div>
            <div v-for="c in sum.byCategory" :key="c.category_id" class="row items-center q-gutter-x-sm no-wrap q-py-xs">
              <CatIcon v-bind="book.cat(c.category_id)" :size="28" /><span class="col">{{ book.cat(c.category_id).name }}</span>
              <span class="sub">{{ Math.round(c.total / sum.expense * 100) }}%</span><b class="num">{{ fmt(c.total) }}</b>
            </div>
          </template>
          <div v-else class="empty">這個月還沒有支出</div>
        </div>
        <div class="card">
          <h2 class="q-mb-sm">誰付的</h2>
          <div v-for="m in sum?.byMember || []" :key="m.member_id || 'none'" class="q-mb-sm">
            <div class="row justify-between text-body2 q-mb-xs"><span>{{ book.mem(m.member_id).name }}</span><b class="num">{{ fmt(m.total) }}</b></div>
            <ProgressBar :pct="m.total / (sum.expense || 1) * 100" :color="book.mem(m.member_id).color" :height="6" />
          </div>
        </div>
      </div>
    </div>
  </q-page>
</template>
<script setup>
import { computed, ref, watch } from 'vue'
import { api } from 'boot/api'
import { useBookStore } from 'stores/book'
import { useMonthData } from 'components/useMonthData'
import { cvar, fmt, monthLabel, shiftMonth } from 'src/utils/format'
import MonthNav from 'components/MonthNav.vue'
import StatCard from 'components/StatCard.vue'
import ProgressBar from 'components/ProgressBar.vue'
import CatIcon from 'components/CatIcon.vue'

const book = useBookStore()
const { sum } = useMonthData({ transactions: false })
const trend = ref([])
const categoryId = ref(null)
watch(() => [book.month, book.version, categoryId.value], async () => {
  trend.value = (await api.get(book.url('/reports/trend'), { params: { month: book.month, months: 6, categoryId: categoryId.value || undefined } })).data
}, { immediate: true })
const max = computed(() => Math.max(1, ...trend.value.map(d => d.fixed + d.flex)))
const withData = computed(() => trend.value.filter(d => d.fixed + d.flex > 0).length)
const avg = computed(() => withData.value ? trend.value.reduce((s, d) => s + d.fixed + d.flex, 0) / withData.value : 0)
const top = computed(() => sum.value?.byCategory[0])
</script>
<style scoped>
.chart { display: flex; align-items: flex-end; gap: 14px; height: 260px; padding-top: 10px; }
.chart .c { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 6px; height: 100%; justify-content: flex-end; }
.chart .stack { width: 100%; max-width: 48px; display: flex; flex-direction: column; border-radius: 6px; overflow: hidden; min-height: 2px; }
.chart small { color: var(--muted); font-size: 11px; }
@media (max-width: 1023px) { .chart { height: 180px; gap: 6px; } }
@media (min-width: 1024px) {
  .page-head { align-items: center; }
  .page-head .head-actions { order: -1; }
  .page-head .t p { font-size: 15px; }
}
</style>
