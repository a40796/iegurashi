<template>
  <q-page class="page ai-page column no-wrap">
    <div class="page-head"><div class="t"><p>打一句話記帳、問帳本或其他頁面的問題、拍收據自動辨識，也能幫忙新增/修改資料</p><h1>AI 管家</h1></div></div>
    <AiChat class="col" />
  </q-page>
</template>

<script setup>
import AiChat from 'components/AiChat.vue'
</script>

<style scoped>
.ai-page { height: 100vh; }
@media (max-width: 1023px) { .ai-page { height: calc(100vh - 56px - 64px); padding-bottom: 12px; } }
</style>
