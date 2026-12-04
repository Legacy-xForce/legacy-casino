<script setup lang="ts">
/**
 * Esqueleto Explosivo (replaces Legacy Reels at /games/slots).
 * GameShell frame around the 3D cabinet (GameStage); the 2D board is its fallback.
 * Controls, multiplier, win counter and the result sentence stay in the DOM. The
 * page wears the lobby's retrowave dress (neon tokens, Jost capitals), scoped here.
 *
 * Query: ?still (bare scene, no HUD: lobby captures)  ?t=<seconds> (frozen clock)
 */
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useRoute } from 'vue-router'
import { FastForward, Minus, Plus, Sparkles } from '@lucide/vue'
import { sfx } from '@/audio'
import { fiestaSamples } from '@/audio/fiesta'
import { GRITOS, gritoSamples } from '@/audio/gritos'
import Explosivo2D from '@/components/fallback/Explosivo2D.vue'
import FreeSpinsAward from '@/components/slots/FreeSpinsAward.vue'
import FreeSpinsCounter from '@/components/slots/FreeSpinsCounter.vue'
import MeterUpgrade from '@/components/slots/MeterUpgrade.vue'
import ExplosivoSymbol from '@/components/fallback/explosivo/ExplosivoSymbol.vue'
import GameStage from '@/components/stage/GameStage.vue'
import ActionButton from '@/components/stage/hud/ActionButton.vue'
import GameShell from '@/components/stage/hud/GameShell.vue'
import ResultBanner from '@/components/stage/hud/ResultBanner.vue'
import { shell, tap } from '@/components/stage/hud/shell'
import { CALIBRATION, ladderFor, PAY_SYMBOLS, SYMBOLS, triggerAward, type SymbolId } from '@/shared/explosivo'
import { useExplosivoStore } from '@/stores/explosivo'
import { useSessionStore } from '@/stores/session'
import type { GameScene } from '@/three/core/types'
import type { ExplosivoScene } from '@/three/games/explosivo'

const game = useExplosivoStore()
const session = useSessionStore()
const config = game.config
const pct = (rtp: number) => `${(rtp * 100).toFixed(2)}%`
const drawer = ref(false)
const dismissed = ref(false)
const route = useRoute()
const still = route.query.still !== undefined
const frozenTime = computed(() => {
  const value = Number(route.query.t)
  return route.query.t !== undefined && Number.isFinite(value) ? value : null
})

// ---- 3D stage
const factory = () => import('@/three/games/explosivo').then((m) => m.createScene)
const stageRef = ref<InstanceType<typeof GameStage> | null>(null)
const scene = shallowRef<ExplosivoScene | null>(null)
const insets = ref({ top: 0, bottom: 0 })
function onInsets(next: { top: number; bottom: number }) {
  insets.value = next
  scene.value?.setInsets(next)
}
function onReady(next: GameScene) {
  scene.value = next as ExplosivoScene
  scene.value.setInsets(still ? { top: 0, bottom: 0 } : insets.value)
  if (still) scene.value.setShot('hero')
  if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__explosivo = { stage: stageRef.value?.stage, scene: next, game }
}
function onPick(id: string) {
  if (id === 'spin' && !game.presenting && !short.value) spin()
}

/** A cluster's pay floats over it for a moment (decorative; the total is announced). */
const popup = ref<{ win: number; multiplier: number; key: number } | null>(null)
let popupTimer: number | undefined
function onCue(cue: { type: string; [key: string]: unknown }) {
  if (cue.type !== 'cluster-win') return
  popup.value = { win: Number(cue.win), multiplier: Number(cue.multiplier), key: Date.now() }
  window.clearTimeout(popupTimer)
  popupTimer = window.setTimeout(() => (popup.value = null), 1300)
}
watch(
  () => game.presenting,
  (presenting) => {
    if (!presenting) popup.value = null
  },
)
onBeforeUnmount(() => window.clearTimeout(popupTimer))

const format = (value: number) => value.toLocaleString('en-US')
const name = (id: SymbolId) => SYMBOLS.find((symbol) => symbol.id === id)!.name

const levels = config.betLevels
const levelIndex = computed(() => levels.indexOf(game.bet))
function stepBet(direction: -1 | 1) {
  const next = levels[levelIndex.value + direction]
  if (next !== undefined) game.setBet(next)
}

