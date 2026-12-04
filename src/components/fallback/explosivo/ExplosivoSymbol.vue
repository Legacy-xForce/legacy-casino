<script setup lang="ts">
/**
 * One Esqueleto Explosivo symbol as SVG, from the same art as the 3D tiles (see
 * ASSETS.md: drawn for this project, no third-party artwork). Object colours,
 * like the chips: they do not follow the UI theme. Decorative: the board
 * describes tiles in text.
 */
import { computed, useId } from 'vue'
import type { SymbolId } from '@/shared/explosivo'
import { SKULL_ART } from '@/shared/explosivo/skullArt'

const props = defineProps<{ symbol: SymbolId }>()
const uid = useId()

const art = computed(() => (props.symbol === 'scatter' ? null : SKULL_ART[props.symbol]))
const gradients = computed(() =>
  (art.value?.shapes ?? []).flatMap((shape, index) => (typeof shape.fill === 'object' ? [{ id: `${uid}-g${index}`, ...shape.fill }] : [])),
)
const shapes = computed(() =>
  (art.value?.shapes ?? []).map((shape, index) => ({
    ...shape,
    fill: typeof shape.fill === 'object' ? `url(#${uid}-g${index})` : (shape.fill ?? 'none'),
  })),
)
const pinataCones = ['#e2337a', '#1fb5a6', '#f6c234', '#f0781e', '#7b52c7']
</script>

<template>
  <svg viewBox="0 0 100 100" aria-hidden="true" focusable="false" class="explosivo-symbol">
    <!-- Sugar skulls, the wild included -->
    <template v-if="art">
      <defs>
        <radialGradient v-for="g in gradients" :id="g.id" :key="g.id" gradientUnits="userSpaceOnUse" :cx="g.cx" :cy="g.cy" :r="g.r">
          <stop v-for="[offset, colour] in g.stops" :key="offset" :offset="offset" :stop-color="colour" />
        </radialGradient>
      </defs>
      <path
        v-for="(shape, i) in shapes"
        :key="i"
        :d="shape.d"
        :fill="shape.fill"
        :stroke="shape.stroke"
        :stroke-width="shape.width"
        :opacity="shape.opacity"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </template>

    <!-- Piñata scatter: five-cone star piñata with tassels -->
    <g v-else>
      <path
        v-for="(color, i) in pinataCones"
        :key="i"
        :transform="`rotate(${i * 72} 50 50)`"
        d="M43 34L50 4l7 30Z"
        :fill="color"
        stroke="#2a1a12"
        stroke-width="1.5"
        stroke-linejoin="round"
      />
      <circle cx="50" cy="50" r="20" fill="#f6c234" stroke="#2a1a12" stroke-width="2" />
      <path d="M32 47h36M31 53h38" stroke="#e2337a" stroke-width="3" />
      <path d="M33 59h34" stroke="#1fb5a6" stroke-width="3" />
      <path d="M42 70l-3 20M50 70v22M58 70l3 20" stroke="#e2337a" stroke-width="2.5" stroke-linecap="round" />
      <text
        x="50"
        y="45"
        text-anchor="middle"
        font-family="'Jost Variable', sans-serif"
        font-weight="700"
        font-size="9"
        fill="#2a1a12"
        letter-spacing="0.5"
      >
        FREE
      </text>
    </g>
  </svg>
</template>

<style scoped>
.explosivo-symbol {
  display: block;
  width: 100%;
  height: 100%;
  overflow: visible;
}
</style>
