<script setup lang="ts">
/**
 * Roulette at /games/roulette: the 3D wheel (GameStage) in the shared GameShell,
 * with the betting felt in the DOM (across the screen on wide layouts, upright on
 * phones) — every bet is a button,
 * keyboard operable and announced. Without WebGL2 it falls back to Roulette2D.
 *
 * Query: ?still (bare scene, no HUD: lobby captures)  ?t=<seconds> (frozen clock)
 */
import { computed, ref, shallowRef, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ChevronDown, FastForward } from '@lucide/vue'
import Roulette2D from '@/components/fallback/Roulette2D.vue'
import GameStage from '@/components/stage/GameStage.vue'
import ActionButton from '@/components/stage/hud/ActionButton.vue'
import CasinoChip from '@/components/stage/hud/CasinoChip.vue'
import GameShell from '@/components/stage/hud/GameShell.vue'
import ResultBanner from '@/components/stage/hud/ResultBanner.vue'
import { tap } from '@/components/stage/hud/shell'
import { clockText } from '@/lib/clock'
import {
  betByKey,
  betsOfKind,
  CHIPS,
  COMBINATION_KINDS,
  columnKey,
  dozenKey,
  evenMoneyKey,
  feltColumn,
  feltRow,
  MAX_BET,
  pocketColor,
  pocketKey,
  straightKey,
  WIN_TIERS,
  type BetKind,
  type Pocket,
} from '@/shared/roulette/config'
import { useRouletteStore } from '@/stores/roulette'
import { useSessionStore } from '@/stores/session'
import type { GameScene } from '@/three/core/types'
import type { RouletteScene } from '@/three/games/roulette'

const game = useRouletteStore()
const session = useSessionStore()
const route = useRoute()
const still = route.query.still !== undefined
const frozenTime = computed(() => {
  const value = Number(route.query.t)
  return route.query.t !== undefined && Number.isFinite(value) ? value : null
})
const drawer = ref(false)
const showCombos = ref(false)
function toggleCombos() {
  showCombos.value = !showCombos.value
  tap()
}

const format = (value: number) => value.toLocaleString('en-US')
const pocketName = (pocket: Pocket) => pocketKey(pocket)
const players = computed(() => new Set(game.bets.map((bet) => bet.userId)).size)
const yourStake = (key: string) => game.spotBets.get(key)?.yours ?? 0
const pays = (key: string) => `${betByKey(key)!.totalReturn - 1}:1`
const label = (key: string) => betByKey(key)!.label
const selectionLine = computed(() => `${label(game.selectedBet)} · ${pays(game.selectedBet)}`)

// ---- 3D stage
const factory = () => import('@/three/games/roulette').then((m) => m.createScene)
const scene = shallowRef<RouletteScene | null>(null)
const insets = ref({ top: 0, bottom: 0 })
function onInsets(next: { top: number; bottom: number }) {
  insets.value = next
  scene.value?.setInsets(next)
}
function onReady(next: GameScene) {
  const ready = next as RouletteScene
  scene.value = ready
  ready.setInsets(still ? { top: 0, bottom: 0 } : insets.value)
  if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__roulette = { scene: next, game }
}

// ---- HUD
const phaseLabel = computed(() => {
  switch (game.phase) {
    case 'betting':
      return game.bettingOpen ? 'Bets open' : 'Next round'
    case 'spinning':
      return 'Ball in play'
    default:
      return 'Paying out'
  }
})

/** Never names a result before the presentation has shown it. */
const status = computed(() => {
  if (limitSpot.value) return `Limit is ${format(MAX_BET)} chips on one spot.`
  const result = game.lastResult
  if (game.phase !== 'betting') {
    if (game.phase === 'spinning' || !game.round) return 'The wheel is turning. Bets are closed.'
    return `Ball on ${pocketName(game.round.winningPocket)}.`
  }
  if (!result) return game.bettingOpen ? 'Place your bets.' : 'Bets open with the next round.'
  const parts = [`Ball on ${pocketName(result.winningPocket)}.`]
  if (result.won > 0) parts.push(`You won ${format(result.won)} chips at ${result.multiplier}×.`)
  else parts.push('No winning chips for you this round.')
  return parts.join(' ')
})

