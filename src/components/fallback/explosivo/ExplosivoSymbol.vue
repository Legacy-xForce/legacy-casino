<script setup lang="ts">
/**
 * Original SVG art for every Esqueleto Explosivo symbol (see ASSETS.md: drawn for
 * this project, no third-party artwork). Object colours, like the chips: they do
 * not follow the UI theme. Decorative: the board describes tiles in text.
 */
import { useId } from 'vue'
import type { SymbolId } from '@/shared/explosivo'

defineProps<{ symbol: SymbolId }>()
const uid = useId()

const petals = (cx: number, cy: number, radius: number, count: number) =>
  Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * Math.PI * 2
    return { x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius }
  })

const eyeRing = (cx: number) => petals(cx, 47, 11.5, 8)
const marigold = [
  { r: 30, n: 14, size: 10, fill: '#d9620f' },
  { r: 21, n: 12, size: 9, fill: '#f08a17' },
  { r: 12, n: 9, size: 8, fill: '#f8ad2c' },
  { r: 4.5, n: 6, size: 6, fill: '#ffd25a' },
]
const star = (points: number, outer: number, inner: number, cx = 50, cy = 50, turn = -Math.PI / 2) =>
  Array.from({ length: points * 2 }, (_, i) => {
    const radius = i % 2 ? inner : outer
    const angle = turn + (i * Math.PI) / points
    return `${(cx + Math.cos(angle) * radius).toFixed(2)},${(cy + Math.sin(angle) * radius).toFixed(2)}`
  }).join(' ')
const pinataCones = ['#e2337a', '#1fb5a6', '#f6c234', '#f0781e', '#7b52c7']
</script>

