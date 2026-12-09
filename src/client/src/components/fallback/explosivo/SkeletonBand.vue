<script setup lang="ts">
/**
 * The skeleton band for the 2D board: five headless musicians on barrels, one
 * under each column, so each stack of skulls reads as sitting on their shoulders.
 * Same line-up as the 3D band. Object colours, not UI theme. Decorative.
 */
defineProps<{ playing: readonly number[] }>()

const PLAYERS = ['guitar', 'maracas', 'jarana', 'violin', 'trumpet'] as const

/** Per instrument: left elbow, left hand, right elbow, right hand. */
const ARMS: Record<(typeof PLAYERS)[number], readonly [string, string]> = {
  guitar: ['M14 21L3 38 6 31', 'M46 21l10 22-17 12'],
  maracas: ['M14 21L2 41 10 47', 'M46 21l12 20-8 6'],
  jarana: ['M14 21L4 45 22 56', 'M46 21l11 18-5-5'],
  violin: ['M14 21L4 46 17 44', 'M46 21l13 12-4-15'],
  trumpet: ['M14 21l-5 25 25-14', 'M46 21l12 20-14-12'],
}
const RIBS = [
  [26, 12],
  [33, 14],
  [40, 13.5],
  [47, 11.5],
  [53, 9],
] as const
const VERTEBRAE = Array.from({ length: 14 }, (_, i) => 3 + i * 5.4)
</script>

