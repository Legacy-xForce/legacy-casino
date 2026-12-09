<script setup lang="ts">
/**
 * Blackjack at /games/blackjack: the 3D hero table (GameStage) in the shared GameShell,
 * in the retrowave dress of the other games. Seat plates, hand totals and the dealer's
 * total are DOM pinned to scene anchors; bets, moves, the timer and the result sentence
 * stay in the DOM (keyboard + aria-live). Without WebGL the game falls back to Blackjack2D.
 *
 * Keys: Space deal · H hit · S stand · D double · P split · I insure · N no insurance
 * Query: ?still (bare scene, no HUD: lobby captures)  ?t=<seconds> (frozen clock)
 */
import { computed, ref, shallowRef, toRaw, watch } from 'vue'
import { useRoute } from 'vue-router'
import Avatar from '@/components/Avatar.vue'
import Blackjack2D from '@/components/fallback/Blackjack2D.vue'
import GameStage from '@/components/stage/GameStage.vue'
import ActionButton from '@/components/stage/hud/ActionButton.vue'
import CasinoChip from '@/components/stage/hud/CasinoChip.vue'
import GameShell from '@/components/stage/hud/GameShell.vue'
import ResultBanner from '@/components/stage/hud/ResultBanner.vue'
import { tap } from '@/components/stage/hud/shell'
import { getUser } from '@/mock/data'
import type { BlackjackHandView, BlackjackSeatView } from '@/shared/blackjack/events'
import { BLACKJACK_RULES } from '@/shared/blackjack/rules'
import { useBlackjackStore } from '@/stores/blackjack'
import { useSessionStore } from '@/stores/session'
import type { GameScene } from '@/three/core/types'
import type { BlackjackScene } from '@/three/games/blackjack'

const table = useBlackjackStore()
const session = useSessionStore()
const route = useRoute()
const still = route.query.still !== undefined
const frozenTime = computed(() => {
  const value = Number(route.query.t)
  return route.query.t !== undefined && Number.isFinite(value) ? value : null
})
const drawer = ref(false)
const format = (value: number) => value.toLocaleString('en-US')

// ---- 3D stage
const factory = () => import('@/three/games/blackjack').then((m) => m.createScene)
const stageRef = ref<InstanceType<typeof GameStage> | null>(null)
const scene = shallowRef<BlackjackScene | null>(null)
const insets = ref({ top: 0, bottom: 0 })
function onInsets(next: { top: number; bottom: number }) {
  insets.value = next
  scene.value?.setInsets(next)
}
function onReady(next: GameScene) {
  const ready = next as BlackjackScene
  scene.value = ready
  ready.setSource(() => toRaw(table.snapshot))
  ready.setInsets(still ? { top: 0, bottom: 0 } : insets.value)
  if (still) ready.setShot('hero')
  stageRef.value?.sync()
  if (import.meta.env.DEV)
    (window as unknown as Record<string, unknown>).__bj = { stage: stageRef.value?.stage, scene: next, table, session }
}

// ---- Table state
/** What the table shows: the scene reports when an event has finished playing, so totals
 *  and stacks never run ahead of the cards (a hole card's value waits for its flip). */
const shown = shallowRef(toRaw(table.snapshot))
function onCue(cue: { type: string }) {
  if (cue.type === 'shown') shown.value = toRaw(table.snapshot)
}
const pinned = computed(() => (scene.value ? shown.value : table.snapshot))
const snap = computed(() => table.snapshot)
const you = computed(() => snap.value.seats.find((s) => s.isYou))
const waiting = computed(() => snap.value.phase === 'WAITING_FOR_BETS' && !table.animating)
const can = (move: 'hit' | 'stand' | 'double' | 'split') => table.legal.includes(move)
/** Chips can still be moved onto your bet. */
const choosing = computed(() => waiting.value && !table.placed)
const canSit = computed(() => !table.yourSeat && (table.server || waiting.value))
const seatsByIndex = computed(() => new Map(pinned.value.seats.map((s) => [s.seat, s])))
const hands = computed(() => {
  const out = new Map<string, { hand: BlackjackHandView; seat: BlackjackSeatView }>()
  for (const seat of pinned.value.seats) for (const hand of seat.hands) out.set(hand.id, { hand, seat })
  return out
})
const turnSeat = computed(() => (snap.value.turn ? seatsByIndex.value.get(snap.value.turn.seat) : undefined))

