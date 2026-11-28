<script setup lang="ts">
import { computed } from 'vue'

/**
 * The house motif: an Art Deco fan / half sunburst, drawn in currentColor.
 * Used on the brand mark, chip inlays, section rules, banners and room art.
 */
const props = withDefaults(
  defineProps<{
    rays?: number
    /** Draw the outer arc and the centre ring. */
    framed?: boolean
    /** Full circle sunburst instead of a half fan. */
    full?: boolean
    strokeWidth?: number
  }>(),
  { rays: 15, framed: true, full: false, strokeWidth: 2.2 },
)

const span = computed(() => (props.full ? 360 : 180))
const lines = computed(() => {
  const out: { x1: number; y1: number; x2: number; y2: number; long: boolean }[] = []
  const count = props.full ? props.rays * 2 : props.rays
  for (let i = 0; i < count; i += 1) {
    const t = props.full ? i / count : i / (count - 1)
    const angle = Math.PI + (t * span.value * Math.PI) / 180
    const long = i % 2 === 0
    const r0 = 31
    const r1 = long ? 92 : 77
    out.push({
      x1: 100 + Math.cos(angle) * r0,
      y1: 100 + Math.sin(angle) * r0,
      x2: 100 + Math.cos(angle) * r1,
      y2: 100 + Math.sin(angle) * r1,
      long,
    })
  }
  return out
})
const viewBox = computed(() => (props.full ? '0 0 200 200' : '0 0 200 104'))
</script>

<template>
  <svg :viewBox="viewBox" fill="none" aria-hidden="true" focusable="false">
    <g :stroke="'currentColor'" :stroke-width="strokeWidth" stroke-linecap="round">
      <line v-for="(l, i) in lines" :key="i" :x1="l.x1" :y1="l.y1" :x2="l.x2" :y2="l.y2" :opacity="l.long ? 1 : 0.6" />
      <template v-if="framed">
        <path v-if="!full" d="M 4 100 A 96 96 0 0 1 196 100" />
        <circle v-else cx="100" cy="100" r="96" />
        <path v-if="!full" d="M 74 100 A 26 26 0 0 1 126 100" />
        <circle v-else cx="100" cy="100" r="26" />
      </template>
    </g>
    <path v-if="!full" d="M 82 100 A 18 18 0 0 1 118 100 Z" fill="currentColor" />
    <circle v-else cx="100" cy="100" r="18" fill="currentColor" />
    <line v-if="!full && framed" x1="2" y1="101.5" x2="198" y2="101.5" stroke="currentColor" :stroke-width="strokeWidth" />
  </svg>
</template>
