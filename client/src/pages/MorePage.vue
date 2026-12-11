<template>
  <q-page class="page">
    <div class="page-head"><div class="t"><p>{{ book.book.name }}</p><h1>更多</h1></div></div>
    <q-list class="card" style="padding: 4px 8px" separator>
      <q-item v-for="n in items" :key="n.to" clickable :to="{ name: n.to }">
        <q-item-section avatar><q-icon :name="n.icon" color="primary" /></q-item-section>
        <q-item-section><q-item-label class="text-weight-bold">{{ n.label }}</q-item-label><q-item-label caption>{{ n.sub }}</q-item-label></q-item-section>
        <q-item-section side><q-icon name="chevron_right" /></q-item-section>
      </q-item>
    </q-list>
  </q-page>
</template>
<script setup>
import { computed } from 'vue'
import { useBookStore } from 'stores/book'
import { fmtS } from 'src/utils/format'
const book = useBookStore()
const items = computed(() => [
  { to: 'ai', label: 'AI 管家', icon: 'auto_awesome', sub: '一句話記帳、問帳本或其他頁面的問題、拍收據辨識，也能幫忙新增/修改資料' },
  { to: 'accounts', label: '帳戶', icon: 'account_balance_wallet', sub: `${book.liveAccounts.length} 個 · 總資產 ${fmtS(book.liveAccounts.reduce((s, a) => s + a.balance * a.rate, 0))}` },
  { to: 'goals', label: '資金分配筆記', icon: 'edit_note', sub: '記錄現在累積的錢想怎麼分配' },
  { to: 'stocks', label: '股票', icon: 'show_chart', sub: '記錄本金、支出與餘額' },
  { to: 'shopping', label: '購物清單', icon: 'shopping_cart', sub: '全家共用，即時同步' },
  { to: 'chores', label: '家事分工', icon: 'checklist', sub: '看板管理，完成就打卡' },
  { to: 'growth', label: '寶寶成長', icon: 'child_care', sub: '身高體重、疫苗、照片時間軸' },
  { to: 'budget', label: '預算', icon: 'pie_chart', sub: `${Object.keys(book.budgets).length} 個分類` },
  { to: 'recurring', label: '定期收支', icon: 'event_repeat', sub: `${book.recurring.length} 項 · ${book.rules.length} 條分配規則` },
  { to: 'settings', label: '設定', icon: 'settings', sub: '成員、邀請、分類、帳號' },
])
</script>
