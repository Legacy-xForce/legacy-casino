<script setup lang="ts">
import { useId } from 'vue'

/**
 * Esqueleto Explosivo: an original calavera with a lit fuse, marigold eyes and the
 * house fan on its brow, in front of a 5×5 board where one cluster is paying.
 * Papel picado overhead. No artwork from the commercial game is used or traced.
 */
const uid = useId()
const id = (name: string) => `${uid}-${name}`
const rad = (deg: number) => (deg * Math.PI) / 180

type Glyph = 'marigold' | 'candle' | 'guitar' | 'trumpet' | 'bottle' | 'skull'
const LAYOUT: Glyph[][] = [
  ['candle', 'bottle', 'marigold', 'guitar', 'trumpet'],
  ['guitar', 'skull', 'candle', 'trumpet', 'marigold'],
  ['bottle', 'trumpet', 'guitar', 'bottle', 'marigold'],
  ['skull', 'candle', 'marigold', 'candle', 'marigold'],
  ['trumpet', 'marigold', 'bottle', 'marigold', 'marigold'],
]
const LIT = new Set(['4-1', '4-2', '4-3', '4-4', '3-4'])
const TILE = 66
const GAP = 6
const X0 = 200 - (5 * TILE + 4 * GAP) / 2
const Y0 = 92
const tiles = LAYOUT.flatMap((row, r) =>
  row.map((glyph, c) => ({ glyph, x: X0 + c * (TILE + GAP), y: Y0 + r * (TILE + GAP), lit: LIT.has(`${c}-${r}`), key: `${c}-${r}` })),
)

const FLAG_COLORS = ['#ff2a8a', '#ffa424', '#19d3ff', '#9b4dff', '#10c27a', '#f2ead8', '#ff2a8a', '#ffa424', '#19d3ff']
/** String sags as a parabola from (−10, 18) to (410, 18), 34 deep at the middle. */
const sag = (x: number) => 18 + 34 * (1 - ((x - 200) / 210) ** 2)
const flags = FLAG_COLORS.map((fill, i) => {
  const x = 6 + i * 46
  return { fill, x, y: sag(x + 19) - 1, delay: -(i * 0.7).toFixed(1), tilt: (i % 2 ? 1 : -1) * 2 }
})

/** Burst behind the skull: deterministic ray lengths. */
const rays = Array.from({ length: 28 }, (_, i) => {
  const a = (i / 28) * 360 + 4
  const len = 150 + ((i * 53) % 7) * 14
  return { x: Math.sin(rad(a)) * len, y: -Math.cos(rad(a)) * len, w: i % 2 ? 1.2 : 2.4 }
})

const SPARKS = [
  { x: 92, y: 132, s: 1, d: 0 },
  { x: 318, y: 118, s: 0.8, d: -0.6 },
  { x: 334, y: 252, s: 0.6, d: -1.2 },
  { x: 70, y: 268, s: 0.7, d: -1.8 },
  { x: 128, y: 82, s: 0.5, d: -0.3 },
  { x: 270, y: 72, s: 0.6, d: -2.1 },
  { x: 356, y: 178, s: 0.5, d: -0.9 },
]
const petals = Array.from({ length: 14 }, (_, i) => (i / 14) * 360)
</script>