function totalText(total: number, soft: boolean) {
  return soft && total < 21 ? `${total - 10}/${total}` : String(total)
}
const OUTCOME: Record<string, string> = {
  blackjack: 'Blackjack',
  win: 'Win',
  push: 'Push',
  lose: 'Lose',
  bust: 'Bust',
  'even-money': 'Even money',
}
function handLabel(hand: BlackjackHandView) {
  if (hand.outcome) {
    const net = (hand.paid ?? 0) - hand.bet
    return `${OUTCOME[hand.outcome]}${net > 0 ? ` +${format(net)}` : ''}`
  }
  if (hand.endReason === 'bust') return 'Bust'
  if (hand.cards.length === 2 && hand.total === 21 && !hand.fromSplit) return 'Blackjack'
  return ''
}
function isTurn(handId: string) {
  const turn = snap.value.turn
  return turn?.kind === 'play' && turn.handId === handId
}
const dealerText = computed(() => {
  const d = pinned.value.dealer
  if (!d.cards.length) return ''
  return d.holeRevealed ? totalText(d.visibleTotal, d.soft) : String(d.visibleTotal)
})

const phaseLabel = computed(() => {
  switch (snap.value.phase) {
    case 'WAITING_FOR_BETS':
      return table.placed ? 'Bet placed' : 'Place bets'
    case 'DEALING':
      return 'Dealing'
    case 'INSURANCE':
      return 'Insurance'
    case 'PLAYER_TURNS':
      return table.canAct ? 'Your turn' : 'Players'
    case 'DEALER_TURN':
      return 'Dealer'
    default:
      return 'Payout'
  }
})
const showTimer = computed(() => table.canAct || !!table.insuranceOffer || (table.closesAt !== null && waiting.value))

/** The announced sentence; never names a hidden card or an outcome before it is shown. */
const status = computed(() => {
  const s = snap.value
  if (!table.yourSeat) return 'Pick an empty seat to join the table.'
  if (table.insuranceOffer) {
    return table.insuranceOffer.evenMoney
      ? 'Dealer shows an ace. Take even money (paid 1:1 now)?'
      : `Dealer shows an ace. Insure for ${format(table.insuranceOffer.amount)} chips? Pays 2:1.`
  }
  if (table.canAct) {
    const hand = s.seats.find((x) => x.isYou)?.hands.find((h) => isTurn(h.id))
    return hand
      ? `Your hand: ${totalText(hand.total, hand.soft)} against the dealer's ${s.dealer.visibleTotal}. ${table.countdown}s to act.`
      : 'Your turn.'
  }
  if (s.phase === 'WAITING_FOR_BETS') {
    if (table.placed) return `Bet placed. The cards come when everyone has bet, or in ${table.countdown}s.`
    if (table.result && !table.animating) return table.result
    if (table.bet < BLACKJACK_RULES.minBet) return `Add chips: minimum bet ${BLACKJACK_RULES.minBet}.`
    return `Bet ${format(table.bet)}. Press ${table.server ? 'Bet' : 'Deal'}.`
  }
  if (s.phase === 'PAYOUT' && table.result && !table.animating) return table.result
  if (turnSeat.value && !table.animating) return `Waiting for ${turnSeat.value.name}…`
  return s.phase === 'DEALER_TURN' ? 'Dealer plays.' : 'Dealing…'
})

// ---- Result banner (your round, after the payout has played)
const dismissed = ref(false)
watch(
  () => snap.value.roundId,
  () => (dismissed.value = false),
)
const banner = computed(() => {
  const mine = you.value
  if (dismissed.value || table.animating || snap.value.phase !== 'PAYOUT' || !mine || !table.result) return null
  const settled = mine.hands.filter((h) => h.outcome)
  if (!settled.length) return null
  const net = settled.reduce((sum, h) => sum + (h.paid ?? 0) - h.bet, 0)
  const blackjack = settled.some((h) => h.outcome === 'blackjack')
  if (net > 0)
    return {
      tier: blackjack ? ('big' as const) : ('small' as const),
      title: blackjack ? 'Blackjack' : 'Win',
      amount: net,
      detail: settled.map((h) => OUTCOME[h.outcome!]).join(' · '),
    }
  if (net === 0 && settled.every((h) => h.outcome === 'push'))
    return { tier: 'push' as const, title: 'Push', amount: undefined, detail: 'Your stake is returned.' }
  return null
})

