<template>
  <q-dialog :model-value="book.salaryView.open" @update:model-value="v => (book.salaryView.open = v)">
    <q-card class="sheet">
      <q-card-section class="row items-center">
        <div class="text-h6 col">{{ memos.length ? '薪資明細' : '收入明細' }}</div>
        <q-btn flat round dense icon="close" v-close-popup />
      </q-card-section>
      <div v-if="!main" class="flex flex-center" style="min-height: 120px"><q-spinner size="30px" color="primary" /></div>
      <q-card-section v-else class="q-gutter-y-sm">
        <div class="row justify-between items-baseline">
          <span class="text-muted">{{ memos.length ? '薪資總額' : book.cat(main.category_id).name }}</span>
          <b class="num" style="font-size: 20px">{{ fmt(gross) }}</b>
        </div>
        <div class="text-caption text-muted">{{ md(main.date) }} · {{ book.mem(main.member_id).name }}{{ main.note ? ' · ' + main.note : '' }}</div>

        <template v-if="memos.length">
          <q-separator />
          <div v-for="m in memos" :key="m.id" class="row items-center no-wrap q-py-xs q-gutter-x-sm">
            <CatIcon v-bind="book.cat(m.category_id)" :size="28" />
            <div class="col ellipsis">{{ m.note }}</div>
            <b class="num text-expense">−{{ fmt(m.amount) }}</b>
          </div>
          <q-separator />
          <div class="row justify-between items-baseline">
            <span class="text-weight-bold">淨入帳 · {{ book.acc(main.account_id).name }}</span>
            <b class="num text-income" style="font-size: 18px">+{{ fmt(main.amount) }}</b>
          </div>
        </template>

        <template v-else-if="siblings.length">
          <div class="text-caption text-muted">存入 {{ book.acc(main.account_id).name }}，並依分配規則產生：</div>
          <div v-for="s in siblings" :key="s.id" class="row items-center no-wrap q-py-xs q-gutter-x-sm">
            <CatIcon v-if="s.type === 'expense'" v-bind="book.cat(s.category_id)" :size="28" />
            <CatIcon v-else icon="轉" color="transfer" :size="28" />
            <div class="col ellipsis">{{ s.note }}</div>
            <b class="num" :class="s.type === 'expense' ? 'text-expense' : ''">{{ s.type === 'expense' ? '−' : '' }}{{ fmt(s.amount) }}</b>
          </div>
        </template>
      </q-card-section>
      <q-card-actions v-if="main && book.canEdit" align="right">
        <q-btn flat no-caps color="primary" label="編輯" @click="editThis" />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>
<script setup>
import { computed, ref, watch } from 'vue'
import { useBookStore } from 'stores/book'
import { api } from 'boot/api'
import { fmt, md } from 'src/utils/format'
import CatIcon from './CatIcon.vue'

const book = useBookStore()
const data = ref(null)
const main = computed(() => data.value?.find(r => !r.is_memo) || null)
const memos = computed(() => data.value?.filter(r => r.is_memo) || [])
const siblings = computed(() => data.value?.filter(r => r !== main.value && !r.is_memo) || [])
const gross = computed(() => memos.value.length ? (+main.value.amount + memos.value.reduce((s, m) => s + +m.amount, 0)) : +main.value?.amount)

watch(() => book.salaryView.open, async open => {
  data.value = null
  if (!open || !book.salaryView.groupId) return
  data.value = (await api.get(book.url(`/transactions/group/${book.salaryView.groupId}`))).data
})

function editThis () {
  const t = main.value
  book.salaryView.open = false
  book.openTx({ edit: t })
}
</script>
