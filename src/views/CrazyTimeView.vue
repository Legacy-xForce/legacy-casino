<script setup lang="ts">
import tokens from '@/shared/tokens.json'
/**
 * Crazy Time at /games/crazy-time: the 3D studio wheel (GameStage) in the shared
 * GameShell, in the lobby's retrowave dress (neon tokens, Jost capitals, scoped here).
 * Bet spots, chips, countdown, history and the result sentence stay in the DOM.
 * Bonus rounds play as neon DOM boards over the stage (CrazyTime2D in overlay mode,
 * fed by the scene); without WebGL the whole game falls back to CrazyTime2D.
 *
 * Query: ?still (bare scene, no HUD: lobby captures)  ?t=<seconds> (frozen clock)
 */
import { computed, defineAsyncComponent, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useRoute } from 'vue-router'
import { FastForward } from '@lucide/vue'
import Avatar from '@/components/Avatar.vue'
import CrazyTime2D from '@/components/fallback/CrazyTime2D.vue'
import CashHuntPicker from '@/components/stage/CashHuntPicker.vue'
import GameStage from '@/components/stage/GameStage.vue'
import ActionButton from '@/components/stage/hud/ActionButton.vue'
import CasinoChip from '@/components/stage/hud/CasinoChip.vue'
import GameShell from '@/components/stage/hud/GameShell.vue'
import ResultBanner from '@/components/stage/hud/ResultBanner.vue'
import { tap } from '@/components/stage/hud/shell'
import { clockText } from '@/lib/clock'
import { getUser } from '@/mock/data'
import { MAX_MULTIPLIER, spotConfig, TIMING, WIN_TIERS, type CrazySpot } from '@/shared/crazytime/config'
import type { CrazyEvent } from '@/shared/crazytime/events'
import type { PlayOptions } from '@/shared/stage'
import { useCrazyTimeStore } from '@/stores/crazyTime'
import { useSessionStore } from '@/stores/session'
import type { GameScene } from '@/three/core/types'
import type { CrazyTimeScene } from '@/three/games/crazytime'

/** Development builds only: force a result to watch its animation. */
const DebugPanel = import.meta.env.DEV ? defineAsyncComponent(() => import('@/components/stage/CrazyDebugPanel.vue')) : null

const game = useCrazyTimeStore()
const session = useSessionStore()
const route = useRoute()
const still = route.query.still !== undefined
const frozenTime = computed(() => {
  const value = Number(route.query.t)
  return route.query.t !== undefined && Number.isFinite(value) ? value : null
})
const drawer = ref(false)

const format = (value: number) => value.toLocaleString('en-US')
const spotName = (spot: CrazySpot) => spotConfig(spot).label
const players = computed(() => new Set(game.bets.map((bet) => bet.userId)).size)

// ---- 3D stage
const factory = () => import('@/three/games/crazytime').then((m) => m.createScene)
/** Bonus rooms the 3D scene draws itself. */
const STAGED_ROOMS = ['COIN_FLIP', 'CASH_HUNT', 'PACHINKO', 'CRAZY_TIME'] as const
const staged = computed(
  () => game.phase.startsWith('bonus') && !!game.round && (STAGED_ROOMS as readonly string[]).includes(game.round.winningSpot),
)
const stageRef = ref<InstanceType<typeof GameStage> | null>(null)
const overlayRef = ref<InstanceType<typeof CrazyTime2D> | null>(null)
const scene = shallowRef<CrazyTimeScene | null>(null)
const insets = ref({ top: 0, bottom: 0 })
function onInsets(next: { top: number; bottom: number }) {
  insets.value = next
  scene.value?.setInsets(next)
}
function onReady(next: GameScene) {
  const ready = next as CrazyTimeScene
  scene.value = ready
  ready.setInsets(still ? { top: 0, bottom: 0 } : insets.value)
  if (still) ready.setShot('hero')
  ready.setDom({
    present: (event: CrazyEvent, options: PlayOptions) => overlayRef.value?.present(event, options) ?? Promise.resolve(),
    sync: () => overlayRef.value?.sync(),
  })
  if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__crazy = { stage: stageRef.value?.stage, scene: next, game }
}

