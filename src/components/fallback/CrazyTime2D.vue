<script setup lang="ts">
/**
 * Flat wheel, top slot and bonus boards: reads the Crazy Time store and presents its events.
 *
 * - Default: the whole game in 2D (GameStage fallback); attaches to the store channel.
 * - `overlay`: bonus rooms only, over the 3D stage. It does not attach; the 3D scene
 *   hands it the bonus events through the exposed `present` and calls `sync`.
 * Picks (Cash Hunt tiles, Crazy Time flappers) are made on the board itself.
 */
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import {
  CASH_HUNT_COLUMNS,
  CRAZY_SPOTS,
  CRAZY_WHEEL_ORDER,
  FLAPPER_COLORS,
  PACHINKO_BOARD,
  spotConfig,
  TOP_SLOT_MULTIPLIERS,
  WHEEL_ORDER,
  type BonusKind,
  type CrazySegment,
  type FlapperColor,
  type PachinkoPocket,
} from '@/shared/crazytime/config'
import type { CrazyEvent } from '@/shared/crazytime/events'
import { SEGMENT_DEG, wheelAngle } from '@/shared/crazytime/wheel'
import type { PlayOptions } from '@/shared/stage'
import { useCrazyTimeStore } from '@/stores/crazyTime'
import { animate, prefersReducedMotion, wait } from './present'

/** `staged`: bonus rooms the 3D stage draws; their board is kept for screen readers only. */
const props = withDefaults(defineProps<{ overlay?: boolean; staged?: readonly BonusKind[] }>(), { overlay: false, staged: () => [] })
const game = useCrazyTimeStore()

// Pick window: countdown and whether you may choose.
const picking = computed(() => !!game.pick?.open && game.pick.canPick)
const now = ref(Date.now())
let clock: number | undefined
watch(
  () => game.pick?.open,
  (open) => {
    window.clearInterval(clock)
    if (open) clock = window.setInterval(() => (now.value = Date.now()), 250)
  },
  { immediate: true },
)
const pickSeconds = computed(() => (game.pick ? Math.max(0, Math.ceil((game.pick.deadline - now.value) / 1000)) : 0))

const angle = ref(game.angle)
const topSlot = ref<{ label: string; color: string; multiplier: string; state: 'idle' | 'rolling' | 'applies' | 'missed' }>({
  label: 'Bet spot',
  color: 'var(--c-muted)',
  multiplier: '—',
  state: 'idle',
})
const room = ref<BonusKind | null>(null)
const banner = ref<{ title: string; detail: string } | null>(null)

const coin = ref<{ red: number; blue: number; winner: 'red' | 'blue' | null; flipping: boolean }>({
  red: 0,
  blue: 0,
  winner: null,
  flipping: false,
})
const tiles = shallowRef<number[]>([])
const yourTile = ref<number | null>(null)
const pockets = shallowRef<readonly PachinkoPocket[]>(PACHINKO_BOARD)
/** `landed` starts the fall; `resting` marks the pocket once the ball is in it. */
const ball = ref({ column: 0, landed: false, resting: false, visible: false })
const bonusAngle = ref(0)
const reads = shallowRef<Partial<Record<FlapperColor, { text: string; settled: boolean }>>>({})
const yourFlapper = ref<FlapperColor | null>(null)

const FLAPPER_FILL: Record<FlapperColor, string> = { green: '#22c55e', blue: '#3b82f6', yellow: '#facc15' }

function polar(deg: number, radius: number): [number, number] {
  const rad = ((deg - 90) * Math.PI) / 180
  return [150 + radius * Math.cos(rad), 150 + radius * Math.sin(rad)]
}
function wedge(index: number, outer: number, inner: number) {
  const start = index * SEGMENT_DEG
  const end = start + SEGMENT_DEG
  const [x1, y1] = polar(start, outer)
  const [x2, y2] = polar(end, outer)
  const [x3, y3] = polar(end, inner)
  const [x4, y4] = polar(start, inner)
  const [x, y] = polar(start + SEGMENT_DEG / 2, (outer + inner) / 2)
  return {
    path: `M ${x1} ${y1} A ${outer} ${outer} 0 0 1 ${x2} ${y2} L ${x3} ${y3} A ${inner} ${inner} 0 0 0 ${x4} ${y4} Z`,
    x,
    y,
    mid: start + SEGMENT_DEG / 2,
  }
}