// ---- Betting
const CHIPS = [10, 50, 100, 500, 1000]
function addChip(value: number) {
  const next = Math.min(BLACKJACK_RULES.maxBet, session.spendable, table.bet + value)
  if (next === table.bet) return
  table.bet = next
  tap('chip-place')
}
function clearBet() {
  table.bet = 0
  tap()
}
function sit(index: number) {
  table.sit(index)
  tap('chip-place')
}
</script>

<template>
  <div v-if="still" class="bj-still">
    <GameStage
      ref="stageRef"
      :factory="factory"
      :channel="table.channel"
      :snapshot="table.snapshot"
      :frozen-time="frozenTime ?? 4"
      label="Loading the table"
      @ready="onReady"
    />
  </div>
  <GameShell v-else v-model:drawer="drawer" class="neon-dress bj-neon" title="Blackjack" drawer-title="Table rules" @insets="onInsets">
    <template #stage>
      <div class="bj-stage">
        <GameStage
          ref="stageRef"
          :factory="factory"
          :channel="table.channel"
          :snapshot="table.snapshot"
          :frozen-time="frozenTime"
          label="Loading the table"
          @ready="onReady"
          @cue="onCue"
        >
          <template #fallback>
            <div class="bj-fallback">
              <div class="bj-fallback__board">
                <Blackjack2D />
              </div>
            </div>
          </template>
          <template #anchor="{ anchor }">
            <!-- Seat plates -->
            <template v-if="anchor.id.startsWith('seat:')">
              <template v-for="seat in [seatsByIndex.get(Number(anchor.id.slice(5)))]" :key="anchor.id">
                <div
                  v-if="seat?.playerId"
                  class="bj-seat"
                  :class="{ 'is-you': seat.isYou, 'is-turn': turnSeat?.seat === seat.seat, 'is-away': !seat.connected }"
                >
                  <Avatar :user="getUser(seat.playerId)" size="xs" class="bj-seat__avatar" />
                  <span class="bj-seat__text">
                    <span class="bj-seat__name">{{ seat.isYou ? 'You' : seat.name }}</span>
                    <span class="bj-seat__stack tabular">{{ format(seat.stack) }}</span>
                  </span>
                </div>
                <button v-else-if="seat && canSit" type="button" class="bj-seat bj-seat--empty" @click="sit(seat.seat)">Sit here</button>
              </template>
            </template>
            <!-- Hand totals -->
            <template v-else-if="anchor.id.startsWith('hand:')">
              <template v-for="entry in [hands.get(anchor.id.slice(5))]" :key="anchor.id">
                <span
                  v-if="entry && entry.hand.cards.length"
                  class="bj-total tabular"
                  :class="{
                    'is-turn': isTurn(entry.hand.id),
                    'is-you': entry.seat.isYou,
                    'is-win': entry.hand.outcome === 'win' || entry.hand.outcome === 'blackjack' || entry.hand.outcome === 'even-money',
                    'is-lose': entry.hand.outcome === 'lose' || entry.hand.outcome === 'bust' || entry.hand.endReason === 'bust',
                  }"
                  aria-hidden="true"
                >
                  {{ totalText(entry.hand.total, entry.hand.soft) }}<small v-if="handLabel(entry.hand)">{{ handLabel(entry.hand) }}</small>
                </span>
              </template>
            </template>
            <span
              v-else-if="anchor.id === 'dealer' && dealerText"
              class="bj-total bj-total--dealer tabular"
              :class="{ 'is-lose': pinned.dealer.bust }"
              aria-hidden="true"
            >
              <small>Dealer</small>{{ dealerText }}<small v-if="pinned.dealer.bust">Bust</small>
            </span>
          </template>
        </GameStage>
      </div>
    </template>

    <template #info>
      <span class="bj-info">
        <span v-if="table.handNo" class="tabular">Hand #{{ table.handNo }}</span>
        <span class="bj-info__dim">{{ table.occupied }}/5 seats</span>
      </span>
    </template>

    <template #status>
      <span class="bj-status">
        <span class="bj-status__phase" :class="{ 'is-live': table.canAct || !!table.insuranceOffer || waiting }">{{ phaseLabel }}</span>
        <strong v-if="showTimer" class="tabular bj-status__count" :class="{ 'is-low': table.countdown <= 5 }"
          >{{ table.countdown }}s</strong
        >
      </span>
    </template>

    <template #banner>
      <ResultBanner
        v-if="banner"
        :tier="banner.tier"
        :title="banner.title"
        :amount="banner.amount"
        :detail="banner.detail"
        @dismiss="dismissed = true"
      />
    </template>

    <template #actions>
      <div class="bj-hud">
        <p class="bj-line" :class="{ 'is-turn': table.canAct || !!table.insuranceOffer }" aria-live="polite">{{ status }}</p>
        <p v-if="table.problem" class="bj-line bj-line--problem" role="alert">{{ table.problem }}</p>

        <!-- Insurance -->
        <div v-if="table.insuranceOffer" class="bj-row" role="group" aria-label="Insurance">
          <ActionButton variant="primary" hotkey="i" @click="table.insure(true)">{{
            table.insuranceOffer.evenMoney ? 'Even money' : 'Insure'
          }}</ActionButton>
          <ActionButton variant="secondary" hotkey="n" @click="table.insure(false)">No thanks</ActionButton>
        </div>

        <!-- Your moves -->
        <div v-else-if="table.canAct" class="bj-row bj-moves" role="group" aria-label="Your move">
          <ActionButton variant="primary" hotkey="h" :disabled="!can('hit')" @click="table.hit()">Hit</ActionButton>
          <ActionButton variant="secondary" hotkey="s" :disabled="!can('stand')" @click="table.stand()">Stand</ActionButton>
          <ActionButton variant="secondary" hotkey="d" :disabled="!can('double')" @click="table.double()">Double</ActionButton>
          <ActionButton variant="secondary" hotkey="p" :disabled="!can('split')" @click="table.split()">Split</ActionButton>
        </div>

        <!-- Betting -->
        <div v-else-if="snap.phase === 'WAITING_FOR_BETS' && table.yourSeat" class="bj-row">
          <div class="bj-chips" role="group" aria-label="Add chips to your bet">
            <button
              v-for="value in CHIPS"
              :key="value"
              type="button"
              class="bj-chip"
              :aria-label="`Add ${value >= 1000 ? `${value / 1000}K` : value} chips`"
              :disabled="!choosing || table.bet + value > BLACKJACK_RULES.maxBet || table.bet + value > session.spendable"
              @click="addChip(value)"
            >
              <CasinoChip :value="value" :size="40" />
            </button>
          </div>
          <p class="bj-bet tabular">
            <span>{{ format(table.bet) }}</span>
            <span class="bj-bet__label">bet · {{ BLACKJACK_RULES.minBet }}–{{ format(BLACKJACK_RULES.maxBet) }}</span>
          </p>
          <ActionButton variant="quiet" :disabled="!choosing || !table.bet" @click="clearBet()">Clear</ActionButton>
          <ActionButton variant="primary" round hotkey=" " :disabled="!table.canBet" @click="table.start()">{{
            table.server ? 'Bet' : 'Deal'
          }}</ActionButton>
          <ActionButton variant="quiet" :disabled="!choosing" @click="table.leave()">Leave</ActionButton>
        </div>

        <div v-else-if="!table.yourSeat" class="bj-row">
          <ActionButton
            variant="primary"
            :disabled="!canSit || !table.seats.some((s) => !s.userId)"
            @click="sit(table.seats.find((s) => !s.userId)?.seat ?? 0)"
            >Take a seat</ActionButton
          >
        </div>
      </div>
    </template>

    <template #drawer>
      <h3>The game</h3>
      <p>
        {{
          table.server
            ? 'Six decks, shuffled afresh for every hand from the seed the round committed to.'
            : 'Six decks, reshuffled at 75% penetration.'
        }}
        The dealer stands on all 17s and peeks for blackjack under an ace or ten.
      </p>
      <h3>Payouts</h3>
      <p>Blackjack pays 3:2; 21 after a split pays 1:1. Insurance pays 2:1; even money is offered on your blackjack against an ace.</p>
      <h3>Moves</h3>
      <ul>
        <li><strong class="text-ink">Hit (H)</strong> takes a card; <strong class="text-ink">Stand (S)</strong> keeps your total.</li>
        <li><strong class="text-ink">Double (D)</strong> doubles the bet for exactly one more card, on any two cards and after a split.</li>
        <li>
          <strong class="text-ink">Split (P)</strong> a pair into two hands, up to {{ BLACKJACK_RULES.maxHands }}. Split aces get one card
          each.
        </li>
      </ul>
      <h3>Time</h3>
      <p>
        You have {{ BLACKJACK_RULES.turnMs / 1000 }} seconds per decision; then the hand stands. Limits {{ BLACKJACK_RULES.minBet }}–{{
          format(BLACKJACK_RULES.maxBet)
        }}
        chips.
      </p>
      <h3>Journal</h3>
      <p v-if="!table.log.length">No hands yet.</p>
      <ul v-else>
        <li v-for="(entry, index) in table.log.slice(0, 8)" :key="index">{{ entry }}</li>
      </ul>
    </template>
  </GameShell>