const dismissed = ref(false)
watch(
  () => game.spinning,
  (spinning) => {
    if (spinning) dismissed.value = false
  },
)
const bannerTier = computed(() => {
  const result = game.lastResult
  if (game.spinning || dismissed.value || !result?.won) return null
  return result.multiplier >= WIN_TIERS.huge ? 'huge' : result.multiplier >= WIN_TIERS.big ? 'big' : null
})

// ---- Betting
const CHIP_VALUES: readonly number[] = CHIPS
function chooseChip(value: number) {
  game.betAmount = value
  tap()
}
/** Set when a tap was refused because the spot is full; cleared by the next bet or spin. */
const limitSpot = ref<string | null>(null)
function bet(key: string) {
  const placed = game.placeBet(key)
  limitSpot.value = !placed && yourStake(key) + game.betAmount > MAX_BET ? key : null
  if (placed) tap('chip-place')
}
watch(
  () => game.spinning,
  () => (limitSpot.value = null),
)
const short = computed(() => game.betAmount > session.spendable)
const history = computed(() => game.history.slice(0, 8))
const historyLabel = computed(() => `Recent results: ${history.value.map(pocketName).join(', ')}`)

// ---- The felt
const NUMBERS = Array.from({ length: 36 }, (_, index) => index + 1)
const ZERO_SPOTS = [
  { key: straightKey(0), name: '0', class: 'rv-cell--z0' },
  { key: 'SPLIT:0·00', name: '0·00', class: 'rv-cell--zsplit' },
  { key: straightKey('00'), name: '00', class: 'rv-cell--z00' },
]
const DOZEN_NAMES = ['1st 12', '2nd 12', '3rd 12']
const OUTSIDE = ['1–18', 'Even', 'Red', 'Black', 'Odd', '19–36'].map(evenMoneyKey)
const combinationKind = ref<BetKind>('SPLIT')
const combinationBets = computed(() => betsOfKind(combinationKind.value))
const COMBO_LABEL: Record<BetKind, string> = {
  STRAIGHT: 'Straight',
  SPLIT: 'Splits',
  STREET: 'Streets',
  CORNER: 'Corners',
  FIVE: 'First five',
  LINE: 'Six lines',
  DOZEN: 'Dozens',
  COLUMN: 'Columns',
  EVEN_MONEY: 'Even money',
}
</script>

