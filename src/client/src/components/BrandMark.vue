<script setup lang="ts">
import SunMark from './SunMark.vue'

withDefaults(defineProps<{ variant?: 'stacked' | 'inline' | 'mark' }>(), { variant: 'stacked' })
</script>

<template>
  <span v-if="variant === 'mark'" class="brand-mark grid place-items-center" role="img" aria-label="Legacy">
    <SunMark class="w-9" />
  </span>
  <span v-else-if="variant === 'inline'" class="inline-flex items-center gap-2" role="img" aria-label="Legacy">
    <SunMark class="w-8" />
    <span class="brand-word text-[1.25rem]" aria-hidden="true">Legacy</span>
  </span>
  <span v-else class="inline-flex flex-col items-start gap-1.5" role="img" aria-label="Legacy">
    <SunMark class="w-14" />
    <span class="brand-word text-[1.75rem]" aria-hidden="true">Legacy</span>
  </span>
</template>

<style scoped>
.brand-word {
  padding-right: 0.16em;
  font-weight: 700;
  font-style: italic;
  line-height: 1;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  background: var(--g-chrome);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  filter: drop-shadow(0 0 10px color-mix(in oklab, var(--c-accent) 55%, transparent));
}
</style>
