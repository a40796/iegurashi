<template>
  <q-page class="page">
    <div class="page-head">
      <div class="t"><p>用看板管理家事和輪值，完成就打卡</p><h1>家事分工</h1></div>
      <q-btn v-if="book.canEdit" unelevated color="primary" no-caps icon="add" label="新增家事" @click="openNew" />
    </div>

    <div class="grid grid-3 kanban">
      <div v-for="col in COLUMNS" :key="col.key" class="card col-card">
        <div class="card-head"><h2>{{ col.label }}</h2><span class="sub num">{{ grouped[col.key].length }}</span></div>

        <div v-for="c in grouped[col.key]" :key="c.id" class="chore-card" :style="{ '--c': cvar(c.color) }">
          <div class="row items-center no-wrap q-gutter-x-xs">
            <b class="col" :class="{ clickable: book.canEdit }" @click="openEdit(c)">{{ c.name }}</b>
            <q-icon v-if="c.is_recurring" name="repeat" size="16px" class="text-muted" title="重複任務" />
          </div>
          <div v-if="c.note" class="sub">{{ c.note }}</div>
          <div class="row items-center q-gutter-x-xs q-mt-xs no-wrap">
            <template v-if="c.member_id">
              <span class="av" :style="{ background: cvar(book.mem(c.member_id).color) }">{{ book.mem(c.member_id).name.slice(0, 1) }}</span>
              <span class="sub">{{ book.mem(c.member_id).name }}</span>
            </template>
            <span v-else class="sub">不指定負責人</span>
            <q-space />
            <b v-if="c.is_recurring && c.streak" class="sub num">🔥 連續 {{ c.streak }} 次</b>
          </div>
          <div v-if="c.rotation.length" class="sub rotation">輪值：{{ c.rotation.map(id => book.mem(id).name).join(' → ') }}</div>

          <div v-if="book.canEdit" class="row q-gutter-xs q-mt-sm">
            <q-btn v-if="col.key === 'todo'" dense outline no-caps size="sm" color="primary" label="開始" @click="move(c, 'doing')" />
            <q-btn v-if="col.key === 'todo' || col.key === 'doing'" dense unelevated no-caps size="sm" color="positive" label="完成打卡" @click="move(c, 'done')" />
            <q-btn v-if="col.key === 'doing'" dense flat no-caps size="sm" label="退回待辦" @click="move(c, 'todo')" />
            <q-space />
            <q-btn v-if="col.key === 'done'" dense flat no-caps size="sm" color="negative" label="刪除" @click="remove(c)" />
          </div>
        </div>

        <div v-if="!grouped[col.key].length" class="empty">沒有項目</div>
      </div>
    </div>

    <EntityDialog v-model="open" :title="mf.id ? '編輯家事' : '新增家事'" :saving="saving" :deletable="!!mf.id" @save="save" @delete="removeCurrent">
      <q-input v-model="mf.name" outlined label="名稱" placeholder="例如：倒垃圾" />
      <q-input v-model="mf.note" outlined label="備註（選填）" />
      <div><div class="text-caption text-muted q-mb-xs">顏色</div><ColorPicker v-model="mf.color" /></div>
      <q-select v-model="mf.memberId" outlined emit-value map-options clearable label="負責人（選填）" :options="memberOpts" />
      <q-select v-model="mf.rotation" outlined multiple emit-value map-options use-chips label="輪值名單（選填，依序排列）" :options="memberOpts" />
      <q-toggle v-model="mf.isRecurring" label="重複任務：完成後自動輪替給下一位、回到待辦" />
    </EntityDialog>
  </q-page>
</template>
<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useQuasar } from 'quasar'
import { useBookStore } from 'stores/book'
import { api, errorText } from 'boot/api'
import { cvar } from 'src/utils/format'
import EntityDialog from 'components/EntityDialog.vue'
import ColorPicker from 'components/ColorPicker.vue'

const $q = useQuasar()
const book = useBookStore()
const items = ref([])
const open = ref(false)
const saving = ref(false)
const mf = reactive({})

const COLUMNS = [
  { key: 'todo', label: '待辦' },
  { key: 'doing', label: '進行中' },
  { key: 'done', label: '已完成' },
]
const grouped = computed(() => ({
  todo: items.value.filter(c => c.status === 'todo'),
  doing: items.value.filter(c => c.status === 'doing'),
  done: items.value.filter(c => c.status === 'done'),
}))
const memberOpts = computed(() => book.liveMembers.map(m => ({ label: m.name, value: m.id })))

async function load () {
  items.value = (await api.get(book.url('/chores'))).data
}
onMounted(load)
watch(() => book.currentId, load)

function openNew () {
  Object.assign(mf, { id: null, name: '', note: '', color: 'home', memberId: null, rotation: [], isRecurring: false })
  open.value = true
}
function openEdit (c) {
  if (!book.canEdit) return
  Object.assign(mf, { id: c.id, name: c.name, note: c.note, color: c.color, memberId: c.member_id, rotation: [...c.rotation], isRecurring: c.is_recurring })
  open.value = true
}
async function save () {
  saving.value = true
  const { id, ...body } = mf
  try {
    if (id) await api.patch(book.url(`/chores/${id}`), body)
    else await api.post(book.url('/chores'), body)
    open.value = false
    $q.notify({ type: 'positive', message: '已儲存' })
    await load()
  } catch (e) {
    $q.notify({ type: 'negative', message: errorText(e) })
  } finally {
    saving.value = false
  }
}
function removeCurrent () {
  $q.dialog({ title: '刪除家事', message: `確定刪除「${mf.name}」？`, cancel: true, ok: { label: '刪除', color: 'negative' } })
    .onOk(async () => {
      try {
        await api.delete(book.url(`/chores/${mf.id}`))
        open.value = false
        await load()
      } catch (e) { $q.notify({ type: 'negative', message: errorText(e) }) }
    })
}
async function move (c, status) {
  try {
    await api.patch(book.url(`/chores/${c.id}`), { status })
    await load()
  } catch (e) { $q.notify({ type: 'negative', message: errorText(e) }) }
}
function remove (c) {
  $q.dialog({ title: '刪除家事', message: `確定刪除「${c.name}」？`, cancel: true, ok: { label: '刪除', color: 'negative' } })
    .onOk(async () => {
      try {
        await api.delete(book.url(`/chores/${c.id}`))
        await load()
      } catch (e) { $q.notify({ type: 'negative', message: errorText(e) }) }
    })
}
</script>
<style scoped>
.kanban { align-items: start; }
.col-card { padding: 12px; }
.chore-card { background: var(--bg); border-left: 3px solid var(--c); border-radius: 10px; padding: 10px 12px; margin-bottom: 8px; }
.chore-card .rotation { margin-top: 2px; }
.av { display: grid; place-items: center; width: 22px; height: 22px; border-radius: 50%; color: #fff; font-weight: 700; font-size: 11px; flex: none; }
</style>
