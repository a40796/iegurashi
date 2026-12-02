<template>
  <q-page class="page">
    <div class="page-head">
      <div class="t"><p>點帳戶可以修改名稱、類型、幣別、期初餘額或封存</p><h1>帳戶</h1></div>
      <q-btn v-if="book.canEdit" outline no-caps color="primary" label="轉帳" @click="book.openTx({ type: 'transfer' })" />
      <q-btn v-if="book.canManage" unelevated color="primary" no-caps icon="add" label="新增帳戶" @click="openNew" />
    </div>
    <div class="hero q-mb-md">
      <div class="col"><small>總資產（外幣依匯率換算成{{ CURRENCIES[book.base] }}）</small><div class="v num">{{ fmtS(total) }}</div></div>
      <div v-for="(v, t) in byType" :key="t" class="pc"><small>{{ ACCOUNT_TYPES[t] }}</small><b class="num">{{ fmtS(v) }}</b></div>
    </div>
    <div class="card">
      <template v-for="(list, t) in grouped" :key="t">
        <div class="grp">{{ ACCOUNT_TYPES[t] }}</div>
        <div v-for="a in list" :key="a.id" class="row-item clickable q-px-sm" @click="openEdit(a)">
          <span class="ic" :style="{ '--c': cvar(a.color) }">{{ a.name.slice(0, 1) }}</span>
          <div class="m"><b>{{ a.name }}</b><small>{{ a.note || ACCOUNT_TYPES[a.type] }}</small></div>
          <div class="text-right">
            <b class="num">{{ fmtC(a.balance, a.currency, book.base) }}</b>
            <small v-if="a.currency !== book.base" class="num">≈ {{ fmtS(a.balance * a.rate) }}，匯率 {{ a.rate }}</small>
            <small v-if="a.reserved" class="num">可用 {{ fmtC(a.balance - a.reserved, a.currency, book.base) }}，目標保留 {{ fmt(a.reserved) }}</small>
          </div>
        </div>
      </template>
      <div v-if="!book.liveAccounts.length" class="empty">還沒有帳戶</div>
      <q-expansion-item v-if="archived.length" dense :label="`已封存 ${archived.length} 個`" class="q-mt-sm text-muted">
        <div v-for="a in archived" :key="a.id" class="row-item clickable q-px-sm" style="opacity: .6" @click="openEdit(a)">
          <div class="m"><b>{{ a.name }}</b></div><b class="num">{{ fmtC(a.balance, a.currency, book.base) }}</b>
        </div>
      </q-expansion-item>
    </div>

    <EntityDialog v-model="e.open.value" :title="form.id ? '編輯帳戶' : '新增帳戶'" :saving="e.saving.value" :deletable="!!form.id" @save="save" @delete="remove">
      <q-input v-model="form.name" outlined label="名稱" placeholder="例如：郵局、Line Bank" />
      <q-select v-model="form.type" outlined emit-value map-options label="類型" :options="Object.entries(ACCOUNT_TYPES).map(([value, label]) => ({ label, value }))" />
      <div class="row q-col-gutter-sm">
        <q-select class="col-6" v-model="form.currency" outlined emit-value map-options label="幣別" :options="Object.entries(CURRENCIES).map(([value, label]) => ({ label: `${value} ${label}`, value }))" />
        <q-input v-if="form.currency !== book.base" class="col-6" v-model.number="form.rate" type="number" step="0.0001" outlined :label="`1 ${form.currency} = 多少${CURRENCIES[book.base]}`" />
      </div>
      <q-input v-model.number="form.opening" type="number" outlined :label="`期初餘額（${form.currency}）`" hint="開始記帳那天帳戶裡有多少錢。信用卡欠款可輸入負數" />
      <q-input v-model="form.note" outlined label="備註（選填）" />
      <div><div class="text-caption text-muted q-mb-xs">顏色</div><ColorPicker v-model="form.color" /></div>
      <q-toggle v-if="form.id" v-model="form.archived" label="封存這個帳戶（保留過去的交易，但不會出現在選單）" />
    </EntityDialog>
  </q-page>
</template>
<script setup>
import { computed, reactive } from 'vue'
import { useBookStore } from 'stores/book'
import { useEntity } from 'components/useEntity'
import { ACCOUNT_TYPES, CURRENCIES, cvar, fmt, fmtC, fmtS } from 'src/utils/format'
import EntityDialog from 'components/EntityDialog.vue'
import ColorPicker from 'components/ColorPicker.vue'

const book = useBookStore()
const e = useEntity()
const form = reactive({})
const total = computed(() => book.liveAccounts.reduce((s, a) => s + a.balance * a.rate, 0))
const byType = computed(() => book.liveAccounts.reduce((m, a) => { m[a.type] = (m[a.type] || 0) + a.balance * a.rate; return m }, {}))
const grouped = computed(() => book.liveAccounts.reduce((m, a) => { (m[a.type] ||= []).push(a); return m }, {}))
const archived = computed(() => book.accounts.filter(a => a.archived))

function openNew () { Object.assign(form, { id: null, name: '', type: 'bank', currency: book.base, rate: 1, opening: 0, note: '', color: 'brand', archived: false }); e.open.value = true }
function openEdit (a) {
  if (!book.canManage) return
  Object.assign(form, { id: a.id, name: a.name, type: a.type, currency: a.currency, rate: a.rate, opening: a.opening, note: a.note, color: a.color, archived: a.archived })
  e.open.value = true
}
function save () {
  const body = { name: form.name, type: form.type, currency: form.currency, rate: form.currency === book.base ? 1 : form.rate, opening: form.opening || 0, note: form.note || '', color: form.color }
  if (form.id) body.archived = form.archived
  return e.run(api => form.id ? api.patch(book.url(`/accounts/${form.id}`), body) : api.post(book.url('/accounts'), body), form.id ? '已儲存帳戶' : '已新增帳戶')
}
const remove = () => e.confirmDelete(`刪除「${form.name}」？有交易的帳戶不能刪除，請改用封存`, api => api.delete(book.url(`/accounts/${form.id}`)))
</script>
<style scoped>
.hero { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; background: var(--c-brand); color: #fff; border-radius: 20px; padding: 24px 28px; }
.hero small { opacity: .85; font-size: 13px; display: block; }
.hero .v { font-size: 38px; font-weight: 700; line-height: 1.2; }
.hero .pc { background: rgba(255,255,255,.13); border-radius: 12px; padding: 12px 16px; }
.hero .pc b { font-size: 17px; }
.grp { color: var(--muted); font-size: 12px; font-weight: 700; padding: 14px 0 2px; }
.ic { display: grid; place-items: center; width: 40px; height: 40px; border-radius: 10px; font-weight: 700; color: var(--c); background: color-mix(in srgb, var(--c) 15%, var(--surface)); flex: none; }
.text-right small { display: block; color: var(--muted); font-size: 12px; }
@media (max-width: 1023px) { .hero { padding: 18px; } .hero .v { font-size: 28px; } .hero .pc { flex: 1; } }
</style>
