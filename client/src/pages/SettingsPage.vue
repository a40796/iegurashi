<template>
  <q-page class="page">
    <div class="page-head"><div class="t"><p>這些設定所有成員共用</p><h1>設定</h1></div></div>
    <div class="grid grid-3">
      <div class="col-stack">
        <div class="card">
          <div class="card-head"><h2>帳本</h2><q-btn v-if="book.canManage" flat dense no-caps color="primary" label="改名" @click="rename" /></div>
          <div class="row justify-between q-py-xs"><span class="text-muted">名稱</span><b>{{ book.book.name }}</b></div>
          <div class="row justify-between q-py-xs"><span class="text-muted">主幣別</span><b>{{ CURRENCIES[book.base] }} {{ book.base }}</b></div>
          <div class="row justify-between q-py-xs"><span class="text-muted">我的權限</span><b>{{ ROLES[book.role] }}</b></div>
        </div>
        <div class="card">
          <div class="card-head"><h2>成員</h2><q-btn v-if="book.canManage" flat dense no-caps color="primary" icon="add" label="邀請" @click="openInvite" /></div>
          <div v-for="m in book.members" :key="m.id" class="row-item clickable q-px-sm" :style="m.archived ? 'opacity:.55' : ''" @click="openMember(m)">
            <span class="av" :style="{ background: cvar(m.color) }">{{ m.name.slice(0, 1) }}</span>
            <div class="m"><b>{{ m.name }}</b> <span v-if="m.id === book.me.id" class="tag" style="--c: var(--c-brand)">我</span>
              <small>{{ ROLES[m.role] }} · {{ m.user_id ? '已登入帳號' : '沒有綁定帳號' }}{{ m.line_user_id ? ' · 已綁定 LINE' : '' }}{{ m.archived ? ' · 已封存' : '' }}</small></div>
          </div>
          <template v-if="book.invites.length">
            <div class="text-caption text-muted text-weight-bold q-mt-md">等待加入</div>
            <div v-for="i in book.invites" :key="i.id" class="row-item">
              <div class="m"><b>{{ i.name }}</b> <span class="tag" style="--c: var(--c-transfer)">{{ ROLES[i.role] }}</span><small>邀請碼 <b class="num">{{ i.code }}</b></small></div>
              <q-btn flat dense round icon="content_copy" aria-label="複製邀請碼" @click="copy(i.code)" />
              <q-btn flat dense round icon="close" aria-label="取消邀請" @click="cancelInvite(i)" />
            </div>
          </template>
          <q-btn v-if="book.canManage" flat dense no-caps color="primary" class="q-mt-sm" label="不用邀請，直接新增成員（例如小孩）" @click="openMember()" />
        </div>
        <div class="card">
          <h2 class="q-mb-sm">帳號</h2>
          <div class="row justify-between q-py-xs"><span class="text-muted">Email</span><b>{{ auth.user?.email }}</b></div>
          <q-btn outline no-caps class="full-width q-mt-sm" label="登出" @click="logout" />
          <q-btn v-if="book.canManage" flat no-caps color="negative" class="full-width q-mt-sm" label="刪除這本帳本" @click="deleteBook" />
        </div>
      </div>
      <div v-for="kind in ['expense', 'income']" :key="kind" class="card">
        <div class="card-head"><h2>{{ kind === 'expense' ? '支出分類' : '收入分類' }}</h2><q-btn v-if="book.canManage" flat dense no-caps color="primary" icon="add" label="新增" @click="openCat(null, kind)" /></div>
        <div v-for="c in book.categories.filter(x => x.kind === kind)" :key="c.id" class="row-item clickable q-px-sm" :style="c.archived ? 'opacity:.55' : ''" @click="openCat(c)">
          <CatIcon v-bind="c" :size="28" />
          <div class="m"><b>{{ c.name }}</b><small>{{ c.is_fixed ? '固定支出，不計入預算' : '' }}{{ c.archived ? ' 已封存' : '' }}</small></div>
          <q-icon name="chevron_right" class="text-muted" />
        </div>
      </div>
    </div>

    <EntityDialog v-model="me.open.value" :title="mf.id ? '編輯成員' : '新增成員'" :saving="me.saving.value" :deletable="!!mf.id && mf.id !== book.me.id" @save="saveMember" @delete="removeMember">
      <q-input v-model="mf.name" outlined label="名字" />
      <div><div class="text-caption text-muted q-mb-xs">權限</div>
        <q-btn-toggle v-model="mf.role" spread no-caps unelevated toggle-color="primary" :options="Object.entries(ROLES).map(([value, label]) => ({ label, value }))" />
        <div class="sub q-mt-xs">{{ ROLE_DESC[mf.role] }}</div></div>
      <div><div class="text-caption text-muted q-mb-xs">顏色</div><ColorPicker v-model="mf.color" /></div>
      <q-input v-model="mf.lineUserId" outlined label="LINE User ID（選填）" hint="綁定後可以收到訂閱／帳單到期等推播提醒" />
      <q-toggle v-if="mf.id && mf.id !== book.me.id" v-model="mf.archived" label="封存這位成員（保留過去的交易）" />
    </EntityDialog>

    <EntityDialog v-model="inv.open.value" title="邀請成員" save-label="建立邀請" :saving="inv.saving.value" @save="saveInvite">
      <q-input v-model="invf.name" outlined label="對方的名字" placeholder="例如：阿嬤" />
      <q-input v-model="invf.email" outlined type="email" label="Email（選填）" />
      <div><div class="text-caption text-muted q-mb-xs">權限</div>
        <q-btn-toggle v-model="invf.role" spread no-caps unelevated toggle-color="primary" :options="Object.entries(ROLES).map(([value, label]) => ({ label, value }))" />
        <div class="sub q-mt-xs">{{ ROLE_DESC[invf.role] }}</div></div>
      <p class="sub">建立後會產生邀請碼。對方註冊登入後，在「切換帳本 → 輸入邀請碼」加入</p>
    </EntityDialog>

    <EntityDialog v-model="ce.open.value" :title="cf.id ? '編輯分類' : '新增分類'" :saving="ce.saving.value" :deletable="!!cf.id" @save="saveCat" @delete="removeCat">
      <div class="row q-col-gutter-sm">
        <q-input class="col-8" v-model="cf.name" outlined label="名稱" placeholder="例如：寵物" />
        <q-input class="col-4" v-model="cf.icon" outlined label="圖示文字" maxlength="2" />
      </div>
      <div><div class="text-caption text-muted q-mb-xs">顏色</div><ColorPicker v-model="cf.color" /></div>
      <q-toggle v-if="cf.kind === 'expense'" v-model="cf.isFixed" label="固定支出（不計入預算，例如房租、管理費）" />
      <q-toggle v-if="cf.id" v-model="cf.archived" label="封存這個分類（保留過去的交易）" />
    </EntityDialog>
  </q-page>
