import { defineStore } from 'pinia'
import { LocalStorage } from 'quasar'
import { api } from 'boot/api'
import { thisMonth } from 'src/utils/format'

const LEVEL = { viewer: 1, editor: 2, owner: 3 }

export const useBookStore = defineStore('book', {
  state: () => ({
    books: [],
    currentId: LocalStorage.getItem('bookId'),
    data: null, // bootstrap 回傳的帳本資料
    loading: false,
    month: thisMonth(),
    version: 0, // 資料變動時 +1，頁面據此重新載入
    tx: { open: false, preset: null }, // 全域「新增交易」視窗
    salaryView: { open: false, groupId: null }, // 全域「薪資明細」唯讀視窗
  }),

  getters: {
    book: s => s.data?.book,
    me: s => s.data?.me,
    role: s => s.data?.me?.role || 'viewer',
    canEdit: s => LEVEL[s.data?.me?.role] >= 2,
    canManage: s => s.data?.me?.role === 'owner',
    base: s => s.data?.book?.base_currency || 'TWD',
    members: s => s.data?.members || [],
    liveMembers: s => (s.data?.members || []).filter(m => !m.archived),
    accounts: s => s.data?.accounts || [],
    liveAccounts: s => (s.data?.accounts || []).filter(a => !a.archived),
    categories: s => s.data?.categories || [],
    rules: s => s.data?.rules || [],
    recurring: s => s.data?.recurring || [],
    invites: s => s.data?.invites || [],
    budgets: s => Object.fromEntries((s.data?.budgets || []).map(b => [b.category_id, b.amount])),
    url: s => p => `/books/${s.currentId}${p}`,
  },

  actions: {
    acc (id) { return this.accounts.find(a => a.id === id) || { name: '—', color: 'other', currency: this.base, rate: 1 } },
    cat (id) { return this.categories.find(c => c.id === id) || { name: '未分類', icon: '?', color: 'other' } },
    mem (id) { return this.members.find(m => m.id === id) || { name: '—', color: 'other' } },
    liveCats (kind) { return this.categories.filter(c => c.kind === kind && !c.archived) },
    ruleFor (memberId, categoryId) { return this.rules.find(r => r.member_id === memberId && r.category_id === categoryId) },

    async loadBooks () {
      this.books = (await api.get('/books')).data
      if (!this.books.find(b => b.id === this.currentId)) this.currentId = this.books[0]?.id || null
      if (this.currentId) LocalStorage.set('bookId', this.currentId)
    },
    async select (id) {
      this.currentId = id
      this.month = thisMonth()
      LocalStorage.set('bookId', id)
      this.data = null
      await this.refresh()
    },
    /** 重新取回帳本資料；任何新增修改後都呼叫 */
    async refresh () {
      if (!this.currentId) return
      this.loading = true
      try {
        this.data = (await api.get(this.url('/bootstrap'))).data
        this.version++
      } finally {
        this.loading = false
      }
    },
    openTx (preset = null) { this.tx = { open: true, preset } },
    viewSalaryGroup (groupId) { this.salaryView = { open: true, groupId } },
    reset () { this.$reset() },
  },
})
