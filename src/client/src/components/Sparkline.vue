<script setup lang="ts">
import { computed, useId } from 'vue'

/** Price line. `color` accepts any CSS colour including var(--c-*). */
const props = withDefaults(defineProps<{ values: number[]; color?: string; fill?: boolean; dot?: boolean }>(), {
  color: 'var(--c-accent)',
  fill: true,
  dot: false,
})
const uid = useId()

const coords = computed(() => {
  const values = props.values.length ? props.values : [0.5, 0.5]
  const min = Math.min(...values)
  const max = Math.max(...values)
  const range = max - min || 1
  return values.map((value, index) => [(index / Math.max(1, values.length - 1)) * 100, 29 - ((value - min) / range) * 27] as const)
})
const points = computed(() => coords.value.map(([x, y]) => `${x},${y}`).join(' '))
const area = computed(() => `0,30 ${points.value} 100,30`)
const last = computed(() => coords.value[coords.value.length - 1]!)
</script>

<template>
  <span class="relative block h-full w-full" aria-hidden="true">
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" class="block h-full w-full overflow-visible">
      <defs>
        <linearGradient :id="`${uid}-g`" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" :style="{ stopColor: color, stopOpacity: 0.22 }" />
          <stop offset="1" :style="{ stopColor: color, stopOpacity: 0 }" />
        </linearGradient>
      </defs>
      <polygon v-if="fill" :points="area" :fill="`url(#${uid}-g)`" />
      <polyline
        :points="points"
        fill="none"
        :style="{ stroke: color }"
        stroke-width="1.5"
        stroke-linejoin="round"
        vector-effect="non-scaling-stroke"
      />
    </svg>
    <!-- HTML dot so the stretched viewBox cannot distort it -->
    <span
      v-if="dot"
      class="absolute size-[7px] -translate-x-1/2 -translate-y-1/2 rounded-full"
      :style="{
        left: `${last[0]}%`,
        top: `${(last[1] / 30) * 100}%`,
        background: color,
        boxShadow: `0 0 0 3px color-mix(in oklab, ${color} 25%, transparent)`,
      }"
    />
  </span>
</template>
