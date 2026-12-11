<template>
  <q-dialog v-model="open" :position="$q.screen.gt.sm ? 'right' : 'bottom'" :maximized="$q.screen.lt.sm" @hide="onHide">
    <q-card class="tx-sheet column no-wrap">
      <div class="row items-center q-px-lg q-pt-lg q-pb-sm">
        <div class="text-h6 col">{{ title }}</div>
        <q-btn flat round dense icon="close" aria-label="關閉" v-close-popup />
      </div>

      <q-card-section class="col scroll q-gutter-y-md q-px-lg">
        <q-btn-toggle v-model="f.type" spread no-caps unelevated toggle-color="primary" :disable="isEdit || !!recurring"
          :options="[{ label: '支出', value: 'expense' }, { label: '收入', value: 'income' }, { label: '轉帳', value: 'transfer' }, { label: '薪資', value: 'salary' }]"
          class="type-toggle" @update:model-value="onTypeChange" />

        <q-input v-model.number="f.amount" type="number" inputmode="decimal" min="0" step="0.01" outlined autofocus
          class="amount-input" :label="`${f.type === 'salary' ? '薪資總額' : '金額'}${cur !== book.base ? `（${cur}）` : ''}`" :error="!!err.amount" :error-message="err.amount">
          <template #prepend><span class="text-weight-bold">{{ cur === book.base ? '$' : cur }}</span></template>
        </q-input>

        <!-- 支出 -->
        <template v-if="f.type === 'expense'">
          <div>
            <div class="lbl">分類</div>
            <div class="cat-grid">
              <button v-for="c in book.liveCats('expense')" :key="c.id" type="button" class="cat" :aria-pressed="f.categoryId === c.id"
                :style="{ '--c': cvar(c.color) }" @click="f.categoryId = c.id">
                <CatIcon :icon="c.icon" :color="c.color" :size="32" :active="f.categoryId === c.id" />
                <span>{{ c.name }}</span>
              </button>
            </div>
            <div v-if="err.categoryId" class="text-negative text-caption q-mt-xs">{{ err.categoryId }}</div>
          </div>
          <div class="row q-col-gutter-sm">
            <q-select class="col-6" v-model="f.accountId" :options="accountOptions" emit-value map-options outlined dense label="從哪個帳戶" />
            <q-input class="col-6" v-model="f.date" type="date" outlined dense label="日期" />
          </div>
          <div>
            <div class="lbl">誰付的</div>
            <div class="row q-gutter-sm">
              <q-chip v-for="m in book.liveMembers" :key="m.id" clickable :selected="f.memberId === m.id"
                :color="f.memberId === m.id ? 'primary' : undefined" :text-color="f.memberId === m.id ? 'white' : undefined"
                @click="f.memberId = m.id">{{ m.name }}</q-chip>
            </div>
          </div>
        </template>

        <!-- 收入 -->
        <template v-if="f.type === 'income'">
          <div>
            <div class="lbl">分類</div>
            <div class="row q-gutter-sm">
              <q-chip v-for="c in book.liveCats('income')" :key="c.id" clickable :selected="f.categoryId === c.id"
                :color="f.categoryId === c.id ? 'positive' : undefined" :text-color="f.categoryId === c.id ? 'white' : undefined"
                @click="f.categoryId = c.id; applyRuleDefaults()">{{ c.name }}</q-chip>
            </div>
          </div>
          <div class="row q-col-gutter-sm">
            <q-select class="col-6" v-model="f.accountId" :options="accountOptions" emit-value map-options outlined dense label="存入帳戶" />
            <q-input class="col-6" v-model="f.date" type="date" outlined dense label="日期" />
          </div>
          <div>
            <div class="lbl">誰的收入</div>
            <div class="row q-gutter-sm">
              <q-chip v-for="m in book.liveMembers" :key="m.id" clickable :selected="f.memberId === m.id"
                :color="f.memberId === m.id ? 'primary' : undefined" :text-color="f.memberId === m.id ? 'white' : undefined"
                @click="f.memberId = m.id; applyRuleDefaults()">{{ m.name }}</q-chip>
            </div>
          </div>
          <q-select v-if="!isEdit && rulesForCategory.length" v-model="chosenRuleId" outlined dense emit-value map-options clearable
            label="套用規則" hint="預設套用選到的人自己的規則，也可以改套用其他人的"
            :options="rulesForCategory.map(r => ({ label: `${r.name}（${book.mem(r.member_id).name}）`, value: r.id }))"
            @update:model-value="applyRuleById" />
          <div v-if="!isEdit" class="alloc">
            <div class="row items-center no-wrap">
              <div class="col">
                <div class="text-weight-bold">入帳後要扣除的項目</div>
                <div class="sub">{{ rule ? `已套用「${rule.name}」的預設，共 ${f.deductions.length} 項` : '例如給誰的零用錢、瓦斯費、帳單，扣除後會變成一筆支出或轉帳紀錄，不用先設定規則' }}</div>
              </div>
              <q-btn v-if="rule && f.applyRule && !expanded" flat dense no-caps color="primary" label="編輯" @click="expanded = true" />
              <q-toggle v-model="f.applyRule" aria-label="啟用扣除" />
            </div>
            <template v-if="f.applyRule && (!rule || expanded)">
              <div v-for="(it, i) in f.deductions" :key="i" class="alloc-row">
                <div class="row items-center no-wrap">
                  <b class="col text-caption text-muted">{{ it.kind === 'expense' ? '固定支出' : '轉帳' }}</b>
                  <q-btn flat dense round size="sm" icon="close" aria-label="移除這項" @click="f.deductions.splice(i, 1)" />
                </div>
                <div v-if="it.kind === 'expense'" class="row q-col-gutter-sm">
                  <q-input class="col-12 col-sm-5" v-model="it.name" dense outlined placeholder="名稱，例如：給媽媽零用錢" />
                  <q-input class="col-6 col-sm-3" v-model.number="it.amount" type="number" dense outlined placeholder="金額" />
                  <q-select class="col-6 col-sm-4" v-model="it.categoryId" dense outlined emit-value map-options :options="book.liveCats('expense').map(c => ({ label: c.name, value: c.id }))" />
                </div>
                <div v-else class="row q-col-gutter-sm items-center">
                  <q-select class="col-6" v-model="it.toAccountId" dense outlined emit-value map-options :options="accountOptions.filter(a => a.value !== f.accountId)" />
                  <q-input v-if="!it.isRest" class="col-3" v-model.number="it.amount" type="number" dense outlined placeholder="金額" />
                  <div v-else class="col-3 text-muted text-caption">剩下的全部</div>
                  <q-toggle class="col-3" v-model="it.isRest" dense label="全部" @update:model-value="onRestToggle(it)" />
                </div>
              </div>
              <div class="row q-gutter-sm">
                <q-btn outline dense no-caps icon="add" label="固定支出" @click="addDeduction('expense')" />
                <q-btn outline dense no-caps icon="add" label="轉帳" @click="addDeduction('transfer')" />
              </div>
              <div v-if="f.deductions.length" class="text-caption text-weight-bold" :class="rest < 0 ? 'text-negative' : 'text-positive'">{{ allocText }}</div>
            </template>
          </div>
        </template>

        <!-- 薪資 -->
        <template v-if="f.type === 'salary'">
          <div>
            <div class="lbl">分類</div>
            <div class="row q-gutter-sm">
              <q-chip v-for="c in book.liveCats('income')" :key="c.id" clickable :selected="f.categoryId === c.id"
                :color="f.categoryId === c.id ? 'positive' : undefined" :text-color="f.categoryId === c.id ? 'white' : undefined"
                @click="f.categoryId = c.id; applyRuleDefaults()">{{ c.name }}</q-chip>
            </div>
          </div>
          <div class="row q-col-gutter-sm">
            <q-select class="col-6" v-model="f.accountId" :options="accountOptions" emit-value map-options outlined dense label="存入帳戶" />
            <q-input class="col-6" v-model="f.date" type="date" outlined dense label="日期" />
          </div>
          <div>
            <div class="lbl">誰的薪資</div>
            <div class="row q-gutter-sm">
              <q-chip v-for="m in book.liveMembers" :key="m.id" clickable :selected="f.memberId === m.id"
                :color="f.memberId === m.id ? 'primary' : undefined" :text-color="f.memberId === m.id ? 'white' : undefined"
                @click="f.memberId = m.id; applyRuleDefaults()">{{ m.name }}</q-chip>
            </div>
          </div>
          <q-select v-if="!isEdit && rulesForCategory.length" v-model="chosenRuleId" outlined dense emit-value map-options clearable
            label="套用規則" hint="預設套用選到的人自己的規則，也可以改套用其他人的"
            :options="rulesForCategory.map(r => ({ label: `${r.name}（${book.mem(r.member_id).name}）`, value: r.id }))"
            @update:model-value="applyRuleById" />
          <div class="alloc">
            <div class="row items-center no-wrap">
              <div class="col">
                <div class="text-weight-bold">細項</div>
                <div class="sub">{{ rule ? `已套用「${rule.name}」範本，共 ${f.deductions.length} 項` : '例如稅金、保費，本來就沒有實際入帳的項目；細項會變成支出紀錄，但不會從帳戶扣錢，最後扣完細項的淨額才是這筆薪資的收入。到「定期收支」頁的收入分配規則可以存成範本，下次自動帶出' }}</div>
              </div>
              <q-btn v-if="rule && !expanded" flat dense no-caps color="primary" label="編輯細項" @click="expanded = true" />
            </div>
            <template v-if="!rule || expanded">
              <div v-for="(it, i) in f.deductions" :key="i" class="alloc-row">
                <div class="row items-center no-wrap">
                  <b class="col text-caption text-muted">支出</b>
                  <q-btn flat dense round size="sm" icon="arrow_upward" :disable="i === 0" aria-label="往上移" @click="moveDeduction(i, -1)" />
                  <q-btn flat dense round size="sm" icon="arrow_downward" :disable="i === f.deductions.length - 1" aria-label="往下移" @click="moveDeduction(i, 1)" />
                  <q-btn flat dense round size="sm" icon="close" aria-label="移除這項" @click="f.deductions.splice(i, 1)" />
                </div>
                <div class="row q-col-gutter-sm">
                  <q-input class="col-12 col-sm-5" v-model="it.name" dense outlined placeholder="名稱，例如：所得稅" />
                  <q-input class="col-6 col-sm-3" v-model.number="it.amount" type="number" dense outlined placeholder="金額" />
                  <q-select class="col-6 col-sm-4" v-model="it.categoryId" dense outlined emit-value map-options :options="book.liveCats('expense').map(c => ({ label: c.name, value: c.id }))" />
                </div>
              </div>
              <div class="row q-gutter-sm">
                <q-btn outline dense no-caps icon="add" label="新增細項" @click="addDeduction('expense', salaryExpenseCatId)" />
              </div>
            </template>
            <div v-if="f.deductions.length" class="text-caption text-weight-bold" :class="salaryNet < 0 ? 'text-negative' : 'text-positive'">{{ salaryAllocText }}</div>
          </div>
        </template>

        <!-- 轉帳 -->
        <template v-if="f.type === 'transfer'">
          <div class="row q-col-gutter-sm items-center">
            <q-select class="col" v-model="f.accountId" :options="accountOptions" emit-value map-options outlined dense label="轉出" />
            <div class="col-auto"><q-btn flat round dense icon="swap_horiz" aria-label="對調帳戶" @click="swap" /></div>
            <q-select class="col" v-model="f.toAccountId" :options="accountOptions" emit-value map-options outlined dense label="轉入"
              :error="!!err.toAccountId" :error-message="err.toAccountId" />
          </div>
          <q-input v-if="crossCurrency" v-model.number="f.toAmount" type="number" step="0.01" outlined dense
            :label="`轉入金額（${book.acc(f.toAccountId).currency}）`" hint="不同幣別請填實際換到的金額"
            :error="!!err.toAmount" :error-message="err.toAmount" />
          <q-input v-model="f.date" type="date" outlined dense label="日期" />
        </template>

        <q-input v-model="f.note" outlined dense label="備註" maxlength="200" />
      </q-card-section>

      <div class="row q-gutter-sm q-pa-lg footer">
        <q-btn v-if="isEdit" flat color="negative" label="刪除" no-caps @click="remove" />
        <q-space />
        <q-btn v-if="!isEdit && f.type === 'expense' && !recurring" outline no-caps label="儲存並再記一筆" :loading="saving" @click="save(true)" />
        <q-btn unelevated color="primary" no-caps :label="saveLabel" :loading="saving" @click="save(false)" />
      </div>
    </q-card>
  </q-dialog>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { useQuasar, LocalStorage } from 'quasar'