// ---- Popups pinned over the wheel (decorative; the sentence below is what is announced).
const popup = ref<{ at: 'winner' | 'top-slot'; text: string; sub?: string; color: string; key: number } | null>(null)
let popupTimer: number | undefined
function onCue(cue: { type: string; [key: string]: unknown }) {
  if (cue.type === 'land') {
    const config = spotConfig(cue.spot as CrazySpot)
    popup.value = { at: 'winner', text: config.multiplier ? `${config.multiplier}:1` : config.label, color: config.color, key: Date.now() }
  } else if (cue.type === 'top-slot' && cue.applies) {
    popup.value = { at: 'top-slot', text: `${cue.multiplier}×`, sub: 'Top slot', color: tokens.data.popupGold, key: Date.now() }
  } else return
  window.clearTimeout(popupTimer)
  popupTimer = window.setTimeout(() => (popup.value = null), 1700)
}
onBeforeUnmount(() => window.clearTimeout(popupTimer))

// ---- HUD state
const phaseLabel = computed(() => {
  switch (game.phase) {
    case 'betting':
      return game.bettingOpen ? 'Bets open' : 'Next round'
    case 'spinning':
      return 'Spinning'
    case 'top-slot':
      return 'Top slot'
    case 'bonus-pick':
      return 'Pick now'
    case 'payout':
      return 'Paying out'
    default:
      return 'Bonus round'
  }
})

/** Never names a result before the presentation has shown it. */
const status = computed(() => {
  const result = game.lastResult
  if (game.phase !== 'betting') {
    if (game.phase === 'spinning' || !game.round) return 'The wheel is spinning. Bets are closed.'
    return `Wheel landed on ${spotName(game.round.winningSpot)}.`
  }
  if (!result) return game.bettingOpen ? 'Place your bets.' : 'Bets open with the next round.'
  const parts = [`${spotName(result.winningSpot)}${result.multiplier === null ? '' : ` at ${result.multiplier}×`}.`]
  if (result.topSlotApplies) parts.push(`Top slot ${result.topSlot.multiplier}× applied.`)
  if (result.pick !== null) {
    const what = typeof result.pick === 'number' ? `tile ${result.pick + 1}` : `the ${result.pick} flapper`
    parts.push(`${result.pickedByDefault ? 'Drawn for you' : 'You picked'}: ${what}.`)
  }
  parts.push(result.won ? `You won ${format(result.won)} chips.` : 'No winning chips for you this round.')
  if (result.capped) parts.push(`Capped at ${format(MAX_MULTIPLIER)}×.`)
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
  if (game.spinning || dismissed.value || !result?.won || result.multiplier === null) return null
  return result.multiplier >= WIN_TIERS.huge ? 'huge' : result.multiplier >= WIN_TIERS.big ? 'big' : null
})

// ---- Betting
const CHIPS = [10, 50, 100, 500, 1000]
function chooseChip(value: number) {
  game.betAmount = value
  tap()
}
function bet(spot: CrazySpot) {
  game.selectedSpot = spot
  if (game.placeBet(spot, game.betAmount)) tap('chip-place')
}
const short = computed(() => game.betAmount > session.spendable)
const history = computed(() => game.history.slice(0, 8))
const historyLabel = computed(() => `Recent results: ${history.value.map(spotName).join(', ')}`)
</script>