</template>

<style scoped>
/* ── Retrowave dress, scoped to this page (as on the slot and Crazy Time). ── */
.bj-neon :deep(.hud-plate) {
  box-shadow:
    0 0 0 1px rgb(167 123 255 / 0.08),
    0 0 18px -6px rgb(255 42 138 / 0.35),
    0 10px 30px -12px rgb(0 0 0 / 0.8);
}
.bj-neon :deep(.hud-icon-btn:hover) {
  color: var(--c-neon-cyan);
}
.bj-neon :deep(.game-shell__title) {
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
  .bj-neon :deep(.game-shell__title) {
    font-size: 1.15rem;
    letter-spacing: 0.26em;
  }
}
@media (max-width: 767px) {
  .bj-neon :deep(.game-shell__scrim--top) {
    height: calc(var(--hud-top) + 20px);
    background: linear-gradient(180deg, rgb(3 0 8 / 0.9), rgb(3 0 8 / 0.7) calc(100% - 20px), transparent);
  }
}
.bj-neon :deep(.game-shell__actions) {
  padding-top: 1.25rem;
  background: linear-gradient(0deg, rgb(3 0 8 / 0.94), rgb(3 0 8 / 0.8) calc(100% - 1.25rem), transparent);
}
.bj-neon :deep(.game-shell__banner) {
  /* Down on the near rail, clear of the cards and totals. */
  place-items: end center;
  padding-bottom: 0.25rem;
}
.bj-neon :deep(.game-shell__actions-inner) {
  max-width: 980px;
}
.bj-neon :deep(.action-btn--round) {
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
.bj-neon :deep(.action-btn--round:disabled) {
  filter: saturate(0.3) brightness(0.6);
  box-shadow:
    0 0 0 3px var(--c-stage),
    0 0 0 5px rgb(25 211 255 / 0.35);
}
.bj-neon :deep(.action-btn--round .action-btn__key) {
  display: none;
}
.bj-neon :deep(.action-btn) {
  font-family: var(--font-sans);
  letter-spacing: 0.1em;
  text-transform: uppercase;
}

.bj-still {
  position: fixed;
  inset: 0;
  z-index: 200;
  background: var(--c-stage);
}
.bj-stage {
  position: relative;
  width: 100%;
  height: 100%;
}
.bj-fallback {
  display: grid;
  place-items: center;
  height: 100%;
  overflow: auto;
  padding: calc(var(--hud-top, 0px) + 0.75rem) 0.75rem calc(var(--hud-bottom, 0px) + 0.75rem);
  background:
    radial-gradient(70% 60% at 50% 45%, rgb(25 211 255 / 0.12), transparent 70%),
    radial-gradient(120% 90% at 50% 100%, var(--c-stage-glow), var(--c-stage) 70%);
}
.bj-fallback__board {
  width: min(100%, 760px);
}

/* ── pinned to the table ── */
.bj-seat {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  transform: translate(-50%, 0);
  padding: 0.2rem 0.6rem 0.2rem 0.25rem;
  border-radius: 999px;
  background: rgb(8 2 20 / 0.78);
  box-shadow: inset 0 0 0 1px rgb(167 123 255 / 0.35);
  color: var(--c-neon-ink);
  font-size: 0.75rem;
  line-height: 1.1;
  white-space: nowrap;
  pointer-events: none;
}
.bj-seat.is-you {
  box-shadow:
    inset 0 0 0 1px var(--c-neon-cyan),
    0 0 14px rgb(25 211 255 / 0.4);
}
.bj-seat.is-turn {
  box-shadow:
    inset 0 0 0 1.5px var(--c-neon-pink),
    0 0 16px rgb(255 42 138 / 0.55);
}
.bj-seat.is-away {
  opacity: 0.55;
}
.bj-seat__text {
  display: grid;
}
.bj-seat__name {
  font-weight: 600;
}
.bj-seat__stack {
  font-size: 0.6875rem;
  color: var(--c-neon-amber);
}
.bj-seat--empty {
  padding: 0.35rem 0.8rem;
  font-weight: 600;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--c-neon-cyan);
  box-shadow: inset 0 0 0 1px rgb(25 211 255 / 0.6);
  pointer-events: auto;
  cursor: pointer;
}
.bj-seat--empty:hover,
.bj-seat--empty:focus-visible {
  background: rgb(25 211 255 / 0.15);
  outline: none;
}
.bj-total {
  display: inline-flex;
  align-items: baseline;
  gap: 0.35rem;
  transform: translate(-50%, -50%);
  padding: 0.1rem 0.55rem;
  border-radius: 999px;
  background: rgb(8 2 20 / 0.82);
  box-shadow: inset 0 0 0 1px rgb(167 123 255 / 0.45);
  color: var(--c-neon-ink);
  font-size: 0.875rem;
  font-weight: 700;
  line-height: 1.3;
  white-space: nowrap;
  pointer-events: none;
}
.bj-total small {
  font-size: 0.625rem;
  font-weight: 600;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--c-muted);
}
.bj-total.is-you {
  box-shadow: inset 0 0 0 1px rgb(25 211 255 / 0.7);
}
.bj-total.is-turn {
  box-shadow:
    inset 0 0 0 1.5px var(--c-neon-cyan),
    0 0 14px rgb(25 211 255 / 0.6);
}
.bj-total.is-win {
  box-shadow:
    inset 0 0 0 1.5px var(--c-neon-amber),
    0 0 14px rgb(255 179 71 / 0.55);
}
.bj-total.is-win small {
  color: var(--c-neon-amber);
}
.bj-total.is-lose {
  opacity: 0.7;
}
.bj-total.is-lose small {
  color: var(--c-neon-pink);
}
.bj-total--dealer {
  font-size: 0.9375rem;
}