import { useBookStore } from 'stores/book'
import { api, errorText } from 'boot/api'
import { cvar, fmt, dateInMonth, TX_TYPES } from 'src/utils/format'
import CatIcon from './CatIcon.vue'

const $q = useQuasar()
const book = useBookStore()
const saving = ref(false)
const err = reactive({})
const f = reactive({})

const open = computed({ get: () => book.tx.open, set: v => { book.tx.open = v } })
const editing = computed(() => book.tx.preset?.edit || null)
const recurring = computed(() => book.tx.preset?.recurring || null)
const isEdit = computed(() => !!editing.value)
const title = computed(() => isEdit.value ? `編輯${TX_TYPES[f.type]}` : recurring.value ? `記入：${recurring.value.name}` : '新增交易')

const accountOptions = computed(() => book.liveAccounts.map(a => ({ label: a.currency === book.base ? a.name : `${a.name}（${a.currency}）`, value: a.id })))
const cur = computed(() => book.acc(f.accountId).currency)
const crossCurrency = computed(() => f.type === 'transfer' && f.toAccountId && book.acc(f.accountId).currency !== book.acc(f.toAccountId).currency)

const chosenRuleId = ref(null)
const expanded = ref(false) // 套用規則後細項預設收合，避免一堆欄位把上面的選單擐到看不到
const rulesForCategory = computed(() => book.rules.filter(r => r.category_id === f.categoryId))
const rule = computed(() => (f.type === 'income' || f.type === 'salary') && !isEdit.value ? book.rules.find(r => r.id === chosenRuleId.value) || null : null)
const expenseSum = computed(() => (f.deductions || []).filter(i => i.kind === 'expense').reduce((s, i) => s + (+i.amount || 0), 0))
const transferFixedSum = computed(() => (f.deductions || []).filter(i => i.kind === 'transfer' && !i.isRest).reduce((s, i) => s + (+i.amount || 0), 0))
const hasRest = computed(() => (f.deductions || []).some(i => i.kind === 'transfer' && i.isRest))
const rest = computed(() => (+f.amount || 0) - expenseSum.value - transferFixedSum.value)
const allocText = computed(() => {
  if (!(+f.amount)) return '輸入金額後自動計算'
  if (rest.value < 0) return `扣除金額超過入帳金額 ${fmt(-rest.value)}，請調低`
  if (hasRest.value || rest.value === 0) return `扣除後，${fmt(f.amount)} 全部分配完畢`
  return `扣除後剩 ${fmt(rest.value)} 留在${book.acc(f.accountId).name}`
})
const salaryNet = computed(() => (+f.amount || 0) - expenseSum.value)
const salaryAllocText = computed(() => {
  if (!(+f.amount)) return '輸入薪資總額後自動計算'
  if (salaryNet.value < 0) return `細項總額超過薪資總額 ${fmt(-salaryNet.value)}，請調低`
  return `細項共 ${fmt(expenseSum.value)}，這筆薪資淨額為 ${fmt(salaryNet.value)}`
})
const saveLabel = computed(() => {
  if (isEdit.value) return '儲存變更'
  if (f.type === 'salary') return '儲存薪資'
  return (f.deductions?.length && f.applyRule) ? '儲存並扣除' : '儲存'
})

