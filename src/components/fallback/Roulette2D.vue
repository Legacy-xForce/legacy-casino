<script setup lang="ts">
/**
 * Flat 38-pocket roulette wheel: the WebGL fallback, and the whole game on
 * devices without WebGL2. It attaches to the store channel and draws only what
 * the store's events say — the wheel angle comes from `wheelAngle(event.spin, t)`,
 * so a late joiner seeks to the same frame. Controls and result text stay in the
 * DOM (RouletteView); the canvas here is decorative.
 */
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { pocketColor, pocketKey, SEGMENT_DEG, WHEEL_ORDER } from '@/shared/roulette/config'
import type { RouletteEvent } from '@/shared/roulette/events'
import { fretBounce, fretDeflection, restingBallAngle, wheelAngle } from '@/shared/roulette/wheel'
import type { PlayOptions } from '@/shared/stage'
import { useRouletteStore } from '@/stores/roulette'
import { animate, prefersReducedMotion, wait } from './present'

const game = useRouletteStore()
const angle = ref(game.angle)
const landed = ref<number | null>(null)
/** Ball angle in `polar` degrees (0 = top) and distance from centre. */
const ballDeg = ref(0)
const ballRadius = ref(108)
/** Seeded rim landing place, shared with the 3D scene. */
const landingOffset = ref(0)
let detach: (() => void) | null = null

function polar(deg: number, radius: number): [number, number] {
  const rad = ((deg - 90) * Math.PI) / 180
  return [150 + radius * Math.cos(rad), 150 + radius * Math.sin(rad)]
}

function wedge(index: number, outer: number, inner: number) {
  const a = index * SEGMENT_DEG
  const [x1, y1] = polar(a, outer)
  const [x2, y2] = polar(a + SEGMENT_DEG, outer)
  const [x3, y3] = polar(a + SEGMENT_DEG, inner)
  const [x4, y4] = polar(a, inner)
  return {
    path: `M ${x1} ${y1} A ${outer} ${outer} 0 0 1 ${x2} ${y2} L ${x3} ${y3} A ${inner} ${inner} 0 0 0 ${x4} ${y4} Z`,
    /** The label is written at the top, then turned with this angle to its pocket. */
    y: 150 - (outer + inner) / 2,
    mid: a + SEGMENT_DEG / 2,
  }
}

const POCKET_FILL = {
  red: 'color-mix(in oklab, var(--c-neon-pink) 76%, var(--c-base))',
  black: 'var(--c-base)',
  green: 'color-mix(in oklab, var(--c-win) 48%, var(--c-base))',
}

const segments = WHEEL_ORDER.map((pocket, index) => ({
  ...wedge(index, 132, 86),
  label: pocketKey(pocket),
  color: POCKET_FILL[pocketColor(pocket)],
}))

const winningLabel = computed(() => (landed.value === null ? null : pocketKey(WHEEL_ORDER[landed.value]!)))
const winningColor = computed(() => (landed.value === null ? 'var(--c-muted)' : (segments[landed.value]!.color as string)))
/** Metal frets between the pockets kick the ball inward as it crosses them. */
const dividers = WHEEL_ORDER.map((_, index) => {
  const a = index * SEGMENT_DEG
  const [x1, y1] = polar(a, 86)
  const [x2, y2] = polar(a, 132)
  return { x1, y1, x2, y2 }
})
/** Fade the hops out with the ball's speed, so it never rests on a divider. */
const bounceStrength = ref(0)
const ballPosition = computed(() => {
  const strength = bounceStrength.value
  const angle = ballDeg.value + fretDeflection(ballDeg.value) * strength
  const radius = ballRadius.value - fretBounce(ballDeg.value) * strength * 5.5
  return polar(angle, radius)
})

/** Jump to a stored state with nothing moving. */
function sync() {
  const state = game.snapshot
  angle.value = state.angle
  landed.value = state.round?.winningSegment ?? null
  landingOffset.value = restingBallAngle(state.roundId)
  ballDeg.value = landingOffset.value
  ballRadius.value = 108
  bounceStrength.value = 0
}

async function present(event: RouletteEvent, { signal, startOffsetMs }: PlayOptions) {
  signal.addEventListener('abort', sync, { once: true })
  const still = prefersReducedMotion()
  if (event.type === 'spin') {
    landed.value = null
    landingOffset.value = restingBallAngle(event.roundId)
    ballDeg.value = landingOffset.value
    ballRadius.value = 116
    bounceStrength.value = 1
    const duration = event.spin.durationMs
    const roll = (elapsed: number) => {
      angle.value = still ? event.spin.toAngle : wheelAngle(event.spin, elapsed)
      if (still) return
      const u = Math.min(1, elapsed / duration)
      // Wall kicks stay strong until the ball drops into the pockets.
      bounceStrength.value = Math.min(1, (1 - u) / 0.16)
      // Four turns against the wheel, slowing down; then drop into the pocket.
      ballDeg.value = landingOffset.value - 1440 * (1 - (1 - u) ** 3)
      const drop = Math.max(0, (u - 0.86) / 0.14)
      ballRadius.value = 116 - 8 * drop + (drop === 0 ? Math.sin(elapsed / 90) * 1.5 * (1 - u) : 0)
    }
    if (still) {
      roll(duration)
      await wait(400, signal)
    } else {
      await animate(duration, startOffsetMs, signal, roll)
    }
    ballDeg.value = landingOffset.value
    ballRadius.value = 108
    bounceStrength.value = 0
  } else {
    landed.value = event.winningSegment
    angle.value = game.angle
    await wait(still ? 400 : 1200, signal)
  }
}