/* ── top bar ── */
.bj-info {
  display: inline-flex;
  gap: 0.6rem;
  font-size: 0.8125rem;
  font-weight: 600;
}
.bj-info__dim {
  color: var(--c-muted);
}
@media (max-width: 479px) {
  .bj-info__dim {
    display: none;
  }
}
.bj-status {
  display: inline-flex;
  align-items: baseline;
  gap: 0.6rem;
  white-space: nowrap;
}
.bj-status__phase {
  text-transform: uppercase;
  letter-spacing: 0.14em;
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--c-muted);
}
.bj-status__phase.is-live {
  color: var(--c-neon-cyan);
}
.bj-status__count {
  color: var(--c-neon-ink);
}
.bj-status__count.is-low {
  color: var(--c-neon-pink);
  text-shadow: 0 0 10px rgb(255 42 138 / 0.7);
}

/* ── bottom HUD ── */
.bj-hud {
  display: grid;
  gap: 0.6rem;
  width: 100%;
}
.bj-line {
  min-height: 1.25rem;
  text-align: center;
  font-size: 0.875rem;
  color: var(--c-neon-ink);
}
.bj-line.is-turn {
  color: var(--c-neon-cyan);
  font-weight: 600;
}
.bj-row {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.6rem 1rem;
  flex-wrap: wrap;
}
.bj-moves :deep(.action-btn) {
  min-width: 6.5rem;
}
.bj-chips {
  display: inline-flex;
  gap: 0.35rem;
}
.bj-chip {
  border-radius: 999px;
  transition: transform 140ms;
}
.bj-chip:hover:not(:disabled) {
  transform: translateY(-3px);
}
.bj-chip:focus-visible {
  outline: 2px solid var(--c-focus);
  outline-offset: 3px;
}
.bj-chip:disabled {
  opacity: 0.4;
}
.bj-bet {
  display: grid;
  min-width: 5rem;
  font-size: 1.125rem;
  font-weight: 700;
  line-height: 1.15;
}
.bj-bet__label {
  font-size: 0.6875rem;
  font-weight: 500;
  color: var(--c-muted);
}
@media (max-width: 479px) {
  .bj-row {
    gap: 0.45rem 0.6rem;
  }
  .bj-chip :deep(svg) {
    width: 34px;
    height: 34px;
  }
  .bj-moves :deep(.action-btn) {
    min-width: 0;
    flex: 1 1 0;
  }
  .bj-seat {
    font-size: 0.6875rem;
  }
}
@media (prefers-reduced-motion: reduce) {
  .bj-chip {
    transition: none;
  }
}
/* Narrow phones: the whole title, between the back button and the balance. */
@media (max-width: 389px) {
  .bj-neon :deep(.game-shell__title) {
    font-size: 0.82rem;
    letter-spacing: 0.06em;
  }
}
.bj-line.bj-line--problem {
  color: var(--c-lose);
}
</style>
