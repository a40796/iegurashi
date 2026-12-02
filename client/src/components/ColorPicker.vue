<template>
  <div class="swatches" role="radiogroup" aria-label="顏色">
    <button v-for="c in COLORS" :key="c" type="button" class="swatch" role="radio" :aria-checked="modelValue === c" :aria-label="c"
      :style="{ '--c': cvar(c) }" @click="$emit('update:modelValue', c)" />
  </div>
</template>
<script setup>
import { COLORS, cvar } from 'src/utils/format'
defineProps({ modelValue: String })
defineEmits(['update:modelValue'])
</script>
<style scoped>
.swatches { display: flex; flex-wrap: wrap; gap: 8px; }
.swatch { width: 30px; height: 30px; border-radius: 50%; background: var(--c); border: 3px solid var(--surface); box-shadow: 0 0 0 1px var(--border); cursor: pointer; }
.swatch[aria-checked="true"] { box-shadow: 0 0 0 2px var(--text); }
</style>