const ladder = computed(() => (game.shown.free ? ladderFor(game.shown.level) : config.ladder))
/** The highest multiplier a full wild meter reaches. */
const topMultiplier = ladderFor(config.meter.levels).at(-1)!
/** What the explosions leave standing, in words. */
const spared = config.wilds.spares
  .filter((id) => id !== 'wild' && id !== 'scatter')
  .map((id) => SYMBOLS.find((symbol) => symbol.id === id)!.name)
const meterIndex = computed(() => Math.min(game.shown.ladderIndex, ladder.value.length - 1))

const result = computed(() => (game.presenting || dismissed.value ? null : game.shown.result))
const bannerTier = computed(() => {
  const tier = result.value?.tier
  return tier === 'big' || tier === 'huge' ? tier : null
})
watch(
  () => game.presenting,
  (presenting) => {
    if (presenting) dismissed.value = false
  },
)

const short = computed(() => game.cost > session.balance)
/** From the award until the round settles. */
const freeSpins = computed(() => game.shown.free || game.shown.freeSpinsLeft > 0)
/** A bought round shows its scatter-trigger spin before handing over the bonus. */
const bonusIntro = computed(() => !!game.outcome?.bonusBuy && game.presenting && game.shown.spinIndex === 0 && !game.shown.award)

// The band strikes up while the reels work, brighter and quicker through free spins,
// and plays on for a moment so back-to-back spins do not restart the tune.
const FREE_SPIN_RATE = 1.0905
const MUSIC_LINGER_MS = 5000
let stopMusic: (() => void) | null = null
let musicRate = 1
let musicTimer: number | undefined
function hush() {
  window.clearTimeout(musicTimer)
  stopMusic?.()
  stopMusic = null
}
function strikeUp(rate: number) {
  if (stopMusic && musicRate === rate) return
  hush()
  // A muted play is dropped, so ask again on the next change.
  if (sfx.muted || sfx.musicMuted) return
  musicRate = rate
  stopMusic = sfx.play('fiesta-loop', { rate })
}
watch([() => game.presenting, freeSpins], ([presenting, free]) => {
  window.clearTimeout(musicTimer)
  if (presenting) strikeUp(free ? FREE_SPIN_RATE : 1)
  else musicTimer = window.setTimeout(hush, MUSIC_LINGER_MS)
})
// Either switch coming back on mid-round brings the band straight back.
watch([() => shell.muted, () => shell.musicMuted], () => {
  if (shell.musicMuted) hush()
  else if (game.presenting) strikeUp(freeSpins.value ? FREE_SPIN_RATE : 1)
})
onBeforeUnmount(hush)
// Rendering the tune and the shouts takes a moment, so do it while the room is still loading.
let warmTimer: number | undefined
function warm() {
  fiestaSamples()
  GRITOS.forEach(gritoSamples)
}
onMounted(() => (warmTimer = window.setTimeout(warm, 600)))
onBeforeUnmount(() => window.clearTimeout(warmTimer))

function spin() {
  if (game.presenting) return
  void game.spin()
}
function skip() {
  game.skip()
}
function toggleAnte() {
  game.setAnte(!game.ante)
  tap(game.ante ? 'chip-place' : 'chip-collect')
}
function buyBonus() {
  if (!game.canBuyBonus) return
  sfx.play('bonus-buy')
  void game.buyFeature()
}
</script>

