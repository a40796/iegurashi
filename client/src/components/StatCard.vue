<template>
  <div class="card stat">
    <div class="lab"><span class="dot" :style="{ '--c': cvar(color) }" />{{ label }}</div>
    <div class="v num" :style="valueColor ? { color: cvar(valueColor) } : null">{{ value }}</div>
    <div class="s">{{ sub }}</div>
    <slot />
  </div>
</template>
<script setup>
import { cvar } from 'src/utils/format'
defineProps({ label: String, value: [String, Number], sub: String, color: { type: String, default: 'brand' }, valueColor: String })
</script>
<style scoped>
.lab { display: flex; align-items: center; gap: 8px; color: var(--muted); font-size: 13px; font-weight: 500; }
.v { font-size: 24px; font-weight: 700; margin: 6px 0 2px; line-height: 1.2; overflow-wrap: anywhere; }
.s { color: var(--muted); font-size: 12px; }
@media (max-width: 1023px) { .stat { padding: 14px; } .v { font-size: 19px; } }
</style>
