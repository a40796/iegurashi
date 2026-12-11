<template>
  <div class="month-nav">
    <q-btn flat round size="md" icon="chevron_left" aria-label="上個月" @click="book.month = shiftMonth(book.month, -1)" />
    <b class="num">{{ monthLabel(book.month) }}</b>
    <q-btn flat round size="md" icon="chevron_right" aria-label="下個月" @click="book.month = shiftMonth(book.month, 1)" />
  </div>
</template>
<script setup>
import { useBookStore } from 'stores/book'
import { monthLabel, shiftMonth } from 'src/utils/format'
const book = useBookStore()
</script>
<style scoped>
.month-nav { display: inline-flex; align-items: center; gap: 4px; background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 4px; }
.month-nav b { padding: 0 10px; font-size: 18px; white-space: nowrap; }
</style>
