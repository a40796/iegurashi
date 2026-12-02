import { defineStore } from 'pinia'
import { LocalStorage } from 'quasar'
import { api } from 'boot/api'

export const useAuthStore = defineStore('auth', {
  state: () => ({ token: LocalStorage.getItem('token'), user: LocalStorage.getItem('user') }),
  actions: {
    setSession ({ token, user }) {
      this.token = token
      this.user = user
      LocalStorage.set('token', token)
      LocalStorage.set('user', user)
    },
    async login (email, password) {
      this.setSession((await api.post('/auth/login', { email, password })).data)
    },
    async register (payload) {
      this.setSession((await api.post('/auth/register', payload)).data)
    },
    logout () {
      this.token = null
      this.user = null
      LocalStorage.remove('token')
      LocalStorage.remove('user')
      LocalStorage.remove('bookId')
    },
  },
})
