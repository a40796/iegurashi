<template>
  <q-page class="page">
    <div class="page-head">
      <div class="t"><p>到期自動記帳，或提醒你確認金額</p><h1>定期收支</h1></div>
      <q-btn v-if="book.canManage" unelevated color="primary" no-caps icon="add" label="新增定期" @click="openRec()" />
    </div>
    <div class="grid grid-main">
      <div class="card" style="padding: 8px 16px">
        <div v-for="r in book.recurring" :key="r.id" class="row-item">
          <span class="date-box num">{{ md(r.next_date) }}</span>
          <div class="m clickable q-px-xs" @click="openRec(r)">
            <b>{{ r.name }}</b> <span class="tag" :style="{ '--c': cvar(r.type) }">{{ TX_TYPES[r.type] }}</span>
            <small>{{ freqLabel(r) }} · {{ r.is_approx ? '約 ' : '' }}{{ fmt(r.amount) }} · {{ book.acc(r.account_id).name }}{{ r.type === 'income' && book.ruleFor(r.member_id, r.category_id) ? ' · 套用分配規則' : '' }}{{ r.remind_days_before != null ? ` · 到期前 ${r.remind_days_before} 天提醒` : '' }}</small>
          </div>
          <q-toggle :model-value="r.auto" :disable="!book.canManage" dense :aria-label="`${r.name} 自動記帳`" @update:model-value="toggleAuto(r, $event)"><span class="text-caption text-muted">自動</span></q-toggle>
          <q-btn v-if="book.canEdit" outline dense no-caps size="sm" color="primary" label="記入" @click="book.openTx({ recurring: r })" />
        </div>
        <div v-if="!book.recurring.length" class="empty">還沒有定期收支。房貸、管理費、薪資都適合放這裡</div>
      </div>
      <div class="col-stack">
        <div class="card">
          <div class="card-head"><h2>收入分配規則</h2><q-btn v-if="book.canManage" flat dense no-caps color="primary" icon="add" label="新增" @click="openRule()" /></div>
          <p class="sub q-mb-sm">某位成員的某種收入入帳時，自動記下固定支出並轉帳到其他帳戶；如果是薪資，裡面的固定支出項目也會變成「薪資」頁籤的細項範本，記薪水時自動帶出、可自行增減</p>
          <div v-for="(rl, i) in book.rules" :key="rl.id" class="row-item q-px-sm">
            <div class="m clickable" @click="openRule(rl)"><b>{{ rl.name }}</b><small>{{ book.mem(rl.member_id).name }}的{{ book.cat(rl.category_id).name }} · 固定支出 {{ rl.items.filter(i => i.kind === 'expense').length }} 項 · 轉帳 {{ rl.items.filter(i => i.kind === 'transfer').length }} 筆</small></div>
            <q-btn v-if="book.canManage" flat dense round size="sm" icon="arrow_upward" :disable="i === 0" aria-label="往上移" @click="moveRule(rl, -1)" />
            <q-btn v-if="book.canManage" flat dense round size="sm" icon="arrow_downward" :disable="i === book.rules.length - 1" aria-label="往下移" @click="moveRule(rl, 1)" />
            <q-icon name="chevron_right" class="text-muted clickable" @click="openRule(rl)" />
          </div>
          <div v-if="!book.rules.length" class="sub">還沒有規則</div>
        </div>
        <div class="card"><h2>自動和提醒的差別</h2><p class="sub q-mt-sm" style="font-size: 13px; line-height: 1.7">開啟自動：到期直接記帳，適合金額固定的項目。<br>關閉：到期時在總覽提醒你，確認金額後再記入。</p></div>
      </div>
    </div>

    <!-- 定期項目 -->
    <EntityDialog v-model="rec.open.value" :title="rf.id ? '編輯定期收支' : '新增定期收支'" :saving="rec.saving.value" :deletable="!!rf.id" @save="saveRec" @delete="removeRec">
      <q-btn-toggle v-model="rf.type" spread no-caps unelevated toggle-color="primary" :options="[{ label: '支出', value: 'expense' }, { label: '收入', value: 'income' }, { label: '轉帳', value: 'transfer' }]" @update:model-value="rf.categoryId = book.liveCats($event)[0]?.id || null" />
      <q-input v-model="rf.name" outlined label="名稱" placeholder="例如：房租" />
      <div class="row q-col-gutter-sm">
        <q-input class="col-6" v-model.number="rf.amount" type="number" outlined label="金額" />
        <q-select v-if="rf.type !== 'transfer'" class="col-6" v-model="rf.categoryId" outlined emit-value map-options label="分類" :options="book.liveCats(rf.type).map(c => ({ label: c.name, value: c.id }))" />
      </div>
      <q-toggle v-model="rf.isApprox" label="金額每次不同（記入時再確認）" />
      <div class="row q-col-gutter-sm">
        <q-select class="col-6" v-model="rf.accountId" outlined emit-value map-options :label="rf.type === 'transfer' ? '轉出' : rf.type === 'income' ? '存入帳戶' : '從哪個帳戶'" :options="accOpts" />
        <q-select v-if="rf.type === 'transfer'" class="col-6" v-model="rf.toAccountId" outlined emit-value map-options label="轉入" :options="accOpts" />
        <q-select v-else class="col-6" v-model="rf.memberId" outlined emit-value map-options label="成員" :options="book.liveMembers.map(m => ({ label: m.name, value: m.id }))" />
      </div>
      <div class="row q-col-gutter-sm">
        <q-select class="col-4" v-model="rf.unit" outlined emit-value map-options label="頻率" :options="[{ label: '每月', value: 'm' }, { label: '每年', value: 'y' }, { label: '每週', value: 'w' }]" />
        <q-select v-if="rf.unit === 'y'" class="col-4" v-model="rf.month" outlined emit-value map-options label="月份" :options="range(1, 12).map(n => ({ label: n + ' 月', value: n }))" />
        <q-select v-if="rf.unit === 'w'" class="col" v-model="rf.day" outlined emit-value map-options label="星期" :options="[...WEEKDAYS].map((w, i) => ({ label: '週' + w, value: i }))" />
        <q-select v-else class="col" v-model="rf.day" outlined emit-value map-options label="日期" :options="range(1, 31).map(n => ({ label: n + ' 號', value: n }))" />
      </div>
      <q-input v-model="rf.nextDate" type="date" outlined stack-label label="下次日期" />
      <q-toggle v-model="rf.auto" label="到期自動記帳" />
      <q-toggle v-if="rf.type === 'expense'" v-model="rf.isFixed" label="固定支出（不計入預算）" />
      <q-toggle v-model="rf.remind" label="到期前推播提醒" />
      <q-input v-if="rf.remind" v-model.number="rf.remindDaysBefore" type="number" outlined dense label="提前幾天"
        hint="有指定成員就只推播給那個人；沒指定就推播給全部綁定 LINE 的家人" />
    </EntityDialog>

    <!-- 分配規則 -->
    <EntityDialog v-model="rule.open.value" :title="ru.id ? '編輯分配規則' : '新增分配規則'" :saving="rule.saving.value" :deletable="!!ru.id" delete-label="刪除規則" @save="saveRule" @delete="removeRule">
      <q-input v-model="ru.name" outlined label="規則名稱" placeholder="例如：小明 每月薪資" />
      <div class="row q-col-gutter-sm">
        <q-select class="col-6" v-model="ru.memberId" outlined emit-value map-options label="哪位成員" :options="book.liveMembers.map(m => ({ label: m.name, value: m.id }))" />
        <q-select class="col-6" v-model="ru.categoryId" outlined emit-value map-options label="哪種收入" :options="book.liveCats('income').map(c => ({ label: c.name, value: c.id }))" />
      </div>
      <q-select v-model="ru.accountId" outlined emit-value map-options label="收入存入帳戶" :options="accOpts" />
      <div class="text-caption text-muted">入帳後依序執行</div>
      <div v-for="(it, i) in ru.items" :key="i" class="item">
        <div class="row items-center">
          <b class="col text-caption text-muted">{{ it.kind === 'expense' ? '固定支出' : '轉帳' }}</b>
          <q-btn flat dense round size="sm" icon="arrow_upward" :disable="i === 0" aria-label="往上移" @click="moveRuleItem(i, -1)" />
          <q-btn flat dense round size="sm" icon="arrow_downward" :disable="i === ru.items.length - 1" aria-label="往下移" @click="moveRuleItem(i, 1)" />
          <q-btn flat dense size="sm" color="negative" no-caps label="移除" @click="ru.items.splice(i, 1)" />
        </div>
        <div v-if="it.kind === 'expense'" class="row q-col-gutter-sm">
          <q-input class="col-12 col-sm-5" v-model="it.name" dense outlined placeholder="名稱" />
          <q-input class="col-6 col-sm-3" v-model.number="it.amount" type="number" dense outlined placeholder="金額" />
          <q-select class="col-6 col-sm-4" v-model="it.categoryId" dense outlined emit-value map-options :options="book.liveCats('expense').map(c => ({ label: c.name, value: c.id }))" />
        </div>
        <div v-else class="row q-col-gutter-sm items-center">
          <q-select class="col-6" v-model="it.toAccountId" dense outlined emit-value map-options :options="accOpts" />
          <q-input v-if="!it.isRest" class="col-6" v-model.number="it.amount" type="number" dense outlined placeholder="金額" />
          <div v-else class="col-6 text-muted">剩下的全部</div>
          <q-toggle class="col-12" v-model="it.isRest" dense label="轉入剩下的全部（只能一筆）" />
        </div>
      </div>
      <div class="row q-gutter-sm">
        <q-btn outline no-caps icon="add" label="固定支出" @click="ru.items.push({ kind: 'expense', name: '', amount: null, categoryId: book.liveCats('expense')[0]?.id })" />
        <q-btn outline no-caps icon="add" label="轉帳" @click="ru.items.push({ kind: 'transfer', toAccountId: accOpts.find(a => a.value !== ru.accountId)?.value, amount: null, isRest: false })" />
      </div>
    </EntityDialog>
  </q-page>
