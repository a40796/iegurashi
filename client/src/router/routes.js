const routes = [
  {
    path: '/auth',
    component: () => import('layouts/BlankLayout.vue'),
    children: [
      { path: 'login', name: 'login', component: () => import('pages/LoginPage.vue'), meta: { public: true } },
      { path: 'onboarding', name: 'onboarding', component: () => import('pages/OnboardingPage.vue') },
      { path: 'join/:code?', name: 'join', component: () => import('pages/JoinPage.vue') },
    ],
  },
  {
    path: '/',
    component: () => import('layouts/MainLayout.vue'),
    meta: { needsBook: true },
    children: [
      { path: '', name: 'overview', component: () => import('pages/OverviewPage.vue'), meta: { title: '總覽' } },
      { path: 'transactions', name: 'transactions', component: () => import('pages/TransactionsPage.vue'), meta: { title: '明細' } },
      { path: 'budget', name: 'budget', component: () => import('pages/BudgetPage.vue'), meta: { title: '預算' } },
      { path: 'reports', name: 'reports', component: () => import('pages/ReportsPage.vue'), meta: { title: '報表' } },
      { path: 'accounts', name: 'accounts', component: () => import('pages/AccountsPage.vue'), meta: { title: '帳戶' } },
      { path: 'goals', name: 'goals', component: () => import('pages/GoalsPage.vue'), meta: { title: '資金分配筆記' } },
      { path: 'stocks', name: 'stocks', component: () => import('pages/StocksPage.vue'), meta: { title: '股票' } },
      { path: 'shopping', name: 'shopping', component: () => import('pages/ShoppingPage.vue'), meta: { title: '購物清單' } },
      { path: 'chores', name: 'chores', component: () => import('pages/ChoresPage.vue'), meta: { title: '家事分工' } },
      { path: 'growth', name: 'growth', component: () => import('pages/GrowthPage.vue'), meta: { title: '寶寶成長紀錄' } },
      { path: 'recurring', name: 'recurring', component: () => import('pages/RecurringPage.vue'), meta: { title: '定期收支' } },
      { path: 'settings', name: 'settings', component: () => import('pages/SettingsPage.vue'), meta: { title: '設定' } },
      { path: 'ai', name: 'ai', component: () => import('pages/AiPage.vue'), meta: { title: 'AI 管家' } },
      { path: 'more', name: 'more', component: () => import('pages/MorePage.vue'), meta: { title: '更多' } },
    ],
  },
  { path: '/:catchAll(.*)*', redirect: '/' },
]
export default routes