<template>
  <div v-if="still" class="ex-still">
    <GameStage
      ref="stageRef"
      :factory="factory"
      :channel="game.channel"
      :snapshot="game.snapshot"
      :frozen-time="frozenTime ?? 6"
      label="Loading the cabinet"
      @ready="onReady"
    />
  </div>
  <GameShell
    v-else
    v-model:drawer="drawer"
    class="ex-neon"
    :class="{ 'is-free': freeSpins }"
    title="Esqueleto Explosivo"
    drawer-title="Paytable and rules"
    music
    @insets="onInsets"
  >
    <template #stage>
      <div class="ex-stage-wrap">
        <GameStage
          ref="stageRef"
          :factory="factory"
          :channel="game.channel"
          :snapshot="game.snapshot"
          :frozen-time="frozenTime"
          label="Loading the cabinet"
          @ready="onReady"
          @pick="onPick"
          @cue="onCue"
        >
          <template #fallback>
            <div class="ex-stage">
              <div class="ex-stage__board">
                <Explosivo2D />
              </div>
            </div>
          </template>
          <template #anchor="{ anchor }">
            <span v-if="anchor.id === 'cluster' && popup" :key="popup.key" class="ex-popup tabular" aria-hidden="true">
              +{{ format(popup.win) }}<small v-if="popup.multiplier > 1"> ×{{ popup.multiplier }}</small>
            </span>
          </template>
        </GameStage>
        <Transition name="ex-intro">
          <div v-if="bonusIntro" class="ex-intro" aria-live="polite">
            <span class="ex-intro__eyebrow">Feature buy</span>
            <strong class="ex-intro__title">Bonus game</strong>
            <span class="ex-intro__count tabular">{{ config.freeSpins.award }} or more free spins</span>
          </div>
        </Transition>
      </div>
    </template>

    <template #status>
      <!-- The full ladder is lit on the cabinet; the HUD carries only the current step. -->
      <span class="ex-status">
        <span class="ex-status__mult" :class="{ 'is-up': meterIndex > 0 }">
          <span class="sr-only">Multiplier </span><strong class="tabular">×{{ ladder[meterIndex] }}</strong>
        </span>
        <span
          >Win <strong class="tabular ex-status__win">{{ format(game.shown.roundWin) }}</strong></span
        >
      </span>
    </template>

    <template #overlay>
      <FreeSpinsCounter
        v-if="freeSpins"
        :left="game.shown.freeSpinsLeft"
        :spin="game.shown.spinIndex"
        :level="game.shown.upgrade?.level ?? game.shown.level"
        :wilds="game.shown.meterWilds"
        :per-level="config.meter.wildsPerLevel"
        :levels="config.meter.levels"
      />
    </template>

    <template #banner>
      <MeterUpgrade v-if="game.shown.upgrade" v-bind="game.shown.upgrade" />
      <FreeSpinsAward v-else-if="game.shown.award" v-bind="game.shown.award" />
      <ResultBanner
        v-else-if="bannerTier && result"
        :tier="bannerTier"
        :amount="result.win"
        :detail="`${result.multiplier}× stake${result.freeSpins ? ` · ${result.freeSpins} free spins` : ''}${result.capped ? ' · maximum win' : ''}`"
        @dismiss="dismissed = true"
      />
      <p v-else class="sr-only">{{ game.presenting ? '' : game.announcement }}</p>
    </template>

    <template #actions>
      <div class="ex-bet hud-plate" role="group" aria-label="Stake">
        <button
          type="button"
          class="hud-icon-btn"
          :disabled="game.presenting || levelIndex <= 0"
          aria-label="Lower stake"
          @click="stepBet(-1)"
        >
          <Minus :size="18" />
        </button>
        <div class="ex-bet__value">
          <span class="ex-bet__label">Stake</span>
          <span class="tabular" aria-live="polite">{{ format(game.bet) }}</span>
        </div>
        <button
          type="button"
          class="hud-icon-btn"
          :disabled="game.presenting || levelIndex >= levels.length - 1"
          aria-label="Raise stake"
          @click="stepBet(1)"
        >
          <Plus :size="18" />
        </button>
      </div>

      <button type="button" class="ex-ante hud-plate" :aria-pressed="game.ante" :disabled="game.presenting" @click="toggleAnte">
        <span class="ex-ante__switch" aria-hidden="true"><span /></span>
        <span class="ex-ante__text">
          <span>Ante bet</span>
          <span class="ex-ante__sub">+{{ config.ante.costPercent }}% · more piñatas</span>
        </span>
      </button>

      <button
        type="button"
        class="ex-buy hud-plate"
        :disabled="!game.canBuyBonus"
        :aria-label="`Buy the free spins bonus for ${format(game.bonusCost)} chips`"
        :title="game.bonusCost > session.balance ? `The bonus costs ${format(game.bonusCost)} chips` : undefined"
        @click="buyBonus"
      >
        <Sparkles :size="16" :stroke-width="1.9" aria-hidden="true" />
        <span class="ex-buy__text"
          >Buy bonus <span class="ex-buy__cost tabular">{{ format(game.bonusCost) }}</span></span
        >
      </button>

      <ActionButton
        v-if="!game.presenting"
        variant="primary"
        round
        hotkey=" "
        sound="slot-button"
        :disabled="short"
        :sub="format(game.cost)"
        @click="spin"
      >
        Spin
      </ActionButton>
      <ActionButton v-else variant="secondary" round hotkey=" " @click="skip">
        <template #icon><FastForward :size="20" /></template>
        <span class="sr-only">Skip animation</span>
      </ActionButton>
      <p v-if="short && !game.presenting" class="ex-short">Not enough chips for this stake.</p>
    </template>

    <template #drawer>
      <h3>How it pays</h3>
      <p>
        Five or more matching symbols touching edge to edge (not diagonally) pay. Wilds join any cluster. Winning tiles burst, the rest
        fall, new tiles drop in, and the multiplier doubles with every avalanche:
        <strong class="text-ink">{{ config.ladder.map((step) => `×${step}`).join(' → ') }}</strong>. Every spin starts again at ×{{
          config.ladder[0]
        }}.
      </p>
      <h3>Paytable (× stake)</h3>
      <table class="ex-paytable">
        <thead>
          <tr>
            <th>Size</th>
            <th v-for="symbol in PAY_SYMBOLS" :key="symbol" :title="name(symbol)">
              <span class="ex-paytable__icon"><ExplosivoSymbol :symbol="symbol" /></span>
              <span class="sr-only">{{ name(symbol) }}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(size, band) in config.sizeBands" :key="size">
            <th class="tabular">
              {{
                band === config.sizeBands.length - 1
                  ? `${size}`
                  : config.sizeBands[band + 1]! - size > 1
                    ? `${size}–${config.sizeBands[band + 1]! - 1}`
                    : `${size}`
              }}
            </th>
            <td v-for="symbol in PAY_SYMBOLS" :key="symbol" class="tabular">{{ config.paytable[symbol][band] }}</td>
          </tr>
        </tbody>
      </table>
      <h3>Explosivo Wild</h3>
      <p>
        <span class="ex-inline"><ExplosivoSymbol symbol="wild" /></span>
        A Wild counts for any cluster it touches, then explodes, clearing the 3×3 square around it. {{ spared.join(', ') }} and the piñatas
        survive the blast. An explosion starts a new avalanche, even when nothing paid. Wilds drop in by chance, and every winning
        {{ name(config.wilds.fromSymbol) }} cluster leaves one behind.
      </p>
      <h3>Free spins</h3>
      <p>
        <span class="ex-inline"><ExplosivoSymbol symbol="scatter" /></span>
        {{
          [0, 1, 2]
            .map((extra) => `${config.freeSpins.trigger + extra} piñatas award ${triggerAward(config.freeSpins.trigger + extra)}`)
            .join(', ')
        }}
        free spins, and each one more adds {{ config.freeSpins.awardPerExtra }}. During free spins, {{ config.freeSpins.retrigger }} or more
        add {{ config.freeSpins.retriggerAward }}, up to {{ config.freeSpins.maxTotal }} in one round.
      </p>
      <h3>Wild meter</h3>
      <p>
        In free spins, every {{ config.meter.wildsPerLevel }} Wilds that explode double all the multipliers from the next spin and add
        {{ config.meter.spinsPerLevel }} free spin. It fills up to {{ config.meter.levels }} times, taking the top multiplier to
        <strong class="text-ink">×{{ format(topMultiplier) }}</strong
        >.
      </p>
      <h3>Buy the bonus</h3>
      <p>
        <span class="ex-inline"><Sparkles :size="14" /></span>
        Pay {{ format(game.bonusCost) }} chips ({{ config.bonusBuy.costMultiplier }}× the stake) to land at least
        {{ config.freeSpins.trigger }} piñatas and play the bonus, with the same awards, meter and cap as an earned one. The price comes
        from our own measured value of a bought round, so it returns about {{ pct(CALIBRATION.buyValue / config.bonusBuy.costMultiplier) }}.
      </p>
      <h3>Ante bet and limits</h3>
      <ul>
        <li>Ante bet costs {{ config.ante.costPercent }}% more and lands more piñatas; pays stay on the stake.</li>
        <li>One round, free spins included, pays at most {{ format(config.maxWin) }}× the stake.</li>
        <li>
          Measured return to player {{ pct(CALIBRATION.base.rtp) }} at the base stake and {{ pct(CALIBRATION.ante.rtp) }} with the ante bet.
          High volatility: most of the return comes from rare big rounds.
        </li>
      </ul>
    </template>
  </GameShell>
