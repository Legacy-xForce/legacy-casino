<script setup lang="ts">
/**
 * Esqueleto Explosivo — the 2D board: the WebGL2-less path and the reference the 3D
 * scene is compared against. It draws exactly what the store's events say; it never
 * decides anything. Short CSS motion, skippable, and a cross-fade only under
 * prefers-reduced-motion. Decorative (aria-hidden): the view announces results.
 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { sfx, type SfxName } from '@/audio'
import { cascadeRate, cascadeShout } from '@/audio/cascade'
import type { Grid, Position, SpinEvent, SymbolId } from '@/shared/explosivo'
import { EXPLOSIVO_CONFIG, ladderFor } from '@/shared/explosivo/config'
import { paintVillage, VILLAGE_ASPECT } from '@/shared/explosivo/villageArt'
import type { PlayOptions } from '@/shared/stage'
import { useExplosivoStore } from '@/stores/explosivo'
import ExplosivoSymbol from './explosivo/ExplosivoSymbol.vue'
import SkeletonBand from './explosivo/SkeletonBand.vue'
import { prefersReducedMotion, wait } from './present'

type Phase = 'rest' | 'win' | 'pop' | 'spawn' | 'scatter' | 'fuse' | 'blown'
interface Tile {
  id: number
  symbol: SymbolId
  col: number
  row: number
  phase: Phase
  /** Place without a transition (entering tiles start above the board). */
  instant: boolean
  /** Per-tile transition delay in ms. */
  delay: number
}

const game = useExplosivoStore()
const tiles = ref<Tile[]>([])
const fading = ref(false)
/** Columns whose musicians are playing flat out. */
const playing = ref<number[]>([])
const ALL_COLUMNS = [0, 1, 2, 3, 4]
const callout = ref<{ x: number; y: number; win: number; multiplier: number; key: number } | null>(null)
let nextId = 1

/** The multiplier numbers in front of the barrels. */
const ladder = computed(() => (game.shown.free ? ladderFor(game.shown.level) : EXPLOSIVO_CONFIG.ladder))
const step = computed(() => Math.min(game.shown.ladderIndex, ladder.value.length - 1))
const village = ref<HTMLCanvasElement | null>(null)

const format = (value: number) => value.toLocaleString('en-US')
const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))

function fromGrid(grid: Grid, rowOffset = 0, instant = true): Tile[] {
  return grid.flatMap((column, col) =>
    column.map((symbol, row) => ({ id: nextId++, symbol, col, row: row + rowOffset, phase: 'rest' as Phase, instant, delay: 0 })),
  )
}

/** Jump to the store's resting state with nothing moving. */
function sync() {
  tiles.value = fromGrid(game.snapshot.grid)
  callout.value = null
  fading.value = false
  playing.value = []
}

const at = (cell: Position) =>
  tiles.value.find((tile) => tile.col === cell.col && tile.row === cell.row && tile.phase !== 'pop' && tile.phase !== 'blown')
function sound(name: SfxName, options?: Parameters<typeof sfx.play>[1]) {
  sfx.play(name, options)
}

