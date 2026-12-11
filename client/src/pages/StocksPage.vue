<template>
  <q-page class="page">
    <div class="page-head">
      <div class="t"><p>單純手動記錄每一筆細項，不分月份，也不會變成支出或收入</p><h1>股票</h1></div>
    </div>

    <div class="grid grid-3 q-mb-md">
      <StatCard label="本金" :value="fmtS(principalTotal)" />
      <StatCard label="支出" color="expense" :value="fmtS(expenseTotal)" />
      <StatCard label="餘額" color="income" value-color="income" :value="fmtS(principalTotal - expenseTotal)" sub="本金－支出" />
    </div>

    <div class="grid grid-2">
      <div class="card">
        <div class="card-head"><h2>本金追加細項</h2><q-btn v-if="book.canEdit" flat dense no-caps color="primary" icon="add" label="新增" @click="openEntry('principal')" /></div>
        <div v-for="it in principalEntries" :key="it.id" class="row-item clickable q-px-sm" @click="openEntry('principal', it)">
          <div class="m"><b>{{ it.name || '本金' }}</b><small>{{ md(it.date) }}</small></div>
          <b class="num">{{ fmt(it.amount) }}</b>
        </div>
        <div v-if="!principalEntries.length" class="empty">還沒有本金追加紀錄</div>
      </div>
      <div class="card">
        <div class="card-head"><h2>支出細項</h2><q-btn v-if="book.canEdit" flat dense no-caps color="primary" icon="add" label="新增" @click="openEntry('expense')" /></div>
        <div v-for="it in expenseEntries" :key="it.id" class="row-item clickable q-px-sm" @click="openEntry('expense', it)">
          <div class="m"><b>{{ it.name || '支出' }}</b><small>{{ md(it.date) }}</small></div>
          <b class="num text-expense">−{{ fmt(it.amount) }}</b>
        </div>
        <div v-if="!expenseEntries.length" class="empty">還沒有支出紀錄</div>
      </div>
    </div>

    <EntityDialog v-model="e.open.value" :title="`${f.id ? '編輯' : '新增'}${f.kind === 'principal' ? '本金' : '支出'}`"
      :saving="e.saving.value" :deletable="!!f.id" @save="save" @delete="remove">
      <q-input v-model="f.name" outlined :label="f.kind === 'principal' ? '名稱（選填，例如：加碼）' : '名稱，例如：買進台積電'" />
      <q-input v-model.number="f.amount" type="number" outlined label="金額" />
      <q-input v-model="f.date" type="date" outlined label="日期" />
    </EntityDialog>
  </q-page>
</template>
<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { useBookStore } from 'stores/book'
import { useEntity } from 'components/useEntity'
import { api } from 'boot/api'
import { fmt, fmtS, md, today } from 'src/utils/format'
import StatCard from 'components/StatCard.vue'
import EntityDialog from 'components/EntityDialog.vue'

const book = useBookStore()
const entries = ref([])
onMounted(async () => { entries.value = (await api.get(book.url('/stocks'))).data })

const principalEntries = computed(() => entries.value.filter(it => it.kind === 'principal'))
const expenseEntries = computed(() => entries.value.filter(it => it.kind === 'expense'))
const principalTotal = computed(() => principalEntries.value.reduce((s, it) => s + +it.amount, 0))
const expenseTotal = computed(() => expenseEntries.value.reduce((s, it) => s + +it.amount, 0))

const e = useEntity()
const f = reactive({ id: null, kind: 'principal', name: '', amount: null, date: today() })
function openEntry (kind, it) {
  Object.assign(f, it
    ? { id: it.id, kind: it.kind, name: it.name, amount: +it.amount, date: it.date }
    : { id: null, kind, name: '', amount: null, date: today() })
  e.open.value = true
}
function save () {
  const body = { kind: f.kind, name: f.name, amount: +f.amount, date: f.date }
  return e.run(async a => {
    if (f.id) await a.patch(book.url(`/stocks/${f.id}`), body)
    else await a.post(book.url('/stocks'), body)
    entries.value = (await a.get(book.url('/stocks'))).data
  }, '已儲存')
}
const remove = () => e.confirmDelete('刪除這筆紀錄？', async a => {
  await a.delete(book.url(`/stocks/${f.id}`))
  entries.value = (await a.get(book.url('/stocks'))).data
})
</script>