<template>
  <div v-if="still" class="ct-still">
    <GameStage
      ref="stageRef"
      :factory="factory"
      :channel="game.channel"
      :snapshot="game.snapshot"
      :frozen-time="frozenTime ?? 6"
      label="Loading the studio"
      @ready="onReady"
    />
  </div>
  <GameShell v-else v-model:drawer="drawer" class="neon-dress ct-neon" title="Crazy Time" drawer-title="How it works" @insets="onInsets">
    <template #stage>
      <div class="ct-stage">
        <GameStage
          ref="stageRef"
          :factory="factory"
          :channel="game.channel"
          :snapshot="game.snapshot"
          :frozen-time="frozenTime"
          label="Loading the studio"
          @ready="onReady"
          @cue="onCue"
        >
          <template #fallback>
            <div class="ct-fallback">
              <div class="ct-fallback__board">
                <CrazyTime2D />
              </div>
            </div>
          </template>
          <template #overlay="{ anchors }">
            <CashHuntPicker v-if="game.pick?.open && game.pick.canPick && game.pick.kind === 'CASH_HUNT'" :anchors="anchors" />
          </template>
          <template #anchor="{ anchor }">
            <span
              v-if="popup && anchor.id === popup.at"
              :key="popup.key"
              class="ct-popup tabular"
              :style="{ '--tint': popup.color }"
              aria-hidden="true"
            >
              <small v-if="popup.sub">{{ popup.sub }}</small>{{ popup.text }}
            </span>
          </template>
        </GameStage>
        <!-- Bonus rounds: neon boards over the stage (picks are made here). -->
        <div v-if="scene" class="ct-overlay" :class="{ 'is-staged': staged }">
          <div class="ct-overlay__board">
            <CrazyTime2D ref="overlayRef" overlay :staged="STAGED_ROOMS" />
          </div>
        </div>
      </div>
    </template>

    <template #info>
      <span v-if="history.length" class="ct-history" role="img" :aria-label="historyLabel">
        <span v-for="(spot, index) in history" :key="index" class="ct-history__chip" :style="{ '--tint': spotConfig(spot).color }">{{
          spotConfig(spot).short
        }}</span>
      </span>
    </template>

    <template v-if="DebugPanel && !game.server" #overlay>
      <component :is="DebugPanel" />
    </template>

    <template #status>
      <span class="ct-status">
        <span class="ct-status__phase" :class="{ 'is-live': game.phase === 'betting' }">{{ phaseLabel }}</span>
        <strong
          v-if="game.phase === 'betting' && (game.bettingOpen || game.countdown > 0)"
          class="tabular ct-status__count"
          :class="{ 'is-low': game.countdown <= 5 }"
          >{{ game.countdown < 60 ? `${game.countdown}s` : clockText(game.countdown) }}</strong
        >
        <span class="ct-status__players"><span class="sr-only">Players: </span>{{ players }}<span aria-hidden="true"> in</span></span>
      </span>
    </template>

    <template #banner>
      <ResultBanner
        v-if="bannerTier && game.lastResult"
        :tier="bannerTier"
        :amount="game.lastResult.won"
        :detail="`${spotName(game.lastResult.winningSpot)} · ${game.lastResult.multiplier}×${game.lastResult.topSlotApplies ? ' with the top slot' : ''}`"
        @dismiss="dismissed = true"
      />
    </template>

    <template #actions>
      <div class="ct-hud">
        <p class="ct-line" :class="{ 'is-win': game.phase === 'betting' && game.lastResult?.won }" aria-live="polite">{{ status }}</p>
        <p v-if="game.problem" class="ct-line ct-line--problem" role="alert">{{ game.problem }}</p>

        <div class="ct-board" role="group" aria-label="Bet spots">
          <button
            v-for="spot in game.spots"
            :key="spot.spot"
            type="button"
            class="ct-spot"
            :class="{ 'is-selected': game.selectedSpot === spot.spot, 'is-bonus': !spot.multiplier }"
            :style="{ '--tint': spot.color }"
            :disabled="!game.bettingOpen || short"
            @click="bet(spot.spot)"
          >
            <span class="sr-only">Bet {{ game.betAmount }} on </span>
            <span class="ct-spot__name">{{ spot.multiplier ? spot.short : spot.label }}</span>
            <span class="ct-spot__pays">
              <template v-if="spot.multiplier"><span class="ct-spot__word">Pays </span>{{ spot.multiplier }}:1</template>
              <template v-else>Bonus</template>
            </span>
            <span class="ct-spot__bets">
              <span class="ct-spot__avatars" aria-hidden="true">
                <Avatar
                  v-for="stake in game.spotBets[spot.spot].stakes.slice(0, 3)"
                  :key="stake.userId"
                  :user="getUser(stake.userId)"
                  size="xs"
                  class="ring-1 ring-black"
                />
              </span>
              <span class="tabular">{{ game.spotBets[spot.spot].total ? format(game.spotBets[spot.spot].total) : '' }}</span>
              <span v-if="game.spotBets[spot.spot].total" class="sr-only">chips on it</span>
              <span v-if="game.spotBets[spot.spot].yours" class="ct-spot__yours tabular"
                >you {{ format(game.spotBets[spot.spot].yours) }}</span
              >
            </span>
          </button>
        </div>

        <div class="ct-row">
          <div class="ct-chips" role="radiogroup" aria-label="Chip value">
            <button
              v-for="value in CHIPS"
              :key="value"
              type="button"
              role="radio"
              class="ct-chip"
              :class="{ 'is-on': game.betAmount === value }"
              :aria-checked="game.betAmount === value"
              :aria-label="`${value} chips`"
              :disabled="value > session.spendable"
              @click="chooseChip(value)"
            >
              <CasinoChip :value="value" :size="40" />
            </button>
          </div>
          <p class="ct-total tabular">
            <span>{{ format(game.totalBets) }} <span class="ct-total__label">on the felt</span></span>
            <span class="ct-total__yours">{{ format(game.yourTotalBet) }} <span class="ct-total__label">yours</span></span>
          </p>
          <ActionButton v-if="!game.server && !game.spinning" variant="primary" round hotkey=" " sound="ui-tap" @click="game.spinNow()"
            >Spin</ActionButton
          >
          <ActionButton v-else-if="game.spinning" variant="secondary" round hotkey=" " @click="game.skip()">
            <template #icon><FastForward :size="20" /></template>
            <span class="sr-only">Skip animation</span>
          </ActionButton>
        </div>
      </div>
    </template>

    <template #drawer>
      <h3>The wheel</h3>
      <p>54 segments: 21 × 1, 13 × 2, 7 × 5, 4 × 10, and nine bonus spaces (4 Coin Flip, 2 Cash Hunt, 2 Pachinko, 1 Crazy Time).</p>
      <h3>Betting</h3>
      <p>
        Pick a chip, then tap a spot. Bets close when the countdown ({{ TIMING.bettingSeconds }} s) runs out and the wheel spins. Everyone's
        stakes show on each spot.
      </p>
      <h3>Top slot</h3>
      <p>
        Before the wheel stops, the top slot draws a spot and a multiplier. If the wheel lands on that spot, every bet on it is multiplied,
        up to 50×.
      </p>
      <h3>Bonus rounds</h3>
      <ul>
        <li><strong class="text-ink">Coin Flip:</strong> red and blue get a multiplier each; the coin decides.</li>
        <li>
          <strong class="text-ink">Cash Hunt:</strong> pick one of 108 hidden tiles. You have {{ TIMING.pickWindowMs / 1000 }} seconds, or
          one is drawn for you.
        </li>
        <li>
          <strong class="text-ink">Pachinko:</strong> a puck drops through the pegs into a bucket; Double re-drops with every value doubled.
        </li>
        <li><strong class="text-ink">Crazy Time:</strong> pick a flapper (green, blue or yellow), then a bigger wheel spins.</li>
      </ul>
      <h3>Limits</h3>
      <p>
        A win pays your stake times the multiplier, and your stake comes back: 10 chips on a winning 5 returns 60. No win pays more than
        {{ format(MAX_MULTIPLIER) }}× the stake. Every bet returns between 96% and 97% on average.
      </p>
    </template>
  </GameShell>