<template>
  <svg viewBox="0 0 400 560" preserveAspectRatio="xMidYMin slice" class="explosivo" aria-hidden="true" focusable="false">
    <defs>
      <radialGradient :id="id('bg')" cx="0.5" cy="0.4" r="0.75">
        <stop offset="0" stop-color="#3d0f30" />
        <stop offset="0.45" stop-color="#1a0720" />
        <stop offset="1" stop-color="#07030a" />
      </radialGradient>
      <radialGradient :id="id('glow')" cx="0.5" cy="0.5" r="0.5">
        <stop offset="0" stop-color="#ffa424" stop-opacity="0.55" />
        <stop offset="0.45" stop-color="#ff2a8a" stop-opacity="0.18" />
        <stop offset="1" stop-color="#ff2a8a" stop-opacity="0" />
      </radialGradient>
      <radialGradient :id="id('bone')" cx="0.38" cy="0.28" r="0.85">
        <stop offset="0" stop-color="#fffaf0" />
        <stop offset="0.45" stop-color="#efe2c6" />
        <stop offset="0.8" stop-color="#c9b28a" />
        <stop offset="1" stop-color="#8d7552" />
      </radialGradient>
      <radialGradient :id="id('socket')" cx="0.5" cy="0.45" r="0.6">
        <stop offset="0" stop-color="#3a0d1e" />
        <stop offset="1" stop-color="#12040b" />
      </radialGradient>
      <linearGradient :id="id('tile')" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#2a1230" />
        <stop offset="1" stop-color="#140818" />
      </linearGradient>
      <linearGradient :id="id('lit')" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#ffb347" stop-opacity="0.5" />
        <stop offset="1" stop-color="#ff6a1a" stop-opacity="0.22" />
      </linearGradient>
      <radialGradient :id="id('board')" cx="0.5" cy="0.42" r="0.62">
        <stop offset="0.35" stop-color="#fff" />
        <stop offset="1" stop-color="#fff" stop-opacity="0" />
      </radialGradient>
      <mask :id="id('boardmask')" maskUnits="userSpaceOnUse" x="0" y="0" width="400" height="560">
        <rect width="400" height="560" :fill="`url(#${id('board')})`" />
      </mask>
      <mask :id="id('cut')" maskContentUnits="userSpaceOnUse">
        <rect x="-2" y="-2" width="44" height="56" fill="#fff" />
        <circle cx="20" cy="21" r="6.5" fill="#000" />
        <path d="M20 8 l3 4 -3 4 -3 -4Z M20 26 l3 4 -3 4 -3 -4Z M7 21 l4 -3 0 6Z M33 21 l-4 -3 0 6Z" fill="#000" />
        <circle v-for="k in 6" :key="k" :cx="2 + k * 6" cy="4" r="1.3" fill="#000" />
        <circle v-for="k in 5" :key="`b${k}`" :cx="5 + k * 6" cy="38" r="1.5" fill="#000" />
      </mask>
      <filter :id="id('soft')" x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation="6" />
      </filter>
    </defs>

    <rect width="400" height="560" :fill="`url(#${id('bg')})`" />

    <!-- The board -->
    <g :mask="`url(#${id('boardmask')})`" class="explosivo__board">
      <g v-for="t in tiles" :key="t.key" :transform="`translate(${t.x} ${t.y})`">
        <rect :width="TILE" :height="TILE" rx="9" :fill="t.lit ? `url(#${id('lit')})` : `url(#${id('tile')})`" />
        <rect
          x="0.5"
          y="0.5"
          :width="TILE - 1"
          :height="TILE - 1"
          rx="8.5"
          fill="none"
          :stroke="t.lit ? '#ffc477' : '#d7a85a'"
          :stroke-opacity="t.lit ? 0.9 : 0.16"
        />
        <g
          :transform="`translate(${TILE / 2} ${TILE / 2})`"
          :stroke="t.lit ? '#fff0d0' : '#e8c98d'"
          :stroke-opacity="t.lit ? 1 : 0.32"
          :fill="'none'"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <template v-if="t.glyph === 'marigold'">
            <circle
              v-for="(p, k) in petals.slice(0, 10)"
              :key="k"
              :cx="Math.sin(rad(p * 1.4)) * 11"
              :cy="-Math.cos(rad(p * 1.4)) * 11"
              r="5"
              :fill="t.lit ? '#ff9a1f' : 'none'"
            />
            <circle r="5.5" :fill="t.lit ? '#ffd25a' : 'none'" />
          </template>
          <template v-else-if="t.glyph === 'candle'">
            <rect x="-6" y="-4" width="12" height="20" rx="2" />
            <path d="M0 -8 C -5 -13 -2 -19 0 -22 C 2 -19 5 -13 0 -8Z" :fill="t.lit ? '#ffd25a' : 'none'" />
          </template>
          <template v-else-if="t.glyph === 'guitar'">
            <circle cx="0" cy="9" r="9" />
            <circle cx="0" cy="-3" r="6.5" />
            <path d="M0 -9 V -22 M -3 -22 H 3" />
            <circle cx="0" cy="8" r="2.4" />
          </template>
          <template v-else-if="t.glyph === 'trumpet'">
            <path d="M -18 -4 H 6 M -18 4 H 6 M 6 -4 L 18 -12 V 12 L 6 4 M -10 -4 V -10 M -4 -4 V -10 M 2 -4 V -10" />
          </template>
          <template v-else-if="t.glyph === 'bottle'">
            <path d="M -3 -20 H 3 V -10 C 9 -7 10 -3 10 3 V 18 H -10 V 3 C -10 -3 -9 -7 -3 -10 Z M -10 4 H 10" />
          </template>
          <template v-else>
            <path d="M -12 2 C -13 -10 -6 -16 0 -16 C 6 -16 13 -10 12 2 C 12 6 9 8 8 9 V 15 H -8 V 9 C -9 8 -12 6 -12 2 Z" />
            <circle cx="-5" cy="0" r="3" />
            <circle cx="5" cy="0" r="3" />
          </template>
        </g>
      </g>
      <!-- Cluster outline glow -->
      <path
        :d="`M ${X0 + 4 * (TILE + GAP) - 3} ${Y0 + TILE + GAP - 3} h ${TILE + 6} v ${4 * TILE + 3 * GAP + 6} h ${-(2 * TILE + GAP + 6)} v ${-(TILE + 6)} h ${TILE + GAP} Z`"
        fill="none"
        stroke="#ffa424"
        stroke-width="3"
        :filter="`url(#${id('soft')})`"
        class="explosivo__cluster"
      />
    </g>

    <!-- Burst -->
    <g transform="translate(200 206)" class="explosivo__burst">
      <circle r="150" :fill="`url(#${id('glow')})`" />
      <g stroke="#ffc477" stroke-linecap="round" opacity="0.5">
        <line v-for="(r, i) in rays" :key="i" :x1="r.x * 0.5" :y1="r.y * 0.5" :x2="r.x" :y2="r.y" :stroke-width="r.w" />
      </g>
    </g>

    <!-- Calavera -->
    <g transform="translate(200 210) scale(0.86)">
      <ellipse cx="6" cy="122" rx="74" ry="12" fill="#000" opacity="0.45" />
      <!-- Fuse -->
      <path d="M 30 -104 C 40 -128 66 -128 74 -146" fill="none" stroke="#2a1a10" stroke-width="5" stroke-linecap="round" />
      <path
        d="M 30 -104 C 40 -128 66 -128 74 -146"
        fill="none"
        stroke="#c79a52"
        stroke-width="2"
        stroke-dasharray="3 4"
        stroke-linecap="round"
      />
      <g transform="translate(76 -150)" class="explosivo__fuse">
        <circle r="16" fill="#ffd25a" opacity="0.35" :filter="`url(#${id('soft')})`" />
        <path d="M0 -13 L3 -3 L13 0 L3 3 L0 13 L-3 3 L-13 0 L-3 -3Z" fill="#fff4dc" />
        <circle r="3" fill="#fff" />
      </g>

      <path
        d="M -86 -10 C -92 -80 -48 -112 0 -112 C 48 -112 92 -80 86 -10 C 84 14 74 30 62 40 C 58 46 58 56 56 64 L 52 86 C 50 98 40 106 28 106 L -28 106 C -40 106 -50 98 -52 86 L -56 64 C -58 56 -58 46 -62 40 C -74 30 -84 14 -86 -10 Z"
        :fill="`url(#${id('bone')})`"
        stroke="#2a0e1c"
        stroke-width="3"
      />
      <path d="M -70 -40 C -66 -78 -34 -98 0 -100" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity="0.5" />

      <!-- Brow: the house fan, in brass -->
      <g transform="translate(0 -36)" stroke="#b9822c" stroke-linecap="round">
        <line
          v-for="k in 11"
          :key="k"
          :x1="Math.cos(rad(180 + (k - 1) * 18)) * 12"
          :y1="Math.sin(rad(180 + (k - 1) * 18)) * 12"
          :x2="Math.cos(rad(180 + (k - 1) * 18)) * (k % 2 ? 36 : 28)"
          :y2="Math.sin(rad(180 + (k - 1) * 18)) * (k % 2 ? 36 : 28)"
          :stroke-width="k % 2 ? 2.4 : 1.5"
        />
        <path d="M -9 0 A 9 9 0 0 1 9 0 Z" fill="#b9822c" stroke="none" />
        <line x1="-40" y1="1.5" x2="40" y2="1.5" stroke-width="2" />
      </g>
      <g fill="#ff2a8a">
        <circle
          v-for="k in 9"
          :key="k"
          :cx="Math.cos(rad(200 + (k - 1) * 17.5)) * 50"
          :cy="-36 + Math.sin(rad(200 + (k - 1) * 17.5)) * 50"
          r="2.6"
        />
      </g>

      <!-- Eyes: marigolds in the sockets -->
      <g v-for="side in [-1, 1]" :key="side" :transform="`translate(${side * 36} 10) rotate(${side * 8})`">
        <ellipse rx="28" ry="25" :fill="`url(#${id('socket')})`" stroke="#2a0e1c" stroke-width="2.5" />
        <g class="explosivo__eye">
          <ellipse v-for="(p, k) in petals" :key="k" cy="-12" rx="5.5" ry="9" fill="#e0590f" :transform="`rotate(${p + 12})`" />
          <ellipse v-for="(p, k) in petals" :key="`i${k}`" cy="-9" rx="4.5" ry="7" fill="#ffa424" :transform="`rotate(${p})`" />
          <circle r="6.5" fill="#ffd25a" />
          <circle r="2.5" fill="#7a2a0a" />
        </g>
      </g>

      <!-- Nose: an upturned heart -->
      <path d="M0 34 C 4 42 14 48 12 56 C 10 64 2 62 0 58 C -2 62 -10 64 -12 56 C -14 48 -4 42 0 34 Z" fill="#2a0e1c" />

      <!-- Cheeks -->
      <g fill="none" stroke="#ff2a8a" stroke-width="2.2" stroke-linecap="round">
        <path d="M -66 50 c -2 -8 8 -12 12 -6 c 4 6 -4 12 -8 8" />
        <path d="M 66 50 c 2 -8 -8 -12 -12 -6 c -4 6 4 12 8 8" />
      </g>
      <g fill="#19d3ff">
        <circle cx="-60" cy="30" r="2.2" />
        <circle cx="60" cy="30" r="2.2" />
        <circle cx="-48" cy="64" r="1.8" />
        <circle cx="48" cy="64" r="1.8" />
      </g>

      <!-- Teeth and the stitched grin -->
      <path d="M -32 74 Q 0 84 32 74 L 30 98 Q 0 104 -30 98 Z" fill="#fbf3e2" stroke="#2a0e1c" stroke-width="2.2" />
      <path d="M -46 84 Q 0 96 46 84" fill="none" stroke="#2a0e1c" stroke-width="2.2" stroke-linecap="round" />
      <g stroke="#2a0e1c" stroke-width="1.8" stroke-linecap="round">
        <line v-for="k in 7" :key="k" :x1="-30 + (k - 1) * 10" y1="78" :x2="-30 + (k - 1) * 10" y2="99" />
        <line x1="-44" y1="80" x2="-42" y2="88" />
        <line x1="44" y1="80" x2="42" y2="88" />
      </g>
    </g>

    <!-- Papel picado -->
    <path d="M -10 18 Q 200 86 410 18" fill="none" stroke="#e8c98d" stroke-opacity="0.55" stroke-width="1.2" />
    <g v-for="(flag, i) in flags" :key="i" :transform="`translate(${flag.x} ${flag.y}) rotate(${flag.tilt})`">
      <g class="explosivo__flag" :style="{ animationDelay: `${flag.delay}s` }">
        <path
          d="M0 0 H40 V42 L35 50 L30 42 L25 50 L20 42 L15 50 L10 42 L5 50 L0 42 Z"
          :fill="flag.fill"
          :mask="`url(#${id('cut')})`"
          opacity="0.92"
        />
        <path d="M0 0 H40" stroke="#000" stroke-opacity="0.35" stroke-width="2" />
      </g>
    </g>

    <!-- Sparks -->
    <g v-for="(s, i) in SPARKS" :key="i" :transform="`translate(${s.x} ${s.y}) scale(${s.s})`">
      <path
        class="explosivo__spark"
        :style="{ animationDelay: `${s.d}s` }"
        d="M0 -10 L2 -2 L10 0 L2 2 L0 10 L-2 2 L-10 0 L-2 -2Z"
        fill="#ffe3a8"
      />
    </g>
  </svg>
