<template>
  <div class="ai-chat column no-wrap">
    <div v-if="enabled === false" class="card q-mb-md notice">
      AI 功能還沒設定。請管理者在伺服器的 <code>.env</code> 填入 <code>GEMMA_API_URL</code>、<code>GEMMA_USERNAME</code>、<code>GEMMA_PASSWORD</code> 後重新啟動。
    </div>

    <div ref="listEl" class="card col chat scroll">
      <div v-if="!msgs.length" class="intro">
        <div class="text-weight-bold q-mb-sm">試試看：</div>
        <div class="row q-gutter-sm">
          <q-chip v-for="s in suggestions" :key="s" clickable outline color="primary" @click="send(s)">{{ s }}</q-chip>
        </div>
      </div>

      <div v-for="m in msgs" :key="m.id" class="msg" :class="m.role">
        <!-- 使用者 -->
        <div v-if="m.role === 'user'" class="bubble" :class="{ photo: m.image }">
          <img v-if="m.image" :src="m.image" alt="收據照片" class="thumb">
          <span v-else>{{ m.text }}</span>
        </div>

        <!-- 記帳草稿 -->
        <div v-else-if="m.draft" class="bubble draft">
          <div class="text-caption text-muted q-mb-xs">{{ m.fromReceipt ? '從收據辨識出來的內容，確認一下：' : m.multi ? '這是其中一筆，確認一下：' : '幫你整理好了，確認一下：' }}</div>
          <div class="row items-center no-wrap q-gutter-sm">
            <CatIcon :icon="book.cat(m.draft.categoryId).icon" :color="book.cat(m.draft.categoryId).color" :size="36" />
            <div class="col">
              <div class="text-weight-bold">{{ book.cat(m.draft.categoryId).name }}<span v-if="m.draft.note" class="text-muted text-weight-regular"> · {{ m.draft.note }}</span></div>
              <div class="text-caption text-muted">{{ m.draft.date }} {{ weekday(m.draft.date) }} · {{ book.acc(m.draft.accountId || defaultAccount()).name }} · {{ book.mem(m.draft.memberId).name }}</div>
            </div>
            <div class="amt" :class="m.draft.type === 'income' ? 'text-positive' : ''">{{ m.draft.type === 'income' ? '+' : '−' }}{{ fmt(m.draft.amount) }}</div>
          </div>
          <ul v-if="m.draft.items?.length" class="items">
            <li v-for="(it, i) in m.draft.items" :key="i">{{ it.name }}<span v-if="it.qty && it.qty !== 1" class="q-ml-xs">×{{ it.qty }}</span><span v-if="it.price" class="text-muted q-ml-sm">{{ fmt(it.price) }}</span></li>
          </ul>
          <div v-if="m.state === 'saved'" class="text-positive text-weight-bold q-mt-sm"><q-icon name="check_circle" /> 已記入</div>
          <div v-else-if="m.state === 'cancelled'" class="text-muted q-mt-sm">已取消</div>
          <div v-else class="row q-gutter-sm q-mt-sm">
            <q-btn unelevated size="sm" no-caps color="primary" icon="check" label="確認儲存" :loading="m.saving" @click="saveDraft(m)" />
            <q-btn outline size="sm" no-caps color="primary" icon="edit" label="修改" @click="editDraft(m)" />
            <q-btn flat size="sm" no-caps label="取消" @click="m.state = 'cancelled'" />
          </div>
        </div>

        <!-- 多筆一起存 -->
        <div v-else-if="m.batch" class="bubble">
          <q-btn v-if="batchPending(m).length" unelevated size="sm" no-caps color="primary" icon="done_all"
            :label="`全部儲存（${batchPending(m).length} 筆）`" :loading="m.saving" @click="saveBatch(m)" />
          <span v-else class="text-caption text-muted">這幾筆都處理好了</span>
        </div>

        <!-- 其他頁面的新增/修改動作（預算、股票、資金分配筆記、購物清單、家事、寶寶成長、帳戶…） -->
        <div v-else-if="m.action" class="bubble draft">
          <div class="text-caption text-muted q-mb-xs">{{ m.action.label }}</div>
          <div>{{ m.action.summary }}</div>
          <div v-if="m.state === 'saved'" class="text-positive text-weight-bold q-mt-sm"><q-icon name="check_circle" /> 已完成</div>
          <div v-else-if="m.state === 'cancelled'" class="text-muted q-mt-sm">已取消</div>
          <div v-else class="row q-gutter-sm q-mt-sm">
            <q-btn unelevated size="sm" no-caps color="primary" icon="check" label="確認" :loading="m.saving" @click="saveAction(m)" />
            <q-btn flat size="sm" no-caps label="取消" @click="m.state = 'cancelled'" />
          </div>
        </div>

        <!-- 回答 -->
        <div v-else class="bubble" :class="{ error: m.error }">
          <div style="white-space: pre-wrap">{{ m.text }}</div>
          <q-expansion-item v-if="m.calls?.length" dense dense-toggle switch-toggle-side class="calls" header-class="text-caption text-muted q-px-none" label="查詢了哪些資料">
            <div v-for="(c, i) in m.calls" :key="i" class="text-caption text-muted">{{ describeCall(c) }}</div>
          </q-expansion-item>
        </div>
      </div>

      <div v-if="busy" class="msg assistant"><div class="bubble"><q-spinner-dots size="24px" color="primary" /> <span class="text-caption text-muted">{{ busyText }}</span></div></div>
    </div>

    <form class="composer row no-wrap items-center q-gutter-sm q-mt-md" @submit.prevent="send()">
      <q-btn v-if="book.canEdit" round flat color="primary" icon="photo_camera" aria-label="拍收據" :disable="busy || enabled === false" @click="fileEl.click()" />
      <input ref="fileEl" type="file" accept="image/*" capture="environment" hidden @change="onFile">
      <q-input v-model="input" class="col" outlined dense rounded :placeholder="book.canEdit ? '例如：午餐 120 元、這個月餐費花多少' : '問帳本問題，例如：這個月哪類最花錢'" :disable="enabled === false" maxlength="500" />
      <q-btn round unelevated color="primary" icon="send" type="submit" aria-label="送出" :disable="!input.trim() || busy || enabled === false" />
    </form>
  </div>
