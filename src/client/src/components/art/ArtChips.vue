<script setup lang="ts">
import { computed } from 'vue'

/** A stack of chips seen from a raised angle, for drawn room art. */
const props = withDefaults(
  defineProps<{ x: number; y: number; count?: number; r?: number; body?: string; edge?: string; spot?: string }>(),
  { count: 5, r: 18, body: '#7d1f2a', edge: '#4c1018', spot: '#efe4cc' },
)
const step = computed(() => props.r * 0.22)
const band = computed(() => props.r * 0.2)
const ry = computed(() => props.r * 0.38)
const top = computed(() => props.y - (props.count - 1) * step.value - band.value)
const chips = computed(() =>
  Array.from({ length: props.count }, (_, i) => {
    const yb = props.y - i * step.value
    const { x, r } = props
    return {
      side: `M ${x - r} ${yb} v ${-band.value} a ${r} ${ry.value} 0 0 0 ${r * 2} 0 v ${band.value} a ${r} ${ry.value} 0 0 1 ${-r * 2} 0 Z`,
      spots: `M ${x - r} ${yb - band.value / 2} a ${r} ${ry.value} 0 0 0 ${r * 2} 0`,
    }
  }),
)
</script>

<template>
  <g>
    <ellipse :cx="x + 3" :cy="y + 3" :rx="r * 1.08" :ry="ry * 1.15" fill="#000" opacity="0.5" />
    <g v-for="(chip, i) in chips" :key="i">
      <path :d="chip.side" :fill="edge" />
      <path :d="chip.spots" fill="none" :stroke="spot" :stroke-width="band * 0.7" stroke-dasharray="3 6" opacity="0.8" />
    </g>
    <ellipse :cx="x" :cy="top" :rx="r" :ry="ry" :fill="body" />
    <ellipse :cx="x" :cy="top" :rx="r * 0.62" :ry="ry * 0.62" fill="none" :stroke="spot" stroke-width="0.9" opacity="0.8" />
    <ellipse :cx="x - r * 0.25" :cy="top - ry * 0.25" :rx="r * 0.55" :ry="ry * 0.4" fill="#fff" opacity="0.1" />
  </g>
</template>