</template>

<style scoped>
/* ── Retrowave dress, scoped to this page (as on the slot): shared tokens re-pointed at the neon. ── */
.ct-neon :deep(.hud-plate) {
  box-shadow:
    0 0 0 1px rgb(167 123 255 / 0.08),
    0 0 18px -6px rgb(255 42 138 / 0.35),
    0 10px 30px -12px rgb(0 0 0 / 0.8);
}
.ct-neon :deep(.hud-icon-btn:hover) {
  color: var(--c-neon-cyan);
}
.ct-neon :deep(.game-shell__title) {
  font-family: var(--font-sans);
  font-size: 0.95rem;
  font-weight: 600;
  line-height: 1.05;
  letter-spacing: 0.2em;
  text-transform: uppercase;
  text-shadow:
    0 0 6px rgb(255 42 138 / 0.9),
    0 0 18px rgb(255 42 138 / 0.5),
    0 1px 2px rgb(0 0 0 / 0.9);
}
@media (min-width: 768px) {
  .ct-neon :deep(.game-shell__title) {
    font-size: 1.15rem;
    letter-spacing: 0.26em;
  }
}
@media (max-width: 767px) {
  .ct-neon :deep(.game-shell__scrim--top) {
    height: calc(var(--hud-top) + 20px);
    background: linear-gradient(180deg, rgb(3 0 8 / 0.9), rgb(3 0 8 / 0.7) calc(100% - 20px), transparent);
  }
}
/* The footer is taller here (bet board), so its fade starts lower. */
.ct-neon :deep(.game-shell__actions) {
  padding-top: 1.25rem;
  background: linear-gradient(0deg, rgb(3 0 8 / 0.94), rgb(3 0 8 / 0.82) calc(100% - 1.25rem), transparent);
}
.ct-neon :deep(.game-shell__actions-inner) {
  max-width: 1180px;
}
.ct-neon :deep(.action-btn--round) {
  font-family: var(--font-sans);
  font-size: 1.05rem;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--c-on-neon-pink);
  background: linear-gradient(
    180deg,
    var(--c-neon-amber-pale) 0%,
    var(--c-neon-amber) 38%,
    var(--c-neon-pink) 82%,
    var(--c-neon-magenta) 100%
  );
  border-color: transparent;
  text-shadow: none;
  box-shadow:
    0 0 0 3px var(--c-stage),
    0 0 0 5px var(--c-neon-cyan),
    0 0 26px 2px rgb(25 211 255 / 0.45),
    inset 0 2px 0 rgb(255 255 255 / 0.5),
    0 14px 30px -10px rgb(0 0 0 / 0.8);
}
.ct-neon :deep(.action-btn--round.btn-ghost) {
  color: var(--c-neon-ink);
  background: rgb(8 2 20 / 0.85);
}
.ct-neon :deep(.action-btn--round .action-btn__key) {
  display: none;
}

