<template>
  <div class="tx clickable" role="button" tabindex="0" @click="$emit('open', tx)" @keydown.enter="$emit('open', tx)">
    <CatIcon v-bind="iconOf" />
    <div class="m">
      <div class="ti ellipsis">{{ tx.note || iconOf.name }}</div>
      <div class="me ellipsis">{{ meta }}</div>
    </div>
    <span class="amt num" :class="tx.type === 'income' ? 'text-income' : tx.type === 'transfer' ? 'text-transfer' : ''">{{ amountText }}</span>
  </div>
</template>
<script setup>
import { computed } from 'vue'
import { useBookStore } from 'stores/book'
import { fmtC, md } from 'src/utils/format'
import CatIcon from './CatIcon.vue'
const props = defineProps({ tx: Object })
defineEmits(['open'])
const book = useBookStore()
const iconOf = computed(() => props.tx.type === 'transfer' ? { icon: '轉', color: 'transfer', name: '轉帳' } : book.cat(props.tx.category_id))
const meta = computed(() => {
  const t = props.tx
  if (t.type === 'transfer') return `${md(t.date)} · ${book.acc(t.account_id).name} → ${book.acc(t.to_account_id).name}`
  return `${md(t.date)} · ${book.acc(t.account_id).name} · ${book.mem(t.member_id).name}${t.is_fixed ? ' · 固定' : ''}`
})
const amountText = computed(() => {
  const v = fmtC(props.tx.amount, book.acc(props.tx.account_id).currency, book.base)
  return props.tx.type === 'income' ? '+' + v : props.tx.type === 'expense' ? '−' + v : v
})
</script>
<style scoped>
.tx { display: flex; align-items: center; gap: 12px; padding: 10px 10px; }
.m { flex: 1; min-width: 0; }
.ti { font-weight: 500; font-size: 15px; }
.me { color: var(--muted); font-size: 12px; }
.amt { font-weight: 700; white-space: nowrap; }
</style>
