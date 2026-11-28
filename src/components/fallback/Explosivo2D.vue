<script setup lang="ts">
/**
 * Esqueleto Explosivo — the 2D board: the WebGL2-less path and the reference the 3D
 * scene is compared against. It draws exactly what the store's events say; it never
 * decides anything. Short CSS motion, skippable, and a cross-fade only under
 * prefers-reduced-motion. Decorative (aria-hidden): the view announces results.
 */
import { nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { sfx, type SfxName } from '@/audio'
import type { Grid, Position, SpinEvent, SymbolId } from '@/shared/explosivo'
import type { PlayOptions } from '@/shared/stage'
import { useExplosivoStore } from '@/stores/explosivo'
import ExplosivoSymbol from './explosivo/ExplosivoSymbol.vue'
import { prefersReducedMotion, wait } from './present'

type Phase = 'rest' | 'win' | 'pop' | 'spawn' | 'scatter'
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
const callout = ref<{ x: number; y: number; win: number; multiplier: number; key: number } | null>(null)
const banner = ref<{ title: string; detail: string } | null>(null)
let nextId = 1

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
  banner.value = null
  fading.value = false
}

const at = (cell: Position) => tiles.value.find((tile) => tile.col === cell.col && tile.row === cell.row && tile.phase !== 'pop')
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
        banner.value = null
        callout.value = null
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
        const skulls = event.clusters.some((cluster) => cluster.symbol === 'calavera')
        sound(skulls ? 'skull-chorus' : 'cluster-pop', { rate: 1 + Math.min(event.stepIndex, 6) * 0.05 })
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
        sound('wild-boom')
        await pause(420, 200)
        for (const tile of tiles.value) if (tile.phase === 'spawn') tile.phase = 'rest'
        break
      }

      case 'DROP': {
        callout.value = null
        tiles.value = tiles.value.filter((tile) => tile.phase !== 'pop')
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
        banner.value = {
          title: event.retrigger ? `+${event.awarded} free spins` : `${event.awarded} free spins`,
          detail: event.retrigger ? `${event.freeSpinsLeft} to play` : 'The multiplier keeps climbing between spins',
        }
        sound('free-spins')
        await pause(1500, 900)
        banner.value = null
        for (const tile of tiles.value) if (tile.phase === 'scatter') tile.phase = 'rest'
        break
      }

      case 'RESULT': {
        callout.value = null
        if (!event.roundComplete) {
          await pause(event.win > 0 ? 450 : 250, 120)
          break
        }
        if (event.roundWin > 0) {
          const name: SfxName = event.tier === 'huge' ? 'win-huge' : event.tier === 'big' ? 'win-big' : 'win-small'
          sound(name)
          await pause(event.tier === 'small' ? 300 : 900, 150)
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
    <div class="ex-board__frame">
      <div class="ex-board__grid">
        <div
          v-for="tile in tiles"
          :key="tile.id"
          class="ex-tile"
          :class="[`is-${tile.phase}`, { 'is-instant': tile.instant }, `ex-sym--${tile.symbol}`]"
          :style="{ '--col': tile.col, '--row': tile.row, '--delay': `${tile.delay}ms` }"
        >
          <div class="ex-tile__face">
            <ExplosivoSymbol :symbol="tile.symbol" />
          </div>
        </div>

        <div
          v-if="callout"
          :key="callout.key"
          class="ex-callout"
          :style="{ '--x': callout.x, '--y': callout.y }"
        >
          <span class="ex-callout__win tabular">+{{ format(callout.win) }}</span>
          <span v-if="callout.multiplier > 1" class="ex-callout__mult tabular">×{{ callout.multiplier }}</span>
        </div>
      </div>

      <div v-if="banner" class="ex-banner">
        <p class="ex-banner__title">{{ banner.title }}</p>
        <p class="ex-banner__detail">{{ banner.detail }}</p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ex-board {
  --tile: calc(100% / 5);
  --fall-ms: 330ms;
  width: 100%;
  height: 100%;
  padding: 3.2%;
  border-radius: 22px;
  background:
    radial-gradient(120% 80% at 50% 0%, rgb(240 138 23 / 0.22), transparent 60%),
    linear-gradient(180deg, #17110c, #0b0806);
  box-shadow:
    inset 0 0 0 2px #8c6d38,
    inset 0 0 0 5px #120d09,
    inset 0 0 0 6px #d0aa64,
    0 30px 80px -30px rgb(240 138 23 / 0.35),
    0 12px 40px rgb(0 0 0 / 0.6);
  transition: box-shadow 400ms ease, opacity 120ms linear;
}
.ex-board--free {
  background:
    radial-gradient(120% 80% at 50% 0%, rgb(226 51 122 / 0.28), transparent 60%),
    linear-gradient(180deg, #1c0d16, #0b0608);
  box-shadow:
    inset 0 0 0 2px #8c6d38,
    inset 0 0 0 5px #120d09,
    inset 0 0 0 6px #ecd08f,
    0 30px 90px -30px rgb(226 51 122 / 0.5),
    0 12px 40px rgb(0 0 0 / 0.6);
}
.ex-board--fading .ex-board__grid {
  opacity: 0.15;
}
.ex-board__frame {
  position: relative;
  width: 100%;
  height: 100%;
}
.ex-board__grid {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  border-radius: 12px;
  background:
    repeating-linear-gradient(90deg, transparent 0 calc(20% - 1px), rgb(208 170 100 / 0.12) calc(20% - 1px) 20%),
    repeating-linear-gradient(180deg, transparent 0 calc(20% - 1px), rgb(208 170 100 / 0.12) calc(20% - 1px) 20%),
    #0d0a07;
  transition: opacity 120ms linear;
}

.ex-tile {
  position: absolute;
  left: 0;
  top: 0;
  width: var(--tile);
  height: var(--tile);
  padding: 3%;
  transform: translate(calc(var(--col) * 100%), calc(var(--row) * 100%));
  transition: transform var(--fall-ms) cubic-bezier(0.33, 0, 0.2, 1.12) var(--delay);
  will-change: transform;
}
.ex-tile.is-instant {
  transition: none;
}
.ex-tile__face {
  width: 100%;
  height: 100%;
  padding: 7%;
  border-radius: 14%;
  background: radial-gradient(90% 90% at 50% 30%, #2a211a, #15100c);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.06), inset 0 -2px 0 rgb(0 0 0 / 0.5);
  transition:
    transform 220ms ease-out,
    opacity 200ms ease-out,
    box-shadow 300ms ease-out,
    background-color 300ms;
}
.ex-sym--calavera .ex-tile__face,
.ex-sym--guitar .ex-tile__face,
.ex-sym--trumpet .ex-tile__face {
  background: radial-gradient(90% 90% at 50% 30%, #34251a, #18100b);
}
.ex-sym--wild .ex-tile__face {
  background: radial-gradient(90% 90% at 50% 40%, #4a2a10, #1c0f06);
  box-shadow: inset 0 0 0 1.5px #d0aa64;
}
.ex-tile.is-win .ex-tile__face {
  transform: scale(1.06);
  box-shadow:
    inset 0 0 0 2px #ecd08f,
    0 0 22px rgb(240 191 76 / 0.55);
}
.ex-tile.is-scatter .ex-tile__face {
  transform: scale(1.08);
  box-shadow:
    inset 0 0 0 2px #e2337a,
    0 0 24px rgb(226 51 122 / 0.6);
}
.ex-tile.is-pop .ex-tile__face {
  transform: scale(0.2) rotate(-12deg);
  opacity: 0;
}
.ex-tile.is-spawn .ex-tile__face {
  animation: ex-spawn 420ms ease-out;
  box-shadow:
    inset 0 0 0 2px #ffe3a0,
    0 0 30px rgb(255 180 58 / 0.7);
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
  z-index: 2;
  display: flex;
  align-items: baseline;
  gap: 0.35em;
  padding: 0.25em 0.6em;
  border-radius: 999px;
  background: rgb(11 8 6 / 0.85);
  box-shadow: inset 0 0 0 1px #d0aa64;
  transform: translate(-50%, -50%);
  font-weight: 600;
  white-space: nowrap;
  pointer-events: none;
  animation: ex-callout 480ms ease-out;
}
.ex-callout__win {
  color: #ffe3a0;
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

.ex-banner {
  position: absolute;
  inset: 30% 6%;
  z-index: 3;
  display: grid;
  place-content: center;
  gap: 0.3rem;
  border-radius: 16px;
  background: rgb(11 8 6 / 0.88);
  box-shadow:
    inset 0 0 0 2px #e2337a,
    inset 0 0 0 4px #120d09,
    inset 0 0 0 5px #ecd08f;
  text-align: center;
  animation: ex-banner 300ms ease-out;
}
.ex-banner__title {
  font-family: var(--font-display);
  font-size: clamp(1.6rem, 6vmin, 2.8rem);
  font-weight: 600;
  color: #ffe3a0;
}
.ex-banner__detail {
  color: #f2eadb;
  font-size: clamp(0.85rem, 2.2vmin, 1rem);
}
@keyframes ex-banner {
  from {
    opacity: 0;
    transform: scale(0.94);
  }
}

@media (prefers-reduced-motion: reduce) {
  .ex-tile,
  .ex-tile__face {
    transition: none;
  }
  .ex-tile.is-spawn .ex-tile__face,
  .ex-callout,
  .ex-banner {
    animation: none;
  }
  .ex-board__grid {
    transition: opacity 120ms linear;
  }
}
</style>