onMounted(() => {
  sync()
  detach = game.channel.attach(present)
})
onUnmounted(() => detach?.())
</script>

<template>
  <div class="r2d" aria-hidden="true">
    <svg class="r2d__wheel" viewBox="0 0 300 300" role="img">
      <circle cx="150" cy="150" r="143" class="r2d__base" />
      <circle cx="150" cy="150" r="136" class="r2d__rail" />
      <g :style="{ transform: `rotate(${angle + landingOffset}deg)`, transformOrigin: '150px 150px' }">
        <path v-for="(segment, index) in segments" :key="index" :d="segment.path" :style="{ fill: segment.color }" class="r2d__pocket" />
        <line v-for="(line, index) in dividers" :key="`fret-${index}`" :x1="line.x1" :y1="line.y1" :x2="line.x2" :y2="line.y2" class="r2d__fret" />
        <circle v-for="(line, index) in dividers" :key="`cap-${index}`" :cx="line.x2" :cy="line.y2" r="2.6" class="r2d__fret-cap" />
        <text
          v-for="(segment, index) in segments"
          :key="`l-${index}`"
          x="150"
          :y="segment.y"
          :transform="`rotate(${segment.mid} 150 150)`"
          class="r2d__label"
        >
          {{ segment.label }}
        </text>
        <circle cx="150" cy="150" r="82" class="r2d__field" />
        <circle cx="150" cy="150" r="74" class="r2d__field-line" />
        <text x="150" y="144" class="r2d__brand">LEGACY</text>
        <text x="150" y="166" class="r2d__brand r2d__brand--sub">CASINO</text>
      </g>
      <circle :cx="ballPosition[0]" :cy="ballPosition[1]" r="5.5" class="r2d__ball" />
    </svg>
    <div v-if="winningLabel" class="r2d__win tabular" :style="{ '--tint': winningColor }">
      <span>{{ winningLabel }}</span>
    </div>
  </div>
</template>

<style scoped>
.r2d {
  position: relative;
  display: grid;
  place-items: center;
  width: min(100%, 560px);
  aspect-ratio: 1;
  filter: drop-shadow(0 0 22px color-mix(in oklab, var(--c-accent) 40%, transparent));
}
.r2d__wheel {
  width: 100%;
  height: 100%;
  overflow: visible;
}
.r2d__base {
  fill: var(--c-base);
  stroke: var(--c-accent);
  stroke-width: 2;
}
.r2d__rail {
  fill: none;
  stroke: var(--c-accent-2);
  stroke-width: 5;
}
.r2d__pocket {
  stroke: var(--c-line-strong);
  stroke-width: 0.7;
}
.r2d__fret {
  stroke: var(--c-accent-2);
  stroke-width: 3.2;
  stroke-linecap: round;
  opacity: 0.95;
  filter: drop-shadow(0 0 2px rgb(0 0 0 / 0.8));
}
.r2d__fret-cap {
  fill: var(--c-accent-2);
  opacity: 0.95;
}
.r2d__label {
  fill: var(--c-ink);
  font-family: var(--font-sans);
  font-size: 9px;
  font-weight: 600;
  text-anchor: middle;
  dominant-baseline: middle;
}
.r2d__field {
  fill: var(--c-surface);
  stroke: var(--c-accent-2);
  stroke-width: 2.5;
}
.r2d__field-line {
  fill: none;
  stroke: var(--c-line-strong);
  stroke-width: 1;
}
.r2d__brand {
  fill: var(--c-accent-hi);
  font-family: var(--font-sans);
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.22em;
  text-anchor: middle;
}
.r2d__brand--sub {
  font-size: 8px;
  letter-spacing: 0.3em;
  opacity: 0.7;
}
.r2d__ball {
  fill: var(--c-ink);
  stroke: var(--c-accent-2);
  stroke-width: 1.5;
  filter: drop-shadow(0 0 5px var(--c-accent-2));
}
.r2d__win {
  position: absolute;
  top: 46%;
  left: 50%;
  transform: translate(-50%, -50%);
  display: grid;
  place-items: center;
  min-width: 3.4rem;
  min-height: 3.4rem;
  padding: 0.3rem;
  border-radius: 999px;
  color: var(--c-ink);
  background: var(--tint);
  box-shadow: 0 0 0 3px var(--c-accent-2), 0 0 28px var(--c-accent-2);
  font-family: var(--font-sans);
  font-size: 1.4rem;
  font-weight: 700;
  text-shadow: 0 1px 4px rgba(var(--c-scrim), 0.9);
}
@media (prefers-reduced-motion: reduce) {
  .r2d__win {
    box-shadow: 0 0 0 3px var(--c-accent-2);
  }
}
</style>