<template>
  <div v-if="still" class="rv-still">
    <GameStage
      :factory="factory"
      :channel="game.channel"
      :snapshot="game.snapshot"
      :frozen-time="frozenTime ?? 6"
      label="Loading the wheel"
      @ready="onReady"
    />
  </div>
  <GameShell v-else v-model:drawer="drawer" class="rv-table" title="Roulette" drawer-title="How it works" @insets="onInsets">
    <template #stage>
      <div class="rv-stage">
        <GameStage
          :factory="factory"
          :channel="game.channel"
          :snapshot="game.snapshot"
          :frozen-time="frozenTime"
          label="Loading the wheel"
          @ready="onReady"
        >
          <template #fallback>
            <div class="rv-fallback">
              <Roulette2D />
            </div>
          </template>
        </GameStage>
      </div>
    </template>

    <template #info>
      <span v-if="history.length" class="rv-history" role="img" :aria-label="historyLabel">
        <span
          v-for="(pocket, index) in history"
          :key="index"
          class="rv-history__chip tabular"
          :class="`rv-history__chip--${pocketColor(pocket)}`"
          >{{ pocketName(pocket) }}</span
        >
      </span>
    </template>

    <template #status>
      <span class="rv-status">
        <span class="rv-status__phase" :class="{ 'is-live': game.phase === 'betting' }">{{ phaseLabel }}</span>
        <strong
          v-if="game.phase === 'betting' && (game.bettingOpen || game.countdown > 0)"
          class="tabular rv-status__count"
          :class="{ 'is-low': game.countdown <= 5 }"
          >{{ game.countdown < 60 ? `${game.countdown}s` : clockText(game.countdown) }}</strong
        >
        <span class="rv-status__players"><span class="sr-only">Players: </span>{{ players }}<span aria-hidden="true"> in</span></span>
      </span>
    </template>

    <template #banner>
      <ResultBanner
        v-if="bannerTier && game.lastResult"
        :tier="bannerTier"
        :amount="game.lastResult.won"
        :detail="`Pocket ${pocketName(game.lastResult.winningPocket)} · ${game.lastResult.multiplier}×`"
        @dismiss="dismissed = true"
      />
    </template>

    <template #actions>
      <div class="rv-hud">
        <p class="rv-line" :class="{ 'is-win': game.phase === 'betting' && game.lastResult?.won }" aria-live="polite">{{ status }}</p>
        <p v-if="game.problem" class="rv-line rv-line--problem" role="alert">{{ game.problem }}</p>

        <Transition name="rv-fold">
          <div v-show="!game.spinning" class="rv-bet-ui">
            <div class="rv-felt-panel">
              <div class="rv-felt" role="group" aria-label="Roulette betting felt">
                <div class="rv-zero" role="group" aria-label="Zero bets">
                  <button
                    v-for="zero in ZERO_SPOTS"
                    :key="zero.key"
                    type="button"
                    class="rv-cell rv-cell--green rv-cell--zero"
                    :class="[zero.class, { 'is-selected': game.selectedBet === zero.key }]"
                    :disabled="!game.bettingOpen || short"
                    :aria-label="`Bet ${game.betAmount} on ${zero.name}, pays ${pays(zero.key)}`"
                    @click="bet(zero.key)"
                  >
                    <span>{{ zero.name }}</span>
                    <span v-if="yourStake(zero.key)" class="rv-cell__stake tabular">{{ format(yourStake(zero.key)) }}</span>
                  </button>
                </div>

                <div class="rv-numbers" role="group" aria-label="Straight-up number bets">
                  <button
                    v-for="number in NUMBERS"
                    :key="number"
                    type="button"
                    class="rv-cell"
                    :class="[`rv-cell--${pocketColor(number)}`, { 'is-selected': game.selectedBet === straightKey(number) }]"
                    :style="{ '--row': feltRow(number), '--col': feltColumn(number) }"
                    :disabled="!game.bettingOpen || short"
                    :title="`Straight up ${number} · pays ${pays(straightKey(number))}`"
                    :aria-label="`Bet ${game.betAmount} on ${number}, pays ${pays(straightKey(number))}`"
                    @click="bet(straightKey(number))"
                  >
                    <span>{{ number }}</span>
                    <span v-if="yourStake(straightKey(number))" class="rv-cell__stake tabular">{{
                      format(yourStake(straightKey(number)))
                    }}</span>
                  </button>
                </div>

                <div class="rv-dozens" role="group" aria-label="Dozen bets">
                  <button
                    v-for="(name, index) in DOZEN_NAMES"
                    :key="name"
                    type="button"
                    class="rv-cell rv-cell--group"
                    :class="{ 'is-selected': game.selectedBet === dozenKey(index + 1) }"
                    :disabled="!game.bettingOpen || short"
                    @click="bet(dozenKey(index + 1))"
                  >
                    <span>{{ name }}</span>
                    <span class="sr-only">, bet {{ game.betAmount }}, pays {{ pays(dozenKey(index + 1)) }}. </span>
                    <span v-if="yourStake(dozenKey(index + 1))" class="rv-cell__stake tabular">{{
                      format(yourStake(dozenKey(index + 1)))
                    }}</span>
                  </button>
                </div>

                <div class="rv-columns" role="group" aria-label="Column bets">
                  <button
                    v-for="column in 3"
                    :key="column"
                    type="button"
                    class="rv-cell rv-cell--group"
                    :style="{ '--col': column }"
                    :class="{ 'is-selected': game.selectedBet === columnKey(column) }"
                    :disabled="!game.bettingOpen || short"
                    @click="bet(columnKey(column))"
                  >
                    <span>2:1</span>
                    <span class="sr-only">column {{ column }}, bet {{ game.betAmount }}. </span>
                    <span v-if="yourStake(columnKey(column))" class="rv-cell__stake tabular">{{
                      format(yourStake(columnKey(column)))
                    }}</span>
                  </button>
                </div>
              </div>

              <div class="rv-outside" role="group" aria-label="Even-money bets">
                <button
                  v-for="key in OUTSIDE"
                  :key="key"
                  type="button"
                  class="rv-out"
                  :class="[
                    `rv-out--${label(key)
                      .toLowerCase()
                      .replace(/[^a-z]/g, '')}`,
                    { 'is-selected': game.selectedBet === key },
                  ]"
                  :disabled="!game.bettingOpen || short"
                  :aria-label="`Bet ${game.betAmount} on ${label(key)}, pays ${pays(key)}`"
                  @click="bet(key)"
                >
                  <span>{{ label(key) }}</span>
                  <span v-if="yourStake(key)" class="rv-out__stake tabular">{{ format(yourStake(key)) }}</span>
                </button>
              </div>
            </div>

            <div class="rv-more">
              <button type="button" class="rv-more__toggle" :aria-expanded="showCombos" @click="toggleCombos">
                <ChevronDown :size="14" :class="{ 'is-open': showCombos }" />
                <span>Combination bets</span>
                <span class="rv-more__hint">35:1 straight · 17:1 split · 8:1 corner</span>
              </button>
              <div v-if="showCombos" class="rv-combo">
                <div class="rv-combo__tabs" role="tablist" aria-label="More bet types">
                  <button
                    v-for="kind in COMBINATION_KINDS"
                    :key="kind"
                    type="button"
                    role="tab"
                    class="rv-combo__tab"
                    :class="{ 'is-on': combinationKind === kind }"
                    :aria-selected="combinationKind === kind"
                    @click="combinationKind = kind"
                  >
                    {{ COMBO_LABEL[kind] }}
                  </button>
                </div>
                <div class="rv-combo__list" role="tabpanel">
                  <button
                    v-for="combo in combinationBets"
                    :key="combo.key"
                    type="button"
                    class="rv-combo__bet tabular"
                    :class="{ 'is-selected': game.selectedBet === combo.key, 'has-stake': yourStake(combo.key) > 0 }"
                    :disabled="!game.bettingOpen || short"
                    :aria-label="`Bet ${game.betAmount} on ${combo.description}, pays ${pays(combo.key)}`"
                    @click="bet(combo.key)"
                  >
                    {{ combo.label }} <span>{{ pays(combo.key) }}</span>
                  </button>
                </div>
              </div>
            </div>

            <div class="rv-row">
              <div class="rv-chips" role="radiogroup" aria-label="Chip value">
                <button
                  v-for="value in CHIP_VALUES"
                  :key="value"
                  type="button"
                  role="radio"
                  class="rv-chip"
                  :class="{ 'is-on': game.betAmount === value }"
                  :aria-checked="game.betAmount === value"
                  :aria-label="`${value} chips`"
                  :disabled="value > session.spendable"
                  @click="chooseChip(value)"
                >
                  <CasinoChip :value="value" :size="34" />
                </button>
              </div>
              <p class="rv-betline tabular">
                <span class="rv-betline__label">Bet</span>
                <strong>{{ format(game.betAmount) }}</strong>
                <span class="rv-betline__dot" aria-hidden="true">·</span>
                <span>{{ selectionLine }}</span>
              </p>
              <p class="rv-total tabular">
                <span>{{ format(game.yourTotalBet) }} <span class="rv-total__label">yours</span></span>
                <span class="rv-total__label">{{ format(game.totalBets) }} on the felt</span>
              </p>
              <ActionButton v-if="!game.server" variant="primary" round hotkey=" " sound="ui-tap" @click="game.spinNow()"
                >Spin</ActionButton
              >
            </div>
          </div>
        </Transition>

        <div v-if="game.spinning" class="rv-live-row">
          <span class="rv-live-row__text">Bets closed <span aria-hidden="true">·</span> watch the ball</span>
          <ActionButton variant="secondary" round hotkey=" " @click="game.skip()">
            <template #icon><FastForward :size="18" /></template>
            <span class="sr-only">Skip animation</span>
          </ActionButton>
        </div>
      </div>
    </template>

    <template #drawer>
      <h3>The wheel</h3>
      <p>
        An American wheel has 38 pockets: 1–36 in red and black, plus green 0 and 00. Every pocket is equally likely; knowing the order does
        not help.
      </p>
      <h3>Betting</h3>
      <p>
        Pick a chip, then tap a spot on the felt. The tabs under the felt hold splits, streets, corners, six lines and the first five. Bets
        close when the countdown (20 s) runs out and the wheel spins.
      </p>
      <h3>Payouts</h3>
      <ul>
        <li><strong class="text-ink">Straight up:</strong> one number pays 35 to 1.</li>
        <li><strong class="text-ink">Split:</strong> two numbers pay 17 to 1.</li>
        <li><strong class="text-ink">Street:</strong> three numbers pay 11 to 1; corners pay 8 to 1; six lines pay 5 to 1.</li>
        <li><strong class="text-ink">Dozens and columns:</strong> 12 numbers pay 2 to 1.</li>
        <li><strong class="text-ink">Even money:</strong> red/black, odd/even and low/high pay 1 to 1. Both zeroes lose.</li>
        <li><strong class="text-ink">First five:</strong> 0, 00, 1, 2, 3 pays 6 to 1.</li>
      </ul>
      <h3>House edge</h3>
      <p>Every bet returns 36/38, a 5.26% house edge. The first five returns 35/38 — a 7.89% edge — so it is the one bet to avoid.</p>
      <p>Play chips only. Nothing here is real money.</p>
    </template>
  </GameShell>
