<template>
  <q-page class="flex flex-center q-pa-md">
    <div class="card" style="width: 420px; max-width: 100%">
      <h2 class="q-mb-sm">加入家人的帳本</h2>
      <q-input v-model="code" outlined label="邀請碼" class="q-mb-md" input-class="text-uppercase" @keyup.enter="lookup" />
      <div v-if="info" class="q-mb-md">
        <div class="text-weight-bold">{{ info.book_name }}</div>
        <div class="sub">你會以「{{ info.name }}」加入，權限是{{ ROLES[info.role] }}</div>
      </div>
      <div class="row q-gutter-sm">
        <q-btn flat no-caps label="返回" @click="$router.back()" />
        <q-space />
        <q-btn v-if="!info" unelevated color="primary" no-caps label="查詢" :loading="loading" @click="lookup" />
        <q-btn v-else unelevated color="primary" no-caps label="加入帳本" :loading="loading" @click="accept" />
      </div>
    </div>
  </q-page>
</template>
<script setup>
import { onMounted, ref } from 'vue'
import { useQuasar } from 'quasar'
import { useRoute, useRouter } from 'vue-router'
import { api, errorText } from 'boot/api'
import { useBookStore } from 'stores/book'
import { ROLES } from 'src/utils/format'

const $q = useQuasar()
const route = useRoute()
const router = useRouter()
const book = useBookStore()
const code = ref(route.params.code || '')
const info = ref(null)
const loading = ref(false)

async function lookup () {
  if (!code.value.trim()) return
  loading.value = true
  try { info.value = (await api.get(`/invites/${code.value.trim()}`)).data } catch (e) { $q.notify({ type: 'negative', message: errorText(e) }) } finally { loading.value = false }
}
async function accept () {
  loading.value = true
  try {
    const { data } = await api.post(`/invites/${code.value.trim()}/accept`)
    await book.loadBooks()
    await book.select(data.bookId)
    $q.notify({ type: 'positive', message: `已加入「${info.value.book_name}」` })
    router.replace({ name: 'overview' })
  } catch (e) { $q.notify({ type: 'negative', message: errorText(e) }) } finally { loading.value = false }
}
onMounted(() => { if (code.value) lookup() })
</script>
