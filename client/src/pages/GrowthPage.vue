<template>
  <q-page class="page">
    <div class="page-head">
      <div class="t"><p>身高體重、疫苗、第一次會做的事，都記在同一條時間軸上</p><h1>寶寶成長紀錄</h1></div>
      <q-btn v-if="book.canEdit" outline no-caps icon="add" label="新增寶寶" @click="openBaby()" />
      <q-btn v-if="book.canEdit && baby" unelevated color="primary" no-caps icon="add" label="新增紀錄" @click="openEvent()" />
    </div>

    <div v-if="!babies.length" class="card empty">還沒有寶寶資料，先新增一個吧</div>

    <template v-else>
      <div v-if="babies.length > 1" class="row q-gutter-sm q-mb-md">
        <q-chip v-for="b in babies" :key="b.id" clickable :selected="b.id === currentBabyId"
          :color="b.id === currentBabyId ? 'primary' : undefined" :text-color="b.id === currentBabyId ? 'white' : undefined"
          @click="currentBabyId = b.id">{{ b.name }}</q-chip>
      </div>

      <div class="card row items-center q-gutter-md no-wrap q-mb-md">
        <img v-if="baby.photo_path" :src="assetUrl(baby.photo_path)" class="baby-photo clickable" alt="" @click="openLightbox(baby.photo_path, 'image')">
        <span v-else class="baby-photo av" :style="{ background: cvar(baby.color) }">{{ baby.name.slice(0, 1) }}</span>
        <div class="col">
          <div class="text-h6">{{ baby.name }}</div>
          <div class="sub">{{ baby.birth_date }} 出生 · {{ ageLabel(baby.birth_date) }}</div>
        </div>
        <q-btn v-if="book.canEdit" flat dense no-caps label="編輯" @click="openBaby(baby)" />
      </div>

      <div class="grid grid-2 q-mb-md">
        <div class="card">
          <h2 class="q-mb-sm">身高（cm）</h2>
          <svg v-if="measurements.length" viewBox="0 0 300 120" class="chart-svg">
            <polyline :points="linePoints(measurements, 'height_cm')" fill="none" stroke="var(--c-baby)" stroke-width="2" />
            <circle v-for="p in linePointsXY(measurements, 'height_cm')" :key="p.x" :cx="p.x" :cy="p.y" r="3" fill="var(--c-baby)" />
          </svg>
          <div v-else class="empty">還沒有身高紀錄</div>
        </div>
        <div class="card">
          <h2 class="q-mb-sm">體重（kg）</h2>
          <svg v-if="measurements.length" viewBox="0 0 300 120" class="chart-svg">
            <polyline :points="linePoints(measurements, 'weight_kg')" fill="none" stroke="var(--c-income)" stroke-width="2" />
            <circle v-for="p in linePointsXY(measurements, 'weight_kg')" :key="p.x" :cx="p.x" :cy="p.y" r="3" fill="var(--c-income)" />
          </svg>
          <div v-else class="empty">還沒有體重紀錄</div>
        </div>
      </div>

      <div class="card">
        <h2 class="q-mb-sm">時間軸</h2>
        <div v-for="e in timelineDesc" :key="e.id" class="row-item clickable" @click="openEvent(e)">
          <span class="ev-icon">{{ eventIcon(e) }}</span>
          <div class="m">
            <b>{{ eventTitle(e) }}</b>
            <small>{{ e.date }}{{ e.note ? ' · ' + e.note : '' }}</small>
          </div>
          <div v-if="e.media_path" class="thumb-wrap" @click.stop="openLightbox(e.media_path, e.media_type)">
            <video v-if="e.media_type === 'video'" :src="assetUrl(e.media_path)" class="thumb" muted preload="metadata" />
            <img v-else :src="assetUrl(e.media_path)" class="thumb" alt="">
            <q-icon v-if="e.media_type === 'video'" name="play_circle" class="play-badge" />
          </div>
        </div>
        <div v-if="!events.length" class="empty">還沒有任何紀錄</div>
      </div>
    </template>

    <!-- 放大檢視 -->
    <q-dialog v-model="lightboxOpen">
      <video v-if="lightboxType === 'video'" :src="lightboxUrl" controls autoplay class="lightbox-media" />
      <img v-else :src="lightboxUrl" class="lightbox-media" alt="">
    </q-dialog>

    <!-- 寶寶資料 -->
    <EntityDialog v-model="babyOpen" :title="bf.id ? '編輯寶寶' : '新增寶寶'" :saving="savingBaby" :deletable="!!bf.id" delete-label="刪除寶寶" @save="saveBaby" @delete="removeBaby">
      <q-input v-model="bf.name" outlined label="名字" placeholder="例如：甯甯" />
      <q-input v-model="bf.birthDate" type="date" outlined label="出生日期" />
      <div><div class="text-caption text-muted q-mb-xs">顏色</div><ColorPicker v-model="bf.color" /></div>
      <img v-if="bf.id && baby?.photo_path && !bf.photoFile" :src="assetUrl(baby.photo_path)" class="preview clickable" alt="" @click="openLightbox(baby.photo_path, 'image')">
      <q-file v-model="bf.photoFile" outlined label="大頭照（選填）" accept="image/jpeg,image/png,image/webp" clearable>
        <template #prepend><q-icon name="photo_camera" /></template>
      </q-file>
    </EntityDialog>

    <!-- 成長紀錄 -->
    <EntityDialog v-model="eventOpen" :title="ef.id ? '編輯紀錄' : '新增紀錄'" :saving="savingEvent" :deletable="!!ef.id" @save="saveEvent" @delete="removeEvent">
      <q-btn-toggle v-model="ef.type" spread no-caps unelevated toggle-color="primary"
        :options="[{ label: '量身高體重', value: 'measurement' }, { label: '打疫苗', value: 'vaccine' }, { label: '里程碑', value: 'milestone' }]" />
      <q-input v-model="ef.date" type="date" outlined label="日期" />
      <template v-if="ef.type === 'measurement'">
        <div class="row q-col-gutter-sm">
          <q-input class="col-4" v-model.number="ef.heightCm" type="number" step="0.1" outlined label="身高（cm）" />
          <q-input class="col-4" v-model.number="ef.weightKg" type="number" step="0.01" outlined label="體重（kg）" />
          <q-input class="col-4" v-model.number="ef.headCm" type="number" step="0.1" outlined label="頭圍（cm，選填）" />
        </div>
      </template>
      <q-input v-else v-model="ef.title" outlined :label="ef.type === 'vaccine' ? '疫苗名稱' : '里程碑標題'" :placeholder="ef.type === 'vaccine' ? '例如：五合一疫苗' : '例如：第一次翻身'" />
      <q-input v-model="ef.note" outlined label="備註（選填）" />
      <template v-if="ef.id && currentMedia && !ef.mediaFile">
        <video v-if="currentMediaType === 'video'" :src="assetUrl(currentMedia)" controls class="preview" />
        <img v-else :src="assetUrl(currentMedia)" class="preview clickable" alt="" @click="openLightbox(currentMedia, currentMediaType)">
        <q-btn flat dense no-caps size="sm" color="negative" label="移除附件" @click="ef.removePhoto = true; currentMedia = null" />
      </template>
      <q-file v-model="ef.mediaFile" outlined label="照片／影片（選填）" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime" clearable hint="影片最大 100MB">
        <template #prepend><q-icon name="photo_camera" /></template>
      </q-file>
    </EntityDialog>
  </q-page>