</template>

<script setup>
import { nextTick, onMounted, ref } from 'vue'
import { useQuasar, LocalStorage } from 'quasar'
import { useBookStore } from 'stores/book'
import { api, errorText } from 'boot/api'
import { fmt, weekday } from 'src/utils/format'
import CatIcon from 'components/CatIcon.vue'

const AI_TIMEOUT = 180000 // AI 回應比一般 API 慢，收據辨識尤其久
const $q = useQuasar()
const book = useBookStore()
const msgs = ref([])
const input = ref('')
const busy = ref(false)
const busyText = ref('')
const enabled = ref(null)
const listEl = ref(null)
const fileEl = ref(null)
let seq = 0

const suggestions = book.canEdit
  ? ['午餐 120 元', '昨天全聯買菜 486、午餐 150', '這個月餐費花多少', '股票本金餘額多少', '購物清單加牛奶']
  : ['這個月餐費花多少', '這個月哪類最花錢', '股票本金餘額多少']

onMounted(async () => {
  try { enabled.value = (await api.get(book.url('/ai/status'))).data.enabled } catch { enabled.value = null }
})

function push (m) {
  msgs.value.push({ id: ++seq, ...m })
  nextTick(() => { if (listEl.value) listEl.value.scrollTop = listEl.value.scrollHeight })
  return msgs.value[msgs.value.length - 1]
}

/** 給 AI 的對話脈絡：只帶最近幾則文字問答 */
function history () {
  return msgs.value.filter(m => m.text && !m.error && !m.image).slice(-6)
    .map(m => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.text }))
}

async function send (text) {
  const t = (text ?? input.value).trim()
  if (!t || busy.value) return
  const hist = history()
  push({ role: 'user', text: t })
  input.value = ''
  busy.value = true
  busyText.value = '思考中…'
  try {
    const { data } = await api.post(book.url('/ai/message'), { text: t, history: hist }, { timeout: AI_TIMEOUT })
    if (data.kind === 'drafts') {
      const multi = data.drafts.length > 1
      const added = data.drafts.map(d => push({ role: 'assistant', draft: d, state: 'pending', multi }))
      if (multi) push({ role: 'assistant', batch: added.map(m => m.id) })
    }
    else if (data.kind === 'action') push({ role: 'assistant', action: data.actionDraft, state: 'pending' })
    else push({ role: 'assistant', text: data.answer, calls: data.calls })
  } catch (e) {
    push({ role: 'assistant', text: errorText(e), error: true })
  } finally {
    busy.value = false
  }
}

/** 手機照片動輒 5MB 以上，先在瀏覽器縮到長邊 1600px 的 JPEG 再上傳 */
async function shrink (file) {
  const img = await new Promise((resolve, reject) => {
    const i = new Image()
    i.onload = () => resolve(i)
    i.onerror = reject
    i.src = URL.createObjectURL(file)
  })
  const scale = Math.min(1, 1600 / Math.max(img.width, img.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(img.width * scale)
  canvas.height = Math.round(img.height * scale)
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
  URL.revokeObjectURL(img.src)
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85))
  return { blob, preview: canvas.toDataURL('image/jpeg', 0.5) }
}

