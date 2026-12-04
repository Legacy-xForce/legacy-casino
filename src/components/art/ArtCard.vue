<script setup lang="ts">
import { computed } from 'vue'

/** A playing card as an SVG group, for drawn room art. Suits are paths, not glyphs. */
const props = withDefaults(
  defineProps<{
    x: number
    y: number
    w?: number
    rank?: string
    suit?: 'spades' | 'hearts' | 'diamonds' | 'clubs'
    back?: boolean
    rotate?: number
    /** Vertical squash to fake a table seen at an angle. */
    tilt?: number
  }>(),
  { w: 54, rank: 'A', suit: 'spades', back: false, rotate: 0, tilt: 1 },
)

const h = computed(() => props.w * 1.4)
const red = computed(() => props.suit === 'hearts' || props.suit === 'diamonds')
const ink = computed(() => (red.value ? '#9b1c2a' : '#15120e'))
const PATHS = {
  spades:
    'M5 0C5 0 0 4 0 6.4c0 1.9 1.6 2.9 3 2.2.6-.3 1.1-.8 1.4-1.3-.1 1.3-.5 2.2-1.4 2.7h4c-.9-.5-1.3-1.4-1.4-2.7.3.5.8 1 1.4 1.3 1.4.7 3-.3 3-2.2C10 4 5 0 5 0Z',
  hearts: 'M5 9.6S0 6.1 0 3C0 1.2 1.3 0 2.8 0c1 0 1.8.6 2.2 1.4C5.4.6 6.2 0 7.2 0 8.7 0 10 1.2 10 3c0 3.1-5 6.6-5 6.6Z',
  diamonds: 'M5 0l4 5-4 5-4-5Z',
  clubs:
    'M5 0a2.4 2.4 0 0 1 2.2 3.4A2.4 2.4 0 1 1 6 7.6c.1 1 .5 1.8 1.3 2.4H2.7c.8-.6 1.2-1.4 1.3-2.4A2.4 2.4 0 1 1 2.8 3.4 2.4 2.4 0 0 1 5 0Z',
}
const path = computed(() => PATHS[props.suit])
const transform = computed(() => `translate(${props.x} ${props.y}) scale(1 ${props.tilt}) rotate(${props.rotate})`)
</script>

<template>
  <g :transform="transform">
    <rect :x="-w / 2 + 2" :y="-h / 2 + 4" :width="w" :height="h" rx="4" fill="#000" opacity="0.45" />
    <template v-if="back">
      <rect :x="-w / 2" :y="-h / 2" :width="w" :height="h" rx="4" fill="#6b1f26" stroke="#efe4cc" stroke-width="1.5" />
      <rect :x="-w / 2 + 4" :y="-h / 2 + 4" :width="w - 8" :height="h - 8" rx="2" fill="none" stroke="#d0aa64" stroke-width="0.8" />
      <g stroke="#d0aa64" stroke-width="0.9" opacity="0.9">
        <line
          v-for="i in 9"
          :key="i"
          x1="0"
          :y1="h * 0.12"
          :x2="Math.cos(Math.PI + ((i - 1) / 8) * Math.PI) * w * 0.32"
          :y2="h * 0.12 + Math.sin(Math.PI + ((i - 1) / 8) * Math.PI) * w * 0.32"
        />
      </g>
      <path :d="`M ${-w * 0.08} ${h * 0.12} A ${w * 0.08} ${w * 0.08} 0 0 1 ${w * 0.08} ${h * 0.12} Z`" fill="#d0aa64" />
    </template>
    <template v-else>
      <rect :x="-w / 2" :y="-h / 2" :width="w" :height="h" rx="4" fill="#f4eee0" stroke="#cfc4ac" stroke-width="0.8" />
      <text
        :x="-w / 2 + w * 0.1"
        :y="-h / 2 + w * 0.36"
        :font-size="w * 0.32"
        font-weight="700"
        :fill="ink"
        style="font-family: var(--font-display)"
      >
        {{ rank }}
      </text>
      <path :d="path" :fill="ink" :transform="`translate(${-w / 2 + w * 0.1} ${-h / 2 + w * 0.44}) scale(${w * 0.022})`" />
      <path :d="path" :fill="ink" :transform="`translate(${-w * 0.2} ${-w * 0.12}) scale(${w * 0.04})`" />
    </template>
  </g>
</template>