</template>

<style scoped>
.rv-still {
  position: fixed;
  inset: 0;
  z-index: 200;
  background: var(--c-stage);
}
.rv-stage {
  position: relative;
  width: 100%;
  height: 100%;
}
.rv-fallback {
  display: grid;
  place-items: center;
  height: 100%;
  overflow: auto;
  padding: calc(var(--hud-top, 0px) + 0.75rem) 0.75rem calc(var(--hud-bottom, 0px) + 0.75rem);
  background: radial-gradient(65% 55% at 50% 40%, color-mix(in srgb, var(--c-felt) 55%, transparent), transparent 72%), var(--c-base);
}

/* ── HUD ─────────────────────────────────────────────────────────────── */
.rv-table :deep(.game-shell__actions) {
  padding-top: 0.8rem;
}
.rv-hud {
  display: grid;
  gap: 0.4rem;
  width: min(100%, 720px);
  min-width: 0;
  margin-inline: auto;
}
.rv-line {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.45rem;
  text-align: center;
  font-size: 0.8125rem;
  color: var(--c-muted);
  min-height: 1.2em;
}
.rv-line::before {
  content: '';
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--c-accent);
  box-shadow: 0 0 8px var(--c-accent);
}
.rv-line.is-win {
  color: var(--c-win);
}

