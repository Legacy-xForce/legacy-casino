<script setup lang="ts">
import { useId } from 'vue'
import ArtCard from '@/components/art/ArtCard.vue'
import ArtChips from '@/components/art/ArtChips.vue'

/**
 * Blackjack: the half-moon table from above, one warm pool of light, printed 3:2 and
 * soft-17 arcs, five betting circles. Your seat holds a natural.
 */
const props = defineProps<{ standsSoft17: boolean; seatsTaken: number }>()
const uid = useId()
const id = (name: string) => `${uid}-${name}`

const CX = 430
const CY = -14
/** Point on an ellipse arc below the dealer edge; t = 0 left … 1 right. */
const onArc = (rx: number, ry: number, t: number) => {
  const theta = Math.PI * (1 - t)
  return { x: CX + rx * Math.cos(theta), y: CY + ry * Math.sin(theta) }
}
const circles = [0.15, 0.32, 0.5, 0.68, 0.85].map((t, i) => ({ ...onArc(220, 196, t), i }))
const arc = (rx: number, ry: number) => `M ${CX - rx} ${CY} A ${rx} ${ry} 0 0 0 ${CX + rx} ${CY}`
const secondLine = props.standsSoft17 ? 'Dealer stands on soft 17' : 'Dealer hits soft 17'

const CHIP_COLORS = ['#7d1f2a', '#123a5c', '#0d4a3a', '#1a1714', '#d7a85a', '#7d1f2a', '#123a5c', '#0d4a3a']
</script>

