<script setup lang="ts">
import { computed, useId } from 'vue'
import { CRAZY_SPOTS, SEGMENT_COUNT, WHEEL_ORDER, type CrazySpot } from '@/shared/crazytime/config'

/**
 * The Legacy studio wheel, drawn for the lobby: 54 enamel segments in the bet-spot
 * colours, brass pegs and rim, marquee bulbs and a lacquer hub with the house fan.
 * `angle` is the wheel's clockwise rotation in degrees (shared/crazytime/wheel.ts),
 * so the lobby shows the same segment under the pointer as the room does.
 * Light and shading are fixed to the room; only the face rotates.
 */
const props = withDefaults(defineProps<{ angle?: number; chase?: boolean }>(), { angle: 0, chase: true })
const uid = useId()
const id = (name: string) => `${uid}-${name}`

const S = 360 / SEGMENT_COUNT
const R_OUT = 192
const R_IN = 64
const rad = (deg: number) => (deg * Math.PI) / 180
const at = (r: number, deg: number) => [r * Math.sin(rad(deg)), -r * Math.cos(rad(deg))] as const
const f = (n: number) => n.toFixed(2)

const colorOf = Object.fromEntries(CRAZY_SPOTS.map((spot) => [spot.spot, spot.color])) as Record<CrazySpot, string>
const LABEL: Partial<Record<CrazySpot, string>> = { ONE: '1', TWO: '2', FIVE: '5', TEN: '10' }

const segments = WHEEL_ORDER.map((spot, i) => {
  const a0 = i * S
  const a1 = (i + 1) * S
  const [x0, y0] = at(R_OUT, a0)
  const [x1, y1] = at(R_OUT, a1)
  const [x2, y2] = at(R_IN, a1)
  const [x3, y3] = at(R_IN, a0)
  return {
    spot,
    d: `M${f(x0)} ${f(y0)}A${R_OUT} ${R_OUT} 0 0 1 ${f(x1)} ${f(y1)}L${f(x2)} ${f(y2)}A${R_IN} ${R_IN} 0 0 0 ${f(x3)} ${f(y3)}Z`,
    mid: a0 + S / 2,
    label: LABEL[spot],
    fill: spot === 'CRAZY_TIME' ? '#120a06' : colorOf[spot],
    ink: spot === 'TWO' || spot === 'FIVE' || spot === 'TEN' ? '#fff8ec' : '#120d08',
  }
})

const dividers = Array.from({ length: SEGMENT_COUNT }, (_, i) => {
  const [x0, y0] = at(R_IN, i * S)
  const [x1, y1] = at(R_OUT, i * S)
  const [px, py] = at(R_OUT - 7, i * S)
  return { x0, y0, x1, y1, px, py }
})

const bulbs = Array.from({ length: SEGMENT_COUNT }, (_, i) => {
  const [x, y] = at(205, i * S + S / 2)
  return { x, y, phase: i % 3 }
})

/** The house fan on the hub: 15 rays over the upper half. */
const hubRays = Array.from({ length: 21 }, (_, i) => {
  const deg = -90 + (i / 20) * 180
  const long = i % 2 === 0
  const [x0, y0] = at(22, deg)
  const [x1, y1] = at(long ? 52 : 44, deg)
  return { x0, y0, x1, y1, long }
})

const faceTransform = computed(() => `rotate(${props.angle.toFixed(3)})`)
</script>