/* The whole felt folds away once betting closes, so the wheel can take the stage. */
.rv-bet-ui {
  display: grid;
  gap: 0.4rem;
  min-width: 0;
  transform-origin: bottom center;
}
.rv-fold-enter-active,
.rv-fold-leave-active {
  transition:
    opacity 260ms ease,
    transform 260ms var(--ease-out-quint);
}
.rv-fold-enter-from,
.rv-fold-leave-to {
  opacity: 0;
  transform: translateY(18px) scale(0.985);
}
.rv-live-row {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.85rem;
  min-height: 2.4rem;
}
.rv-live-row__text {
  font-family: var(--font-sans);
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--c-muted);
}

.rv-history {
  display: inline-flex;
  gap: 0.28rem;
  vertical-align: middle;
}
.rv-history__chip {
  display: inline-grid;
  place-items: center;
  min-width: 1.6rem;
  height: 1.5rem;
  padding: 0 0.2rem;
  border-radius: 4px;
  font-size: 0.6875rem;
  font-weight: 700;
  color: var(--c-ink);
  background: color-mix(in srgb, currentColor 14%, var(--c-surface-2));
  box-shadow: inset 0 0 0 1px color-mix(in srgb, currentColor 45%, transparent);
}
.rv-history__chip--red {
  color: var(--c-lose);
}
.rv-history__chip--black {
  color: var(--c-muted);
}
.rv-history__chip--green {
  color: var(--c-win);
}
.rv-status {
  display: inline-flex;
  align-items: baseline;
  gap: 0.6rem;
  white-space: nowrap;
}
.rv-status__phase {
  text-transform: uppercase;
  letter-spacing: 0.16em;
  font-size: 0.7rem;
  font-weight: 600;
  color: var(--c-muted);
}
.rv-status__phase.is-live {
  color: var(--c-win);
}
.rv-status__count {
  color: var(--c-ink);
}
.rv-status__count.is-low {
  color: var(--c-lose);
}
.rv-status__players {
  color: var(--c-muted);
  font-size: 0.75rem;
}
@media (max-width: 389px) {
  .rv-history__chip:nth-child(n + 3) {
    display: none;
  }
}
@media (max-width: 479px) {
  .rv-status__players,
  .rv-history__chip:nth-child(n + 4) {
    display: none;
  }
}