async function onFile (ev) {
  const file = ev.target.files?.[0]
  ev.target.value = ''
  if (!file) return
  busy.value = true
  busyText.value = '辨識收據中，可能要等一下…'
  try {
    const { blob, preview } = await shrink(file)
    push({ role: 'user', image: preview })
    const form = new FormData()
    form.append('photo', blob, 'receipt.jpg')
    const { data } = await api.post(book.url('/ai/receipt'), form, { timeout: AI_TIMEOUT })
    push({ role: 'assistant', draft: data, state: 'pending', fromReceipt: true })
  } catch (e) {
    push({ role: 'assistant', text: e?.response ? errorText(e) : '讀不到這張照片，請換一張試試', error: true })
  } finally {
    busy.value = false
  }
}

function defaultAccount () {
  const last = LocalStorage.getItem('lastAccount')
  // 沒有上次用過的帳戶時，優先用主幣別的帳戶，避免記到外幣帳戶
  return book.liveAccounts.find(a => a.id === last)?.id
    || book.liveAccounts.find(a => a.currency === book.base)?.id
    || book.liveAccounts[0]?.id || null
}

async function saveDraft (m, quiet = false) {
  const d = m.draft
  m.saving = true
  try {
    const accountId = d.accountId || defaultAccount()
    await api.post(book.url('/transactions'), {
      type: d.type, amount: d.amount, categoryId: d.categoryId, accountId, memberId: d.memberId || book.me?.id || null,
      date: d.date, note: d.note || '', applyRule: false,
    })
    LocalStorage.set('lastAccount', accountId)
    m.state = 'saved'
    if (!quiet) {
      $q.notify({ type: 'positive', message: `已記入 ${fmt(d.amount)}` })
      await book.refresh()
    }
  } catch (e) {
    $q.notify({ type: 'negative', message: errorText(e) })
  } finally {
    m.saving = false
  }
}

const batchPending = b => msgs.value.filter(m => b.batch.includes(m.id) && m.state === 'pending')
async function saveBatch (b) {
  b.saving = true
  for (const m of batchPending(b)) {
    await saveDraft(m, true)
    if (m.state !== 'saved') break
  }
  b.saving = false
  await book.refresh()
}

/** 其他頁面的新增/修改動作：直接呼叫 AI 已經準備好的既有 API（method/url/body） */
async function saveAction (m) {
  const a = m.action
  m.saving = true
  try {
    await api[a.method](book.url(a.url), a.body)
    m.state = 'saved'
    $q.notify({ type: 'positive', message: '已完成' })
    await book.refresh()
  } catch (e) {
    $q.notify({ type: 'negative', message: errorText(e) })
  } finally {
    m.saving = false
  }
}

/** 用一般的新增交易視窗開啟草稿，讓使用者改完再存 */
function editDraft (m) {
  book.openTx({ draft: { ...m.draft, accountId: m.draft.accountId || defaultAccount() }, onSaved: () => { m.state = 'saved' } })
}

const TOOL_LABELS = { budgets: '預算', stocks: '股票', fund_notes: '資金分配筆記', shopping: '購物清單', chores: '家事分工', growth: '寶寶成長', accounts: '帳戶', recurring: '定期收支' }
function describeCall (c) {
  const r = c.result || {}
  const range = r.from ? `${r.from} ~ ${r.to}` : ''
  if (c.tool === 'summary') return `統計 ${range}${c.args?.category ? ` · ${c.args.category}` : ''}：合計 ${fmt(r.total)}（${(r.rows || []).length} 組）`
  if (c.tool === 'transactions') return `明細 ${range}${c.args?.keyword ? ` · 「${c.args.keyword}」` : ''}：${r.count ?? 0} 筆`
  if (TOOL_LABELS[c.tool]) return `查詢${TOOL_LABELS[c.tool]}${r.error ? `：${r.error}` : ''}`
  return c.tool
}
</script>

<style scoped>
.ai-chat { height: 100%; min-height: 0; }
.chat { min-height: 240px; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; }
.intro { color: var(--muted); }
.msg { display: flex; }
.msg.user { justify-content: flex-end; }
.bubble { max-width: min(560px, 86%); padding: 10px 14px; border-radius: 18px; background: var(--bg); line-height: 1.6; }
.msg.user .bubble { background: var(--c-brand); color: #fff; border-bottom-right-radius: 6px; }
.msg.assistant .bubble { border-bottom-left-radius: 6px; }
.bubble.error { color: var(--q-negative); }
.bubble.draft { min-width: min(360px, 86vw); background: var(--surface); border: 1px solid color-mix(in srgb, var(--c-brand) 30%, transparent); }
.amt { font-size: 20px; font-weight: 700; white-space: nowrap; }
.items { margin: 8px 0 0; padding-left: 18px; font-size: 13px; }
.msg.user .bubble.photo { padding: 4px; }
.thumb { display: block; max-width: 200px; max-height: 240px; border-radius: 12px; }
.calls { margin-top: 4px; }
.notice code { background: var(--bg); padding: 0 4px; border-radius: 4px; }
.composer { flex: none; }
</style>