function firstCat (kind) {
  if (kind === 'salary') return book.liveCats('income').find(c => c.name === '薪資')?.id || book.liveCats('income')[0]?.id || null
  return book.liveCats(kind)[0]?.id || null
}
function defaultAccount () {
  const last = LocalStorage.getItem('lastAccount')
  return book.liveAccounts.find(a => a.id === last)?.id || book.liveAccounts[0]?.id || null
}

/** 手動套用指定的規則（規則下拉選單用），不一定是「誰的薪資／收入」選到的那個人 */
function applyRuleById (ruleId) {
  if (isEdit.value) return
  chosenRuleId.value = ruleId
  const r = book.rules.find(x => x.id === ruleId)
  expanded.value = !r
  if (!r) { f.deductions = []; return }
  f.accountId = r.account_id
  if (f.type === 'salary') {
    // 薪資細項只能是支出，範本裡的轉帳項目不適用，略過
    f.deductions = r.items.filter(i => i.kind === 'expense').map(i => ({ kind: 'expense', name: i.name, amount: i.amount, categoryId: i.category_id }))
  } else {
    f.applyRule = true
    f.deductions = r.items.map(i => i.kind === 'expense'
      ? { kind: 'expense', name: i.name, amount: i.amount, categoryId: i.category_id }
      : { kind: 'transfer', toAccountId: i.to_account_id, amount: i.amount, isRest: i.is_rest })
  }
}