</template>
<script setup>
import { reactive } from 'vue'
import { useQuasar, copyToClipboard } from 'quasar'
import { useRouter } from 'vue-router'
import { api, errorText } from 'boot/api'
import { useBookStore } from 'stores/book'
import { useAuthStore } from 'stores/auth'
import { useEntity } from 'components/useEntity'
import { CURRENCIES, ROLES, ROLE_DESC, cvar } from 'src/utils/format'
import EntityDialog from 'components/EntityDialog.vue'
import ColorPicker from 'components/ColorPicker.vue'
import CatIcon from 'components/CatIcon.vue'

const $q = useQuasar()
const router = useRouter()
const book = useBookStore()
const auth = useAuthStore()
const me = useEntity()
const inv = useEntity()
const ce = useEntity()
const mf = reactive({})
const invf = reactive({})
const cf = reactive({})

function rename () {
  $q.dialog({ title: '帳本名稱', prompt: { model: book.book.name, type: 'text' }, cancel: true })
    .onOk(name => me.run(a => a.patch(book.url(''), { name }), '已改名').then(() => book.loadBooks()))
}
function openMember (m) {
  if (!book.canManage) return
  Object.assign(mf, m ? { id: m.id, name: m.name, role: m.role, color: m.color, archived: m.archived, lineUserId: m.line_user_id || '' } : { id: null, name: '', role: 'editor', color: 'other', archived: false, lineUserId: '' })
  me.open.value = true
}
function saveMember () {
  const { id, ...body } = mf
  body.lineUserId = body.lineUserId?.trim() || null
  if (!id) delete body.archived
  return me.run(a => id ? a.patch(book.url(`/members/${id}`), body) : a.post(book.url('/members'), body), '已儲存成員')
}
const removeMember = () => me.confirmDelete(`刪除「${mf.name}」？有交易紀錄的成員不能刪除，請改用封存`, a => a.delete(book.url(`/members/${mf.id}`)))
function openInvite () { Object.assign(invf, { name: '', email: '', role: 'editor' }); inv.open.value = true }
const saveInvite = () => inv.run(a => a.post(book.url('/invites'), invf), '已建立邀請，把邀請碼傳給對方')
const cancelInvite = i => inv.confirmDelete(`取消給「${i.name}」的邀請？`, a => a.delete(book.url(`/invites/${i.id}`)))
function copy (code) { copyToClipboard(code).then(() => $q.notify({ type: 'positive', message: '已複製邀請碼' })) }
function openCat (c, kind) {
  if (!book.canManage) return
  Object.assign(cf, c ? { id: c.id, name: c.name, icon: c.icon, color: c.color, kind: c.kind, isFixed: c.is_fixed, archived: c.archived }
    : { id: null, name: '', icon: '', color: 'other', kind, isFixed: false, archived: false })
  ce.open.value = true
}
function saveCat () {
  const { id, kind, ...rest } = cf
  const body = id ? rest : { ...rest, kind }
  if (!id) delete body.archived
  if (!body.icon && body.name) body.icon = body.name.slice(0, 1)
  return ce.run(a => id ? a.patch(book.url(`/categories/${id}`), body) : a.post(book.url('/categories'), body), '已儲存分類')
}
const removeCat = () => ce.confirmDelete(`刪除「${cf.name}」？有交易的分類不能刪除，請改用封存`, a => a.delete(book.url(`/categories/${cf.id}`)))
function logout () { auth.logout(); book.reset(); router.replace({ name: 'login' }) }
function deleteBook () {
  $q.dialog({ title: '刪除帳本', message: `確定刪除「${book.book.name}」？所有交易都會一起刪除，無法復原。請輸入帳本名稱確認`, prompt: { model: '', type: 'text' }, cancel: true, ok: { label: '刪除', color: 'negative' } })
    .onOk(async name => {
      if (name !== book.book.name) return $q.notify({ type: 'warning', message: '名稱不符，沒有刪除' })
      try {
        await api.delete(book.url(''))
        book.data = null
        await book.loadBooks()
        if (book.currentId) { await book.select(book.currentId); router.replace({ name: 'overview' }) } else router.replace({ name: 'onboarding' })
      } catch (e) { $q.notify({ type: 'negative', message: errorText(e) }) }
    })
}
</script>
<style scoped>
.av { display: grid; place-items: center; width: 30px; height: 30px; border-radius: 50%; color: #fff; font-weight: 700; font-size: 13px; flex: none; }
</style>