.ct-still {
  position: fixed;
  inset: 0;
  z-index: 200;
  background: var(--c-stage);
}
.ct-stage {
  position: relative;
  width: 100%;
  height: 100%;
}

/* ── bonus boards over the stage ── */
.ct-overlay {
  position: absolute;
  inset: var(--hud-top, 0px) 0 var(--hud-bottom, 0px) 0;
  z-index: 2;
  display: grid;
  place-items: center;
  padding: 0.75rem;
  pointer-events: none;
}
.ct-overlay.is-staged {
  align-items: end;
}
.ct-overlay__board {
  width: min(100%, 560px);
  max-height: 100%;
  overflow: auto;
  pointer-events: none;
}
.ct-overlay__board :deep(.ct2d__room) {
  pointer-events: auto;
}

.ct-fallback {
  display: grid;
  place-items: center;
  height: 100%;
  overflow: auto;
  padding: calc(var(--hud-top, 0px) + 0.75rem) 0.75rem calc(var(--hud-bottom, 0px) + 0.75rem);
  background:
    radial-gradient(70% 60% at 50% 45%, rgb(255 42 138 / 0.14), transparent 70%),
    radial-gradient(120% 90% at 50% 100%, var(--c-stage-glow), var(--c-stage) 70%);
}
.ct-fallback__board {
  width: min(100%, 520px);
}

