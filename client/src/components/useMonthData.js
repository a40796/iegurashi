import { ref, watch } from 'vue'
import { api } from 'boot/api'
import { useBookStore } from 'stores/book'

/** 依目前月份載入摘要與交易，月份或資料變動時自動重新載入 */
export function useMonthData ({ transactions = true, summary = true } = {}) {
  const book = useBookStore()
  const sum = ref(null)
  const txs = ref([])
  const loading = ref(false)
  async function load () {
    if (!book.currentId) return
    loading.value = true
    try {
      const [s, t] = await Promise.all([
        summary ? api.get(book.url('/reports/summary'), { params: { month: book.month } }) : null,
        transactions ? api.get(book.url('/transactions'), { params: { month: book.month } }) : null,
      ])
      if (s) sum.value = s.data
      if (t) txs.value = t.data
    } finally {
      loading.value = false
    }
  }
  watch(() => [book.month, book.version, book.currentId], load, { immediate: true })
  return { sum, txs, loading, reload: load }
}
