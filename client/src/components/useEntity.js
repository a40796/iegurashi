import { ref } from 'vue'
import { useQuasar } from 'quasar'
import { api, errorText } from 'boot/api'
import { useBookStore } from 'stores/book'

/** 共用的「開啟、儲存、刪除」邏輯，給各種設定視窗使用 */
export function useEntity () {
  const $q = useQuasar()
  const book = useBookStore()
  const open = ref(false)
  const saving = ref(false)
  const editId = ref(null)

  async function run (fn, message) {
    saving.value = true
    try {
      await fn(api)
      $q.notify({ type: 'positive', message })
      open.value = false
      await book.refresh()
      return true
    } catch (e) {
      $q.notify({ type: 'negative', message: errorText(e) })
      return false
    } finally {
      saving.value = false
    }
  }

  function confirmDelete (message, fn) {
    $q.dialog({ title: '確認刪除', message, cancel: true, ok: { label: '刪除', color: 'negative' } })
      .onOk(() => run(fn, '已刪除'))
  }
  return { open, saving, editId, run, confirmDelete, book }
}