/* ── popups over the wheel ── */
.ct-popup {
  display: inline-grid;
  justify-items: center;
  transform: translate(-50%, -50%);
  padding: 0.15rem 0.9rem 0.25rem;
  border-radius: 8px;
  background: rgb(8 2 20 / 0.8);
  box-shadow:
    inset 0 0 0 1px var(--tint),
    0 0 22px color-mix(in srgb, var(--tint) 55%, transparent);
  color: var(--c-neon-ink);
  font-family: var(--font-sans);
  font-size: clamp(1.4rem, 3.4vw, 2.3rem);
  font-weight: 700;
  letter-spacing: 0.06em;
  line-height: 1.1;
  text-transform: uppercase;
  text-shadow: 0 0 12px var(--tint);
  white-space: nowrap;
  pointer-events: none;
  animation: ct-popup 1.7s ease-out both;
}
.ct-popup small {
  font-size: 0.42em;
  letter-spacing: 0.3em;
  color: var(--tint);
}
@keyframes ct-popup {
  0% {
    opacity: 0;
    transform: translate(-50%, -30%) scale(0.85);
  }
  12% {
    opacity: 1;
    transform: translate(-50%, -50%) scale(1);
  }
  80% {
    opacity: 1;
  }
  100% {
    opacity: 0;
    transform: translate(-50%, -80%);
  }
}

/* ── top bar ── */
.ct-history {
  display: inline-flex;
  gap: 0.25rem;
  vertical-align: middle;
}
.ct-history__chip {
  display: inline-grid;
  place-items: center;
  min-width: 1.6rem;
  height: 1.6rem;
  padding: 0 0.2rem;
  border-radius: 5px;
  font-size: 0.6875rem;
  font-weight: 700;
  color: var(--tint);
  background: color-mix(in srgb, var(--tint) 16%, transparent);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--tint) 55%, transparent);
}
@media (max-width: 479px) {
  .ct-history__chip:nth-child(n + 4) {
    display: none;
  }
}
.ct-status {
  display: inline-flex;
  align-items: baseline;
  gap: 0.6rem;
  white-space: nowrap;
}
.ct-status__phase {
  text-transform: uppercase;
  letter-spacing: 0.14em;
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--c-muted);
}
.ct-status__phase.is-live {
  color: var(--c-neon-cyan);
}
.ct-status__count {
  color: var(--c-neon-ink);
}
.ct-status__count.is-low {
  color: var(--c-neon-pink);
  text-shadow: 0 0 10px rgb(255 42 138 / 0.7);
}
.ct-status__players {
  color: var(--c-muted);
  font-size: 0.8125rem;
}
@media (max-width: 479px) {
  .ct-status__players {
    display: none;
  }
}