/** 切換「誰的薪資／收入」或分類時，預設套用選到那個人自己的規則；使用者仍可用「套用規則」選單改套用別人的 */
function applyRuleDefaults () {
  if (isEdit.value) return
  const r = book.ruleFor(f.memberId, f.categoryId)
  applyRuleById(r?.id || null)
}

const salaryExpenseCatId = computed(() => book.liveCats('expense').find(c => c.name === '薪資支出')?.id || null)

function addDeduction (kind, categoryId) {
  if (kind === 'expense') f.deductions.push({ kind: 'expense', name: '', amount: null, categoryId: categoryId || book.liveCats('expense')[0]?.id || null })
  else f.deductions.push({ kind: 'transfer', toAccountId: accountOptions.value.find(a => a.value !== f.accountId)?.value || null, amount: null, isRest: false })
}

function moveDeduction (i, dir) {
  const j = i + dir
  if (j < 0 || j >= f.deductions.length) return
  const arr = f.deductions
  ;[arr[i], arr[j]] = [arr[j], arr[i]]
}

function onRestToggle (it) {
  if (it.isRest) f.deductions.forEach(d => { if (d !== it && d.kind === 'transfer') d.isRest = false })
}

function reset (type = 'expense') {
  Object.keys(err).forEach(k => delete err[k])
  Object.assign(f, {
    type, amount: null, toAmount: null, date: dateInMonth(book.month), note: '', applyRule: true, deductions: [], groupId: null,
    memberId: book.me?.id, accountId: defaultAccount(),
    categoryId: type === 'transfer' ? null : firstCat(type),
    toAccountId: type === 'transfer' ? book.liveAccounts.find(a => a.id !== defaultAccount())?.id || null : null,
  })
  if (type === 'income' || type === 'salary') applyRuleDefaults()
}