const segments = WHEEL_ORDER.map((spot, index) => ({
  ...wedge(index, 142, 92),
  color: spotConfig(spot).color,
  label: spotConfig(spot).short,
}))
const segmentColor = (value: CrazySegment) =>
  typeof value !== 'number'
    ? '#ef4444'
    : value >= 100
      ? '#facc15'
      : value >= 50
        ? '#f472b6'
        : value >= 25
          ? '#a78bfa'
          : value >= 15
            ? '#60a5fa'
            : '#94a3b8'
const bonusSegments = CRAZY_WHEEL_ORDER.map((value, index) => ({
  ...wedge(index, 142, 96),
  color: segmentColor(value),
  label: value === 'DOUBLE' ? 'x2' : value === 'TRIPLE' ? 'x3' : String(value),
}))

const pocketLabel = (value: PachinkoPocket) => (value === 'DOUBLE' ? 'x2' : value === 'BONUS' ? '+1' : String(value))
const isStaged = computed(() => !!room.value && props.staged.includes(room.value))
const roomTitle = computed(() => (room.value ? spotConfig(room.value).label : ''))

function showTopSlot(state: 'applies' | 'missed' | 'idle', spot = game.round?.topSlot) {
  if (!spot) return
  const config = spotConfig(spot.spot)
  topSlot.value = { label: config.label, color: config.color, multiplier: `${spot.multiplier}×`, state }
}

/** Jump to the stored state with nothing moving. */
function sync() {
  const state = game.snapshot
  angle.value = state.angle
  banner.value = null
  const inBonus = state.phase === 'bonus-intro' || state.phase === 'bonus-pick' || state.phase === 'bonus-reveal'
  room.value = inBonus && state.round ? (state.round.winningSpot as BonusKind) : null
  if (state.round) showTopSlot(state.round.topSlotApplies ? 'applies' : 'missed', state.round.topSlot)
  resetBoards()
  const bonus = state.bonus
  if (bonus?.kind === 'COIN_FLIP') coin.value = { red: bonus.red, blue: bonus.blue, winner: bonus.winner, flipping: false }
  if (bonus?.kind === 'CASH_HUNT') tiles.value = bonus.tiles
  if (bonus?.kind === 'PACHINKO') {
    const drop = bonus.drops[state.bonusStep - 1]
    if (drop) {
      pockets.value = drop.nextBoard
      ball.value = { column: drop.pocket, landed: true, resting: true, visible: true }
    }
  }
  if (bonus?.kind === 'CRAZY_TIME') {
    const spin = bonus.spins[state.bonusStep - 1]
    if (spin) {
      bonusAngle.value = spin.spin.toAngle
      showReads(spin.reads)
    }
  }
}

function resetBoards() {
  coin.value = { red: 0, blue: 0, winner: null, flipping: false }
  tiles.value = []
  yourTile.value = null
  pockets.value = PACHINKO_BOARD
  ball.value = { column: 0, landed: false, resting: false, visible: false }
  reads.value = {}
  yourFlapper.value = null
}

function showReads(source: Record<FlapperColor, { value: CrazySegment; multiplier: number | null; status: string }>) {
  reads.value = Object.fromEntries(
    FLAPPER_COLORS.map((color) => {
      const read = source[color]
      const settled = read.multiplier !== null
      return [color, { text: settled ? `${read.multiplier}×` : read.value === 'DOUBLE' ? 'Double' : 'Triple', settled }]
    }),
  )
}