<template>
  <svg viewBox="0 0 640 320" preserveAspectRatio="xMidYMid slice" class="bj" aria-hidden="true" focusable="false">
    <defs>
      <radialGradient :id="id('felt')" cx="0.52" cy="0.2" r="0.75">
        <stop offset="0" stop-color="#226650" />
        <stop offset="0.4" stop-color="#145040" />
        <stop offset="0.8" stop-color="#0a3328" />
        <stop offset="1" stop-color="#05201a" />
      </radialGradient>
      <linearGradient :id="id('leather')" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#5a1820" />
        <stop offset="0.5" stop-color="#3a0d10" />
        <stop offset="1" stop-color="#1c0507" />
      </linearGradient>
      <radialGradient :id="id('pool')" cx="0.66" cy="0.36" r="0.46">
        <stop offset="0" stop-color="#ffd9a8" stop-opacity="0.26" />
        <stop offset="0.55" stop-color="#ffd9a8" stop-opacity="0.07" />
        <stop offset="1" stop-color="#ffd9a8" stop-opacity="0" />
      </radialGradient>
      <radialGradient :id="id('vignette')" cx="0.64" cy="0.38" r="0.72">
        <stop offset="0.5" stop-color="#000" stop-opacity="0" />
        <stop offset="1" stop-color="#000" stop-opacity="0.75" />
      </radialGradient>
      <filter :id="id('fibre')" x="0" y="0" width="100%" height="100%">
        <feTurbulence type="fractalNoise" baseFrequency="0.9 0.25" numOctaves="2" seed="7" />
        <feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.07 0" />
      </filter>
      <clipPath :id="id('table')">
        <path :d="`${arc(268, 244)} Z`" />
      </clipPath>
      <path :id="id('print1')" :d="arc(178, 140)" />
      <path :id="id('print2')" :d="arc(150, 116)" />
    </defs>

    <rect width="640" height="320" fill="#070605" />

    <!-- Leather rail and brass trim -->
    <path :d="`${arc(300, 272)} Z`" :fill="`url(#${id('leather')})`" />
    <path :d="arc(300, 272)" fill="none" stroke="#000" stroke-opacity="0.6" stroke-width="2" />
    <path :d="arc(288, 260)" fill="none" stroke="#fff" stroke-opacity="0.07" stroke-width="10" />
    <path :d="arc(272, 248)" fill="none" stroke="#d7a85a" stroke-width="3" />
    <path :d="arc(272, 248)" fill="none" stroke="#f6dfa6" stroke-width="0.8" stroke-opacity="0.8" transform="translate(0 -1)" />

    <!-- Felt -->
    <g :clip-path="`url(#${id('table')})`">
      <rect width="640" height="320" :fill="`url(#${id('felt')})`" />
      <rect width="640" height="320" :filter="`url(#${id('fibre')})`" />
    </g>

    <!-- Printing -->
    <text class="bj__print" font-size="14" fill="#e8c98d" fill-opacity="0.82" letter-spacing="2.4">
      <textPath :href="`#${id('print1')}`" startOffset="50%" text-anchor="middle">BLACKJACK PAYS 3 TO 2</textPath>
    </text>
    <text class="bj__print bj__print--small" font-size="8.5" fill="#e8c98d" fill-opacity="0.6" letter-spacing="1">
      <textPath :href="`#${id('print2')}`" startOffset="50%" text-anchor="middle">{{ secondLine }} · Insurance pays 2 to 1</textPath>
    </text>

    <!-- Betting circles -->
    <g v-for="c in circles" :key="c.i">
      <ellipse :cx="c.x" :cy="c.y" rx="25" ry="17" fill="none" stroke="#e8c98d" stroke-opacity="0.7" stroke-width="1.4" />
      <ellipse :cx="c.x" :cy="c.y" rx="20" ry="13" fill="none" stroke="#e8c98d" stroke-opacity="0.3" stroke-width="0.8" />
    </g>

    <!-- Dealer's rack -->
    <g transform="translate(362 -6) scale(0.85)">
      <rect x="0" y="0" width="160" height="34" rx="4" fill="#0a0806" stroke="#8a6430" />
      <g v-for="(color, i) in CHIP_COLORS" :key="i">
        <rect :x="6 + i * 19" y="4" width="15" height="25" rx="2" :fill="color" />
        <g stroke="#efe4cc" stroke-opacity="0.35" stroke-width="0.8">
          <line v-for="k in 6" :key="k" :x1="6 + i * 19" :y1="4 + k * 3.6" :x2="21 + i * 19" :y2="4 + k * 3.6" />
        </g>
      </g>
      <rect x="0" y="0" width="160" height="34" rx="4" fill="none" stroke="#d7a85a" stroke-opacity="0.4" />
    </g>

    <!-- Shoe -->
    <g transform="translate(566 4) rotate(-8)">
      <path d="M 0 0 L 66 0 L 74 30 L -6 30 Z" fill="#14100c" stroke="#8a6430" stroke-width="1.2" />
      <path d="M 6 4 L 60 4 L 64 18 L 2 18 Z" fill="#6b1f26" />
      <path d="M 6 4 L 60 4" stroke="#d7a85a" stroke-width="1.2" />
      <path d="M -6 30 L 74 30" stroke="#d7a85a" stroke-width="2" />
    </g>

    <!-- Dealer: ten up, hole card down -->
    <ArtCard :x="412" :y="62" :w="40" rank="10" suit="diamonds" :tilt="0.8" :rotate="-3" />
    <ArtCard :x="448" :y="64" :w="40" back :tilt="0.8" :rotate="4" />

    <!-- Seat 2 (Marco) -->
    <ArtChips :x="circles[1]!.x" :y="circles[1]!.y + 6" :count="4" :r="13" body="#123a5c" edge="#0a2238" />
    <ArtCard :x="circles[1]!.x + 6" :y="circles[1]!.y - 40" :w="34" rank="9" suit="clubs" :tilt="0.8" :rotate="-10" />
    <ArtCard :x="circles[1]!.x + 20" :y="circles[1]!.y - 38" :w="34" rank="7" suit="hearts" :tilt="0.8" :rotate="4" />

    <!-- Your seat: a natural -->
    <ArtChips :x="circles[2]!.x" :y="circles[2]!.y + 8" :count="6" :r="14" />
    <ArtChips :x="circles[2]!.x + 26" :y="circles[2]!.y + 12" :count="3" :r="14" body="#d7a85a" edge="#8a6430" spot="#3a0d10" />
    <g class="bj__hand">
      <ArtCard :x="circles[2]!.x - 14" :y="circles[2]!.y - 52" :w="44" rank="A" suit="spades" :tilt="0.8" :rotate="-8" />
      <ArtCard :x="circles[2]!.x + 10" :y="circles[2]!.y - 48" :w="44" rank="K" suit="hearts" :tilt="0.8" :rotate="6" />
    </g>

    <!-- Seat 4 -->
    <ArtChips v-if="seatsTaken > 3" :x="circles[3]!.x" :y="circles[3]!.y + 6" :count="3" :r="13" body="#0d4a3a" edge="#062a20" />
    <ArtCard v-if="seatsTaken > 3" :x="circles[3]!.x - 8" :y="circles[3]!.y - 40" :w="34" rank="Q" suit="spades" :tilt="0.8" :rotate="8" />
    <ArtCard
      v-if="seatsTaken > 3"
      :x="circles[3]!.x + 6"
      :y="circles[3]!.y - 38"
      :w="34"
      rank="5"
      suit="diamonds"
      :tilt="0.8"
      :rotate="14"
    />

    <!-- Light -->
    <rect width="640" height="320" :fill="`url(#${id('pool')})`" class="bj__pool" />
    <rect width="640" height="320" :fill="`url(#${id('vignette')})`" />
  </svg>
</template>

<style scoped>
.bj {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.bj__print {
  font-family: var(--font-display);
  font-weight: 600;
}
.bj__print--small {
  font-style: italic;
  font-weight: 500;
}
.bj__hand {
  transition: transform 0.6s var(--ease-out-quint);
}
.entrance:hover .bj__hand {
  transform: translateY(-4px);
}
.bj__pool {
  mix-blend-mode: screen;
  animation: pool 7s ease-in-out infinite;
}
@keyframes pool {
  0%,
  100% {
    opacity: 0.85;
  }
  50% {
    opacity: 1;
  }
}
@media (prefers-reduced-motion: reduce) {
  .bj__pool {
    animation: none;
  }
  .entrance:hover .bj__hand {
    transform: none;
  }
}
</style>