<template>
  <svg viewBox="0 0 100 100" aria-hidden="true" focusable="false" class="explosivo-symbol">
    <defs>
      <linearGradient :id="`${uid}-brass`" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#ffe3a0" />
        <stop offset="0.5" stop-color="#d9a441" />
        <stop offset="1" stop-color="#8a5a1c" />
      </linearGradient>
      <radialGradient :id="`${uid}-glow`" cx="50%" cy="50%" r="50%">
        <stop offset="0" stop-color="#fff2b8" stop-opacity="0.95" />
        <stop offset="0.5" stop-color="#ffb43a" stop-opacity="0.45" />
        <stop offset="1" stop-color="#ff7a1a" stop-opacity="0" />
      </radialGradient>
      <linearGradient :id="`${uid}-glass`" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stop-color="#3d6f4f" />
        <stop offset="0.45" stop-color="#8fc9a0" />
        <stop offset="1" stop-color="#2c5640" />
      </linearGradient>
      <linearGradient :id="`${uid}-wood`" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#e69a48" />
        <stop offset="1" stop-color="#94481a" />
      </linearGradient>
    </defs>

    <!-- Calavera: sugar skull with marigold eye rings -->
    <g v-if="symbol === 'calavera'">
      <path d="M50 10C27 10 15 27 15 45c0 12 6 20 15 24v10c0 5 3 8 8 8h24c5 0 8-3 8-8V69c9-4 15-12 15-24C85 27 73 10 50 10Z" fill="#f4ecdc" stroke="#2a1a12" stroke-width="2.5" />
      <path d="M50 10C27 10 15 27 15 45c0 4 1 8 2 11 2-22 14-38 33-38s31 16 33 38c1-3 2-7 2-11C85 27 73 10 50 10Z" fill="#fff" opacity="0.55" />
      <circle v-for="(p, i) in eyeRing(35)" :key="`l${i}`" :cx="p.x" :cy="p.y" r="4.2" :fill="i % 2 ? '#1fb5a6' : '#f08a17'" />
      <circle v-for="(p, i) in eyeRing(65)" :key="`r${i}`" :cx="p.x" :cy="p.y" r="4.2" :fill="i % 2 ? '#1fb5a6' : '#f08a17'" />
      <circle cx="35" cy="47" r="9" fill="#1d120c" />
      <circle cx="65" cy="47" r="9" fill="#1d120c" />
      <circle cx="32" cy="44" r="2.4" fill="#fff" opacity="0.8" />
      <circle cx="62" cy="44" r="2.4" fill="#fff" opacity="0.8" />
      <path d="M50 57l-5 8c2 2 8 2 10 0Z" fill="#1d120c" />
      <path d="M36 73h28" stroke="#2a1a12" stroke-width="2.5" stroke-linecap="round" />
      <path d="M41 69v9M47 69v10M53 69v10M59 69v9" stroke="#2a1a12" stroke-width="2" stroke-linecap="round" />
      <circle v-for="(p, i) in petals(50, 26, 4.5, 5)" :key="`f${i}`" :cx="p.x" :cy="p.y" r="3.4" fill="#e2337a" />
      <circle cx="50" cy="26" r="2.6" fill="#f6c234" />
      <circle cx="24" cy="58" r="2" fill="#e2337a" />
      <circle cx="76" cy="58" r="2" fill="#e2337a" />
    </g>

    <!-- Guitarra -->
    <g v-else-if="symbol === 'guitar'" transform="rotate(-38 50 50)">
      <rect x="46" y="4" width="8" height="44" rx="2" fill="#5a3015" stroke="#2a1608" stroke-width="1.5" />
      <rect x="43" y="1" width="14" height="10" rx="3" fill="#3b1f0c" />
      <circle v-for="y in [4, 8]" :key="`pl${y}`" cx="41" :cy="y" r="1.8" fill="#e8c574" />
      <circle v-for="y in [4, 8]" :key="`pr${y}`" cx="59" :cy="y" r="1.8" fill="#e8c574" />
      <path d="M50 40c-10 0-15 6-15 13 0 5 3 8 3 10-4 3-7 8-7 14 0 10 8 18 19 18s19-8 19-18c0-6-3-11-7-14 0-2 3-5 3-10 0-7-5-13-15-13Z" :fill="`url(#${uid}-wood)`" stroke="#3b1a08" stroke-width="2" />
      <circle cx="50" cy="66" r="7.5" fill="#1d0f06" stroke="#e8c574" stroke-width="2" />
      <rect x="42" y="80" width="16" height="4" rx="1.5" fill="#3b1a08" />
      <path d="M48 10v72M50 10v72M52 10v72" stroke="#f4e6c4" stroke-width="0.7" opacity="0.9" />
    </g>

    <!-- Trompeta -->
    <g v-else-if="symbol === 'trumpet'" transform="rotate(-12 50 50)">
      <path d="M10 52h50" stroke="#8a5a1c" stroke-width="7" stroke-linecap="round" />
      <path d="M10 52h50" :stroke="`url(#${uid}-brass)`" stroke-width="5" stroke-linecap="round" />
      <path d="M24 52c0 12 30 12 30 0" fill="none" :stroke="`url(#${uid}-brass)`" stroke-width="5" />
      <path d="M58 46l30-16v44L58 58Z" :fill="`url(#${uid}-brass)`" stroke="#6b4310" stroke-width="2" stroke-linejoin="round" />
      <ellipse cx="88" cy="52" rx="5" ry="22" fill="#5a3a0e" stroke="#f9dc8c" stroke-width="2" />
      <rect x="30" y="34" width="5" height="16" rx="1.5" :fill="`url(#${uid}-brass)`" stroke="#6b4310" stroke-width="1" />
      <rect x="38" y="34" width="5" height="16" rx="1.5" :fill="`url(#${uid}-brass)`" stroke="#6b4310" stroke-width="1" />
      <rect x="46" y="34" width="5" height="16" rx="1.5" :fill="`url(#${uid}-brass)`" stroke="#6b4310" stroke-width="1" />
      <circle cx="32.5" cy="32" r="3" fill="#f9dc8c" />
      <circle cx="40.5" cy="32" r="3" fill="#f9dc8c" />
      <circle cx="48.5" cy="32" r="3" fill="#f9dc8c" />
      <rect x="6" y="48" width="7" height="8" rx="2" fill="#6b4310" />
    </g>

    <!-- Tequila: bottle with an agave label -->
    <g v-else-if="symbol === 'tequila'">
      <rect x="43" y="6" width="14" height="9" rx="2" fill="#8b5a2b" stroke="#3d240e" stroke-width="1.5" />
      <path d="M44 15h12v14c0 4 12 8 12 20v36c0 5-4 8-9 8H41c-5 0-9-3-9-8V49c0-12 12-16 12-20Z" :fill="`url(#${uid}-glass)`" stroke="#173322" stroke-width="2" />
      <path d="M36 60h28v-1c0 13 0 18 0 24H36Z" fill="#e3b24f" opacity="0.65" />
      <rect x="36" y="48" width="28" height="22" rx="3" fill="#f4ecdc" stroke="#7a2430" stroke-width="1.5" />
      <path d="M50 66c-2-5-2-10 0-14 2 4 2 9 0 14ZM50 66c-5-2-8-6-9-11 4 2 7 6 9 11ZM50 66c5-2 8-6 9-11-4 2-7 6-9 11Z" fill="#2c7a5a" />
      <path d="M40 22c-2 8-4 14-4 26" stroke="#fff" stroke-width="2.5" opacity="0.35" stroke-linecap="round" fill="none" />
    </g>

    <!-- Cempasúchil (marigold) -->
    <g v-else-if="symbol === 'marigold'">
      <g v-for="ring in marigold" :key="ring.r">
        <circle v-for="(p, i) in petals(50, 50, ring.r, ring.n)" :key="i" :cx="p.x" :cy="p.y" :r="ring.size" :fill="ring.fill" stroke="#8a3a06" stroke-width="0.8" />
      </g>
      <circle cx="50" cy="50" r="5" fill="#7a3a06" />
    </g>

    <!-- Vela: pillar candle -->
    <g v-else-if="symbol === 'candle'">
      <circle cx="50" cy="24" r="20" :fill="`url(#${uid}-glow)`" />
      <path d="M50 10c6 8 8 13 8 17a8 8 0 0 1-16 0c0-4 2-9 8-17Z" fill="#ffb43a" />
      <path d="M50 17c3 5 4 8 4 10a4 4 0 0 1-8 0c0-2 1-5 4-10Z" fill="#fff2b8" />
      <path d="M50 34v6" stroke="#2a1a12" stroke-width="2" />
      <path d="M34 42h32v42H34Z" fill="#efe2c6" stroke="#6a4e2e" stroke-width="2" />
      <path d="M34 42h32v6c-3 0-3 9-6 9s-3-9-6-9-3 14-6 14-3-14-6-14-3 6-5 6-3-6-3-6Z" fill="#fff8e8" />
      <rect x="27" y="83" width="46" height="8" rx="3" :fill="`url(#${uid}-brass)`" stroke="#6b4310" stroke-width="1.5" />
    </g>

    <!-- Explosivo Wild: brass starburst -->
    <g v-else-if="symbol === 'wild'">
      <polygon :points="star(12, 47, 33)" fill="#ff7a1a" opacity="0.9" />
      <polygon :points="star(12, 42, 30, 50, 50, -Math.PI / 2 + Math.PI / 12)" :fill="`url(#${uid}-brass)`" stroke="#6b4310" stroke-width="1.5" />
      <circle cx="50" cy="50" r="24" fill="#1d120c" stroke="#f9dc8c" stroke-width="2" />
      <text x="50" y="57" text-anchor="middle" font-family="'Bodoni Moda Variable', Georgia, serif" font-weight="700" font-size="19" fill="#f9dc8c">WILD</text>
    </g>

    <!-- Piñata scatter: five-cone star piñata with tassels -->
    <g v-else-if="symbol === 'scatter'">
      <path v-for="(color, i) in pinataCones" :key="i" :transform="`rotate(${i * 72} 50 50)`" d="M43 34L50 4l7 30Z" :fill="color" stroke="#2a1a12" stroke-width="1.5" stroke-linejoin="round" />
      <circle cx="50" cy="50" r="20" fill="#f6c234" stroke="#2a1a12" stroke-width="2" />
      <path d="M32 47h36M31 53h38" stroke="#e2337a" stroke-width="3" />
      <path d="M33 59h34" stroke="#1fb5a6" stroke-width="3" />
      <path d="M42 70l-3 20M50 70v22M58 70l3 20" stroke="#e2337a" stroke-width="2.5" stroke-linecap="round" />
      <text x="50" y="45" text-anchor="middle" font-family="'Jost Variable', sans-serif" font-weight="700" font-size="9" fill="#2a1a12" letter-spacing="0.5">FREE</text>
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