/* ── bottom HUD ── */
.ct-hud {
  display: grid;
  gap: 0.6rem;
  width: 100%;
}
.ct-line {
  text-align: center;
  font-size: 0.875rem;
  font-weight: 500;
  color: var(--c-muted);
  min-height: 1.3em;
}
.ct-line.is-win {
  color: var(--c-neon-cyan);
}
.ct-board {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0.4rem;
}
@media (min-width: 900px) {
  .ct-board {
    grid-template-columns: repeat(8, minmax(0, 1fr));
  }
}
.ct-spot {
  position: relative;
  display: grid;
  grid-template-columns: 1fr auto;
  align-items: baseline;
  gap: 0 0.3rem;
  min-height: 3.4rem;
  padding: 0.4rem 0.5rem 0.35rem;
  border-radius: 10px;
  text-align: left;
  color: var(--c-neon-ink);
  background: linear-gradient(180deg, color-mix(in srgb, var(--tint) 22%, rgb(8 2 20 / 0.9)), rgb(8 2 20 / 0.88));
  box-shadow:
    inset 0 2px 0 var(--tint),
    inset 0 0 0 1px color-mix(in srgb, var(--tint) 35%, transparent);
  transition:
    box-shadow 140ms,
    transform 140ms;
}
.ct-spot:hover:not(:disabled) {
  box-shadow:
    inset 0 2px 0 var(--tint),
    inset 0 0 0 1px var(--tint),
    0 0 18px -4px var(--tint);
}
.ct-spot:active:not(:disabled) {
  transform: translateY(1px);
}
.ct-spot:focus-visible {
  outline: 2px solid var(--c-focus);
  outline-offset: 2px;
}
.ct-spot.is-selected {
  box-shadow:
    inset 0 2px 0 var(--tint),
    inset 0 0 0 1px var(--tint),
    0 0 16px -6px var(--tint);
}
.ct-line--problem {
  color: var(--c-lose);
}
.ct-spot:disabled {
  opacity: 0.6;
  cursor: default;
}
.ct-spot__name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 1.05rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: var(--tint);
  text-transform: uppercase;
}
.ct-spot.is-bonus .ct-spot__name {
  font-size: 0.72rem;
  letter-spacing: 0.08em;
}
.ct-spot__pays {
  font-size: 0.6875rem;
  font-weight: 600;
  color: var(--c-muted);
}
.ct-spot__bets {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  gap: 0.3rem;
  min-height: 1.1rem;
  font-size: 0.6875rem;
  color: var(--c-muted);
}
.ct-spot__avatars {
  display: inline-flex;
}
.ct-spot__avatars > * + * {
  margin-left: -0.3rem;
}
.ct-spot__yours {
  margin-left: auto;
  color: var(--c-neon-cyan);
  font-weight: 600;
}
@media (max-width: 479px) {
  .ct-spot {
    min-height: 3rem;
    padding: 0.3rem 0.4rem;
  }
  .ct-spot__avatars {
    display: none;
  }
  .ct-spot.is-bonus .ct-spot__name {
    grid-column: 1 / -1;
    font-size: 0.62rem;
    letter-spacing: 0.02em;
  }
  /* No room beside the name; the button's label still says it. */
  .ct-spot.is-bonus .ct-spot__pays {
    display: none;
  }
}
.ct-row {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.75rem 1.25rem;
  flex-wrap: wrap;
}
.ct-chips {
  display: inline-flex;
  gap: 0.35rem;
}
.ct-chip {
  border-radius: 999px;
  transition:
    transform 140ms,
    box-shadow 140ms;
}
.ct-chip.is-on {
  transform: translateY(-3px);
  box-shadow:
    0 0 0 2px var(--c-stage),
    0 0 0 4px var(--c-neon-cyan),
    0 0 16px rgb(25 211 255 / 0.6);
}
.ct-chip:focus-visible {
  outline: 2px solid var(--c-focus);
  outline-offset: 3px;
}
.ct-chip:disabled {
  opacity: 0.4;
}
.ct-total {
  display: grid;
  font-size: 0.875rem;
  font-weight: 600;
  line-height: 1.25;
}
.ct-total__yours {
  color: var(--c-neon-cyan);
}
.ct-total__label {
  font-weight: 500;
  color: var(--c-muted);
}
@media (max-width: 479px) {
  .ct-row {
    gap: 0.5rem 0.75rem;
  }
  .ct-chip :deep(svg) {
    width: 34px;
    height: 34px;
  }
  .ct-total {
    display: none;
  }
}
/* Narrow phones: keep the title, the odds and whole history chips. */
@media (max-width: 389px) {
  .ct-neon :deep(.game-shell__title) {
    font-size: 0.82rem;
    letter-spacing: 0.06em;
  }
  .ct-spot__word {
    display: none;
  }
  .ct-history__chip:nth-child(n + 3) {
    display: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .ct-popup {
    animation: none;
  }
  .ct-spot,
  .ct-chip {
    transition: none;
  }
}
</style>