async function present(event: CrazyEvent, { signal, startOffsetMs }: PlayOptions) {
  signal.addEventListener('abort', sync, { once: true })
  const still = prefersReducedMotion()
  const pause = (ms: number) => wait(still ? Math.min(ms, 400) : ms, signal)

  if (props.overlay && (event.type === 'spin' || event.type === 'top-slot' || event.type === 'payout')) {
    // The 3D scene shows these; the overlay only closes its room.
    room.value = null
    banner.value = null
  } else if (event.type === 'spin') {
    room.value = null
    banner.value = null
    resetBoards()
    const roll = (elapsed: number) => {
      angle.value = still ? event.spin.toAngle : wheelAngle(event.spin, elapsed)
      if (still || elapsed >= event.topSlotStopMs) return showTopSlot('idle', event.topSlot)
      // Cosmetic cycling; slows as it nears the stop.
      const step = Math.floor(Math.sqrt(elapsed) / 3)
      const config = CRAZY_SPOTS[step % CRAZY_SPOTS.length]!
      topSlot.value = {
        label: config.label,
        color: config.color,
        multiplier: `${TOP_SLOT_MULTIPLIERS[step % TOP_SLOT_MULTIPLIERS.length]![0]}×`,
        state: 'rolling',
      }
    }
    if (still) {
      roll(event.spin.durationMs)
      await pause(400)
    } else {
      await animate(event.spin.durationMs, startOffsetMs, signal, roll)
    }
  } else if (event.type === 'top-slot') {
    showTopSlot(event.applies ? 'applies' : 'missed', event.topSlot)
    await pause(event.applies ? 1300 : 700)
  } else if (event.type === 'bonus-intro') {
    room.value = event.bonus
    await pause(1200)
  } else if (event.type === 'bonus-pick') {
    room.value = event.bonus
    await pause(300)
  } else if (event.type === 'coin-flip') {
    coin.value = { red: event.red, blue: event.blue, winner: null, flipping: false }
    await pause(1200)
    coin.value = { ...coin.value, flipping: !still }
    await pause(1600)
    coin.value = { ...coin.value, flipping: false, winner: event.winner }
    banner.value = { title: `${event.winner === 'red' ? 'Red' : 'Blue'} side up`, detail: `${event.multiplier}×` }
    await pause(1600)
  } else if (event.type === 'cash-hunt-reveal') {
    yourTile.value = event.yourTile
    tiles.value = event.tiles
    await pause(3500)
  } else if (event.type === 'pachinko-drop') {
    pockets.value = event.drop.board
    ball.value = { column: event.drop.startColumn, landed: false, resting: false, visible: true }
    await pause(250)
    ball.value = { column: event.drop.pocket, landed: true, resting: false, visible: true }
    await pause(1250)
    if (!signal.aborted) ball.value = { ...ball.value, resting: true }
    await pause(500)
    pockets.value = event.nextBoard
    if (event.final) banner.value = { title: 'Pachinko', detail: `${event.multiplier}×` }
    await pause(event.final ? 1500 : 800)
  } else if (event.type === 'crazy-spin') {
    yourFlapper.value = event.yourFlapper
    reads.value = {}
    const { spin } = event.spin
    if (still) bonusAngle.value = spin.toAngle
    else await animate(spin.durationMs, startOffsetMs, signal, (elapsed) => (bonusAngle.value = wheelAngle(spin, elapsed)))
    if (!signal.aborted) showReads(event.spin.reads)
    await pause(event.final ? 2000 : 1100)
  } else {
    room.value = null
    banner.value =
      event.amount > 0
        ? {
            title: event.tier === 'huge' ? 'Huge win' : event.tier === 'big' ? 'Big win' : 'You win',
            detail: `+${event.amount.toLocaleString('en-US')}`,
          }
        : { title: spotConfig(event.winningSpot).label, detail: event.multiplier === null ? 'Bonus over' : `${event.multiplier}×` }
    await pause(event.tier === 'huge' ? 2400 : 1500)
    banner.value = null
  }
  signal.removeEventListener('abort', sync)
}

let detach: (() => void) | null = null
onMounted(() => {
  if (!props.overlay) detach = game.channel.attach(present)
  sync()
})
onUnmounted(() => {
  detach?.()
  window.clearInterval(clock)
})
defineExpose({ present, sync })
</script>