/* ── felt ────────────────────────────────────────────────────────────── */
.rv-felt-panel {
  padding: 0.45rem;
  border-radius: 10px;
  background:
    radial-gradient(120% 90% at 50% 0%, color-mix(in oklab, var(--c-felt-hi) 55%, transparent), transparent 70%),
    linear-gradient(180deg, color-mix(in oklab, var(--c-felt) 92%, black), var(--c-felt));
  box-shadow:
    inset 0 0 0 1px color-mix(in oklab, var(--c-accent) 35%, transparent),
    inset 0 1px 0 color-mix(in oklab, var(--c-accent-hi) 22%, transparent),
    0 12px 28px -20px rgb(0 0 0 / 0.9);
}
/* Upright by default (phones): zeros on top, dozens down the left, columns below. */
.rv-felt {
  display: grid;
  grid-template-columns: 2.6rem minmax(0, 1fr);
  grid-template-areas:
    '. zero'
    'dozens numbers'
    '. columns';
  gap: 0.14rem;
}
.rv-zero {
  grid-area: zero;
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  gap: 0.12rem;
}
.rv-numbers {
  grid-area: numbers;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.12rem;
}
.rv-numbers > * {
  grid-row: var(--row);
  grid-column: var(--col);
}
.rv-dozens {
  grid-area: dozens;
  display: grid;
  grid-template-rows: repeat(3, 1fr);
  gap: 0.12rem;
}
.rv-dozens span:first-child {
  writing-mode: vertical-rl;
  transform: rotate(180deg);
}
.rv-columns {
  grid-area: columns;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.12rem;
}

/* Across: the casino layout, 3 on the top row, zeros at the left, 2:1 at the right. */
@media (min-width: 768px) {
  .rv-felt {
    grid-template-columns: 3rem minmax(0, 12fr) minmax(2.6rem, 1fr);
    grid-template-areas:
      'zero numbers columns'
      '. dozens .';
  }
  .rv-zero {
    grid-template-columns: none;
    grid-template-rows: 2fr 1fr 2fr;
  }
  .rv-cell--z00 {
    grid-row: 1;
  }
  .rv-cell--zsplit {
    grid-row: 2;
  }
  .rv-cell--z0 {
    grid-row: 3;
  }
  .rv-numbers {
    grid-template-columns: repeat(12, minmax(0, 1fr));
    grid-template-rows: repeat(3, 1fr);
  }
  .rv-numbers > * {
    grid-column: var(--row);
    grid-row: calc(4 - var(--col));
    min-height: 2rem;
  }
  .rv-dozens {
    grid-template-rows: none;
    grid-template-columns: repeat(3, 1fr);
  }
  .rv-dozens span:first-child {
    writing-mode: initial;
    transform: none;
  }
  .rv-columns {
    grid-template-columns: none;
    grid-template-rows: repeat(3, 1fr);
  }
  .rv-columns > * {
    grid-row: calc(4 - var(--col));
  }
}