</template>

<style scoped>
.explosivo {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.explosivo__board {
  transform: translate(calc(var(--mx) * 4px), calc(var(--my) * 3px));
  transition: transform 0.6s var(--ease-out-quint);
}
.explosivo__burst {
  animation: breathe 5s ease-in-out infinite;
  transform-box: fill-box;
}
.explosivo__flag {
  transform-box: fill-box;
  transform-origin: 50% 0;
  animation: flutter 3.6s ease-in-out infinite alternate;
}
.explosivo__spark {
  transform-box: fill-box;
  transform-origin: 50% 50%;
  animation: twinkle 2.2s ease-in-out infinite;
}
.explosivo__fuse {
  animation: fizz 0.9s ease-in-out infinite alternate;
}
.explosivo__cluster {
  animation: pulse 2.8s ease-in-out infinite;
}
@keyframes breathe {
  0%,
  100% {
    opacity: 0.85;
  }
  50% {
    opacity: 1;
  }
}
@keyframes flutter {
  from {
    transform: rotate(-3deg);
  }
  to {
    transform: rotate(3deg);
  }
}
@keyframes twinkle {
  0%,
  100% {
    opacity: 0.2;
    transform: scale(0.6) rotate(0deg);
  }
  50% {
    opacity: 1;
    transform: scale(1) rotate(20deg);
  }
}
@keyframes fizz {
  from {
    opacity: 0.75;
  }
  to {
    opacity: 1;
  }
}
@keyframes pulse {
  0%,
  100% {
    opacity: 0.55;
  }
  50% {
    opacity: 1;
  }
}
@media (prefers-reduced-motion: reduce) {
  .explosivo__burst,
  .explosivo__flag,
  .explosivo__spark,
  .explosivo__fuse,
  .explosivo__cluster {
    animation: none;
  }
  .explosivo__spark {
    opacity: 0.8;
  }
  .explosivo__board {
    transform: none;
  }
}
</style>