async function present(event: SpinEvent, { signal }: PlayOptions) {
  signal.addEventListener('abort', sync, { once: true })
  const still = prefersReducedMotion()
  const pause = (ms: number, reduced = 0) => wait(still ? reduced : ms, signal)
  try {
    switch (event.type) {
      case 'SPIN_START': {
        callout.value = null
        playing.value = []
        if (still) {
          fading.value = true
          await pause(0, 120)
          tiles.value = fromGrid(event.grid)
          fading.value = false
          await pause(0, 160)
          break
        }
        // Old tiles fall out, the new grid drops in column by column.
        for (const tile of tiles.value) {
          tile.instant = false
          tile.delay = tile.col * 35
          tile.row += 6
        }
        await pause(220)
        if (signal.aborted) break
        tiles.value = fromGrid(event.grid, -6)
        tiles.value.forEach((tile) => (tile.delay = tile.col * 45))
        await nextTick()
        await frame()
        if (signal.aborted) break
        for (const tile of tiles.value) {
          tile.instant = false
          tile.row += 6
        }
        await pause(330)
        sound('tile-drop', { volume: 0.8 })
        await pause(200)
        break
      }

      case 'CASCADE': {
        const cells = event.clusters.flatMap((cluster) => cluster.cells)
        for (const cell of cells) {
          const tile = at(cell)
          if (tile) tile.phase = 'win'
        }
        const x = cells.reduce((sum, cell) => sum + cell.col, 0) / cells.length
        const y = cells.reduce((sum, cell) => sum + cell.row, 0) / cells.length
        callout.value = { x, y, win: event.win, multiplier: event.multiplier, key: event.stepIndex + event.spinIndex * 100 }
        playing.value = [...new Set(cells.map((cell) => cell.col))]
        const rate = cascadeRate(event.stepIndex)
        sound('skull-burst', { rate })
        if (event.clusters.some((cluster) => cluster.symbol === 'calavera')) sound('skull-chorus', { rate })
        sound(cascadeShout(event.stepIndex))
        await pause(480, 380)
        for (const cell of event.removed) {
          const tile = at(cell)
          if (tile) {
            tile.instant = still
            tile.phase = 'pop'
          }
        }
        await pause(200, 0)
        break
      }

      case 'WILD': {
        for (const cell of event.positions) {
          tiles.value = tiles.value.filter((tile) => !(tile.col === cell.col && tile.row === cell.row))
          tiles.value.push({ id: nextId++, symbol: 'wild', col: cell.col, row: cell.row, phase: 'spawn', instant: still, delay: 0 })
        }
        playing.value = event.positions.map((cell) => cell.col)
        sound('tile-flip', { rate: 0.72 })
        await pause(420, 200)
        for (const tile of tiles.value) if (tile.phase === 'spawn') tile.phase = 'rest'
        break
      }

      case 'BLAST': {
        callout.value = null
        for (const cell of event.positions) {
          const tile = at(cell)
          if (tile) tile.phase = 'fuse'
        }
        playing.value = [...new Set(event.removed.map((cell) => cell.col))]
        sound('tile-flip', { rate: 1.5 })
        await pause(460, 300)
        if (signal.aborted) break
        sound('wild-boom')
        sound('voice-ay')
        for (const cell of event.removed) {
          const tile = at(cell)
          if (tile) {
            tile.instant = still
            tile.phase = 'blown'
          }
        }
        await pause(320, 0)
        break
      }

      case 'UPGRADE': {
        // The view shows the banner over either board.
        playing.value = ALL_COLUMNS
        sound('multiplier-up', { rate: 1.2 })
        sound('voice-ayayay')
        await pause(2000, 1400)
        playing.value = []
        break
      }

      case 'DROP': {
        callout.value = null
        playing.value = []
        tiles.value = tiles.value.filter((tile) => tile.phase !== 'pop' && tile.phase !== 'blown')
        for (const tile of tiles.value) tile.phase = 'rest'
        const moving = event.falls.map((fall) => ({ fall, tile: at({ col: fall.col, row: fall.fromRow }) }))
        for (const { fall, tile } of moving) {
          if (!tile) continue
          tile.instant = still
          tile.delay = 0
          tile.row = fall.toRow
        }
        const entering = event.entries.map((entry) => ({
          id: nextId++,
          symbol: entry.symbol,
          col: entry.col,
          row: still ? entry.toRow : entry.fromRow,
          phase: 'rest' as Phase,
          instant: true,
          delay: 0,
        }))
        tiles.value.push(...entering)
        if (!still) {
          await nextTick()
          await frame()
          if (signal.aborted) break
          const added = new Set(entering.map((tile) => tile.id))
          event.entries.forEach((entry) => {
            const tile = tiles.value.find((t) => added.has(t.id) && t.col === entry.col && t.row === entry.fromRow)
            if (!tile) return
            tile.instant = false
            tile.delay = 40
            tile.row = entry.toRow
          })
        }
        await pause(330, 60)
        sound('tile-drop', { volume: 0.6 })
        if (event.ladderIndex > 0) sound('multiplier-up', { rate: 1 + event.ladderIndex * 0.06 })
        await pause(120, 0)
        break
      }

      case 'FREE_SPINS': {
        for (const cell of event.scatters) {
          const tile = at(cell)
          if (tile) tile.phase = 'scatter'
        }
        // The view announces the award over either board.
        playing.value = ALL_COLUMNS
        sound('free-spins')
        await pause(700, 500)
        if (signal.aborted) break
        sound('voice-ayayay')
        await pause(1500, 1100)
        playing.value = []
        for (const tile of tiles.value) if (tile.phase === 'scatter') tile.phase = 'rest'
        break
      }

      case 'RESULT': {
        callout.value = null
        playing.value = []
        if (!event.roundComplete) {
          await pause(event.win > 0 ? 450 : 250, 120)
          break
        }
        if (event.roundWin > 0) {
          const name: SfxName = event.tier === 'huge' ? 'win-huge' : event.tier === 'big' ? 'win-big' : 'win-small'
          sound(name)
          if (event.tier === 'huge') sound('voice-laugh')
          else if (event.tier === 'big') sound('voice-ajua')
          playing.value = ALL_COLUMNS
          await pause(event.tier === 'small' ? 300 : 900, 150)
          playing.value = []
        }
        break
      }
    }
  } finally {
    signal.removeEventListener('abort', sync)
  }
}