<template>
  <div class="ct2d" :class="{ 'ct2d--overlay': overlay }">
    <template v-if="!overlay">
      <!-- Top slot -->
      <div class="mx-auto flex max-w-sm items-center gap-2" :class="topSlot.state === 'missed' ? 'opacity-50' : ''">
        <div
          class="card-2 grid h-12 flex-1 place-items-center text-sm font-extrabold"
          :class="{ '!border-gold': topSlot.state === 'applies' }"
          :style="{ color: topSlot.color }"
        >
          {{ topSlot.label }}
        </div>
        <div
          class="card-2 grid h-12 w-20 place-items-center text-lg font-extrabold tabular text-gold"
          :class="{ '!border-gold': topSlot.state === 'applies' }"
        >
          {{ topSlot.multiplier }}
        </div>
      </div>
    </template>

    <div class="relative mx-auto w-full max-w-md" :class="[overlay ? '' : 'min-h-80', isStaged ? 'ct2d__caption' : '']">
      <!-- Main wheel -->
      <svg v-if="!overlay" v-show="!room" viewBox="0 0 300 300" class="mx-auto w-full max-w-sm" aria-hidden="true">
        <g :transform="`rotate(${angle} 150 150)`">
          <g v-for="(segment, i) in segments" :key="i">
            <path :d="segment.path" :fill="segment.color" stroke="rgba(0,0,0,0.4)" stroke-width="0.6" />
            <text
              :x="segment.x"
              :y="segment.y"
              :transform="`rotate(${segment.mid} ${segment.x} ${segment.y})`"
              text-anchor="middle"
              dominant-baseline="central"
              font-size="8"
              font-weight="800"
              fill="rgba(0,0,0,0.75)"
            >
              {{ segment.label }}
            </text>
          </g>
        </g>
        <circle cx="150" cy="150" r="86" fill="var(--c-surface)" stroke="rgba(255,255,255,0.15)" stroke-width="3" />
        <text x="150" y="142" text-anchor="middle" font-size="11" font-weight="800" fill="var(--c-muted)">CRAZY</text>
        <text x="150" y="168" text-anchor="middle" font-size="22" font-weight="900" fill="var(--c-gold)">TIME</text>
        <polygon points="150,26 141,3 159,3" fill="#facc15" stroke="#0b0e14" stroke-width="2" />
      </svg>

      <section
        v-if="room"
        class="ct2d__room animate-in space-y-3"
        :class="{ 'sr-only': isStaged && !game.pick?.open && room !== 'CRAZY_TIME', 'ct2d__room--bar': isStaged }"
        :aria-label="roomTitle"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <p class="ct2d__title">{{ roomTitle }}</p>
          <div v-if="game.pick?.open" class="flex items-center gap-2">
            <p class="text-sm font-bold" :class="picking ? 'text-ink' : 'text-muted'">
              <template v-if="picking"
                >{{ game.pick.kind === 'CASH_HUNT' ? 'Pick a tile' : 'Pick a flapper' }} ·
                <span class="tabular">{{ pickSeconds }}s</span></template
              >
              <template v-else
                >Backers are picking · <span class="tabular">{{ pickSeconds }}s</span></template
              >
            </p>
            <button
              v-if="picking"
              type="button"
              class="btn btn-gold focus-ring !py-1.5 text-xs"
              :disabled="game.pick.selection === null"
              @click="game.lockPick()"
            >
              Lock in
            </button>
          </div>
        </div>

        <!-- A staged pick board lives on the 3D stage; only the bar above stays here. -->
        <p v-if="isStaged && room === 'CASH_HUNT'" class="sr-only">
          {{ tiles.length && yourTile !== null ? `Your tile ${yourTile + 1} shows ${tiles[yourTile]} times.` : 'The tiles are on stage.' }}
        </p>

        <p v-else-if="isStaged && room === 'PACHINKO'" class="sr-only">
          {{ ball.resting ? `The ball is in the ${pocketLabel(pockets[ball.column]!)} bucket.` : 'The ball is on the peg wall.' }}
        </p>

        <div v-else-if="room === 'COIN_FLIP'" class="cf">
          <div class="cf__arena">
            <div class="cf__sides">
              <div
                v-for="side in ['red', 'blue'] as const"
                :key="side"
                class="cf__side"
                :class="[`is-${side}`, { 'is-winner': coin.winner === side, 'is-loser': coin.winner !== null && coin.winner !== side }]"
              >
                <span class="cf__side__label">{{ side === 'red' ? 'Red' : 'Blue' }}</span>
                <span class="cf__side__mult tabular">{{ coin[side] ? `${coin[side]}×` : '?' }}</span>
                <span class="cf__side__tag">pays</span>
              </div>
            </div>
            <div
              class="cf__coin"
              :class="[coin.winner ? `is-${coin.winner}` : '', { flipping: coin.flipping, revealed: coin.winner !== null }]"
            >
              <span class="cf__coin__rim" />
              <span class="cf__coin__face tabular">{{ coin.flipping ? '' : coin.winner ? `${coin[coin.winner]}×` : '?' }}</span>
            </div>
          </div>
          <p class="cf__hint" :class="{ invisible: coin.winner !== null }">The coin decides — the side facing up takes the multiplier.</p>
        </div>

        <div
          v-else-if="room === 'CASH_HUNT'"
          class="grid gap-0.5"
          :style="{ gridTemplateColumns: `repeat(${CASH_HUNT_COLUMNS}, minmax(0, 1fr))` }"
        >
          <template v-for="(_, i) in 108" :key="i">
            <button
              v-if="picking && !tiles.length"
              type="button"
              class="ct2d__tile ct2d__tile--back focus-ring grid aspect-square place-items-center rounded"
              :class="{ 'is-picked': game.pick?.selection === i }"
              :aria-label="`Tile ${i + 1}`"
              :aria-pressed="game.pick?.selection === i"
              @click="game.choosePick(i)"
            />
            <div
              v-else
              class="ct2d__tile grid aspect-square place-items-center rounded text-[11px] font-extrabold tabular"
              :class="[
                tiles.length ? 'tile bg-surface2' : 'ct2d__tile--back',
                yourTile === i ? 'ring-2 ring-gold' : '',
                game.pick?.selection === i && !tiles.length ? 'is-picked' : '',
              ]"
              :style="tiles.length ? { animationDelay: `${(i % CASH_HUNT_COLUMNS) * 80}ms`, color: segmentColor(tiles[i]!) } : {}"
            >
              {{ tiles.length ? tiles[i] : '' }}
            </div>
          </template>
        </div>

        <div v-else-if="room === 'PACHINKO'" aria-hidden="true">
          <div class="pegs relative h-52 rounded-xl border border-line">
            <div
              v-if="ball.visible"
              class="ball absolute size-4 -translate-x-1/2 rounded-full bg-gold shadow-lg"
              :class="{ falling: ball.landed }"
              :style="{ left: `${((ball.column + 0.5) / pockets.length) * 100}%`, top: ball.landed ? '90%' : '2%' }"
            />
          </div>
          <div class="mt-1 grid gap-0.5" :style="{ gridTemplateColumns: `repeat(${pockets.length}, minmax(0, 1fr))` }">
            <div
              v-for="(value, i) in pockets"
              :key="i"
              class="grid h-9 place-items-center rounded bg-surface2 text-[9px] font-extrabold tabular"
              :class="ball.resting && ball.column === i ? 'ring-2 ring-gold' : ''"
              :style="{ color: segmentColor(value === 'BONUS' ? 'DOUBLE' : value) }"
            >
              {{ pocketLabel(value) }}
            </div>
          </div>
        </div>

        <div v-else>
          <svg v-if="!isStaged" viewBox="0 0 300 300" class="mx-auto w-full max-w-72" aria-hidden="true">
            <g :transform="`rotate(${bonusAngle} 150 150)`">
              <g v-for="(segment, i) in bonusSegments" :key="i">
                <path :d="segment.path" :fill="segment.color" stroke="rgba(0,0,0,0.4)" stroke-width="0.6" />
                <text
                  :x="segment.x"
                  :y="segment.y"
                  :transform="`rotate(${segment.mid} ${segment.x} ${segment.y})`"
                  text-anchor="middle"
                  dominant-baseline="central"
                  font-size="7"
                  font-weight="800"
                  fill="rgba(0,0,0,0.75)"
                >
                  {{ segment.label }}
                </text>
              </g>
            </g>
            <circle cx="150" cy="150" r="90" fill="var(--c-surface)" />
            <g v-for="(color, i) in FLAPPER_COLORS" :key="color" :transform="`rotate(${(i - 1) * 120} 150 150)`">
              <polygon points="150,28 141,3 159,3" :fill="FLAPPER_FILL[color]" stroke="#0b0e14" stroke-width="2" />
            </g>
          </svg>
          <div class="grid grid-cols-3 gap-2">
            <template v-for="color in FLAPPER_COLORS" :key="color">
              <button
                v-if="picking"
                type="button"
                class="card-2 focus-ring ct2d__pickable py-2 text-center"
                :class="{ '!border-gold': game.pick?.selection === color }"
                :aria-pressed="game.pick?.selection === color"
                @click="game.choosePick(color)"
              >
                <span class="block text-xs font-bold capitalize" :style="{ color: FLAPPER_FILL[color] }">{{ color }}</span>
                <span class="block text-lg font-extrabold tabular text-muted">—</span>
              </button>
              <div v-else class="card-2 py-2 text-center" :class="{ '!border-gold': (yourFlapper ?? game.pick?.selection) === color }">
                <p class="text-xs font-bold capitalize" :style="{ color: FLAPPER_FILL[color] }">{{ color }}</p>
                <p class="text-lg font-extrabold tabular" :class="reads[color]?.settled ? 'text-ink' : 'text-muted'">
                  {{ reads[color]?.text ?? '—' }}
                </p>
              </div>
            </template>
          </div>
        </div>
      </section>

      <div
        v-if="banner"
        class="pointer-events-none absolute inset-0 grid justify-items-center"
        :class="room ? 'content-end' : 'content-center'"
        aria-hidden="true"
      >
        <div class="animate-in rounded-2xl border border-gold/50 bg-black/85 px-6 py-3 text-center">
          <p class="text-sm font-bold">{{ banner.title }}</p>
          <p class="text-3xl font-extrabold tabular text-gold">{{ banner.detail }}</p>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ct2d:not(.ct2d--overlay) {
  display: grid;
  gap: 0.75rem;
}
.ct2d__title {
  font-family: var(--font-display);
  font-size: 1.125rem;
  font-weight: 700;
}
.ct2d--overlay .ct2d__title {
  font-family: var(--font-sans);
  font-weight: 600;
  letter-spacing: 0.22em;
  text-transform: uppercase;
  color: var(--c-neon-ink, #fff);
  text-shadow: 0 0 10px rgb(255 42 138 / 0.8);
}
.ct2d--overlay .ct2d__room {
  padding: 1rem;
  border-radius: 14px;
  background: rgb(8 2 20 / 0.86);
  box-shadow:
    inset 0 0 0 1px rgb(25 211 255 / 0.55),
    0 0 28px -6px rgb(25 211 255 / 0.45),
    0 0 60px -20px rgb(255 42 138 / 0.5);
  backdrop-filter: blur(6px);
}
.ct2d__caption {
  min-height: 6.5rem;
}
.ct2d--overlay .ct2d__room--bar {
  padding: 0.6rem 0.75rem;
}
.ct2d--overlay .ct2d__room--bar .ct2d__title {
  font-size: 0.875rem;
  letter-spacing: 0.14em;
}
.ct2d__tile--back {
  background: rgb(25 211 255 / 0.2);
  box-shadow: inset 0 0 0 1px rgb(25 211 255 / 0.25);
}
button.ct2d__tile--back:hover {
  background: rgb(25 211 255 / 0.36);
}
.ct2d__tile.is-picked {
  background: var(--c-gold);
  box-shadow: 0 0 12px rgb(255 193 77 / 0.8);
}
.ct2d__pickable {
  cursor: pointer;
}
/* ── Coin flip bonus board ── */
.cf {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1.25rem;
  padding: 1rem 0;
}
.cf__arena {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1.25rem;
  width: 100%;
  padding: 1.25rem 1rem;
  border-radius: 18px;
  background: radial-gradient(130% 150% at 50% 0%, rgb(64 12 84 / 0.9), rgb(8 2 20 / 0.95) 72%);
  border: 1px solid rgb(255 42 138 / 0.45);
  box-shadow:
    0 0 30px -8px rgb(255 42 138 / 0.55),
    inset 0 0 44px -22px rgb(255 42 138 / 0.55);
}
.cf__sides {
  display: flex;
  gap: 0.75rem;
}
.is-red {
  --side: var(--c-lose);
}
.is-blue {
  --side: var(--c-info);
}
.cf__side {
  position: relative;
  width: 7.5rem;
  padding: 0.85rem 0.5rem 0.75rem;
  border-radius: 14px;
  text-align: center;
  border: 1px solid color-mix(in oklab, var(--side) 45%, transparent);
  background: linear-gradient(180deg, color-mix(in oklab, var(--side) 30%, transparent), color-mix(in oklab, var(--side) 9%, transparent));
  transition:
    box-shadow 350ms,
    transform 350ms,
    opacity 350ms;
}
.cf__side.is-winner {
  transform: translateY(-4px);
  box-shadow:
    0 0 26px -4px var(--side),
    inset 0 0 0 1px var(--side);
}
.cf__side.is-loser {
  opacity: 0.45;
}
.cf__side__label {
  display: block;
  font-size: 0.68rem;
  font-weight: 800;
  letter-spacing: 0.3em;
  text-transform: uppercase;
  color: var(--side);
}
.cf__side__mult {
  display: block;
  margin-top: 0.35rem;
  font-size: 2.3rem;
  font-weight: 900;
  line-height: 1.05;
  color: var(--c-ink);
  text-shadow: 0 0 20px color-mix(in oklab, var(--side) 60%, transparent);
}
.cf__side__tag {
  display: block;
  margin-top: 0.3rem;
  font-size: 0.58rem;
  font-weight: 700;
  letter-spacing: 0.2em;
  text-transform: uppercase;
  color: var(--c-muted);
}
.cf__coin {
  position: relative;
  width: 7rem;
  height: 7rem;
  display: grid;
  place-items: center;
}
.cf__coin__face {
  position: relative;
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  border-radius: 50%;
  border: 3px solid var(--c-gold);
  box-shadow:
    0 0 30px -6px var(--c-gold),
    inset 0 0 20px rgb(0 0 0 / 0.55),
    inset 0 -10px 18px rgb(0 0 0 / 0.45);
  background: var(--c-surface-3);
  font-size: 2rem;
  font-weight: 900;
  color: var(--c-ink);
  text-shadow: 0 2px 8px rgb(0 0 0 / 0.85);
}
.cf__coin__rim {
  position: absolute;
  inset: -12px;
  border-radius: 50%;
  border: 2px dashed color-mix(in oklab, var(--c-ink) 30%, transparent);
}
.cf__coin.flipping .cf__coin__rim {
  animation: coin-rim 1.2s linear infinite;
}
@keyframes coin-rim {
  to {
    transform: rotate(360deg);
  }
}
.cf__coin.flipping .cf__coin__face {
  background: var(--c-base);
  animation: coin-flip 0.5s linear infinite;
}
@keyframes coin-flip {
  from {
    transform: rotateX(0deg);
  }
  to {
    transform: rotateX(360deg);
  }
}
.cf__coin.revealed .cf__coin__face {
  /* Winner's colour; the pop plays once as it appears. */
  background: radial-gradient(circle at 35% 30%, var(--side), color-mix(in oklab, var(--side) 45%, var(--c-base)) 75%);
  animation: coin-pop 0.6s cubic-bezier(0.2, 1.4, 0.4, 1) both;
}
@keyframes coin-pop {
  0% {
    transform: scale(0.45) rotateX(90deg);
    opacity: 0.25;
  }
  60% {
    transform: scale(1.08) rotateX(0deg);
    opacity: 1;
  }
  100% {
    transform: scale(1) rotateX(0deg);
    opacity: 1;
  }
}
.cf__hint {
  margin: 0;
  font-size: 0.72rem;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  text-align: center;
  color: var(--c-muted);
}
.tile {
  animation: reveal 0.35s ease-out both;
}
@keyframes reveal {
  from {
    transform: rotateY(90deg);
  }
  to {
    transform: rotateY(0);
  }
}
.pegs {
  background-image: radial-gradient(circle, var(--c-muted) 2px, transparent 3px);
  background-size: 28px 26px;
}
.ball.falling {
  transition:
    top 1.2s cubic-bezier(0.45, 0.05, 0.9, 0.6),
    left 1.2s cubic-bezier(0.3, 1.6, 0.5, 0.8);
}
</style>
