<script setup lang="ts">
import { computed, useId } from 'vue'

/**
 * A clay casino chip in SVG: edge spots, printed ring, inlay with the house fan.
 * Chip colours are object colours (like the 3D chips), so they do not follow the theme.
 */
const props = withDefaults(defineProps<{ value: number; size?: number; blank?: boolean }>(), { size: 52, blank: false })

interface ChipLook {
  body: string
  edge: string
  spot: string
  inlay: string
  ink: string
  ring: string
}

const LOOKS: { max: number; look: ChipLook }[] = [
  { max: 10, look: { body: '#e7dcc4', edge: '#b9ab8d', spot: '#7a2430', inlay: '#f3ead6', ink: '#3a1218', ring: '#7a2430' } },
  { max: 50, look: { body: '#7d1f2a', edge: '#4c1018', spot: '#efe4cc', inlay: '#8f2834', ink: '#f8eedb', ring: '#d6b06a' } },
  { max: 100, look: { body: '#17523f', edge: '#0b3326', spot: '#efe4cc', inlay: '#1d604b', ink: '#f8eedb', ring: '#d6b06a' } },
  { max: 500, look: { body: '#1b1814', edge: '#050403', spot: '#d0aa64', inlay: '#26221c', ink: '#ecd08f', ring: '#d0aa64' } },
  { max: Infinity, look: { body: '#c69c52', edge: '#7e5f2c', spot: '#1b1814', inlay: '#d9b56e', ink: '#1b1307', ring: '#1b1814' } },
]

const look = computed(() => LOOKS.find((entry) => props.value <= entry.max)!.look)
const label = computed(() => (props.value >= 1000 ? `${props.value / 1000}K` : `${props.value}`))
const fontSize = computed(() => (label.value.length >= 3 ? 19 : 23))
const uid = useId()

function sector(i: number) {
  const a = (i * 60 * Math.PI) / 180
  const w = (10 * Math.PI) / 180
  const p = (r: number, t: number) => `${50 + Math.cos(t) * r} ${50 + Math.sin(t) * r}`
  return `M ${p(48, a - w)} A 48 48 0 0 1 ${p(48, a + w)} L ${p(38, a + w)} A 38 38 0 0 0 ${p(38, a - w)} Z`
}
const spots = Array.from({ length: 6 }, (_, i) => sector(i + 0.5))
const fanRays = Array.from({ length: 9 }, (_, i) => {
  const t = Math.PI + (i / 8) * Math.PI
  return {
    x1: 50 + Math.cos(t) * 6,
    y1: 40 + Math.sin(t) * 6,
    x2: 50 + Math.cos(t) * (i % 2 ? 11 : 14),
    y2: 40 + Math.sin(t) * (i % 2 ? 11 : 14),
  }
})
</script>

<template>
  <svg :width="size" :height="size * 1.06" viewBox="0 0 100 106" aria-hidden="true" focusable="false" class="casino-chip">
    <defs>
      <radialGradient :id="`${uid}-sheen`" cx="35%" cy="28%" r="75%">
        <stop offset="0" stop-color="#fff" stop-opacity="0.32" />
        <stop offset="0.45" stop-color="#fff" stop-opacity="0.05" />
        <stop offset="1" stop-color="#000" stop-opacity="0.22" />
      </radialGradient>
    </defs>
    <!-- thickness -->
    <circle cx="50" cy="55" r="48" :fill="look.edge" />
    <path v-for="(d, i) in spots" :key="`e${i}`" :d="d" :fill="look.spot" opacity="0.55" transform="translate(0 5)" />
    <!-- face -->
    <circle cx="50" cy="50" r="48" :fill="look.body" />
    <path v-for="(d, i) in spots" :key="i" :d="d" :fill="look.spot" />
    <circle cx="50" cy="50" r="35.5" fill="none" :stroke="look.spot" stroke-width="1.4" stroke-dasharray="2.2 3.1" opacity="0.8" />
    <circle cx="50" cy="50" r="31" :fill="look.inlay" :stroke="look.ring" stroke-width="1.6" />
    <g :stroke="look.ring" stroke-width="1.4" stroke-linecap="round" opacity="0.9">
      <line v-for="(r, i) in fanRays" :key="i" :x1="r.x1" :y1="r.y1" :x2="r.x2" :y2="r.y2" />
    </g>
    <path d="M 46 40 A 4 4 0 0 1 54 40 Z" :fill="look.ring" />
    <text
      v-if="!blank"
      x="50"
      y="64"
      text-anchor="middle"
      :font-size="fontSize"
      font-weight="700"
      :fill="look.ink"
      style="font-family: var(--font-display); font-variant-numeric: lining-nums"
    >
      {{ label }}
    </text>
    <circle cx="50" cy="50" r="48" :fill="`url(#${uid}-sheen)`" />
  </svg>
</template>
