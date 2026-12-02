import { defineRouter } from '#q-app/wrappers'
import { createRouter, createWebHashHistory, createWebHistory, createMemoryHistory } from 'vue-router'
import { LocalStorage } from 'quasar'
import routes from './routes'
import { useBookStore } from 'stores/book'

export default defineRouter(function ({ store }) {
  const createHistory = process.env.SERVER
    ? createMemoryHistory
    : (process.env.VUE_ROUTER_MODE === 'history' ? createWebHistory : createWebHashHistory)

  const router = createRouter({
    scrollBehavior: () => ({ left: 0, top: 0 }),
    routes,
    history: createHistory(process.env.VUE_ROUTER_BASE),
  })

  router.beforeEach(async to => {
    const token = LocalStorage.getItem('token')
    if (!to.meta.public && !token) return { name: 'login', query: to.name === 'join' ? { redirect: to.fullPath } : {} }
    if (to.name === 'login' && token) return { name: 'overview' }
    if (to.matched.some(r => r.meta.needsBook)) {
      const book = useBookStore(store)
      if (!book.books.length) await book.loadBooks()
      if (!book.books.length) return { name: 'onboarding' }
    }
  })
  return router
})