.rv-cell {
  position: relative;
  display: grid;
  place-items: center;
  min-height: 1.4rem;
  padding: 0.05rem;
  border-radius: 3px;
  font-family: var(--font-sans);
  font-size: 0.82rem;
  font-weight: 600;
  color: var(--c-ink);
  background: color-mix(in oklab, var(--c-surface-2) 92%, black);
  box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.05);
  transition:
    background-color 140ms,
    box-shadow 140ms;
}
.rv-cell--red {
  background: color-mix(in oklab, var(--c-neon-pink) 55%, var(--c-surface-2));
}
.rv-cell--green {
  background: color-mix(in oklab, var(--c-win) 38%, var(--c-surface-2));
}
.rv-cell--zero {
  font-family: var(--font-display);
  font-size: 0.95rem;
}
.rv-cell--zsplit {
  font-size: 0.625rem;
}
.rv-cell--group {
  font-size: 0.6875rem;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  background: color-mix(in oklab, var(--c-accent) 10%, var(--c-felt));
}
.rv-cell__stake,
.rv-out__stake {
  position: absolute;
  right: 1px;
  bottom: 0;
  padding: 0 3px;
  border-radius: 3px 3px 2px 2px;
  font-size: 0.5rem;
  line-height: 1.35;
  color: var(--c-on-accent);
  background: var(--c-accent-hi);
}
.rv-cell:hover:not(:disabled) {
  background: color-mix(in oklab, var(--c-accent) 28%, var(--c-felt));
}
.rv-cell.is-selected {
  background: color-mix(in oklab, var(--c-accent) 24%, var(--c-felt));
  box-shadow:
    inset 0 0 0 1px var(--c-accent-hi),
    0 0 14px -5px var(--c-accent);
}
.rv-cell:active:not(:disabled) {
  transform: translateY(1px);
}

.rv-outside {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 0.2rem;
  margin-top: 0.3rem;
  padding-top: 0.3rem;
  border-top: 1px solid color-mix(in oklab, var(--c-accent) 22%, transparent);
}
.rv-out {
  position: relative;
  display: grid;
  place-items: center;
  min-height: 1.5rem;
  border-radius: 3px;
  font-family: var(--font-sans);
  font-size: 0.6875rem;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--c-ink);
  background: color-mix(in oklab, var(--c-surface-2) 80%, black);
  box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.06);
  transition:
    background-color 140ms,
    box-shadow 140ms;
}
.rv-out--red {
  color: color-mix(in oklab, var(--c-lose) 75%, white);
}
.rv-out--green {
  color: color-mix(in oklab, var(--c-win) 75%, white);
}
.rv-out:hover:not(:disabled) {
  background: color-mix(in oklab, var(--c-accent) 22%, var(--c-felt));
}
.rv-out.is-selected {
  background: color-mix(in oklab, var(--c-accent) 22%, var(--c-felt));
  box-shadow:
    inset 0 0 0 1px var(--c-accent-hi),
    0 0 12px -5px var(--c-accent);
}

.rv-cell:focus-visible,
.rv-out:focus-visible,
.rv-combo__bet:focus-visible,
.rv-combo__tab:focus-visible,
.rv-more__toggle:focus-visible {
  outline: 2px solid var(--c-focus);
  outline-offset: 1px;
}
.rv-cell:disabled,
.rv-out:disabled,
.rv-combo__bet:disabled {
  opacity: 0.72;
  cursor: default;
}

