<template>
  <q-page class="page">
    <div class="page-head">
      <div class="t"><p>只有變動支出計入預算，固定支出另外列出</p></div>
      <div class="head-actions">
        <MonthNav />
        <q-btn v-if="book.canManage" unelevated color="primary" no-caps icon="add" label="新增預算" @click="openNew" />
      </div>
    </div>
    <div class="grid grid-4 q-mb-md">
      <StatCard label="預算" :value="fmt(total)" :sub="`${budgets.length} 個分類`" />
      <StatCard label="已用" color="expense" :value="fmt(used)" :sub="total ? Math.round(used / total * 100) + '%' : '—'" />
      <StatCard label="剩餘" color="income" value-color="income" :value="fmtS(total - used)" :sub="left ? `剩 ${left} 天，每天約 ${fmt(Math.max(0, total - used) / left)}` : '這個月已結束'" />
      <StatCard label="提醒" color="warn" :value-color="warnNames.length ? 'warn' : undefined" :value="warnNames.length ? warnNames.join('、') : '都在預算內'" sub="用到 80% 的分類" />
    </div>
    <div class="grid grid-main">
      <div>
        <div v-if="budgets.length" class="grid grid-3">
          <div v-for="b in budgets" :key="b.category_id" class="card">
            <div class="row items-center q-gutter-x-sm no-wrap q-mb-sm">
              <CatIcon v-bind="book.cat(b.category_id)" />
              <div class="col"><b>{{ book.cat(b.category_id).name }}</b><div class="sub">{{ b.count }} 筆</div></div>
              <q-btn v-if="book.canManage" flat dense no-caps color="primary" label="編輯" @click="openEdit(b)" />
            </div>
            <div class="text-h6 text-weight-bold num" :class="{ 'text-warn': b.used >= b.budget }">{{ b.used >= b.budget ? '已用完' : '剩 ' + fmt(b.budget - b.used) }}</div>
            <ProgressBar class="q-my-sm" :pct="b.used / b.budget * 100" :color="b.used >= b.budget ? 'warn' : book.cat(b.category_id).color" />
            <div class="sub num">已用 {{ fmt(b.used) }} / {{ fmt(b.budget) }}，{{ Math.round(b.used / b.budget * 100) }}%</div>
          </div>
        </div>
        <div v-else class="card empty">還沒設定預算。選一個分類，訂每月上限</div>
      </div>
      <div class="card">
        <h2>固定支出</h2><p class="sub">不計入預算，來自定期收支和分配規則</p>
        <div v-for="(x, i) in fixedItems" :key="i" class="row justify-between q-py-xs text-body2"><span>{{ x.name }} <span v-if="x.src" class="sub">· {{ x.src }}</span></span><span class="num">{{ fmt(x.amount) }}</span></div>
        <div v-if="fixedItems.length" class="row justify-between q-pt-sm q-mt-sm text-weight-bold" style="border-top: 1px solid var(--border)"><span>每月合計</span><span class="num">{{ fmt(fixedItems.reduce((s, x) => s + x.amount, 0)) }}</span></div>
        <div v-else class="sub q-mt-sm">目前沒有</div>
      </div>
    </div>

    <EntityDialog v-model="e.open.value" :title="form.isNew ? '新增預算' : '編輯預算'" :saving="e.saving.value" :deletable="!form.isNew" delete-label="移除預算" @save="save" @delete="remove">
      <q-select v-if="form.isNew" v-model="form.categoryId" outlined emit-value map-options label="分類" :options="available" />
      <div v-else class="row items-center q-gutter-x-sm"><CatIcon v-bind="book.cat(form.categoryId)" /><b>{{ book.cat(form.categoryId).name }}</b></div>
      <q-input v-model.number="form.amount" type="number" outlined label="每月上限" />
      <p class="sub">固定支出分類不會出現在選單，可以在設定把分類改成非固定</p>
    </EntityDialog>
  </q-page>
</template>
<script setup>
import { computed, reactive } from 'vue'
import { useBookStore } from 'stores/book'
import { useMonthData } from 'components/useMonthData'
import { useEntity } from 'components/useEntity'
import { fmt, fmtS, daysLeft } from 'src/utils/format'
import MonthNav from 'components/MonthNav.vue'
import StatCard from 'components/StatCard.vue'
import ProgressBar from 'components/ProgressBar.vue'
import CatIcon from 'components/CatIcon.vue'
import EntityDialog from 'components/EntityDialog.vue'

const book = useBookStore()
const { sum } = useMonthData({ transactions: false })
const e = useEntity()
const form = reactive({ isNew: true, categoryId: null, amount: null })
const budgets = computed(() => sum.value?.budgets || [])
const total = computed(() => budgets.value.reduce((s, b) => s + b.budget, 0))
const used = computed(() => budgets.value.reduce((s, b) => s + b.used, 0))
const left = computed(() => daysLeft(book.month))
const warnNames = computed(() => budgets.value.filter(b => b.used >= b.budget * 0.8).map(b => book.cat(b.category_id).name))
const available = computed(() => book.liveCats('expense').filter(c => !c.is_fixed && !book.budgets[c.id]).map(c => ({ label: c.name, value: c.id })))
const fixedItems = computed(() => [
  ...book.recurring.filter(r => r.type === 'expense' && r.unit === 'm' && (r.is_fixed || book.cat(r.category_id).is_fixed)).map(r => ({ name: r.name, amount: r.amount })),
  ...book.rules.flatMap(rl => rl.items.filter(i => i.kind === 'expense').map(i => ({ name: i.name, amount: i.amount, src: rl.name }))),
])
function openNew () { Object.assign(form, { isNew: true, categoryId: available.value[0]?.value || null, amount: null }); e.open.value = true }
function openEdit (b) { Object.assign(form, { isNew: false, categoryId: b.category_id, amount: b.budget }); e.open.value = true }
const save = () => e.run(api => api.put(book.url(`/budgets/${form.categoryId}`), { amount: form.amount }), '已儲存預算')
const remove = () => e.confirmDelete('移除這個分類的預算？', api => api.delete(book.url(`/budgets/${form.categoryId}`)))
</script>
<style scoped>
@media (min-width: 1024px) {
  .page-head { align-items: center; }
  .page-head .head-actions { order: -1; }
  .page-head .t p { font-size: 15px; }
}
</style>