</template>
<script setup>
import { computed, reactive } from 'vue'
import { useBookStore } from 'stores/book'
import { useEntity } from 'components/useEntity'
import { api, errorText } from 'boot/api'
import { useQuasar } from 'quasar'
import { cvar, fmt, freqLabel, md, today, TX_TYPES, WEEKDAYS } from 'src/utils/format'
import EntityDialog from 'components/EntityDialog.vue'

const $q = useQuasar()
const book = useBookStore()
const rec = useEntity()
const rule = useEntity()
const rf = reactive({})
const ru = reactive({ items: [] })
const accOpts = computed(() => book.liveAccounts.map(a => ({ label: a.name, value: a.id })))
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i)

function openRec (r) {
  if (!book.canManage) return
  Object.assign(rf, r ? {
    id: r.id, name: r.name, type: r.type, amount: r.amount, isApprox: r.is_approx, categoryId: r.category_id, accountId: r.account_id,
    toAccountId: r.to_account_id, memberId: r.member_id, unit: r.unit, month: r.month, day: r.day, nextDate: r.next_date, auto: r.auto, isFixed: r.is_fixed,
    remind: r.remind_days_before != null, remindDaysBefore: r.remind_days_before ?? 3,
  } : {
    id: null, name: '', type: 'expense', amount: null, isApprox: false, categoryId: book.liveCats('expense')[0]?.id, accountId: book.liveAccounts[0]?.id,
    toAccountId: book.liveAccounts[1]?.id, memberId: book.me.id, unit: 'm', month: 1, day: 1, nextDate: today(), auto: false, isFixed: false,
    remind: false, remindDaysBefore: 3,
  })
  rec.open.value = true
}
function saveRec () {
  const { id, remind, remindDaysBefore, ...rest } = rf
  const body = { ...rest, remindDaysBefore: remind ? remindDaysBefore : null }
  return rec.run(a => id ? a.put(book.url(`/recurring/${id}`), body) : a.post(book.url('/recurring'), body), '已儲存定期收支')
}
const removeRec = () => rec.confirmDelete(`刪除「${rf.name}」？已記入的交易不受影響`, a => a.delete(book.url(`/recurring/${rf.id}`)))
async function toggleAuto (r, auto) {
  try { await api.patch(book.url(`/recurring/${r.id}`), { auto }); await book.refresh() } catch (e) { $q.notify({ type: 'negative', message: errorText(e) }) }
}

