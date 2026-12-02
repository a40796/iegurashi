<template>
  <q-dialog :model-value="modelValue" :maximized="$q.screen.lt.sm" @update:model-value="$emit('update:modelValue', $event)">
    <q-card class="sheet column no-wrap" style="max-height: 92vh">
      <q-card-section class="row items-center">
        <div class="text-h6 col">{{ title }}</div>
        <q-btn flat round dense icon="close" aria-label="關閉" v-close-popup />
      </q-card-section>
      <q-card-section class="col scroll q-gutter-y-md q-pt-none"><slot /></q-card-section>
      <q-card-actions class="q-pa-md" style="border-top: 1px solid var(--border)">
        <q-btn v-if="deletable" flat color="negative" no-caps :label="deleteLabel" @click="$emit('delete')" />
        <q-space />
        <q-btn flat no-caps label="取消" v-close-popup />
        <q-btn unelevated color="primary" no-caps :label="saveLabel" :loading="saving" @click="$emit('save')" />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>
<script setup>
defineProps({
  modelValue: Boolean, title: String, saving: Boolean, deletable: Boolean,
  saveLabel: { type: String, default: '儲存' }, deleteLabel: { type: String, default: '刪除' },
})
defineEmits(['update:modelValue', 'save', 'delete'])
</script>