</template>
<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useQuasar } from 'quasar'
import { useBookStore } from 'stores/book'
import { api, errorText } from 'boot/api'
import { cvar, assetUrl, today } from 'src/utils/format'
import EntityDialog from 'components/EntityDialog.vue'
import ColorPicker from 'components/ColorPicker.vue'

const $q = useQuasar()
const book = useBookStore()
const babies = ref([])
const currentBabyId = ref(null)
const events = ref([])

const baby = computed(() => babies.value.find(b => b.id === currentBabyId.value) || null)
const measurements = computed(() => events.value.filter(e => e.type === 'measurement').sort((a, b) => a.date.localeCompare(b.date)))
const timelineDesc = computed(() => [...events.value].sort((a, b) => b.date.localeCompare(a.date)))

function ageLabel (birthDate) {
  const [by, bm, bd] = birthDate.split('-').map(Number)
  const [ty, tm, td] = today().split('-').map(Number)
  let months = (ty - by) * 12 + (tm - bm) - (td < bd ? 1 : 0)
  if (months < 0) return '尚未出生'
  const y = Math.floor(months / 12); const m = months % 12
  return y > 0 ? `${y} 歲 ${m} 個月` : `${m} 個月大`
}
function eventIcon (e) { return e.type === 'measurement' ? '📏' : e.type === 'vaccine' ? '💉' : '🌟' }
function eventTitle (e) {
  if (e.type === 'measurement') {
    const parts = []
    if (e.height_cm) parts.push(`身高 ${e.height_cm}cm`)
    if (e.weight_kg) parts.push(`體重 ${e.weight_kg}kg`)
    if (e.head_cm) parts.push(`頭圍 ${e.head_cm}cm`)
    return parts.join('、') || '量身高體重'
  }
  return e.title
}
function linePointsXY (data, key, w = 300, h = 120, pad = 10) {
  const n = data.length
  const vals = data.map(d => d[key]).filter(v => v != null)
  if (!vals.length) return []
  const minV = Math.min(...vals); const maxV = Math.max(...vals); const span = maxV - minV || 1
  return data.map((d, i) => {
    if (d[key] == null) return null
    const x = n > 1 ? pad + (i / (n - 1)) * (w - 2 * pad) : w / 2
    const y = h - pad - ((d[key] - minV) / span) * (h - 2 * pad)
    return { x, y }
  }).filter(Boolean)
}
function linePoints (data, key, w = 300, h = 120, pad = 10) {
  return linePointsXY(data, key, w, h, pad).map(p => `${p.x},${p.y}`).join(' ')
}