function openRule (rl) {
  if (!book.canManage) return
  Object.assign(ru, rl ? {
    id: rl.id, name: rl.name, memberId: rl.member_id, categoryId: rl.category_id, accountId: rl.account_id,
    items: rl.items.map(i => i.kind === 'expense'
      ? { kind: 'expense', name: i.name, amount: i.amount, categoryId: i.category_id }
      : { kind: 'transfer', toAccountId: i.to_account_id, amount: i.amount, isRest: i.is_rest }),
  } : { id: null, name: '', memberId: book.me.id, categoryId: book.liveCats('income')[0]?.id, accountId: book.liveAccounts[0]?.id, items: [] })
  rule.open.value = true
}
function saveRule () {
  const { id, ...body } = ru
  body.items = body.items.map(i => i.kind === 'transfer' && i.isRest ? { ...i, amount: null } : i)
  return rule.run(a => id ? a.put(book.url(`/rules/${id}`), body) : a.post(book.url('/rules'), body), '已儲存規則')
}
const removeRule = () => rule.confirmDelete(`刪除「${ru.name}」？`, a => a.delete(book.url(`/rules/${ru.id}`)))
function moveRuleItem (i, dir) {
  const j = i + dir
  if (j < 0 || j >= ru.items.length) return
  ;[ru.items[i], ru.items[j]] = [ru.items[j], ru.items[i]]
}
async function moveRule (rl, direction) {
  try { await api.post(book.url(`/rules/${rl.id}/move`), { direction }); await book.refresh() } catch (e) { $q.notify({ type: 'negative', message: errorText(e) }) }
}
</script>
<style scoped>
.date-box { display: grid; place-items: center; width: 48px; height: 34px; border-radius: 8px; background: var(--bg); color: var(--muted); font-weight: 700; font-size: 12px; flex: none; }
.item { background: var(--bg); border-radius: 12px; padding: 10px 12px; }
</style>
