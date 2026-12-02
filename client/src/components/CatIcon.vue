<template>
  <span class="cat-icon" :class="{ on: active }" :style="{ '--c': cvar(color), width: size + 'px', height: size + 'px', fontSize: Math.round(size * 0.4) + 'px' }">{{ icon }}</span>
</template>
<script setup>
import { cvar } from 'src/utils/format'
defineProps({ icon: { type: String, default: '?' }, color: { type: String, default: 'other' }, size: { type: Number, default: 36 }, active: Boolean })
</script>
<style scoped>
.cat-icon { display: inline-grid; place-items: center; flex: none; border-radius: 50%; font-weight: 700; color: var(--c);
  background: color-mix(in srgb, var(--c) 15%, var(--surface)); }
.cat-icon.on { background: var(--c); color: #fff; }
</style>