function onTypeChange (type) {
  const keep = { amount: f.amount, date: f.date, note: f.note }
  reset(type)
  Object.assign(f, keep)
}

function swap () { [f.accountId, f.toAccountId] = [f.toAccountId, f.accountId] }

watch(() => book.tx.open, isOpen => {
  if (!isOpen) return
  const p = book.tx.preset || {}
  if (p.edit) {
    const t = p.edit
    reset(t.type)
    Object.assign(f, {
      amount: t.amount, toAmount: t.to_amount, date: t.date, note: t.note, memberId: t.member_id,
      accountId: t.account_id, toAccountId: t.to_account_id, categoryId: t.category_id,
    })
    if (t.type === 'income' && t.group_id) loadSalaryGroup(t)
  } else if (p.recurring) {
    const r = p.recurring
    reset(r.type)
    Object.assign(f, { amount: r.amount, date: r.next_date, note: r.name, memberId: r.member_id || book.me?.id, accountId: r.account_id, toAccountId: r.to_account_id, categoryId: r.category_id })
    if (r.type === 'income') { applyRuleDefaults(); f.accountId = r.account_id }
  } else if (p.draft) {
    // AI 記帳整理出來的草稿：帶入欄位讓使用者修改後再存
    const d = p.draft
    reset(d.type)
    Object.assign(f, {
      amount: d.amount, date: d.date || f.date, note: d.note || '',
      categoryId: d.categoryId || f.categoryId, accountId: d.accountId || f.accountId, memberId: d.memberId || f.memberId,
    })
  } else {
    reset(p.type || 'expense')
  }
})

