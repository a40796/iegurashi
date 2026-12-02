<template>
  <div class="bar" :style="{ height: height + 'px' }" role="progressbar" :aria-valuenow="Math.round(pct)" aria-valuemin="0" aria-valuemax="100">
    <span :style="{ width: Math.max(0, Math.min(100, pct)) + '%', '--c': cvar(color) }" />
  </div>
</template>
<script setup>
import { cvar } from 'src/utils/format'
defineProps({ pct: { type: Number, default: 0 }, color: { type: String, default: 'brand' }, height: { type: Number, default: 8 } })
</script>
