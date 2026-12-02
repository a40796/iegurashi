<template>
  <q-page class="page">
    <div class="page-head">
      <div class="t"><p>目標是帳戶裡「保留」的錢，不用另開帳戶</p><h1>存錢目標</h1></div>
      <q-btn v-if="book.canManage" unelevated color="primary" no-caps icon="add" label="新增目標" @click="openNew" />
    </div>
    <div v-if="book.goals.length" class="grid grid-3">
      <div v-for="g in book.goals" :key="g.id" class="card">
        <div class="row items-start no-wrap q-gutter-x-sm">
          <div class="col"><b class="text-body1">{{ g.name }}</b><div class="sub">期限 {{ g.deadline.slice(0, 7).replace('-', '/') }}，保留在{{ book.acc(g.account_id).name }}</div></div>
          <span class="tag" :style="{ '--c': cvar(g.color) }">{{ Math.round(g.saved / g.target * 100) }}%</span>
          <q-btn v-if="book.canManage" flat dense no-caps color="primary" label="編輯" @click="openEdit(g)" />
        </div>
        <div class="text-h6 text-weight-bold num q-my-sm">{{ fmt(g.saved) }} <span class="sub">/ {{ fmt(g.target) }}</span></div>
        <ProgressBar :pct="g.saved / g.target * 100" :color="g.color" :height="10" />
        <div class="text-caption text-weight-bold q-mt-sm" :style="{ color: cvar(g.color) }">{{ needText(g) }}</div>
        <div v-if="book.canEdit" class="row q-gutter-sm q-mt-sm no-wrap">
          <q-input v-model.number="amounts[g.id]" type="number" dense outlined placeholder="金額" class="col" />
          <q-btn unelevated color="primary" no-caps label="存入" @click="move(g, 1)" />
          <q-btn outline no-caps label="取出" @click="move(g, -1)" />
        </div>
        <div class="sub q-mt-xs num">{{ book.acc(g.account_id).name }}可用 {{ fmtS(book.acc(g.account_id).balance - book.acc(g.account_id).reserved) }}</div>
      </div>
    </div>
    <div v-else class="card empty">還沒有存錢目標。例如：年度存款、旅遊基金、緊急預備金</div>

    <EntityDialog v-model="e.open.value" :title="form.id ? '編輯目標' : '新增存錢目標'" :saving="e.saving.value" :deletable="!!form.id" delete-label="刪除目標" @save="save" @delete="remove">
      <q-input v-model="form.name" outlined label="名稱" placeholder="例如：緊急預備金" />
      <div class="row q-col-gutter-sm">
        <q-input class="col-6" v-model.number="form.target" type="number" outlined label="目標金額" />
        <q-input class="col-6" v-model="form.deadline" type="date" outlined label="期限" stack-label />
      </div>
      <q-select v-model="form.accountId" outlined emit-value map-options label="錢保留在哪個帳戶" :options="book.liveAccounts.map(a => ({ label: a.name, value: a.id }))" />
      <q-input v-if="!form.id" v-model.number="form.saved" type="number" outlined label="目前已存" />
      <div><div class="text-caption text-muted q-mb-xs">顏色</div><ColorPicker v-model="form.color" /></div>
    </EntityDialog>
  </q-page>
</template>
<script setup>
import { reactive } from 'vue'
import { useBookStore } from 'stores/book'
import { useEntity } from 'components/useEntity'
import { cvar, fmt, fmtS, today } from 'src/utils/format'
import ProgressBar from 'components/ProgressBar.vue'
import EntityDialog from 'components/EntityDialog.vue'
import ColorPicker from 'components/ColorPicker.vue'

const book = useBookStore()
const e = useEntity()
const form = reactive({})
const amounts = reactive({})

function needText (g) {
  const remain = Math.max(0, g.target - g.saved)
  if (!remain) return '已達成'
  const [y, m] = g.deadline.split('-').map(Number)
  const [ty, tm] = today().split('-').map(Number)
  const months = Math.max(1, (y - ty) * 12 + m - tm)
  return `還差 ${fmt(remain)}，每月存 ${fmt(Math.ceil(remain / months))}`
}
function openNew () { Object.assign(form, { id: null, name: '', target: null, deadline: '', accountId: book.liveAccounts[0]?.id, saved: 0, color: 'home' }); e.open.value = true }
function openEdit (g) { Object.assign(form, { id: g.id, name: g.name, target: g.target, deadline: g.deadline, accountId: g.account_id, color: g.color }); e.open.value = true }
function save () {
  const body = { name: form.name, target: form.target, deadline: form.deadline, accountId: form.accountId, color: form.color }
  return e.run(api => form.id ? api.patch(book.url(`/goals/${form.id}`), body) : api.post(book.url('/goals'), { ...body, saved: form.saved || 0 }), '已儲存目標')
}
const remove = () => e.confirmDelete(`刪除「${form.name}」？保留的金額會回到帳戶可用餘額`, api => api.delete(book.url(`/goals/${form.id}`)))
async function move (g, direction) {
  const ok = await e.run(api => api.post(book.url(`/goals/${g.id}/move`), { amount: amounts[g.id], direction }), direction > 0 ? `已存入「${g.name}」` : `已從「${g.name}」取出`)
  if (ok) amounts[g.id] = null
}
</script>