/** 編輯一筆收入時，如果它是薪資淨額模式產生的整組（主筆＋細項），把細項也讀回來給使用者編輯 */
async function loadSalaryGroup (t) {
  try {
    const { data } = await api.get(book.url(`/transactions/group/${t.group_id}`))
    const main = data.find(r => !r.is_memo)
    const memos = data.filter(r => r.is_memo)
    const isSalaryGroup = main && main.type === 'income' && data.every(r => r === main || (r.is_memo && r.type === 'expense'))
    if (!isSalaryGroup || !memos.length) return
    f.type = 'salary'
    f.groupId = t.group_id
    f.amount = +main.amount + memos.reduce((s, r) => s + +r.amount, 0)
    f.deductions = memos.map(r => ({ kind: 'expense', name: r.note, amount: +r.amount, categoryId: r.category_id }))
  } catch {
    // 查不到細項就維持一般收入編輯
  }
}

function validate () {
  Object.keys(err).forEach(k => delete err[k])
  if (!(+f.amount > 0)) err.amount = '請輸入大於 0 的金額'
  if (f.type !== 'transfer' && !f.categoryId) err.categoryId = '請選擇分類'
  if (f.type === 'transfer' && f.accountId === f.toAccountId) err.toAccountId = '轉出和轉入不能是同一個帳戶'
  if (crossCurrency.value && !(+f.toAmount > 0)) err.toAmount = '請輸入轉入的金額'
  if (f.type === 'income' && f.applyRule && f.deductions?.length) {
    for (const it of f.deductions) {
      if (it.kind === 'expense' && (!it.name?.trim() || !(+it.amount > 0) || !it.categoryId)) { err.amount = '扣除項目請填完整（名稱、金額、分類）'; break }
      if (it.kind === 'transfer' && (!it.toAccountId || (!it.isRest && !(+it.amount > 0)))) { err.amount = '扣除項目請填完整（轉入帳戶、金額）'; break }
    }
    if (!err.amount && rest.value < 0) err.amount = '扣除金額超過入帳金額'
  }
  if (f.type === 'salary' && f.deductions?.length) {
    for (const it of f.deductions) {
      if (!it.name?.trim() || !(+it.amount > 0) || !it.categoryId) { err.amount = '細項請填完整（名稱、金額、分類）'; break }
    }
    if (!err.amount && salaryNet.value < 0) err.amount = '細項總額超過薪資總額'
  }
  return !Object.keys(err).length
}