<template>
  <svg viewBox="-228 -236 456 466" class="block h-full w-full overflow-visible" aria-hidden="true" focusable="false">
    <defs>
      <radialGradient :id="id('shade')" r="0.5" cx="0.5" cy="0.5">
        <stop offset="0.3" stop-color="#000" stop-opacity="0.62" />
        <stop offset="0.55" stop-color="#000" stop-opacity="0.18" />
        <stop offset="0.86" stop-color="#000" stop-opacity="0" />
        <stop offset="0.97" stop-color="#000" stop-opacity="0.34" />
      </radialGradient>
      <linearGradient :id="id('sheen')" x1="0.15" y1="0" x2="0.7" y2="0.85">
        <stop offset="0" stop-color="#fff" stop-opacity="0.34" />
        <stop offset="0.32" stop-color="#fff" stop-opacity="0.07" />
        <stop offset="0.5" stop-color="#fff" stop-opacity="0" />
      </linearGradient>
      <linearGradient :id="id('accent')" x1="0" y1="0" x2="0.4" y2="1">
        <stop offset="0" stop-color="#f6dfa6" />
        <stop offset="0.28" stop-color="#d7a85a" />
        <stop offset="0.62" stop-color="#8a6430" />
        <stop offset="1" stop-color="#c79a52" />
      </linearGradient>
      <radialGradient :id="id('hub')" cx="0.42" cy="0.36" r="0.7">
        <stop offset="0" stop-color="#2c241b" />
        <stop offset="0.6" stop-color="#0d0a07" />
        <stop offset="1" stop-color="#030202" />
      </radialGradient>
      <radialGradient :id="id('bulb')">
        <stop offset="0" stop-color="#fff6e2" />
        <stop offset="0.35" stop-color="#ffc477" />
        <stop offset="1" stop-color="#ff9a2a" stop-opacity="0" />
      </radialGradient>
      <clipPath :id="id('face')"><circle r="192" /></clipPath>
    </defs>

    <!-- Stand behind the wheel -->
    <path d="M -70 120 L -118 236 L 118 236 L 70 120 Z" fill="#0b0907" />
    <path d="M -70 120 L -118 236 L -104 236 L -60 120 Z" fill="#d7a85a" opacity="0.16" />

    <!-- Rim -->
    <circle r="218" :fill="`url(#${id('accent')})`" />
    <circle r="218" fill="none" stroke="#000" stroke-opacity="0.5" stroke-width="1.5" />
    <circle r="211" fill="#140d07" />
    <circle r="198" :fill="`url(#${id('accent')})`" />

    <!-- Face (rotates) -->
    <g :transform="faceTransform" class="wheel__face">
      <path v-for="(seg, i) in segments" :key="i" :d="seg.d" :fill="seg.fill" />
      <g fill="none" stroke="#d7a85a" stroke-width="1.1" opacity="0.9">
        <line v-for="(d, i) in dividers" :key="i" :x1="d.x0" :y1="d.y0" :x2="d.x1" :y2="d.y1" />
      </g>
      <g v-for="(seg, i) in segments" :key="`l${i}`" :transform="`rotate(${seg.mid})`">
        <text
          v-if="seg.label"
          y="-158"
          text-anchor="middle"
          dominant-baseline="central"
          :fill="seg.ink"
          :font-size="seg.label.length > 1 ? 16 : 20"
          font-weight="700"
          class="wheel__num"
        >
          {{ seg.label }}
        </text>
        <!-- Bonus glyphs: our own marks, not the original show's -->
        <template v-else-if="seg.spot === 'COIN_FLIP'">
          <circle cy="-158" r="8" fill="none" :stroke="seg.ink" stroke-width="2" />
          <circle cy="-158" r="3" :fill="seg.ink" />
        </template>
        <template v-else-if="seg.spot === 'CASH_HUNT'">
          <circle cy="-158" r="7.5" fill="none" :stroke="seg.ink" stroke-width="1.8" />
          <path d="M0 -170 V -146 M -12 -158 H 12" :stroke="seg.ink" stroke-width="1.8" />
        </template>
        <template v-else-if="seg.spot === 'PACHINKO'">
          <circle
            v-for="(p, k) in [
              [0, -168],
              [-5, -159],
              [5, -159],
              [-10, -150],
              [0, -150],
              [10, -150],
            ]"
            :key="k"
            :cx="p[0]"
            :cy="p[1]"
            r="2.2"
            :fill="seg.ink"
          />
        </template>
        <template v-else-if="seg.spot === 'CRAZY_TIME'">
          <g stroke="#ecd08f" stroke-width="1.6" stroke-linecap="round">
            <line
              v-for="k in 7"
              :key="k"
              x1="0"
              y1="-136"
              :x2="Math.sin(rad(-42 + (k - 1) * 14)) * 30"
              :y2="-136 - Math.cos(rad(-42 + (k - 1) * 14)) * 30"
            />
          </g>
          <path d="M -7 -136 A 7 7 0 0 1 7 -136 Z" fill="#ecd08f" />
        </template>
      </g>
      <g fill="#f6dfa6">
        <circle v-for="(d, i) in dividers" :key="`p${i}`" :cx="d.px" :cy="d.py" r="2.1" />
      </g>
    </g>

    <!-- Room light on the enamel (fixed) -->
    <g :clip-path="`url(#${id('face')})`">
      <circle r="192" :fill="`url(#${id('shade')})`" />
      <ellipse cx="-40" cy="-90" rx="210" ry="150" :fill="`url(#${id('sheen')})`" transform="rotate(-18)" />
    </g>
    <circle r="192.5" fill="none" stroke="#000" stroke-opacity="0.55" stroke-width="2" />

    <!-- Hub -->
    <circle r="66" :fill="`url(#${id('accent')})`" />
    <circle r="61" :fill="`url(#${id('hub')})`" />
    <g stroke="#d7a85a" stroke-linecap="round">
      <line
        v-for="(r, i) in hubRays"
        :key="i"
        :x1="r.x0"
        :y1="r.y0 + 10"
        :x2="r.x1"
        :y2="r.y1 + 10"
        :stroke-width="r.long ? 2.2 : 1.4"
        :opacity="r.long ? 1 : 0.6"
      />
    </g>
    <path d="M -15 10 A 15 15 0 0 1 15 10 Z" fill="#ecd08f" />
    <line x1="-46" y1="11" x2="46" y2="11" stroke="#d7a85a" stroke-width="1.6" />
    <ellipse cx="-14" cy="-24" rx="30" ry="16" fill="#fff" opacity="0.06" />

    <!-- Marquee bulbs (fixed to the rim) -->
    <g>
      <g v-for="(b, i) in bulbs" :key="i" :class="chase ? `wheel__bulb wheel__bulb--${b.phase}` : ''">
        <circle :cx="b.x" :cy="b.y" r="8" :fill="`url(#${id('bulb')})`" opacity="0.7" />
        <circle :cx="b.x" :cy="b.y" r="2.6" fill="#fff4dc" />
      </g>
    </g>

    <!-- Flapper -->
    <g transform="translate(0 -214)">
      <path d="M -15 -14 L 15 -14 L 15 -4 L 0 30 L -15 -4 Z" fill="#000" opacity="0.45" transform="translate(3 5)" />
      <path d="M -15 -14 L 15 -14 L 15 -4 L 0 30 L -15 -4 Z" :fill="`url(#${id('accent')})`" stroke="#5c4120" stroke-width="1" />
      <path d="M -11 -10 L 0 -10 L 0 22 L -11 -3 Z" fill="#fff" opacity="0.22" />
      <circle cy="-6" r="3.4" fill="#3a2a14" />
    </g>
  </svg>
</template>

<style scoped>
.wheel__num {
  font-family: var(--font-sans);
  paint-order: stroke;
  stroke: rgb(0 0 0 / 0.35);
  stroke-width: 2px;
}
.wheel__bulb {
  animation: bulb 2.4s ease-in-out infinite;
}
.wheel__bulb--1 {
  animation-delay: -0.8s;
}
.wheel__bulb--2 {
  animation-delay: -1.6s;
}
@keyframes bulb {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0.38;
  }
}
@media (prefers-reduced-motion: reduce) {
  .wheel__bulb {
    animation: none;
  }
}
</style>
