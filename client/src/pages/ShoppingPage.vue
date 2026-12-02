<template>
  <q-page class="page">
    <div class="page-head"><div class="t"><p>全家即時共用，去全聯時直接在手機上勾選</p><h1>購物清單</h1></div></div>

    <form v-if="book.canEdit" class="card" style="padding: 16px" @submit.prevent="add">
      <div class="row q-gutter-sm no-wrap">
        <q-input class="col" v-model="newName" dense outlined placeholder="要買什麼？例如：雞蛋" />
        <q-input class="col-4 gt-xs" v-model="newNote" dense outlined placeholder="備註，例如：2 盒" />
        <q-btn unelevated color="primary" no-caps icon="add" label="加入" type="submit" :disable="!newName.trim()" :loading="adding" />
      </div>
    </form>

    <div class="card q-mt-md" style="padding: 8px 16px">
      <div v-for="it in unchecked" :key="it.id" class="row-item">
        <q-checkbox :model-value="it.checked" :disable="!book.canEdit" @update:model-value="toggle(it)" />
        <div class="m"><b>{{ it.name }}</b><small v-if="it.note">{{ it.note }}</small></div>
        <q-btn v-if="book.canEdit" flat round dense icon="close" aria-label="刪除" @click="remove(it)" />
      </div>
      <div v-if="!unchecked.length && !checked.length" class="empty">清單是空的，加點東西吧</div>
      <div v-else-if="!unchecked.length" class="empty">要買的都買完了</div>
    </div>

    <div v-if="checked.length" class="card q-mt-md" style="padding: 8px 16px">
      <div class="card-head q-pt-sm">
        <h2 class="text-muted" style="font-size: 13px">已買 {{ checked.length }} 項</h2>
        <q-btn v-if="book.canEdit" flat dense no-caps color="negative" label="清空已買的" @click="clearChecked" />
      </div>
      <div v-for="it in checked" :key="it.id" class="row-item" style="opacity: .55">
        <q-checkbox :model-value="it.checked" :disable="!book.canEdit" @update:model-value="toggle(it)" />
        <div class="m"><b style="text-decoration: line-through">{{ it.name }}</b><small v-if="it.note">{{ it.note }}</small></div>
        <q-btn v-if="book.canEdit" flat round dense icon="close" aria-label="刪除" @click="remove(it)" />
      </div>
    </div>
  </q-page>
</template>
<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { useQuasar } from 'quasar'
import { useBookStore } from 'stores/book'
import { api, errorText } from 'boot/api'

const $q = useQuasar()
const book = useBookStore()
const items = ref([])
const newName = ref('')
const newNote = ref('')
const adding = ref(false)

const unchecked = computed(() => items.value.filter(i => !i.checked))
const checked = computed(() => items.value.filter(i => i.checked))

async function load () {
  items.value = (await api.get(book.url('/shopping'))).data
}
onMounted(load)
watch(() => book.currentId, load)

async function add () {
  if (!newName.value.trim()) return
  adding.value = true
  try {
    await api.post(book.url('/shopping'), { name: newName.value.trim(), note: newNote.value.trim() })
    newName.value = ''
    newNote.value = ''
    await load()
  } catch (e) {
    $q.notify({ type: 'negative', message: errorText(e) })
  } finally {
    adding.value = false
  }
}
async function toggle (it) {
  try {
    await api.patch(book.url(`/shopping/${it.id}`), { checked: !it.checked })
    await load()
  } catch (e) { $q.notify({ type: 'negative', message: errorText(e) }) }
}
async function remove (it) {
  try {
    await api.delete(book.url(`/shopping/${it.id}`))
    await load()
  } catch (e) { $q.notify({ type: 'negative', message: errorText(e) }) }
}
function clearChecked () {
  $q.dialog({ title: '清空已買的', message: `確定刪除 ${checked.value.length} 項已勾選的項目？`, cancel: true, ok: { label: '清空', color: 'negative' } })
    .onOk(async () => {
      try {
        await api.delete(book.url('/shopping/checked'))
        await load()
      } catch (e) { $q.notify({ type: 'negative', message: errorText(e) }) }
    })
}
</script>
