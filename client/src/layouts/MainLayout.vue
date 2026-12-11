<template>
  <q-layout view="hHh LpR lFf">
    <!-- 手機：上方標題列 -->
    <q-header v-if="mobile" class="mobile-header">
      <q-toolbar>
        <q-btn v-if="isSubPage" flat round dense icon="arrow_back" aria-label="返回上一頁" @click="goBack" />
        <q-btn v-else flat no-caps dense class="text-weight-bold" @click="booksOpen = true">
          {{ book.book?.name || '家暮らし' }}<q-icon name="expand_more" size="18px" />
        </q-btn>
        <q-space />
        <span class="text-caption text-muted">{{ $route.meta.title }}</span>
        <q-btn v-if="$route.name !== 'ai'" flat round dense size="sm" color="primary" icon="smart_toy" aria-label="AI 管家" @click="aiOpen = true" />
      </q-toolbar>
    </q-header>

    <!-- 桌面與平板：左側導覽 -->
    <q-drawer v-if="!mobile" :model-value="true" side="left" :width="240" class="side" persistent>
      <div class="column full-height q-pa-md no-wrap">
        <button class="logo" type="button" @click="booksOpen = true">
          <b><svg viewBox="0 0 100 100" width="18" height="18"><circle cx="36" cy="38" r="16" fill="currentColor"/><circle cx="68" cy="42" r="12" fill="currentColor"/><circle cx="48" cy="70" r="13" fill="currentColor"/></svg></b>
          <div class="col text-left ellipsis"><strong>家暮らし</strong><small class="ellipsis">{{ book.book?.name }}</small></div>
          <q-icon name="unfold_more" size="18px" class="text-muted" />
        </button>
        <q-btn v-if="book.canEdit" unelevated color="primary" icon="add" label="新增交易" no-caps class="q-my-md new-btn" @click="book.openTx()" />
        <q-list class="nav">
          <q-item v-for="n in nav" :key="n.to" :to="{ name: n.to }" exact clickable v-ripple active-class="nav-active">
            <q-item-section avatar><q-icon :name="n.icon" /></q-item-section>
            <q-item-section>{{ n.label }}</q-item-section>
          </q-item>
        </q-list>
        <q-space />
        <div class="member">
          <div class="text-weight-bold ellipsis">{{ auth.user?.name }}</div>
          <div class="text-caption text-muted">{{ ROLES[book.role] }}</div>
          <q-btn flat dense no-caps size="sm" icon="logout" label="登出" class="q-mt-xs" @click="logout" />
        </div>
      </div>
    </q-drawer>

    <q-page-container>
      <div v-if="!book.data" class="flex flex-center" style="min-height: 60vh"><q-spinner size="40px" color="primary" /></div>
      <template v-else>
        <div v-if="book.role !== 'owner'" class="page" style="padding-bottom: 0">
          <div class="rolebar">你目前是<b class="text-transfer">{{ ROLES[book.role] }}</b>：{{ ROLE_DESC[book.role] }}</div>
        </div>
        <router-view :key="book.currentId" />
      </template>
    </q-page-container>

    <!-- 手機：底部分頁 -->
    <q-footer v-if="mobile" class="tabbar">
      <q-tabs dense no-caps indicator-color="transparent" active-color="primary" class="text-muted" :model-value="activeTab">
        <q-route-tab name="overview" :to="{ name: 'overview' }" icon="home" label="首頁" />
        <q-route-tab name="transactions" :to="{ name: 'transactions' }" icon="list" label="明細" />
        <q-tab name="add" class="add-tab" :disable="!book.canEdit" @click="book.openTx()">
          <div class="add-btn"><q-icon name="add" size="28px" /></div>
        </q-tab>
        <q-route-tab name="reports" :to="{ name: 'reports' }" icon="bar_chart" label="報表" />
        <q-route-tab name="more" :to="{ name: 'more' }" icon="more_horiz" label="更多" />
      </q-tabs>
    </q-footer>

    <TxDialog />
    <SalaryGroupDialog />

    <!-- 隨時叫出 AI 管家 -->
    <q-page-sticky v-if="!mobile && $route.name !== 'ai'" position="bottom-right" :offset="[18, 18]">
      <q-btn fab icon="smart_toy" color="primary" aria-label="AI 管家" @click="aiOpen = true" />
    </q-page-sticky>
    <q-dialog v-model="aiOpen" :maximized="$q.screen.lt.sm">
      <q-card class="sheet ai-sheet column no-wrap">
        <q-card-section class="row items-center q-pb-none">
          <div class="text-h6 col">AI 管家</div>
          <q-btn flat round dense icon="close" v-close-popup />
        </q-card-section>
        <AiChat class="col q-px-md q-pb-md" />
      </q-card>
    </q-dialog>

    <!-- 切換帳本 -->
    <q-dialog v-model="booksOpen">
      <q-card class="sheet">
        <q-card-section class="row items-center"><div class="text-h6 col">切換帳本</div><q-btn flat round dense icon="close" v-close-popup /></q-card-section>
        <q-list separator>
          <q-item v-for="b in book.books" :key="b.id" clickable v-close-popup @click="switchBook(b.id)">
            <q-item-section>
              <q-item-label class="text-weight-bold">{{ b.name }}</q-item-label>
              <q-item-label caption>{{ b.member_count }} 位成員 · 你是{{ ROLES[b.role] }}</q-item-label>
            </q-item-section>
            <q-item-section side v-if="b.id === book.currentId"><span class="tag" style="--c: var(--c-brand)">使用中</span></q-item-section>
          </q-item>
        </q-list>
        <q-card-actions align="right">
          <q-btn flat no-caps label="輸入邀請碼" :to="{ name: 'join' }" v-close-popup />
          <q-btn unelevated color="primary" no-caps label="建立新帳本" :to="{ name: 'onboarding' }" v-close-popup />
        </q-card-actions>
      </q-card>
    </q-dialog>
  </q-layout>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { useQuasar } from 'quasar'