async function loadBabies () {
  babies.value = (await api.get(book.url('/babies'))).data
  if (!babies.value.find(b => b.id === currentBabyId.value)) currentBabyId.value = babies.value[0]?.id || null
}
async function loadEvents () {
  events.value = currentBabyId.value ? (await api.get(book.url(`/babies/${currentBabyId.value}/events`))).data : []
}
onMounted(async () => { await loadBabies(); await loadEvents() })
watch(() => book.currentId, async () => { await loadBabies(); await loadEvents() })
watch(currentBabyId, loadEvents)

// ── 放大檢視 ──
const lightboxOpen = ref(false)
const lightboxUrl = ref('')
const lightboxType = ref('image')
function openLightbox (path, type) {
  lightboxUrl.value = assetUrl(path)
  lightboxType.value = type
  lightboxOpen.value = true
}

// ── 寶寶資料 ──
const babyOpen = ref(false)
const savingBaby = ref(false)
const bf = reactive({})
function openBaby (b) {
  Object.assign(bf, b
    ? { id: b.id, name: b.name, birthDate: b.birth_date, color: b.color, photoFile: null }
    : { id: null, name: '', birthDate: today(), color: 'baby', photoFile: null })
  babyOpen.value = true
}
async function saveBaby () {
  savingBaby.value = true
  const form = new FormData()
  form.append('name', bf.name)
  form.append('birthDate', bf.birthDate)
  form.append('color', bf.color)
  if (bf.photoFile) form.append('photo', bf.photoFile)
  try {
    if (bf.id) {
      await api.patch(book.url(`/babies/${bf.id}`), form)
    } else {
      const { data } = await api.post(book.url('/babies'), form)
      currentBabyId.value = data.id
    }
    babyOpen.value = false
    $q.notify({ type: 'positive', message: '已儲存' })
    await loadBabies()
  } catch (e) {
    $q.notify({ type: 'negative', message: errorText(e) })
  } finally {
    savingBaby.value = false
  }
}
function removeBaby () {
  $q.dialog({ title: '刪除寶寶', message: `確定刪除「${bf.name}」？所有成長紀錄跟照片都會一起刪除，無法復原`, cancel: true, ok: { label: '刪除', color: 'negative' } })
    .onOk(async () => {
      try {
        await api.delete(book.url(`/babies/${bf.id}`))
        babyOpen.value = false
        await loadBabies()
        await loadEvents()
      } catch (e) { $q.notify({ type: 'negative', message: errorText(e) }) }
    })
}

