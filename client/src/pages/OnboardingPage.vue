<template>
  <q-page class="page" style="max-width: 880px">
    <q-btn v-if="book.books.length" flat no-caps icon="chevron_left" label="回到帳本" :to="{ name: 'overview' }" class="q-mb-md" />
    <h1 class="text-h4 text-weight-bold q-my-none">建立你的家</h1>
    <p class="text-muted q-mt-sm q-mb-lg">先填幾個基本資料就能開始記帳，之後都可以在設定裡修改</p>
    <div class="grid grid-main">
      <q-form class="card q-gutter-y-md" @submit="create">
        <q-input v-model="form.name" outlined label="帳本名稱" placeholder="例如：王家的帳本" :rules="[v => !!v?.trim() || '請輸入帳本名稱']" />
        <q-input v-model="form.myName" outlined label="你在帳本裡的名字" :rules="[v => !!v?.trim() || '請輸入名字']" />
        <div>
          <div class="text-caption text-muted q-mb-xs">其他家人（之後可以用邀請連結讓他們登入）</div>
          <div v-for="(m, i) in form.others" :key="i" class="row q-gutter-sm q-mb-sm no-wrap">
            <q-input v-model="form.others[i]" outlined dense class="col" placeholder="家人的名字" />
            <q-btn flat round dense icon="close" aria-label="移除" @click="form.others.splice(i, 1)" />
          </div>
          <q-btn flat dense no-caps color="primary" icon="add" label="新增家人" @click="form.others.push('')" />
        </div>
        <div>
          <div class="text-caption text-muted">先建立哪些帳戶（期初餘額之後在「帳戶」裡填）</div>
          <q-checkbox v-model="form.accounts.joint" label="共同帳戶" class="full-width" />
          <q-checkbox v-model="form.accounts.salary" label="每位成員的薪轉戶" class="full-width" />
          <q-checkbox v-model="form.accounts.cash" label="現金" class="full-width" />
          <q-checkbox v-model="form.accounts.credit" label="信用卡" class="full-width" />
          <q-checkbox v-model="form.accounts.invest" label="證券戶" class="full-width" />
        </div>
        <q-btn type="submit" unelevated color="primary" no-caps size="lg" label="建立帳本" :loading="loading" />
      </q-form>
      <div class="card">
        <h2>收到家人的邀請？</h2>
        <p class="sub q-my-sm">輸入邀請碼就能加入對方的帳本</p>
        <q-btn outline no-caps color="primary" label="輸入邀請碼" :to="{ name: 'join' }" />
      </div>
    </div>
  </q-page>
</template>
<script setup>
import { reactive, ref } from 'vue'
import { useQuasar } from 'quasar'
import { useRouter } from 'vue-router'
import { api, errorText } from 'boot/api'
import { useAuthStore } from 'stores/auth'
import { useBookStore } from 'stores/book'

const $q = useQuasar()
const router = useRouter()
const auth = useAuthStore()
const book = useBookStore()
const loading = ref(false)
const form = reactive({ name: '', myName: auth.user?.name || '', others: [''], accounts: { joint: true, salary: true, cash: true, credit: false, invest: false } })

async function create () {
  loading.value = true
  try {
    const { data } = await api.post('/books', {
      name: form.name, myName: form.myName, otherMembers: form.others.map(s => s.trim()).filter(Boolean), accounts: form.accounts,
    })
    await book.loadBooks()
    await book.select(data.id)
    $q.notify({ type: 'positive', message: '帳本建立好了，記第一筆吧' })
    router.replace({ name: 'overview' })
  } catch (e) {
    $q.notify({ type: 'negative', message: errorText(e) })
  } finally {
    loading.value = false
  }
}
</script>
