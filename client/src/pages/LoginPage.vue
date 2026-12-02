<template>
  <q-page class="flex flex-center q-pa-md">
    <div class="card auth-card">
      <div class="brand">
        <b><svg viewBox="0 0 100 100" width="22" height="22"><circle cx="36" cy="38" r="16" fill="currentColor"/><circle cx="68" cy="42" r="12" fill="currentColor"/><circle cx="48" cy="70" r="13" fill="currentColor"/></svg></b>
        <div><div class="text-h6 text-weight-bold">家暮らし</div><div class="sub">記帳、家事、購物、成長紀錄，全家一起生活</div></div>
      </div>
      <q-tabs v-model="tab" dense no-caps align="justify" active-color="primary" indicator-color="primary" class="q-mb-md">
        <q-tab name="login" label="登入" /><q-tab name="register" label="註冊" />
      </q-tabs>
      <q-form class="q-gutter-y-md" @submit="submit">
        <q-input v-if="tab === 'register'" v-model="form.name" outlined label="你的名字" :rules="[v => !!v?.trim() || '請輸入名字']" />
        <q-input v-model="form.email" outlined type="email" label="Email" autocomplete="email" :rules="[v => /.+@.+/.test(v || '') || '請輸入 Email']" />
        <q-input v-model="form.password" outlined :type="show ? 'text' : 'password'" label="密碼" :autocomplete="tab === 'login' ? 'current-password' : 'new-password'"
          :rules="[v => (v || '').length >= (tab === 'register' ? 8 : 1) || (tab === 'register' ? '密碼至少 8 個字元' : '請輸入密碼')]">
          <template #append><q-icon :name="show ? 'visibility_off' : 'visibility'" class="cursor-pointer" @click="show = !show" /></template>
        </q-input>
        <q-btn type="submit" unelevated color="primary" class="full-width" size="lg" no-caps :loading="loading" :label="tab === 'login' ? '登入' : '建立帳號'" />
      </q-form>
    </div>
  </q-page>
</template>
<script setup>
import { reactive, ref } from 'vue'
import { useQuasar } from 'quasar'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from 'stores/auth'
import { useBookStore } from 'stores/book'
import { errorText } from 'boot/api'

const $q = useQuasar()
const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const book = useBookStore()
const tab = ref('login')
const show = ref(false)
const loading = ref(false)
const form = reactive({ name: '', email: '', password: '' })

async function submit () {
  loading.value = true
  try {
    if (tab.value === 'login') await auth.login(form.email, form.password)
    else await auth.register({ name: form.name, email: form.email, password: form.password })
    if (route.query.redirect) return router.replace(route.query.redirect)
    await book.loadBooks()
    router.replace(book.books.length ? { name: 'overview' } : { name: 'onboarding' })
  } catch (e) {
    $q.notify({ type: 'negative', message: errorText(e) })
  } finally {
    loading.value = false
  }
}
</script>
<style scoped>
.auth-card { width: 400px; max-width: 100%; padding: 28px; }
.brand { display: flex; align-items: center; gap: 12px; margin-bottom: 20px; }
.brand b { display: grid; place-items: center; width: 44px; height: 44px; border-radius: 12px; background: var(--c-brand); color: #fff; font-size: 22px; }
</style>