// ── 成長紀錄 ──
const eventOpen = ref(false)
const savingEvent = ref(false)
const ef = reactive({})
const currentMedia = ref(null)
const currentMediaType = ref('image')
function openEvent (e) {
  Object.assign(ef, e
    ? { id: e.id, type: e.type, date: e.date, title: e.title, note: e.note, heightCm: e.height_cm, weightKg: e.weight_kg, headCm: e.head_cm, mediaFile: null, removePhoto: false }
    : { id: null, type: 'measurement', date: today(), title: '', note: '', heightCm: null, weightKg: null, headCm: null, mediaFile: null, removePhoto: false })
  currentMedia.value = e?.media_path || null
  currentMediaType.value = e?.media_type || 'image'
  eventOpen.value = true
}
async function saveEvent () {
  savingEvent.value = true
  const form = new FormData()
  form.append('type', ef.type)
  form.append('date', ef.date)
  form.append('title', ef.title || '')
  form.append('note', ef.note || '')
  if (ef.type === 'measurement') {
    if (ef.heightCm) form.append('heightCm', ef.heightCm)
    if (ef.weightKg) form.append('weightKg', ef.weightKg)
    if (ef.headCm) form.append('headCm', ef.headCm)
  }
  if (ef.mediaFile) form.append('media', ef.mediaFile)
  else if (ef.removePhoto) form.append('removePhoto', 'true')
  try {
    if (ef.id) await api.patch(book.url(`/babies/${currentBabyId.value}/events/${ef.id}`), form)
    else await api.post(book.url(`/babies/${currentBabyId.value}/events`), form)
    eventOpen.value = false
    $q.notify({ type: 'positive', message: '已儲存' })
    await loadEvents()
  } catch (e) {
    $q.notify({ type: 'negative', message: errorText(e) })
  } finally {
    savingEvent.value = false
  }
}
function removeEvent () {
  $q.dialog({ title: '刪除紀錄', message: '確定刪除這筆紀錄？', cancel: true, ok: { label: '刪除', color: 'negative' } })
    .onOk(async () => {
      try {
        await api.delete(book.url(`/babies/${currentBabyId.value}/events/${ef.id}`))
        eventOpen.value = false
        await loadEvents()
      } catch (e) { $q.notify({ type: 'negative', message: errorText(e) }) }
    })
}
</script>
<style scoped>
.baby-photo { width: 64px; height: 64px; border-radius: 50%; object-fit: cover; flex: none; }
.baby-photo.av { display: grid; place-items: center; color: #fff; font-weight: 700; font-size: 26px; }
.chart-svg { width: 100%; height: 120px; display: block; }
.ev-icon { font-size: 20px; flex: none; width: 28px; text-align: center; }
.thumb-wrap { position: relative; flex: none; cursor: pointer; }
.thumb { width: 44px; height: 44px; border-radius: 8px; object-fit: cover; display: block; }
.play-badge { position: absolute; inset: 0; margin: auto; color: #fff; font-size: 20px; text-shadow: 0 1px 3px rgba(0, 0, 0, .6); pointer-events: none; }
.preview { max-width: 100%; max-height: 200px; border-radius: 10px; display: block; object-fit: cover; }
.lightbox-media { max-width: 90vw; max-height: 90vh; display: block; border-radius: 12px; }
</style>
