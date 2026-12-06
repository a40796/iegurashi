<template>
  <q-page class="page">
    <div class="page-head">
      <div class="t"><p>把現在累積的錢自由列幾項分配，純粹是自己的筆記</p><h1>資金分配筆記</h1></div>
    </div>

    <div class="card">
      <div class="row items-center no-wrap">
        <div class="col">
          <div class="text-weight-bold">現在累積金額分配</div>
          <div class="sub">目前所有帳戶共 {{ fmt(totalBalance) }}，純粹自己記錄想怎麼分配，不會變成支出或收入</div>
        </div>
        <q-btn v-if="book.canEdit" flat dense no-caps color="primary" :label="fundNotes.length ? '編輯' : '分配'" @click="openFundAlloc" />
      </div>
      <div v-if="fundNotes.length" class="row q-gutter-xs q-mt-sm">
        <span v-for="n in fundNotes" :key="n.id" class="chip">{{ n.name }} {{ fmt(n.amount) }}</span>
      </div>
      <div v-if="fundNotes.length" class="text-caption q-mt-xs" :class="fundNotesTotal > totalBalance ? 'text-negative text-weight-bold' : 'text-muted'">
        {{ fundNotesTotal > totalBalance ? `⚠ 分配總額 ${fmt(fundNotesTotal)} 超過目前累積的 ${fmt(totalBalance)}` : `還有 ${fmt(totalBalance - fundNotesTotal)} 還沒分配` }}
      </div>
      <div v-else class="empty">還沒有分配，點「分配」開始列細項</div>
    </div>

    <!-- 現在累積金額分配 -->
    <q-dialog v-model="alloc.open.value">
      <q-card class="sheet">
        <q-card-section class="row items-center">
          <div class="text-h6 col">現在累積金額分配</div>
          <q-btn flat round dense icon="close" v-close-popup />
        </q-card-section>
        <q-card-section class="q-gutter-y-sm">
          <div class="sub">把目前所有帳戶加起來的 {{ fmt(totalBalance) }} 自由列幾項，純粹是自己的筆記，不會變成支出或收入，也不會動到帳戶的錢</div>
          <div v-for="(it, i) in allocItems" :key="i" class="alloc-row">
            <div class="row items-center no-wrap">
              <b class="col text-caption text-muted">細項</b>
              <q-btn flat dense round size="sm" icon="arrow_upward" :disable="i === 0" aria-label="往上移" @click="moveAllocItem(i, -1)" />
              <q-btn flat dense round size="sm" icon="arrow_downward" :disable="i === allocItems.length - 1" aria-label="往下移" @click="moveAllocItem(i, 1)" />
              <q-btn flat dense round size="sm" icon="close" aria-label="移除這項" @click="allocItems.splice(i, 1)" />
            </div>
            <div class="row q-col-gutter-sm">
              <q-input class="col-7" v-model="it.name" dense outlined placeholder="名稱，例如：出國用" />
              <q-input class="col-5" v-model.number="it.amount" type="number" dense outlined placeholder="金額" />
            </div>
          </div>
          <q-btn outline dense no-caps icon="add" label="新增細項" @click="allocItems.push({ name: '', amount: null })" />
          <div v-if="allocItems.length" class="text-caption text-weight-bold" :class="allocTotal > totalBalance ? 'text-negative' : 'text-positive'">{{ allocSummary }}</div>
        </q-card-section>
        <q-card-actions align="right">
          <q-btn unelevated color="primary" no-caps label="儲存分配" :loading="alloc.saving.value" @click="saveAlloc" />
        </q-card-actions>
      </q-card>
    </q-dialog>
  </q-page>
</template>
<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { useQuasar } from 'quasar'
import { useBookStore } from 'stores/book'
import { useEntity } from 'components/useEntity'
import { api } from 'boot/api'
import { fmt } from 'src/utils/format'

const $q = useQuasar()
const book = useBookStore()

const totalBalance = computed(() => book.liveAccounts.reduce((s, a) => s + a.balance * a.rate, 0))
const fundNotes = ref([])
onMounted(async () => { fundNotes.value = (await api.get(book.url('/fund-notes'))).data })
const fundNotesTotal = computed(() => fundNotes.value.reduce((s, n) => s + +n.amount, 0))

const alloc = useEntity()
const allocItems = reactive([])
const allocTotal = computed(() => allocItems.reduce((s, i) => s + (+i.amount || 0), 0))
const allocSummary = computed(() => {
  const over = allocTotal.value - totalBalance.value
  return over > 0 ? `分配總額超過 ${fmt(over)}，請調低` : `已分配 ${fmt(allocTotal.value)}，未分配 ${fmt(totalBalance.value - allocTotal.value)}`
})

function openFundAlloc () {
  allocItems.splice(0, allocItems.length, ...fundNotes.value.map(i => ({ name: i.name, amount: i.amount })))
  alloc.open.value = true
}
function moveAllocItem (i, dir) {
  const j = i + dir
  if (j < 0 || j >= allocItems.length) return
  ;[allocItems[i], allocItems[j]] = [allocItems[j], allocItems[i]]
}
function saveAlloc () {
  for (const it of allocItems) {
    if (!it.name?.trim() || !(+it.amount > 0)) { $q.notify({ type: 'negative', message: '細項請填完整（名稱、金額）' }); return }
  }
  const items = allocItems.map(i => ({ name: i.name, amount: +i.amount }))
  return alloc.run(async a => { fundNotes.value = (await a.put(book.url('/fund-notes'), { items })).data }, '已儲存分配')
}
</script>
<style scoped>
.chip { background: var(--surface); border-radius: 999px; padding: 2px 10px; font-size: 12px; font-weight: 700; }
.alloc-row { display: flex; flex-direction: column; gap: 6px; background: var(--bg); border-radius: 10px; padding: 8px 10px; }
</style>