async function save (again) {
  if (!validate()) return
  saving.value = true
  const isSalary = f.type === 'salary'
  const body = {
    type: isSalary ? 'income' : f.type, amount: +f.amount, date: f.date, note: f.note, accountId: f.accountId, memberId: f.memberId || null,
    categoryId: f.type === 'transfer' ? null : f.categoryId,
    toAccountId: f.type === 'transfer' ? f.toAccountId : null,
    toAmount: crossCurrency.value ? +f.toAmount : null,
    netOfDeductions: isSalary,
  }
  // 扣除項目直接由這個視窗決定（不論是不是套用規則帶出來的），蓋掉伺服器自己找規則的行為
  const deductions = isSalary
    ? (f.deductions?.length ? f.deductions.map(it => ({ kind: 'expense', name: it.name, amount: +it.amount, categoryId: it.categoryId })) : undefined)
    : (f.type === 'income' && f.applyRule && f.deductions?.length)
      ? f.deductions.map(it => it.kind === 'expense'
          ? { kind: 'expense', name: it.name, amount: +it.amount, categoryId: it.categoryId }
          : { kind: 'transfer', toAccountId: it.toAccountId, isRest: !!it.isRest, ...(it.isRest ? {} : { amount: +it.amount }) })
      : undefined
  try {
    let msg
    if (isEdit.value && isSalary) {
      const { data } = await api.put(book.url(`/transactions/group/${f.groupId}/salary`), {
        amount: body.amount, categoryId: body.categoryId, accountId: body.accountId, memberId: body.memberId, date: body.date, note: body.note, deductions,
      })
      msg = `已更新薪資，淨額 ${fmt(data[0].amount)}，共 ${data.length - 1} 筆細項支出`
    } else if (isEdit.value) {
      await api.patch(book.url(`/transactions/${editing.value.id}`), body)
      msg = '已儲存變更'
    } else if (recurring.value) {
      const { data } = await api.post(book.url(`/recurring/${recurring.value.id}/post`), {
        amount: body.amount, toAmount: body.toAmount || undefined, date: body.date, accountId: body.accountId, note: body.note,
        applyRule: false, deductions,
      })
      msg = `已記入 ${data.created.length} 筆紀錄`
    } else {
      const { data } = await api.post(book.url('/transactions'), { ...body, applyRule: false, deductions })
      msg = isSalary
        ? (data.length > 1 ? `已記入薪資淨額 ${fmt(data[0].amount)}，產生 ${data.length - 1} 筆細項支出` : `已新增薪資 ${fmt(data[0].amount)}`)
        : data.length > 1 ? `已記入收入，並扣除產生 ${data.length - 1} 筆紀錄` : `已新增${TX_TYPES[f.type]} ${fmt(f.amount)}`
    }
    LocalStorage.set('lastAccount', f.accountId)
    book.tx.preset?.onSaved?.()
    $q.notify({ type: 'positive', message: msg })
    await book.refresh()
    if (again) {
      const keep = { accountId: f.accountId, memberId: f.memberId, date: f.date }
      reset('expense')
      Object.assign(f, keep)
    } else {
      open.value = false
    }
  } catch (e) {
    $q.notify({ type: 'negative', message: errorText(e) })
  } finally {
    saving.value = false
  }
}

function remove () {
  const t = editing.value
  const del = async group => {
    try {
      const { data } = await api.delete(book.url(`/transactions/${t.id}`), { params: group ? { group: true } : {} })
      $q.notify({ type: 'positive', message: `已刪除 ${data.deleted} 筆` })
      open.value = false
      await book.refresh()
    } catch (e) { $q.notify({ type: 'negative', message: errorText(e) }) }
  }
  if (t.group_id) {
    $q.dialog({
      title: '刪除交易', message: '這筆是分配規則一起產生的，要連同其他紀錄一起刪除嗎？',
      options: { type: 'radio', model: 'group', items: [{ label: '整組一起刪除', value: 'group' }, { label: '只刪除這一筆', value: 'one' }] },
      cancel: true, ok: { label: '刪除', color: 'negative' },
    }).onOk(v => del(v === 'group'))
  } else {
    $q.dialog({ title: '刪除交易', message: '確定刪除這筆交易？', cancel: true, ok: { label: '刪除', color: 'negative' } }).onOk(() => del(false))
  }
}

function onHide () { book.tx.preset = null }
</script>

<style scoped>
.tx-sheet { width: 460px; max-width: 100vw; height: 100%; background: var(--surface); }
@media (max-width: 1023px) { .tx-sheet { height: auto; max-height: 94vh; border-radius: 20px 20px 0 0 !important; } }
@media (max-width: 599px) { .tx-sheet { max-height: none; border-radius: 0 !important; } }
.lbl { font-size: 12px; color: var(--muted); font-weight: 500; margin-bottom: 6px; }
.cat-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
.cat { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 8px 0; border-radius: 12px; border: 1.5px solid transparent;
  background: none; color: var(--muted); font: inherit; font-size: 12px; cursor: pointer; }
.cat[aria-pressed="true"] { border-color: var(--c); background: color-mix(in srgb, var(--c) 10%, var(--surface)); color: var(--c); font-weight: 700; }
.alloc { background: var(--bg); border-radius: 14px; padding: 14px; display: flex; flex-direction: column; gap: 10px; }
.alloc-row { display: flex; flex-direction: column; gap: 6px; background: var(--surface); border-radius: 10px; padding: 8px 10px; }
.footer { border-top: 1px solid var(--border); }
.type-toggle { border: 1px solid var(--border); border-radius: 20px; overflow: hidden; }
</style>