import { useRoute, useRouter } from 'vue-router'
import { useBookStore } from 'stores/book'
import { useAuthStore } from 'stores/auth'
import { ROLES, ROLE_DESC } from 'src/utils/format'
import TxDialog from 'components/TxDialog.vue'
import SalaryGroupDialog from 'components/SalaryGroupDialog.vue'
import AiChat from 'components/AiChat.vue'

const $q = useQuasar()
const route = useRoute()
const router = useRouter()
const book = useBookStore()
const auth = useAuthStore()
const booksOpen = ref(false)
const aiOpen = ref(false)
const mobile = computed(() => $q.screen.lt.md)

const nav = [
  { to: 'overview', label: '總覽', icon: 'home' },
  { to: 'transactions', label: '明細', icon: 'list' },
  { to: 'ai', label: 'AI 管家', icon: 'auto_awesome' },
  { to: 'budget', label: '預算', icon: 'pie_chart' },
  { to: 'reports', label: '報表', icon: 'bar_chart' },
  { to: 'accounts', label: '帳戶', icon: 'account_balance_wallet' },
  { to: 'goals', label: '資金分配筆記', icon: 'edit_note' },
  { to: 'stocks', label: '股票', icon: 'show_chart' },
  { to: 'shopping', label: '購物清單', icon: 'shopping_cart' },
  { to: 'chores', label: '家事分工', icon: 'checklist' },
  { to: 'growth', label: '寶寶成長', icon: 'child_care' },
  { to: 'recurring', label: '定期收支', icon: 'event_repeat' },
  { to: 'settings', label: '設定', icon: 'settings' },
]
const activeTab = computed(() => ['overview', 'transactions', 'reports'].includes(route.name) ? route.name : 'more')
const PRIMARY_TABS = ['overview', 'transactions', 'reports', 'more']
const isSubPage = computed(() => !PRIMARY_TABS.includes(route.name))
function goBack () {
  if (window.history.state?.back) router.back()
  else router.push({ name: 'more' })
}

onMounted(async () => {
  if (!book.data && book.currentId) await book.select(book.currentId)
})

async function switchBook (id) {
  await book.select(id)
  router.push({ name: 'overview' })
}

function logout () {
  auth.logout()
  book.reset()
  router.replace({ name: 'login' })
}
</script>

<style scoped>
.side { background: var(--surface); box-shadow: var(--elevation-1); }
.logo { display: flex; align-items: center; gap: 10px; padding: 6px 8px; border: 0; background: none; color: inherit; font: inherit; border-radius: 16px; cursor: pointer; width: 100%; }
.logo:hover { background: var(--bg); }
.logo b { display: grid; place-items: center; width: 36px; height: 36px; border-radius: 12px; background: var(--c-brand); color: #fff; font-size: 18px; flex: none; }
.logo strong { display: block; font-size: 17px; }
.logo small { display: block; color: var(--muted); font-size: 11px; }
.new-btn { border-radius: 20px; padding: 6px 0; }
.nav .q-item { border-radius: 999px; color: var(--muted); min-height: 42px; margin-bottom: 2px; }
.nav .q-item__section--avatar { min-width: 36px; }
.nav-active { background: color-mix(in srgb, var(--c-brand) 12%, var(--surface)); color: var(--c-brand) !important; font-weight: 700; }
.member { background: var(--bg); border-radius: 16px; padding: 10px 12px; }
.mobile-header { background: var(--surface); color: var(--text); box-shadow: var(--elevation-1); }
.tabbar { background: var(--surface); padding-bottom: env(safe-area-inset-bottom); box-shadow: var(--elevation-2); }
.add-tab { overflow: visible; }
.add-btn { width: 52px; height: 52px; border-radius: 50%; background: var(--c-brand); color: #fff; display: grid; place-items: center; margin-top: -16px; box-shadow: var(--elevation-3); }
.tabbar :deep(.q-tab--active .q-tab__icon) { background: color-mix(in srgb, var(--c-brand) 16%, transparent); border-radius: 999px; padding: 4px 18px; }
.ai-sheet { height: 70vh; max-height: 640px; }
.q-dialog__inner--maximized .ai-sheet { height: 100%; max-height: none; }
</style>