<template>
  <div class="band" aria-hidden="true">
    <svg
      v-for="(instrument, col) in PLAYERS"
      :key="instrument"
      class="band__player"
      :class="{ 'is-playing': playing.includes(col) }"
      :style="{ '--i': col }"
      viewBox="0 0 60 170"
      preserveAspectRatio="xMidYMax meet"
      focusable="false"
    >
      <!-- Barrel -->
      <path d="M14 124h32q10 21 0 44H14Q4 145 14 124Z" fill="#6a2a62" stroke="#230a2a" stroke-width="1.4" />
      <path d="M21 125q-6 20 0 43M30 125v43M39 125q6 20 0 43" fill="none" stroke="#3a1440" stroke-width="1" />
      <path d="M12 131q18 4 36 0M9 143q21 5 42 0M10 158q20 5 40 0" fill="none" stroke="#9a88bc" stroke-width="2.2" />
      <ellipse cx="30" cy="124" rx="16" ry="3.4" fill="#7e3876" stroke="#230a2a" stroke-width="1.2" />

      <g class="band__body">
        <!-- Legs, one knee cocked -->
        <g class="band__bone">
          <path :d="col % 2 ? 'M23 86L13 104l6 17M37 86l4 18-1 17' : 'M23 86l-4 18 1 17M37 86l10 18-6 17'" />
        </g>
        <ellipse cx="18" cy="121.5" rx="6" ry="3" fill="#f4e8d2" />
        <ellipse cx="42" cy="121.5" rx="6" ry="3" fill="#f4e8d2" />
        <!-- Pelvis -->
        <path d="M30 80c-7-6-15-3-13 3 2 6 8 8 13 5 5 3 11 1 13-5 2-6-6-9-13-3Z" fill="#f4e8d2" stroke="#b89c78" stroke-width="1" />
        <ellipse v-for="y in VERTEBRAE" :key="y" cx="30" :cy="y" rx="3.2" ry="2.1" fill="#e6d4b2" />
        <!-- Ribs and collar bones -->
        <g class="band__bone band__bone--rib">
          <path v-for="[y, w] in RIBS" :key="y" :d="`M30 ${y}q${-w} -2 ${-w} 5M30 ${y}q${w} -2 ${w} 5`" />
          <path d="M30 25v24M30 22L15 20M30 22l15-2" />
        </g>

        <!-- Serape or neckerchief -->
        <template v-if="instrument === 'maracas'">
          <path d="M17 22h26l7 41H10Z" fill="#ffc62e" stroke="#3a0e10" stroke-width="1" />
          <path d="M16 28h28l1 7H15ZM13 46h34l1.2 7H11.8Z" fill="#d81f3a" />
          <path d="M14.4 37h31.2l1 7H13.4Z" fill="#17b0a8" />
          <path d="M12.2 55h35.6l1 5H11.2Z" fill="#7a2fb0" />
          <path d="M12 63v6M18 63v6M24 63v6M30 63v6M36 63v6M42 63v6M48 63v6" stroke="#ffc62e" stroke-width="1.8" />
        </template>
        <path v-if="instrument === 'trumpet'" d="M22 14q8 5 16 0L30 34Z" fill="#d81f3a" stroke="#4a0612" stroke-width="1" />

        <g class="band__hands">
          <g class="band__bone">
            <path :d="ARMS[instrument][0]" />
            <path :d="ARMS[instrument][1]" />
          </g>
          <!-- Guitar, jarana, violin: a sound box and a neck -->
          <g
            v-if="instrument === 'guitar' || instrument === 'jarana' || instrument === 'violin'"
            :transform="
              instrument === 'guitar'
                ? 'translate(35 55) rotate(-54) scale(1.3)'
                : instrument === 'jarana'
                  ? 'translate(27 53) rotate(48) scale(0.95)'
                  : 'translate(23 43) rotate(64) scale(0.74)'
            "
          >
            <path d="M0-4V-33" stroke="#4a1e08" stroke-width="4" />
            <path d="M0-40v9" stroke="#4a1e08" stroke-width="7" stroke-linecap="round" />
            <path d="M0-11c8 0 9 7 6 10 8 3 8 17-6 17S-14 2-6-1c-3-3-2-10 6-10Z" fill="#c0621c" stroke="#3a1404" stroke-width="1.3" />
            <circle cy="2" r="3.6" fill="#1a0a10" stroke="#ffc62e" stroke-width="1.2" />
            <path d="M-1.5 10V-34M1.5 10V-34M-4 10h8" stroke="#fff4d8" stroke-width="0.6" />
          </g>
          <path v-if="instrument === 'violin'" d="M55 18L8 54" stroke="#fff4d8" stroke-width="1.6" stroke-linecap="round" />
          <template v-if="instrument === 'trumpet'">
            <path d="M17 39L50 24M30 37l16-7" stroke="#f6c44e" stroke-width="3.4" stroke-linecap="round" />
            <path d="M29 31l2 5M34 29l2 5M39 27l2 5" stroke="#f6c44e" stroke-width="2.4" stroke-linecap="round" />
            <path d="M48 25l10-14 7 17-15 1Z" fill="#f6c44e" stroke="#6a4408" stroke-width="1.2" stroke-linejoin="round" />
          </template>
          <template v-if="instrument === 'maracas'">
            <path d="M10 47L6 32M50 47l4-15" stroke="#e0983c" stroke-width="2.8" />
            <ellipse cx="5" cy="25" rx="7" ry="9" fill="#e0983c" stroke="#4a1e08" />
            <ellipse cx="55" cy="25" rx="7" ry="9" fill="#e0983c" stroke="#4a1e08" />
            <path d="M-1.5 25h13" stroke="#d81f3a" stroke-width="2.4" />
            <path d="M48.5 25h13" stroke="#17b0a8" stroke-width="2.4" />
          </template>
        </g>
      </g>
    </svg>
  </div>
</template>

<style scoped>
.band {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  width: 100%;
  height: 100%;
}
.band__player {
  width: 100%;
  height: 100%;
  overflow: visible;
}
.band__bone {
  fill: none;
  stroke: #f4e8d2;
  stroke-width: 3.4;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.band__bone--rib {
  stroke-width: 2.6;
}
.band__body,
.band__hands {
  transform-box: fill-box;
  transform-origin: 50% 90%;
}
.band__body {
  animation: band-sway 1.05s ease-in-out infinite alternate;
  animation-delay: calc(var(--i) * -1.05s);
}
.is-playing .band__body {
  animation: band-hop 0.42s ease-in-out infinite;
}
.is-playing .band__hands {
  animation: band-shake 0.21s ease-in-out infinite alternate;
}
@keyframes band-sway {
  from {
    transform: rotate(-1.5deg);
  }
  to {
    transform: rotate(1.5deg);
  }
}
@keyframes band-hop {
  50% {
    transform: translateY(-5%);
  }
}
@keyframes band-shake {
  from {
    transform: rotate(-4deg);
  }
  to {
    transform: rotate(4deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .band__body,
  .is-playing .band__body,
  .is-playing .band__hands {
    animation: none;
  }
}
</style>