let detach: (() => void) | null = null
onMounted(() => {
  const canvas = village.value
  const context = canvas?.getContext('2d')
  if (canvas && context) paintVillage(context, canvas.width, canvas.height)
  sync()
  detach = game.channel.attach(present)
})
onUnmounted(() => {
  // Detaching skips whatever is queued, so the store reveals the round at once.
  detach?.()
  detach = null
})
// A new opening grid while idle (e.g. hot reload) is drawn directly.
watch(
  () => game.snapshot.grid,
  () => {
    if (!game.presenting) sync()
  },
)
</script>

<template>
  <div class="ex-board" :class="{ 'ex-board--free': game.shown.free, 'ex-board--fading': fading }" aria-hidden="true">
    <canvas ref="village" class="ex-board__village" width="640" :height="Math.round(640 / VILLAGE_ASPECT)" />
    <div class="ex-board__frame">
      <div class="ex-board__grid">
        <div
          v-for="tile in tiles"
          :key="tile.id"
          class="ex-tile"
          :class="[`is-${tile.phase}`, { 'is-instant': tile.instant }, `ex-sym--${tile.symbol}`]"
          :style="{ '--col': tile.col, '--row': tile.row, '--delay': `${tile.delay}ms`, zIndex: Math.max(0, tile.row + 6) }"
        >
          <div class="ex-tile__face">
            <ExplosivoSymbol :symbol="tile.symbol" />
          </div>
        </div>

        <div v-if="callout" :key="callout.key" class="ex-callout" :style="{ '--x': callout.x, '--y': callout.y }">
          <span class="ex-callout__win tabular">+{{ format(callout.win) }}</span>
          <span v-if="callout.multiplier > 1" class="ex-callout__mult tabular">×{{ callout.multiplier }}</span>
        </div>
      </div>
    </div>
    <div class="ex-board__band">
      <SkeletonBand :playing="playing" />
    </div>
    <ol class="ex-ladder" :class="{ 'ex-ladder--long': ladder[ladder.length - 1]! >= 128 }">
      <li
        v-for="(value, i) in ladder"
        :key="`${i}-${value}`"
        class="ex-ladder__step tabular"
        :class="{ 'is-live': i === step, 'is-past': i < step }"
      >
        ×{{ value }}
      </li>
    </ol>
  </div>
</template>

