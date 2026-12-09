<script setup lang="ts">
import { useId } from 'vue'
import ArtCard from '@/components/art/ArtCard.vue'
import ArtChips from '@/components/art/ArtChips.vue'

/**
 * Poker: a low look across the oval table under one brass pendant. Wine felt, leather
 * rail, the board mid-hand, the pot, the dealer puck and your two cards lifted at the
 * edge of the frame. Smoke drifts through the lamp's cone.
 */
const uid = useId()
const id = (name: string) => `${uid}-${name}`
const BOARD = [
  { rank: 'Q', suit: 'spades' },
  { rank: 'J', suit: 'spades' },
  { rank: '4', suit: 'diamonds' },
  { rank: '10', suit: 'hearts' },
] as const
const FAR = [
  { x: 150, y: 176 },
  { x: 236, y: 160 },
  { x: 404, y: 160 },
  { x: 490, y: 176 },
]
</script>

<template>
  <svg viewBox="0 0 640 320" preserveAspectRatio="xMidYMid slice" class="pk" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient :id="id('cone')" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#ffe2b8" stop-opacity="0.34" />
        <stop offset="0.7" stop-color="#ffd9a8" stop-opacity="0.06" />
        <stop offset="1" stop-color="#ffd9a8" stop-opacity="0" />
      </linearGradient>
      <radialGradient :id="id('felt')" cx="0.5" cy="0.25" r="0.7">
        <stop offset="0" stop-color="#7a2234" />
        <stop offset="0.45" stop-color="#4f1222" />
        <stop offset="1" stop-color="#1f060d" />
      </radialGradient>
      <linearGradient :id="id('rail')" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#2a0a0c" />
        <stop offset="0.3" stop-color="#4a1418" />
        <stop offset="1" stop-color="#120304" />
      </linearGradient>
      <linearGradient :id="id('shade')" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stop-color="#6e4f22" />
        <stop offset="0.35" stop-color="#f0d49a" />
        <stop offset="0.55" stop-color="#c99a4e" />
        <stop offset="1" stop-color="#4f3614" />
      </linearGradient>
      <radialGradient :id="id('bulb')" cx="0.5" cy="0.5" r="0.5">
        <stop offset="0" stop-color="#fff8ea" />
        <stop offset="0.6" stop-color="#ffd9a8" stop-opacity="0.6" />
        <stop offset="1" stop-color="#ffd9a8" stop-opacity="0" />
      </radialGradient>
      <radialGradient :id="id('vignette')" cx="0.64" cy="0.42" r="0.7">
        <stop offset="0.45" stop-color="#000" stop-opacity="0" />
        <stop offset="1" stop-color="#000" stop-opacity="0.8" />
      </radialGradient>
      <filter :id="id('blur')" x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation="14" />
      </filter>
      <filter :id="id('nap')" x="0" y="0" width="100%" height="100%">
        <feTurbulence type="fractalNoise" baseFrequency="0.8 0.3" numOctaves="2" seed="3" />
        <feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.06 0" />
      </filter>
      <clipPath :id="id('felt-clip')"><ellipse cx="320" cy="236" rx="298" ry="80" /></clipPath>
    </defs>

    <rect width="640" height="320" fill="#060405" />
    <!-- Panelled wall: faint lacquer ribs -->
    <g stroke="#d7a85a" stroke-opacity="0.05">
      <line v-for="k in 15" :key="k" :x1="k * 44" y1="0" :x2="k * 44" y2="150" />
    </g>

    <g transform="translate(96 0)">
      <!-- Light cone -->
      <path d="M 282 52 L 358 52 L 640 300 L 0 300 Z" :fill="`url(#${id('cone')})`" :filter="`url(#${id('blur')})`" />

      <!-- Table -->
      <ellipse cx="320" cy="242" rx="338" ry="104" :fill="`url(#${id('rail')})`" />
      <ellipse cx="320" cy="236" rx="306" ry="85" fill="none" stroke="#d7a85a" stroke-width="2.4" />
      <ellipse cx="320" cy="235" rx="306" ry="85" fill="none" stroke="#f6dfa6" stroke-opacity="0.5" stroke-width="0.8" />
      <ellipse cx="320" cy="236" rx="298" ry="80" :fill="`url(#${id('felt')})`" />
      <g :clip-path="`url(#${id('felt-clip')})`">
        <rect width="640" height="320" :filter="`url(#${id('nap')})`" />
        <ellipse cx="320" cy="232" rx="190" ry="44" fill="none" stroke="#e8c98d" stroke-opacity="0.18" stroke-width="1" />
      </g>
      <!-- Highlight on the leather where the lamp falls -->
      <path d="M 120 168 Q 320 128 520 168" fill="none" stroke="#ffd9a8" stroke-opacity="0.18" stroke-width="5" stroke-linecap="round" />

      <!-- Far seats' stacks -->
      <ArtChips
        v-for="(s, i) in FAR"
        :key="i"
        :x="s.x"
        :y="s.y + 12"
        :count="3 + (i % 3)"
        :r="10"
        :body="i % 2 ? '#123a5c' : '#1a1714'"
        :edge="i % 2 ? '#0a2238' : '#0a0908'"
      />

      <!-- Board -->
      <ArtCard v-for="(c, i) in BOARD" :key="i" :x="246 + i * 37" :y="214" :w="34" :rank="c.rank" :suit="c.suit" :tilt="0.62" />
      <ArtCard :x="246 + 4 * 37" :y="214" :w="34" back :tilt="0.62" />

      <!-- Pot and puck -->
      <ArtChips :x="300" :y="262" :count="6" :r="14" />
      <ArtChips :x="328" :y="268" :count="4" :r="14" body="#d7a85a" edge="#8a6430" spot="#3a0d10" />
      <ArtChips :x="350" :y="258" :count="3" :r="14" body="#123a5c" edge="#0a2238" />
      <g transform="translate(430 254)">
        <ellipse cx="2" cy="4" rx="13" ry="6" fill="#000" opacity="0.5" />
        <ellipse rx="13" ry="6.5" fill="#efe4cc" />
        <ellipse cy="-2" rx="13" ry="6.5" fill="#f8f2e4" stroke="#b9a988" stroke-width="0.6" />
        <text y="0.5" text-anchor="middle" font-size="8" font-weight="700" fill="#15120e" transform="scale(1 0.6)" class="pk__d">D</text>
      </g>

      <!-- Lamp -->
      <line x1="320" y1="-4" x2="320" y2="24" stroke="#3a2a14" stroke-width="2" />
      <path d="M 296 24 L 344 24 L 362 54 L 278 54 Z" :fill="`url(#${id('shade')})`" />
      <g stroke="#3a2a14" stroke-opacity="0.6" stroke-width="1">
        <line v-for="k in 7" :key="k" :x1="300 + (k - 1) * 6.7" y1="24" :x2="284 + (k - 1) * 12.7" y2="54" />
      </g>
      <path d="M 278 54 L 362 54" stroke="#f6dfa6" stroke-width="1.4" />
      <ellipse cx="320" cy="56" rx="42" ry="7" :fill="`url(#${id('bulb')})`" />

      <!-- Smoke -->
      <g :filter="`url(#${id('blur')})`" fill="#e8dccb">
        <ellipse class="pk__smoke pk__smoke--a" cx="260" cy="120" rx="70" ry="14" opacity="0.12" />
        <ellipse class="pk__smoke pk__smoke--b" cx="390" cy="96" rx="56" ry="10" opacity="0.1" />
        <ellipse class="pk__smoke pk__smoke--c" cx="330" cy="150" rx="90" ry="12" opacity="0.07" />
      </g>
    </g>

    <!-- Your hand, lifted at the edge of the table -->
    <g class="pk__hand">
      <ArtCard :x="560" :y="300" :w="88" rank="K" suit="spades" :rotate="-16" />
      <ArtCard :x="612" :y="292" :w="88" rank="A" suit="spades" :rotate="7" />
    </g>

    <rect width="640" height="320" :fill="`url(#${id('vignette')})`" />
  </svg>
</template>

<style scoped>
.pk {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.pk__d {
  font-family: var(--font-display);
}
.pk__hand {
  transition: transform 0.6s var(--ease-out-quint);
}
.entrance:hover .pk__hand {
  transform: translateY(-6px);
}
.pk__smoke {
  animation: drift 16s ease-in-out infinite alternate;
}
.pk__smoke--b {
  animation-duration: 21s;
  animation-direction: alternate-reverse;
}
.pk__smoke--c {
  animation-duration: 26s;
}
@keyframes drift {
  from {
    transform: translateX(-30px);
  }
  to {
    transform: translateX(34px);
  }
}
@media (prefers-reduced-motion: reduce) {
  .pk__smoke {
    animation: none;
  }
  .entrance:hover .pk__hand {
    transform: none;
  }
}
</style>
