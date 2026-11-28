<script setup lang="ts">
import DecoFan from './DecoFan.vue'

withDefaults(defineProps<{ variant?: 'stacked' | 'inline' | 'mark' }>(), { variant: 'stacked' })
</script>

<template>
  <span v-if="variant === 'mark'" class="brand-mark grid place-items-center text-brass" aria-label="Legacy">
    <DecoFan class="w-8" :rays="11" :stroke-width="3" />
  </span>
  <span v-else-if="variant === 'inline'" class="inline-flex items-end gap-2 text-ink" aria-label="Legacy">
    <DecoFan class="mb-[5px] w-7 text-brass" :rays="11" :stroke-width="3" />
    <span class="font-display text-[1.6rem] leading-none font-semibold italic tracking-[-0.02em]" aria-hidden="true">Legacy</span>
  </span>
  <span v-else class="inline-flex flex-col items-start text-ink" aria-label="Legacy">
    <DecoFan class="ml-[2px] w-11 text-brass" :rays="13" :stroke-width="2.6" />
    <span class="mt-1 font-display text-[2.1rem] leading-[0.9] font-semibold italic tracking-[-0.025em]" aria-hidden="true">Legacy</span>
  </span>
</template>