<style scoped>
.ex-board {
  --tile: calc(100% / 5);
  --fall-ms: 330ms;
  position: relative;
  isolation: isolate;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  padding: 2.4%;
  overflow: hidden;
  border-radius: 22px;
  container-type: inline-size;
  box-shadow:
    0 0 0 3px var(--c-accent-lo),
    0 30px 80px -30px rgb(240 138 23 / 0.35),
    0 12px 40px rgb(0 0 0 / 0.6);
  transition:
    box-shadow 400ms ease,
    opacity 120ms linear;
}
.ex-board--free {
  box-shadow:
    0 0 0 3px var(--c-accent-hi),
    0 30px 90px -30px rgb(226 51 122 / 0.5),
    0 12px 40px rgb(0 0 0 / 0.6);
}
.ex-board__village {
  position: absolute;
  inset: 0;
  z-index: -1;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.ex-board--fading .ex-board__grid {
  opacity: 0.15;
}
.ex-board__frame {
  position: relative;
  z-index: 1;
  flex: none;
  width: 100%;
  aspect-ratio: 1;
}
.ex-board__band {
  flex: 1;
  min-height: 0;
}
.ex-board__grid {
  position: relative;
  width: 100%;
  height: 100%;
  /* Falling skulls are clipped at the board, but the outer ones may overhang sideways. */
  clip-path: inset(0 -3%);
  transition: opacity 120ms linear;
}

.ex-ladder {
  position: absolute;
  inset: auto 2.4% 1.2% 2.4%;
  z-index: 2;
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin: 0;
  padding: 0;
  list-style: none;
}
.ex-ladder__step {
  font-size: 6.4cqw;
  font-style: italic;
  font-weight: 800;
  line-height: 1;
  color: var(--c-neon-cyan);
  opacity: 0.75;
  paint-order: stroke;
  -webkit-text-stroke: 0.22em #0a1f7a;
  transition:
    transform 220ms ease-out,
    opacity 220ms;
}
.ex-ladder--long .ex-ladder__step {
  font-size: 4.4cqw;
}
.ex-ladder__step.is-past {
  opacity: 0.9;
}
.ex-ladder__step.is-live {
  transform: scale(1.5);
  transform-origin: 50% 100%;
  color: var(--c-neon-ink);
  opacity: 1;
  text-shadow: 0 0 0.5em var(--c-neon-cyan);
}

.ex-tile {
  position: absolute;
  left: 0;
  top: 0;
  width: var(--tile);
  height: var(--tile);
  transform: translate(calc(var(--col) * 100%), calc(var(--row) * 100%));
  transition: transform var(--fall-ms) cubic-bezier(0.33, 0, 0.2, 1.12) var(--delay);
  will-change: transform;
}
.ex-tile.is-instant {
  transition: none;
}
/* The skulls stand free, a touch larger than their cell so the columns stack. */
.ex-tile__face {
  width: 110%;
  height: 110%;
  margin: -5%;
  filter: drop-shadow(0 2px 3px rgb(6 0 20 / 0.5));
  transition:
    transform 220ms ease-out,
    opacity 200ms ease-out,
    filter 300ms ease-out;
}
.ex-tile.is-win .ex-tile__face {
  transform: scale(1.1);
  filter: brightness(1.12) drop-shadow(0 0 6px #fff) drop-shadow(0 0 14px var(--c-neon-cyan));
}
.ex-tile.is-scatter .ex-tile__face {
  transform: scale(1.12);
  filter: drop-shadow(0 0 6px #fff) drop-shadow(0 0 14px var(--c-neon-pink));
}
.ex-tile.is-pop .ex-tile__face {
  transform: scale(0.2) rotate(-12deg);
  opacity: 0;
}
.ex-tile.is-fuse .ex-tile__face {
  transform: scale(1.3);
  filter: brightness(1.35) drop-shadow(0 0 10px #fff) drop-shadow(0 0 18px var(--c-gold));
  animation: ex-fuse 120ms linear infinite;
}
.ex-tile.is-blown .ex-tile__face {
  animation: ex-blown 300ms ease-out forwards;
}
@keyframes ex-fuse {
  25% {
    rotate: -7deg;
  }
  75% {
    rotate: 7deg;
  }
}
@keyframes ex-blown {
  35% {
    transform: scale(1.45);
    filter: brightness(2.4) drop-shadow(0 0 20px var(--c-gold));
    opacity: 1;
  }
  100% {
    transform: scale(0.2) rotate(40deg);
    opacity: 0;
  }
}
.ex-tile.is-spawn .ex-tile__face {
  animation: ex-spawn 420ms ease-out;
  filter: brightness(1.2) drop-shadow(0 0 16px var(--c-gold));
}
@keyframes ex-spawn {
  0% {
    transform: scale(0.3);
    opacity: 0;
  }
  60% {
    transform: scale(1.15);
    opacity: 1;
  }
  100% {
    transform: scale(1);
  }
}

.ex-callout {
  position: absolute;
  left: calc((var(--x) + 0.5) * 20%);
  top: calc((var(--y) + 0.5) * 20%);
  z-index: 20;
  display: flex;
  align-items: baseline;
  gap: 0.35em;
  padding: 0.25em 0.6em;
  border-radius: 999px;
  background: rgb(10 5 24 / 0.85);
  box-shadow: inset 0 0 0 1px var(--c-accent);
  transform: translate(-50%, -50%);
  font-weight: 600;
  white-space: nowrap;
  pointer-events: none;
  animation: ex-callout 480ms ease-out;
}
.ex-callout__win {
  color: var(--c-gold);
  font-size: clamp(0.95rem, 2.6vmin, 1.4rem);
}
.ex-callout__mult {
  color: #f08a17;
  font-size: clamp(0.8rem, 2vmin, 1.05rem);
}
@keyframes ex-callout {
  from {
    transform: translate(-50%, -20%);
    opacity: 0;
  }
  to {
    transform: translate(-50%, -50%);
    opacity: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .ex-tile,
  .ex-tile__face,
  .ex-ladder__step {
    transition: none;
  }
  .ex-tile.is-spawn .ex-tile__face,
  .ex-tile.is-fuse .ex-tile__face,
  .ex-callout {
    animation: none;
  }
  .ex-tile.is-blown .ex-tile__face {
    animation: none;
    opacity: 0;
  }
  .ex-board__grid {
    transition: opacity 120ms linear;
  }
}
</style>