/* ── more bets (collapsed by default so the wheel keeps the stage) ──── */
.rv-more {
  min-width: 0;
}
.rv-more__toggle {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.15rem 0.1rem;
  font-family: var(--font-sans);
  font-size: 0.6875rem;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--c-muted);
}
.rv-more__toggle svg {
  transition: transform 160ms ease;
}
.rv-more__toggle svg.is-open {
  transform: rotate(180deg);
}
.rv-more__toggle:hover {
  color: var(--c-ink);
}
.rv-more__hint {
  font-weight: 400;
  text-transform: none;
  letter-spacing: 0;
  opacity: 0.65;
}
.rv-combo {
  display: grid;
  gap: 0.25rem;
  margin-top: 0.2rem;
}
.rv-combo__tabs {
  display: flex;
  gap: 0.25rem;
  overflow-x: auto;
  min-width: 0;
  padding-bottom: 0.2rem;
}
.rv-combo__tab {
  flex: none;
  padding: 0.15rem 0.5rem;
  border-radius: 999px;
  font-size: 0.625rem;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--c-muted);
  background: var(--c-surface-2);
}
.rv-combo__tab.is-on {
  color: var(--c-ink);
  background: var(--c-surface-3);
  box-shadow: inset 0 0 0 1px var(--c-accent);
}
.rv-combo__list {
  display: flex;
  gap: 0.25rem;
  overflow-x: auto;
  padding-bottom: 0.15rem;
  scrollbar-width: thin;
}
.rv-combo__bet {
  flex: none;
  display: inline-flex;
  gap: 0.35rem;
  align-items: baseline;
  padding: 0.14rem 0.45rem;
  border-radius: 4px;
  font-size: 0.6875rem;
  color: var(--c-ink);
  background: var(--c-surface-2);
  box-shadow: inset 0 0 0 1px var(--c-line);
}
.rv-combo__bet span {
  font-size: 0.5625rem;
  color: var(--c-accent);
}
.rv-combo__bet.is-selected {
  box-shadow: inset 0 0 0 1px var(--c-accent-hi);
}
.rv-combo__bet.has-stake {
  background: color-mix(in srgb, var(--c-accent) 18%, var(--c-surface-2));
}

/* ── controls ────────────────────────────────────────────────────────── */
.rv-row {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.6rem 1rem;
  flex-wrap: wrap;
  min-width: 0;
}
.rv-chips {
  display: inline-flex;
  gap: 0.3rem;
}
.rv-chip {
  border-radius: 999px;
  transition:
    transform 140ms,
    box-shadow 140ms;
}
.rv-chip.is-on {
  transform: translateY(-3px);
  box-shadow:
    0 0 0 2px var(--c-accent),
    0 0 14px -4px var(--c-accent);
}
.rv-chip:focus-visible {
  outline: 2px solid var(--c-focus);
  outline-offset: 3px;
}
.rv-chip:disabled {
  opacity: 0.4;
}
.rv-betline {
  display: inline-flex;
  align-items: baseline;
  gap: 0.35rem;
  font-size: 0.75rem;
  color: var(--c-muted);
  white-space: nowrap;
}
.rv-betline strong {
  font-size: 0.9375rem;
  color: var(--c-accent-hi);
}
.rv-betline__label {
  font-size: 0.625rem;
  letter-spacing: 0.14em;
  text-transform: uppercase;
}
.rv-betline__dot {
  color: var(--c-accent);
}
.rv-total {
  display: grid;
  font-size: 0.75rem;
  font-weight: 600;
  line-height: 1.3;
  white-space: nowrap;
}
.rv-total__label {
  font-weight: 400;
  color: var(--c-muted);
  font-size: 0.6875rem;
}
@media (max-width: 560px) {
  .rv-felt {
    grid-template-columns: 2.2rem minmax(0, 1fr);
    gap: 0.12rem;
  }
  .rv-more__hint,
  .rv-total {
    display: none;
  }
  .rv-chip :deep(svg) {
    width: 30px;
    height: 30px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .rv-cell,
  .rv-chip,
  .rv-more__toggle svg,
  .rv-fold-enter-active,
  .rv-fold-leave-active {
    transition: none;
  }
}
.rv-line.rv-line--problem {
  color: var(--c-lose);
}
</style>