</template>

<style scoped>
/* ── Retrowave dress, scoped to this page: the shared tokens re-pointed at the neon. ── */
.ex-neon {
  --c-accent: var(--c-neon-pink);
  --c-accent-hi: #ff86c4;
  --c-accent-lo: #8a1552;
  --c-on-accent: #1a0010;
  --c-gold: var(--c-neon-amber);
  --c-focus: var(--c-neon-cyan);
  --c-overlay: rgb(8 2 20 / 0.7);
  --c-overlay-ink: var(--c-neon-ink);
  --c-line: rgb(167 123 255 / 0.28);
  --c-line-strong: rgb(25 211 255 / 0.6);
  --c-muted: #b7a8d6;
  --c-scrim: 5, 1, 13;
  --color-accent: var(--c-neon-pink);
  --color-accent-hi: #ff86c4;
  --color-on-accent: #1a0010;
  background: #030008;
}
.ex-neon :deep(.hud-plate) {
  box-shadow:
    0 0 0 1px rgb(167 123 255 / 0.08),
    0 0 18px -6px rgb(255 42 138 / 0.35),
    0 10px 30px -12px rgb(0 0 0 / 0.8);
}
/* Phones frame the grid; the crown behind the top bar fades out instead of peeking through. */
@media (max-width: 767px) {
  .ex-neon :deep(.game-shell__scrim--top) {
    height: calc(var(--hud-top) + 28px);
    background: linear-gradient(180deg, rgb(3 0 8 / 0.94), rgb(3 0 8 / 0.86) calc(100% - 28px), transparent);
  }
}
.ex-neon :deep(.hud-icon-btn:hover) {
  color: var(--c-neon-cyan);
}
.ex-neon :deep(.game-shell__title) {
  font-family: var(--font-sans);
  font-size: 0.95rem;
  font-weight: 600;
  line-height: 1.05;
  letter-spacing: 0.2em;
  text-transform: uppercase;
  /* Phones: two short lines instead of an ellipsis. */
  white-space: normal;
  overflow: visible;
  text-shadow:
    0 0 6px rgb(255 42 138 / 0.9),
    0 0 18px rgb(255 42 138 / 0.5),
    0 1px 2px rgb(0 0 0 / 0.9);
}
@media (min-width: 768px) {
  .ex-neon :deep(.game-shell__title) {
    font-size: 1.15rem;
    letter-spacing: 0.26em;
    white-space: nowrap;
  }
}
/* Spin: a sunset disc ringed in neon; its key hint sits beside it, not under the fold. */
.ex-neon :deep(.action-btn--round) {
  font-family: var(--font-sans);
  font-style: normal;
  font-size: 1.05rem;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: #1a0010;
  background: linear-gradient(180deg, #fff1c8 0%, var(--c-neon-amber) 38%, var(--c-neon-pink) 82%, #b0127a 100%);
  border-color: transparent;
  text-shadow: none;
  box-shadow:
    0 0 0 3px #030008,
    0 0 0 5px var(--c-neon-cyan),
    0 0 26px 2px rgb(25 211 255 / 0.45),
    inset 0 2px 0 rgb(255 255 255 / 0.5),
    0 14px 30px -10px rgb(0 0 0 / 0.8);
}
.ex-neon :deep(.action-btn--round.btn-ghost) {
  color: var(--c-neon-ink);
  background: rgb(8 2 20 / 0.85);
}
.ex-neon :deep(.action-btn--round .action-btn__key) {
  top: 50%;
  bottom: auto;
  left: calc(100% + 0.75rem);
  transform: translateY(-50%);
  color: var(--c-muted);
}

.ex-still {
  position: fixed;
  inset: 0;
  z-index: 200;
  background: #030008;
}
.ex-stage-wrap {
  position: relative;
  width: 100%;
  height: 100%;
}
.ex-intro {
  position: absolute;
  left: 50%;
  top: 15%;
  z-index: 2;
  display: grid;
  justify-items: center;
  gap: 0.15rem;
  padding: 0.7rem 1.6rem 0.85rem;
  transform: translate(-50%, -50%);
  border-radius: 10px;
  pointer-events: none;
  text-align: center;
  background: radial-gradient(120% 140% at 50% 0%, rgb(58 8 56 / 0.92), rgb(8 2 20 / 0.94));
  box-shadow:
    inset 0 0 0 1px var(--c-accent),
    0 0 42px -10px var(--c-neon-pink);
}
.ex-intro__eyebrow {
  font-family: var(--font-sans);
  font-size: 0.625rem;
  font-weight: 700;
  letter-spacing: 0.32em;
  text-transform: uppercase;
  color: var(--c-accent);
}
.ex-intro__title {
  font-family: var(--font-display);
  font-size: clamp(1.8rem, 5vw, 3.2rem);
  font-weight: 600;
  line-height: 1;
  color: var(--c-accent-hi);
  text-shadow: 0 0 18px color-mix(in oklab, var(--c-accent) 70%, transparent);
}
.ex-intro__count {
  font-family: var(--font-sans);
  font-size: 0.875rem;
  font-weight: 600;
  color: var(--c-ink);
}
.ex-intro-enter-active,
.ex-intro-leave-active {
  transition:
    opacity 220ms ease,
    transform 220ms ease;
}
/* Below the two rows of HUD buttons on narrow screens. */
@media (max-width: 767px) {
  .ex-intro {
    top: 24%;
    white-space: nowrap;
  }
}

/* Phones: through free spins the counter takes the place of the bet controls (all
   disabled then), so it covers neither the band nor the multiplier ladder.
   116px clears the round spin button under them. */
@media (max-width: 767px) {
  .ex-neon.is-free :is(.ex-bet, .ex-ante, .ex-buy) {
    visibility: hidden;
  }
  .ex-neon.is-free :deep(.game-shell__overlay) {
    z-index: 4;
  }
  .ex-neon.is-free :deep([data-testid='free-spins']) {
    bottom: calc(124px - var(--hud-bottom, 0px));
  }
}
.ex-intro-enter-from,
.ex-intro-leave-to {
  opacity: 0;
  transform: translate(-50%, -42%) scale(0.96);
}
@media (prefers-reduced-motion: reduce) {
  .ex-intro-enter-active,
  .ex-intro-leave-active {
    transition: none;
  }
}
.ex-popup {
  display: inline-block;
  transform: translate(-50%, -50%);
  padding: 0.2rem 0.75rem;
  border-radius: 6px;
  background: rgb(8 2 20 / 0.78);
  box-shadow:
    inset 0 0 0 1px var(--c-neon-cyan),
    0 0 18px rgb(25 211 255 / 0.45);
  color: var(--c-neon-ink);
  font-family: var(--font-sans);
  font-size: clamp(1.1rem, 2.6vw, 1.6rem);
  font-weight: 700;
  letter-spacing: 0.04em;
  text-shadow: 0 0 10px rgb(25 211 255 / 0.8);
  white-space: nowrap;
  pointer-events: none;
  animation: ex-popup 1.3s ease-out both;
}
.ex-popup small {
  font-size: 0.7em;
  color: var(--c-neon-pink);
  text-shadow: 0 0 10px rgb(255 42 138 / 0.8);
}
@keyframes ex-popup {
  0% {
    opacity: 0;
    transform: translate(-50%, -30%) scale(0.85);
  }
  15% {
    opacity: 1;
    transform: translate(-50%, -50%) scale(1);
  }
  75% {
    opacity: 1;
  }
  100% {
    opacity: 0;
    transform: translate(-50%, -110%) scale(1);
  }
}
.ex-stage {
  display: grid;
  place-items: center;
  height: 100%;
  padding: calc(var(--hud-top, 0px) + 0.75rem) 0.75rem calc(var(--hud-bottom, 0px) + 0.75rem);
  background:
    radial-gradient(70% 60% at 50% 45%, rgb(255 42 138 / 0.14), transparent 70%),
    radial-gradient(120% 90% at 50% 100%, #1a0628, #030008 70%);
}
/* The square grid with the band's strip under it, in the proportions of the 3D window. */
.ex-stage__board {
  width: min(100%, 560px, calc((100dvh - var(--hud-top, 0px) - var(--hud-bottom, 0px) - 1.5rem) / 1.56));
  aspect-ratio: 1 / 1.56;
}

.ex-status {
  display: inline-flex;
  align-items: baseline;
  gap: 0.9rem;
  white-space: nowrap;
}
.ex-status__mult strong {
  color: var(--c-neon-ink);
}
.ex-status__mult.is-up strong {
  color: var(--c-neon-cyan);
  text-shadow: 0 0 10px rgb(25 211 255 / 0.8);
}
.ex-status__win {
  color: var(--c-neon-pink);
  text-shadow: 0 0 10px rgb(255 42 138 / 0.6);
}
.ex-bet {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.25rem;
}
.ex-bet__value {
  display: grid;
  min-width: 4.5rem;
  text-align: center;
  font-size: 1.125rem;
  font-weight: 600;
  line-height: 1.1;
}
.ex-bet__label {
  font-size: 0.6875rem;
  font-weight: 500;
  color: var(--c-muted);
}
.ex-ante {
  display: inline-flex;
  align-items: center;
  gap: 0.6rem;
  min-height: 52px;
  padding: 0.4rem 0.9rem 0.4rem 0.6rem;
  text-align: left;
  font-weight: 600;
}
.ex-ante:disabled {
  opacity: 0.55;
}
.ex-ante:focus-visible {
  outline: 2px solid var(--c-focus);
  outline-offset: 2px;
}
.ex-ante__text {
  display: grid;
  line-height: 1.15;
}
.ex-ante__sub {
  font-size: 0.75rem;
  font-weight: 500;
  color: var(--c-muted);
}
.ex-ante__switch {
  position: relative;
  width: 38px;
  height: 22px;
  border-radius: 999px;
  background: var(--c-surface-3);
  box-shadow: inset 0 0 0 1px var(--c-line-strong);
  transition: background-color 160ms;
}
.ex-ante__switch span {
  position: absolute;
  top: 3px;
  left: 3px;
  width: 16px;
  height: 16px;
  border-radius: 999px;
  background: var(--c-muted);
  transition:
    transform 160ms,
    background-color 160ms;
}
.ex-ante[aria-pressed='true'] .ex-ante__switch {
  background: var(--c-accent-lo);
}
.ex-ante[aria-pressed='true'] .ex-ante__switch span {
  transform: translateX(16px);
  background: var(--c-accent-hi);
}
.ex-buy {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  min-height: 52px;
  padding: 0.4rem 0.8rem;
  font-family: var(--font-sans);
  font-size: 0.8125rem;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--c-accent-hi);
  border-color: color-mix(in oklab, var(--c-accent) 45%, transparent);
  background: linear-gradient(180deg, color-mix(in oklab, var(--c-accent) 14%, var(--c-surface-2)), var(--c-surface-2));
}
.ex-buy svg {
  color: var(--c-accent);
}
.ex-buy__text {
  display: grid;
  line-height: 1.2;
  text-align: left;
}
.ex-buy__cost {
  font-size: 0.6875rem;
  font-weight: 500;
  color: var(--c-muted);
}
.ex-buy:hover:not(:disabled) {
  color: var(--c-ink);
  border-color: var(--c-accent);
  box-shadow: 0 0 18px -6px var(--c-accent);
}
.ex-buy:focus-visible {
  outline: 2px solid var(--c-focus);
  outline-offset: 2px;
}
.ex-buy:disabled {
  opacity: 0.45;
  cursor: default;
}
@media (max-width: 560px) {
  .ex-buy {
    min-height: 44px;
    padding: 0.3rem 0.6rem;
  }
}
.ex-short {
  width: 100%;
  text-align: center;
  font-size: 0.875rem;
  color: var(--c-lose);
}

.ex-paytable th,
.ex-paytable td {
  text-align: center !important;
  font-size: 0.875rem;
}
.ex-paytable__icon {
  display: inline-block;
  width: 1.9rem;
  height: 1.9rem;
}
.ex-inline {
  display: inline-block;
  width: 1.6rem;
  height: 1.6rem;
  margin-right: 0.3rem;
  vertical-align: middle;
}
@media (prefers-reduced-motion: reduce) {
  .ex-popup {
    animation: none;
  }
  .ex-ante__switch,
  .ex-ante__switch span {
    transition: none;
  }
}
</style>
