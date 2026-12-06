<script setup lang="ts">
/**
 * Poker at /games/poker: the 3D ten-seat table (GameStage) in the shared GameShell,
 * in the retrowave dress of the other games. Nameplates, bets and the pot are DOM
 * pinned to scene anchors; your hand, the moves and bet sizing, the timer and the
 * result sentence stay in the DOM (keyboard + aria-live). Without WebGL the table
 * falls back to Poker2D.
 *
 * Keys: F fold · C check or call · R bet or raise
 * Query: ?still (bare scene, no HUD: lobby captures)  ?t=<seconds> (frozen clock)
 */
import { computed, onMounted, ref, shallowRef, toRaw, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ChevronDown, Plus } from '@lucide/vue'
import Avatar from '@/components/Avatar.vue'
import PlayingCard from '@/components/PlayingCard.vue'
import Poker2D from '@/components/fallback/Poker2D.vue'
import HandHistory from '@/components/poker/HandHistory.vue'
import GameStage from '@/components/stage/GameStage.vue'
import ActionButton from '@/components/stage/hud/ActionButton.vue'
import GameShell from '@/components/stage/hud/GameShell.vue'
import ResultBanner from '@/components/stage/hud/ResultBanner.vue'
import SlideOver from '@/components/stage/hud/SlideOver.vue'
import { tap } from '@/components/stage/hud/shell'
import { YOU, getUser } from '@/mock/data'
import { cardLabel, isHidden } from '@/shared/cards'
import { describeHand } from '@/shared/poker/describe'
import type { PokerActionType, PokerSeatView } from '@/shared/poker/events'
import { POKER_RULES, usePokerStore } from '@/stores/poker'
import { useSessionStore } from '@/stores/session'
import type { GameScene } from '@/three/core/types'
import type { PokerScene } from '@/three/games/poker'

const game = usePokerStore()
const session = useSessionStore()
const route = useRoute()
const still = route.query.still !== undefined
const frozenTime = computed(() => {
  const value = Number(route.query.t)
  return route.query.t !== undefined && Number.isFinite(value) ? value : null
})
const drawer = ref(false)
const tablesOpen = ref(false)
const format = (value: number) => value.toLocaleString('en-US')

// ---- 3D stage
const factory = () => import('@/three/games/poker').then((m) => m.createScene)
const stageRef = ref<InstanceType<typeof GameStage> | null>(null)
const scene = shallowRef<PokerScene | null>(null)
const insets = ref({ top: 0, bottom: 0 })
function onInsets(next: { top: number; bottom: number }) {
  insets.value = next
  scene.value?.setInsets(next)
}
function onReady(next: GameScene) {
  const ready = next as PokerScene
  scene.value = ready
  ready.setSource(() => toRaw(game.snapshot))
  ready.setInsets(still ? { top: 0, bottom: 0 } : insets.value)
  if (still) ready.setShot('hero')
  stageRef.value?.sync()
  if (import.meta.env.DEV)
    (window as unknown as Record<string, unknown>).__poker = { stage: stageRef.value?.stage, scene: next, game, session }
}

// ---- Table state
const snap = computed(() => game.snapshot)
/** What the table shows: the scene reports when an event has finished playing, so
 *  stacks, bets and results never run ahead of the cards and chips. */
const shown = shallowRef(toRaw(game.snapshot))
function onCue(cue: { type: string }) {
  if (cue.type === 'shown') shown.value = toRaw(game.snapshot)
}
const pinned = computed(() => (scene.value && shown.value.tableId === snap.value.tableId ? shown.value : snap.value))
const seats = computed(() => new Map(pinned.value.seats.map((s) => [s.seat, s])))
const you = computed(() => pinned.value.seats.find((s) => s.isYou))
const legal = computed(() => game.legal)
const seated = computed(() => !!game.yourSeat)
const canBuyIn = computed(() => game.canBuyIn)
const inHandNow = computed(() => pinned.value.phase !== 'WAITING' && !!pinned.value.handId)

const ACTION: Record<PokerActionType, string> = {
  fold: 'Fold',
  check: 'Check',
  call: 'Call',
  bet: 'Bet',
  raise: 'Raise',
  'all-in': 'All in',
}
/** The second line of a nameplate: the most telling thing about this seat right now. */
function badge(seat: PokerSeatView): { text: string; tone: string } | null {
  if (seat.won > 0) return { text: `+${format(seat.won)}`, tone: 'win' }
  if (seat.shown) return { text: seat.shown.name.split(',')[0]!, tone: 'shown' }
  if (seat.folded) return { text: 'Fold', tone: 'fold' }
  if (seat.allIn) return { text: 'All in', tone: 'allin' }
  if (!seat.inHand && inHandNow.value) return { text: 'Next hand', tone: 'fold' }
  if (seat.lastAction)
    return { text: ACTION[seat.lastAction], tone: seat.lastAction === 'raise' || seat.lastAction === 'bet' ? 'raise' : 'act' }
  return null
}
const toAct = computed(() => snap.value.toAct)
/** CSS drains the timer bar; a negative delay starts it part-way through. */
const timer = computed(() => {
  const t = toAct.value
  if (!t) return undefined
  return { animationDuration: `${t.timeoutMs}ms`, animationDelay: `${Math.min(0, t.deadline - Date.now() - t.timeoutMs)}ms` }
})

// Sitting down or standing up is not an event: show it at once when nothing is moving.
watch(
  () => snap.value.seats.map((s) => s.playerId ?? '').join(),
  () => {
    if (!game.animating) stageRef.value?.sync()
  },
  { flush: 'post' },
)

// ---- Your hand
const hole = computed(() => you.value?.cards ?? [])
const handName = computed(() =>
  describeHand(hole.value.filter((c) => !isHidden(c)) as Parameters<typeof describeHand>[0], pinned.value.board),
)
const handNote = computed(() => {
  const mine = you.value
  if (!mine) return seated.value ? 'Next hand' : 'Watching'
  if (mine.folded) return 'Folded'
  if (!mine.cards.length) return 'Next hand'
  return handName.value
})

// ---- Bet sizing
const raiseTo = ref(0)
/** The scene previews your chips only once you start choosing an amount. */
const sizing = ref(false)
watch(
  () => legal.value && `${snap.value.handId}-${legal.value.seat}-${legal.value.minRaiseTo}-${legal.value.committed}`,
  () => {
    sizing.value = false
    if (legal.value) raiseTo.value = legal.value.minRaiseTo
  },
  { immediate: true },
)
const clampRaise = (value: number) => {
  const l = legal.value
  return l ? Math.max(l.minRaiseTo, Math.min(l.maxRaiseTo, Math.round(value) || l.minRaiseTo)) : 0
}
const presets = computed(() => {
  const l = legal.value
  if (!l?.canRaise) return []
  const pot = snap.value.potTotal + l.call
  const share = (k: number) => clampRaise(l.committed + l.call + pot * k)
  return [
    { label: 'Min', to: l.minRaiseTo },
    { label: '½ pot', to: share(0.5) },
    { label: '¾ pot', to: share(0.75) },
    { label: 'Pot', to: share(1) },
    { label: 'Max', to: l.maxRaiseTo },
  ]
})
function choose(value: number) {
  raiseTo.value = value
  sizing.value = true
  tap('chip-place')
}
watch([sizing, raiseTo, legal, scene], () => {
  const l = legal.value
  scene.value?.setPreview(l?.canRaise && sizing.value ? clampRaise(raiseTo.value) - l.committed : null)
})
const raiseIsAllIn = computed(() => !!legal.value && clampRaise(raiseTo.value) >= legal.value.maxRaiseTo)

function fold() {
  game.act('fold')
}
function checkOrCall() {
  const l = legal.value
  if (!l) return
  game.act(l.check ? 'check' : l.call >= l.stack ? 'all-in' : 'call')
}
function raise() {
  const l = legal.value
  if (!l?.canRaise) return
  game.act(l.raiseKind, clampRaise(raiseTo.value))
}
const callLabel = computed(() => {
  const l = legal.value
  if (!l || l.check) return 'Check'
  return l.call >= l.stack ? 'Call all in' : 'Call'
})

// ---- Words
const phaseLabel = computed(() => {
  if (game.yourTurn) return 'Your turn'
  return ({ WAITING: 'Waiting', PREFLOP: 'Pre-flop', FLOP: 'Flop', TURN: 'Turn', RIVER: 'River', SHOWDOWN: 'Showdown' } as const)[
    pinned.value.phase
  ]
})
/** The announced sentence; it never names a card or a result before it is shown. */
const status = computed(() => {
  const s = snap.value
  const board = pinned.value.board.length ? ` Board: ${pinned.value.board.map((c) => cardLabel(c)).join(', ')}.` : ''
  if (game.yourTurn && legal.value) {
    const l = legal.value
    return `Your turn: ${l.check ? 'check or bet' : `${format(l.call)} to call into ${format(s.potTotal)}`}.${board}`
  }
  if (s.result && !game.animating) return s.result
  if (game.server && !s.tableId) return 'Fetching the tables…'
  if (!seated.value) return 'You are watching. Take any empty seat to play.'
  if (toAct.value) return `Waiting for ${s.seats.find((x) => x.seat === toAct.value!.seat)?.name ?? 'the table'}.${board}`
  if (pinned.value.phase === 'WAITING') return 'Waiting for players.'
  return board.trim() || 'Dealing.'
})

// ---- Result banner (your big pots, once the chips have arrived; small ones are
//      told by your plate and the sentence, so the winning cards stay in view)
const dismissed = ref(false)
watch(
  () => `${snap.value.tableId}-${snap.value.handId}`,
  () => (dismissed.value = false),
)
const banner = computed(() => {
  const mine = pinned.value.seats.find((s) => s.isYou)
  if (dismissed.value || game.animating || pinned.value.phase !== 'SHOWDOWN' || !mine?.won) return null
  const blinds = mine.won / pinned.value.bigBlind
  if (blinds < 40) return null
  const huge = blinds >= 100
  return {
    tier: huge ? ('huge' as const) : ('big' as const),
    title: huge ? 'Huge pot' : 'Big pot',
    amount: mine.won,
    detail: mine.shown?.name ?? 'Everyone else folded',
  }
})

// ---- Tables and seats
const tableName = computed(() => snap.value.tableName.split(' · ')[0])
const tableList = computed(() =>
  game.tables.map((t) => ({
    id: t.id,
    name: t.name,
    blinds: t.blinds,
    players: t.seats.filter((s) => s.userId).length,
    mine: t.seats.some((s) => s.userId === YOU.id),
    active: t.id === game.activeTableId,
  })),
)
function watchTable(id: string) {
  game.selectTable(id)
  tablesOpen.value = false
  tap()
}
function sit(index?: number, tableId = game.activeTableId) {
  game.join(tableId, index)
  tablesOpen.value = false
  tap('chip-place')
}
function newTable() {
  game.createTable()
  tablesOpen.value = false
  tap()
}

onMounted(() => game.resume())
</script>

<template>
  <div v-if="still" class="pk-still">
    <GameStage
      ref="stageRef"
      :factory="factory"
      :channel="game.channel"
      :snapshot="game.snapshot"
      :frozen-time="frozenTime ?? 4"
      label="Loading the table"
      @ready="onReady"
    />
  </div>
  <GameShell v-else v-model:drawer="drawer" class="neon-dress pk-neon" title="Poker" drawer-title="Table rules" @insets="onInsets">
    <template #stage>
      <div class="pk-stage">
        <GameStage
          ref="stageRef"
          :factory="factory"
          :channel="game.channel"
          :snapshot="game.snapshot"
          :frozen-time="frozenTime"
          label="Loading the table"
          @ready="onReady"
          @cue="onCue"
        >
          <template #fallback>
            <div class="pk-fallback">
              <div class="pk-fallback__board">
                <Poker2D @sit="sit()" />
              </div>
            </div>
          </template>
          <template #anchor="{ anchor }">
            <!-- Nameplates -->
            <template v-if="anchor.id.startsWith('seat:')">
              <template v-for="seat in [seats.get(Number(anchor.id.slice(5)))]" :key="anchor.id">
                <div
                  v-if="seat?.playerId"
                  class="pk-seat"
                  :class="{ 'is-you': seat.isYou, 'is-turn': toAct?.seat === seat.seat, 'is-folded': seat.folded, 'is-win': seat.won > 0 }"
                >
                  <Avatar :user="getUser(seat.playerId)" size="xs" class="pk-seat__avatar" />
                  <span class="pk-seat__text">
                    <span class="pk-seat__name"
                      >{{ seat.isYou ? 'You' : seat.name }}<span v-if="seat.isButton" class="sr-only"> (dealer)</span></span
                    >
                    <span class="pk-seat__stack tabular">{{ format(seat.stack) }}</span>
                  </span>
                  <template v-for="tag in [badge(seat)]" :key="tag?.text">
                    <span v-if="tag" class="pk-seat__badge tabular" :class="`is-${tag.tone}`">{{ tag.text }}</span>
                  </template>
                  <span v-if="toAct?.seat === seat.seat" :key="toAct.deadline" class="pk-seat__timer" aria-hidden="true"
                    ><i :style="timer"
                  /></span>
                </div>
                <button
                  v-else-if="seat && !seated"
                  type="button"
                  class="pk-sit"
                  :disabled="!canBuyIn"
                  :aria-label="`Take seat ${seat.seat + 1}`"
                  @click="sit(seat.seat)"
                >
                  Sit
                </button>
                <span v-else class="pk-empty" aria-hidden="true" />
              </template>
            </template>
            <!-- Bets -->
            <template v-else-if="anchor.id.startsWith('bet:')">
              <template v-for="seat in [seats.get(Number(anchor.id.slice(4)))]" :key="anchor.id">
                <span v-if="seat?.committed" class="pk-bet tabular" aria-hidden="true">{{ format(seat.committed) }}</span>
              </template>
            </template>
            <!-- Pot -->
            <div v-else-if="anchor.id === 'pot' && pinned.potTotal > 0" class="pk-pot tabular" aria-hidden="true">
              <span class="pk-pot__main"><small>Pot</small>{{ format(pinned.potTotal) }}</span>
              <span v-if="pinned.pots.length > 1" class="pk-pot__sides">
                <span v-for="(pot, index) in pinned.pots" :key="index"
                  >{{ index === 0 ? 'Main' : `Side ${index}` }} {{ format(pot.amount) }}</span
                >
              </span>
            </div>
          </template>
        </GameStage>
      </div>
    </template>

    <template #info>
      <button type="button" class="pk-table-btn" aria-haspopup="dialog" :aria-expanded="tablesOpen" @click="tablesOpen = true">
        <span class="pk-table-btn__name">{{ tableName }}</span>
        <span class="pk-table-btn__dim tabular">#{{ snap.handNo }}</span>
        <ChevronDown :size="15" aria-hidden="true" />
        <span class="sr-only">Choose a table</span>
      </button>
    </template>

    <template #status>
      <span class="pk-status">
        <span class="pk-status__phase" :class="{ 'is-live': game.yourTurn }">{{ phaseLabel }}</span>
        <strong v-if="toAct" class="tabular pk-status__count" :class="{ 'is-low': game.countdown <= 5 && game.yourTurn }"
          >{{ game.countdown }}s</strong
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
      <div class="pk-hud">
        <p class="pk-line" :class="{ 'is-turn': game.yourTurn }" aria-live="polite">{{ status }}</p>
        <p v-if="game.problem" class="pk-line pk-line--problem" role="alert">{{ game.problem }}</p>

        <div v-if="!seated" class="pk-join">
          <ActionButton
            variant="primary"
            size="lg"
            :disabled="!canBuyIn || !snap.seats.some((s) => !s.playerId)"
            :sub="`${format(game.buyInAmount)} chips`"
            @click="sit()"
            >Take a seat</ActionButton
          >
          <ActionButton variant="secondary" size="lg" @click="tablesOpen = true">Other tables</ActionButton>
          <label class="pk-buyin">
            <span class="pk-buyin__label tabular">Buy-in {{ format(game.buyInAmount) }}</span>
            <input
              v-model.number="game.buyIn"
              class="pk-slider"
              type="range"
              :min="POKER_RULES.minBuyIn"
              :max="POKER_RULES.maxBuyIn"
              :step="POKER_RULES.bigBlind * 5"
              :disabled="!canBuyIn"
            />
          </label>
        </div>

        <div v-else class="pk-dock">
          <section class="pk-hand" aria-label="Your hand">
            <div class="pk-hand__cards">
              <PlayingCard v-for="card in hole" :key="card.id" :card="card" size="md" />
              <template v-if="!hole.length">
                <span class="pk-hand__slot" aria-hidden="true" />
                <span class="pk-hand__slot" aria-hidden="true" />
              </template>
            </div>
            <div class="pk-hand__text">
              <p class="pk-hand__name">{{ handNote }}</p>
              <button v-if="game.yourSeat?.sittingOut" type="button" class="pk-leave" @click="game.comeBack()">I'm back</button>
              <button type="button" class="pk-leave" :disabled="!!game.yourSeat?.leaving" @click="game.leave()">
                {{ game.yourSeat?.leaving ? 'Leaving after this hand' : 'Leave table' }}
              </button>
            </div>
          </section>

          <section class="pk-moves" aria-label="Your move">
            <div class="pk-sizing" :class="{ 'is-off': !legal?.canRaise }" :inert="!legal?.canRaise">
              <div class="pk-presets" role="group" aria-label="Bet size">
                <button
                  v-for="preset in presets.length
                    ? presets
                    : [
                        { label: 'Min', to: 0 },
                        { label: '½ pot', to: 0 },
                        { label: '¾ pot', to: 0 },
                        { label: 'Pot', to: 0 },
                        { label: 'Max', to: 0 },
                      ]"
                  :key="preset.label"
                  type="button"
                  class="pk-preset"
                  :class="{ 'is-on': !!legal && raiseTo === preset.to }"
                  @click="choose(preset.to)"
                >
                  {{ preset.label }}
                </button>
              </div>
              <input
                class="pk-slider"
                type="range"
                aria-label="Raise to"
                :min="legal?.minRaiseTo ?? 0"
                :max="legal?.maxRaiseTo ?? 1"
                :step="POKER_RULES.smallBlind"
                :value="raiseTo"
                @input="((raiseTo = Number(($event.target as HTMLInputElement).value)), (sizing = true))"
              />
              <input
                class="pk-amount tabular"
                type="number"
                inputmode="numeric"
                aria-label="Raise amount"
                :min="legal?.minRaiseTo"
                :max="legal?.maxRaiseTo"
                :value="legal?.canRaise ? raiseTo : ''"
                @change="((raiseTo = clampRaise(Number(($event.target as HTMLInputElement).value))), (sizing = true))"
              />
            </div>
            <div class="pk-buttons">
              <ActionButton variant="danger" hotkey="f" :disabled="!legal" @click="fold()">Fold</ActionButton>
              <ActionButton
                variant="secondary"
                hotkey="c"
                :disabled="!legal"
                :sub="legal && !legal.check ? format(legal.call) : undefined"
                @click="checkOrCall()"
                >{{ callLabel }}</ActionButton
              >
              <ActionButton
                variant="primary"
                hotkey="r"
                :disabled="!legal?.canRaise"
                :sub="legal?.canRaise ? format(clampRaise(raiseTo)) : undefined"
                @click="raise()"
              >
                {{ raiseIsAllIn ? 'All in' : legal?.raiseKind === 'bet' ? 'Bet' : 'Raise' }}
              </ActionButton>
              <ActionButton class="pk-allin" variant="secondary" :disabled="!legal?.allIn" @click="game.act('all-in')">All in</ActionButton>
            </div>
          </section>
        </div>
      </div>
    </template>

    <template #drawer>
      <h3>The game</h3>
      <p>
        No-limit Texas Hold'em, ten seats, blinds {{ POKER_RULES.smallBlind }} / {{ POKER_RULES.bigBlind }}. Chips stay in the group: there
        is no rake.
      </p>
      <h3>Buying in</h3>
      <p>
        Buy in for {{ format(POKER_RULES.minBuyIn) }} to {{ format(POKER_RULES.maxBuyIn) }} chips ({{
          POKER_RULES.minBuyIn / POKER_RULES.bigBlind
        }}
        to {{ POKER_RULES.maxBuyIn / POKER_RULES.bigBlind }} big blinds). Leaving returns your stack to your balance; mid-hand, you leave
        once it ends.
      </p>
      <h3>Acting</h3>
      <ul>
        <li>
          <strong class="text-ink">F</strong> folds, <strong class="text-ink">C</strong> checks or calls,
          <strong class="text-ink">R</strong> bets or raises the amount shown.
        </li>
        <li>
          You have {{ POKER_RULES.actionMs / 1000 }} seconds ({{ POKER_RULES.headsUpActionMs / 1000 }} heads-up); then your hand checks if
          it can, otherwise folds.
        </li>
        <li>Let the clock run out {{ POKER_RULES.missedHands }} hands in a row and you sit out until you come back.</li>
      </ul>
      <h3>Showdown</h3>
      <p>
        Side pots are exact, and an odd chip goes to the first winner left of the button. Other hole cards stay hidden until shown; folded
        hands are never revealed.
      </p>
      <HandHistory v-if="game.server" :open="drawer" />
    </template>
  </GameShell>

  <SlideOver v-if="!still" v-model:open="tablesOpen" title="Tables" :width="420">
    <div class="pk-tables">
      <ul>
        <li v-for="item in tableList" :key="item.id" class="pk-tables__row" :class="{ 'is-active': item.active }">
          <div class="min-w-0 flex-1">
            <p class="pk-tables__name">{{ item.name }}</p>
            <p class="pk-tables__meta tabular">
              Blinds {{ item.blinds }} · {{ item.players }}/{{ POKER_RULES.seats }} seated<span v-if="item.mine"> · you're in</span>
            </p>
          </div>
          <button type="button" class="btn btn-ghost" :disabled="item.active" @click="watchTable(item.id)">
            {{ item.active ? 'Here' : item.mine ? 'Return' : 'Watch' }}
          </button>
          <button
            v-if="!item.mine"
            type="button"
            class="btn btn-primary"
            :disabled="!canBuyIn || item.players >= POKER_RULES.seats"
            @click="sit(undefined, item.id)"
          >
            Join
          </button>
        </li>
      </ul>
      <button type="button" class="btn btn-ghost w-full" :disabled="game.server && !canBuyIn" @click="newTable()">
        <Plus :size="16" aria-hidden="true" /> {{ game.server ? 'Buy in at a new table' : 'New table' }}
      </button>
      <p class="pk-tables__note">
        Joining buys in for {{ format(game.buyInAmount) }} chips. You can sit at several tables;
        {{ game.server ? 'each plays on, and your clock runs at all of them.' : 'only the one on screen is in play.' }}
      </p>
    </div>
  </SlideOver>
</template>

<style scoped>
/* ── Retrowave dress, scoped to this page (as on blackjack). ── */
.pk-neon :deep(.hud-plate) {
  box-shadow:
    0 0 0 1px rgb(167 123 255 / 0.08),
    0 0 18px -6px rgb(255 42 138 / 0.35),
    0 10px 30px -12px rgb(0 0 0 / 0.8);
}
.pk-neon :deep(.hud-icon-btn:hover) {
  color: var(--c-neon-cyan);
}
.pk-neon :deep(.game-shell__title) {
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
  .pk-neon :deep(.game-shell__title) {
    font-size: 1.15rem;
    letter-spacing: 0.26em;
  }
}
@media (max-width: 767px) {
  .pk-neon :deep(.game-shell__scrim--top) {
    height: calc(var(--hud-top) + 20px);
    background: linear-gradient(180deg, rgb(3 0 8 / 0.9), rgb(3 0 8 / 0.7) calc(100% - 20px), transparent);
  }
}
.pk-neon :deep(.game-shell__info) {
  padding: 0;
}
.pk-neon :deep(.game-shell__actions) {
  padding-top: 0.75rem;
  background: linear-gradient(0deg, rgb(3 0 8 / 0.95), rgb(3 0 8 / 0.82) calc(100% - 1rem), transparent);
}
.pk-neon :deep(.game-shell__banner) {
  /* Over the far side of the table: the board and your cards stay readable. */
  place-items: start center;
  padding-top: 2%;
}
.pk-neon :deep(.game-shell__actions-inner) {
  max-width: 940px;
}
.pk-neon :deep(.action-btn) {
  white-space: nowrap;
  font-family: var(--font-sans);
  letter-spacing: 0.1em;
  text-transform: uppercase;
}

.pk-still {
  position: fixed;
  inset: 0;
  z-index: 200;
  background: var(--c-stage);
}
.pk-stage {
  position: relative;
  width: 100%;
  height: 100%;
}
.pk-fallback {
  display: grid;
  align-items: start;
  justify-items: center;
  height: 100%;
  overflow: auto;
  padding: calc(var(--hud-top, 0px) + 0.75rem) 0.75rem calc(var(--hud-bottom, 0px) + 0.75rem);
  background:
    radial-gradient(70% 60% at 50% 45%, rgb(25 211 255 / 0.12), transparent 70%),
    radial-gradient(120% 90% at 50% 100%, var(--c-stage-glow), var(--c-stage) 70%);
}
.pk-fallback__board {
  width: min(100%, 940px);
}

/* ── nameplates ── */
.pk-seat {
  position: relative;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  column-gap: 0.4rem;
  min-width: 6.75rem;
  max-width: 9.5rem;
  padding: 0.25rem 0.6rem 0.3rem 0.3rem;
  border-radius: 12px;
  background: linear-gradient(180deg, rgb(28 12 56 / 0.92), rgb(8 2 20 / 0.9));
  box-shadow:
    inset 0 0 0 1px rgb(167 123 255 / 0.4),
    0 6px 16px -6px rgb(0 0 0 / 0.8);
  color: var(--c-neon-ink);
  font-size: 0.75rem;
  line-height: 1.15;
  transition: opacity 200ms ease;
}
.pk-seat.is-you {
  box-shadow:
    inset 0 0 0 1px var(--c-neon-cyan),
    0 0 14px rgb(25 211 255 / 0.4);
}
.pk-seat.is-folded {
  opacity: 0.55;
}
.pk-seat.is-turn {
  box-shadow:
    inset 0 0 0 1.5px var(--c-neon-pink),
    0 0 18px rgb(255 42 138 / 0.6);
}
.pk-seat.is-you.is-turn {
  box-shadow:
    inset 0 0 0 1.5px var(--c-neon-amber),
    0 0 20px rgb(255 179 71 / 0.65);
}
.pk-seat.is-win {
  box-shadow:
    inset 0 0 0 1.5px var(--c-neon-amber),
    0 0 22px rgb(255 179 71 / 0.7);
}
.pk-seat__text {
  display: grid;
  min-width: 0;
}
.pk-seat__name {
  overflow: hidden;
  text-overflow: ellipsis;
  font-weight: 600;
}
.pk-seat__stack {
  font-size: 0.6875rem;
  color: var(--c-neon-amber);
}
.pk-seat__badge {
  position: absolute;
  left: 50%;
  top: -0.6rem;
  transform: translateX(-50%);
  padding: 0.05rem 0.45rem;
  border-radius: 999px;
  background: var(--c-seat);
  box-shadow: inset 0 0 0 1px rgb(167 123 255 / 0.55);
  font-size: 0.625rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
.pk-seat__badge.is-fold {
  color: var(--c-muted);
}
.pk-seat__badge.is-act {
  color: var(--c-neon-cyan);
}
.pk-seat__badge.is-raise,
.pk-seat__badge.is-allin {
  color: var(--c-on-neon-pink);
  background: var(--c-neon-pink);
  box-shadow: 0 0 12px rgb(255 42 138 / 0.7);
}
.pk-seat__badge.is-shown {
  color: var(--c-neon-ink);
  background: var(--c-seat-shown);
}
.pk-seat__badge.is-win {
  color: var(--c-on-neon-amber);
  background: linear-gradient(180deg, var(--c-neon-amber-hi), var(--c-neon-amber));
  box-shadow: 0 0 14px rgb(255 179 71 / 0.8);
  font-size: 0.6875rem;
}
.pk-seat__timer {
  position: absolute;
  inset: auto 0.6rem 0.1rem;
  height: 2px;
  overflow: hidden;
  border-radius: 2px;
  background: rgb(255 255 255 / 0.14);
}
.pk-seat__timer i {
  display: block;
  height: 100%;
  background: var(--c-neon-cyan);
  transform-origin: left;
  animation: pk-drain linear both;
}
@keyframes pk-drain {
  from {
    transform: scaleX(1);
    background: var(--c-neon-cyan);
  }
  70% {
    background: var(--c-neon-amber);
  }
  to {
    transform: scaleX(0);
    background: var(--c-neon-pink);
  }
}
.pk-sit {
  pointer-events: auto;
  min-width: 3.5rem;
  min-height: 32px;
  padding: 0.25rem 0.8rem;
  border-radius: 999px;
  background: rgb(8 2 20 / 0.8);
  box-shadow:
    inset 0 0 0 1px rgb(25 211 255 / 0.65),
    0 0 12px -4px rgb(25 211 255 / 0.7);
  color: var(--c-neon-cyan);
  font-size: 0.6875rem;
  font-weight: 700;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  cursor: pointer;
}
.pk-sit:hover:not(:disabled),
.pk-sit:focus-visible {
  background: var(--c-neon-cyan);
  color: var(--c-on-neon-cyan);
  outline: none;
}
.pk-sit:disabled {
  opacity: 0.4;
  cursor: default;
}
.pk-empty {
  display: block;
  width: 8px;
  height: 8px;
  border-radius: 999px;
  background: rgb(167 123 255 / 0.35);
}

/* ── chips on the felt ── */
.pk-bet {
  display: inline-block;
  padding: 0 0.4rem;
  border-radius: 999px;
  background: rgb(5 1 13 / 0.78);
  color: var(--c-neon-ink);
  font-size: 0.6875rem;
  font-weight: 700;
  line-height: 1.5;
}
.pk-pot {
  display: grid;
  justify-items: center;
  gap: 0.15rem;
}
.pk-pot__main {
  display: inline-flex;
  align-items: baseline;
  gap: 0.4rem;
  padding: 0.1rem 0.8rem;
  border-radius: 999px;
  background: rgb(5 1 13 / 0.82);
  box-shadow:
    inset 0 0 0 1px rgb(255 179 71 / 0.65),
    0 0 16px -4px rgb(255 179 71 / 0.8);
  color: var(--c-neon-amber);
  font-size: 1.0625rem;
  font-weight: 700;
}
.pk-pot__main small {
  font-size: 0.625rem;
  font-weight: 600;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--c-muted);
}
.pk-pot__sides {
  display: inline-flex;
  gap: 0.5rem;
  padding: 0 0.5rem;
  border-radius: 999px;
  background: rgb(5 1 13 / 0.75);
  color: var(--c-muted);
  font-size: 0.625rem;
  font-weight: 600;
}

/* ── top bar ── */
.pk-table-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  min-height: 42px;
  max-width: 100%;
  padding: 0 0.7rem 0 0.8rem;
  border-radius: 12px;
  font-size: 0.8125rem;
  font-weight: 600;
  cursor: pointer;
}
.pk-table-btn:hover {
  color: var(--c-neon-cyan);
}
.pk-table-btn__name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pk-table-btn__dim {
  color: var(--c-muted);
}
@media (max-width: 400px) {
  .pk-table-btn__dim {
    display: none;
  }
}
.pk-status {
  display: inline-flex;
  align-items: baseline;
  gap: 0.6rem;
  white-space: nowrap;
}
.pk-status__phase {
  text-transform: uppercase;
  letter-spacing: 0.14em;
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--c-muted);
}
.pk-status__phase.is-live {
  color: var(--c-neon-amber);
}
.pk-status__count {
  color: var(--c-neon-ink);
}
.pk-status__count.is-low {
  color: var(--c-neon-pink);
  text-shadow: 0 0 10px rgb(255 42 138 / 0.7);
}

/* ── bottom HUD ── */
.pk-hud {
  display: grid;
  gap: 0.5rem;
  width: 100%;
}
.pk-line {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-height: 1.25rem;
  text-align: center;
  font-size: 0.875rem;
  color: var(--c-neon-ink);
}
.pk-line.pk-line--problem {
  color: var(--c-lose);
}
.pk-line.is-turn {
  color: var(--c-neon-amber);
  font-weight: 600;
}
.pk-join {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 0.75rem;
}
.pk-dock {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: stretch;
  gap: 0.75rem;
}
.pk-hand,
.pk-moves {
  border-radius: 14px;
  background:
    var(--g-neon) top / 100% 1px no-repeat,
    rgb(14 5 32 / 0.82);
  box-shadow: inset 0 0 0 1px rgb(167 123 255 / 0.22);
  -webkit-backdrop-filter: blur(12px);
  backdrop-filter: blur(12px);
}
.pk-hand {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  width: 17rem;
  padding: 0.6rem 0.75rem;
}
.pk-hand__cards {
  display: flex;
  gap: 0.25rem;
}
.pk-hand__slot {
  width: 2.75rem;
  height: 4rem;
  border-radius: 8px;
  border: 1px dashed rgb(167 123 255 / 0.4);
}
.pk-hand__text {
  display: grid;
  gap: 0.35rem;
  min-width: 0;
}
.pk-hand__name {
  font-size: 0.875rem;
  font-weight: 600;
  line-height: 1.2;
}
.pk-buyin {
  display: grid;
  gap: 0.25rem;
  width: min(100%, 18rem);
  justify-items: center;
}
.pk-buyin__label {
  font-size: 0.8125rem;
  color: var(--c-muted);
}
.pk-buyin .pk-slider {
  width: 100%;
}
.pk-leave {
  justify-self: start;
  min-height: 24px;
  font-size: 0.6875rem;
  font-weight: 600;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--c-muted);
  cursor: pointer;
}
.pk-leave:hover:not(:disabled) {
  color: var(--c-neon-pink);
}
.pk-leave:disabled {
  cursor: default;
  text-transform: none;
  letter-spacing: 0;
}
.pk-moves {
  display: grid;
  gap: 0.5rem;
  min-width: 0;
  padding: 0.6rem 0.75rem;
}
.pk-sizing {
  display: grid;
  grid-template-columns: auto minmax(5rem, 1fr) 5rem;
  align-items: center;
  gap: 0.6rem;
}
.pk-sizing.is-off {
  opacity: 0.35;
}
.pk-presets {
  display: flex;
  gap: 0.25rem;
}
.pk-preset {
  min-height: 30px;
  padding: 0 0.6rem;
  border-radius: 999px;
  background: rgb(167 123 255 / 0.14);
  font-size: 0.6875rem;
  font-weight: 600;
  white-space: nowrap;
  color: var(--c-neon-ink);
  cursor: pointer;
}
.pk-preset:hover {
  background: rgb(25 211 255 / 0.22);
}
.pk-preset.is-on {
  background: var(--c-neon-cyan);
  color: var(--c-on-neon-cyan);
}
.pk-slider {
  appearance: none;
  width: 100%;
  height: 28px;
  background: transparent;
  cursor: pointer;
}
.pk-slider::-webkit-slider-runnable-track {
  height: 4px;
  border-radius: 4px;
  background: var(--g-neon);
}
.pk-slider::-moz-range-track {
  height: 4px;
  border-radius: 4px;
  background: var(--g-neon);
}
.pk-slider::-webkit-slider-thumb {
  appearance: none;
  width: 18px;
  height: 18px;
  margin-top: -7px;
  border-radius: 999px;
  border: 3px solid var(--c-neon-ink);
  background: var(--c-seat);
  box-shadow: 0 0 12px rgb(25 211 255 / 0.8);
}
.pk-slider::-moz-range-thumb {
  width: 12px;
  height: 12px;
  border-radius: 999px;
  border: 3px solid var(--c-neon-ink);
  background: var(--c-seat);
  box-shadow: 0 0 12px rgb(25 211 255 / 0.8);
}
.pk-amount {
  width: 100%;
  min-height: 30px;
  padding: 0 0.5rem;
  border-radius: 8px;
  background: rgb(3 0 8 / 0.7);
  box-shadow: inset 0 0 0 1px rgb(25 211 255 / 0.45);
  color: var(--c-neon-amber);
  font-size: 0.875rem;
  font-weight: 700;
  text-align: right;
}
.pk-buttons {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr)) minmax(0, 0.75fr);
  gap: 0.5rem;
}

/* ── tables panel ── */
.pk-tables {
  display: grid;
  gap: 0.9rem;
  padding: 1rem 1.25rem 1.5rem;
}
.pk-tables__row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.75rem 0;
  border-bottom: 1px solid var(--c-line);
}
.pk-tables__name {
  font-weight: 600;
}
.pk-tables__row.is-active .pk-tables__name {
  color: var(--c-accent-2);
}
.pk-tables__meta,
.pk-tables__note {
  font-size: 0.8125rem;
  color: var(--c-muted);
}

@media (max-width: 767px) {
  /* Results run to two lines; the height is fixed so the table never reframes. */
  .pk-line {
    display: grid;
    align-content: center;
    height: 2.2rem;
    white-space: normal;
    font-size: 0.8125rem;
    line-height: 1.1rem;
  }
  .pk-dock {
    grid-template-columns: minmax(0, 1fr);
    gap: 0.4rem;
  }
  .pk-hand {
    width: auto;
    padding: 0.35rem 0.6rem;
  }
  .pk-hand__cards :deep(.playing-card) {
    width: 2.1rem;
    height: 2.9rem;
    font-size: 0.875rem;
  }
  .pk-hand__slot {
    width: 2.1rem;
    height: 2.9rem;
  }
  .pk-hand__text {
    flex: 1;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
  }
  .pk-moves {
    padding: 0.45rem 0.5rem 0.5rem;
    gap: 0.35rem;
  }
  .pk-sizing {
    grid-template-columns: minmax(0, 1fr) 4.5rem;
    gap: 0.3rem 0.5rem;
  }
  .pk-presets {
    grid-column: 1 / -1;
  }
  .pk-preset {
    flex: 1;
    padding: 0;
  }
  .pk-buttons {
    gap: 0.3rem;
  }
  .pk-buttons :deep(.action-btn) {
    min-width: 0;
    padding-inline: 0.2rem;
    font-size: 0.8125rem;
    letter-spacing: 0.04em;
  }
}
/* Phones: compact plates so ten of them fit round the table. */
@media (max-width: 767px) {
  .pk-seat {
    grid-template-columns: minmax(0, 1fr);
    justify-items: center;
    min-width: 3.6rem;
    max-width: 4.6rem;
    padding: 0.2rem 0.35rem 0.25rem;
    border-radius: 9px;
    font-size: 0.625rem;
  }
  .pk-seat__avatar {
    display: none;
  }
  .pk-seat__text {
    justify-items: center;
    width: 100%;
  }
  .pk-seat__name {
    max-width: 100%;
    white-space: nowrap;
  }
  .pk-seat__stack {
    font-size: 0.625rem;
  }
  .pk-seat__badge {
    font-size: 0.5rem;
    padding-inline: 0.3rem;
    letter-spacing: 0.04em;
  }
  .pk-seat__timer {
    inset-inline: 0.35rem;
  }
  .pk-sit {
    min-width: 2.6rem;
    padding-inline: 0.5rem;
    font-size: 0.625rem;
  }
  .pk-bet {
    font-size: 0.625rem;
  }
  .pk-pot__main {
    font-size: 0.875rem;
  }
}
/* Short phones: the table needs the height, so the dock folds into fewer rows. The
   sentence stays for screen readers (the top bar already says whose turn it is). */
@media (max-width: 767px) and (max-height: 720px) {
  .pk-neon :deep(.game-shell__actions) {
    padding-top: 0.25rem;
  }
  .pk-hud {
    gap: 0.25rem;
  }
  .pk-line {
    position: absolute;
    overflow: hidden;
    width: 1px;
    height: 1px;
    min-height: 0;
    clip-path: inset(50%);
  }
  .pk-hand {
    padding-block: 0.2rem;
  }
  .pk-hand__cards :deep(.playing-card),
  .pk-hand__slot {
    width: 1.75rem;
    height: 2.2rem;
    font-size: 0.75rem;
  }
  .pk-moves {
    padding-block: 0.3rem;
    gap: 0.3rem;
  }
  .pk-sizing {
    grid-template-columns: minmax(0, 1fr) 3.75rem;
  }
  .pk-presets {
    grid-column: auto;
  }
  .pk-preset {
    min-height: 28px;
    font-size: 0.625rem;
  }
  .pk-slider {
    display: none;
  }
  .pk-amount {
    min-height: 28px;
    font-size: 0.75rem;
  }
  .pk-buttons :deep(.action-btn) {
    min-height: 40px;
  }
}
/* Short landscape windows: one row for the dock. */
@media (min-width: 768px) and (max-height: 620px) {
  .pk-line {
    display: none;
  }
  .pk-hand,
  .pk-moves {
    padding-block: 0.35rem;
  }
  .pk-moves {
    gap: 0.3rem;
  }
  .pk-buttons :deep(.action-btn) {
    min-height: 40px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .pk-seat {
    transition: none;
  }
}
/* Narrow phones: the whole title, between the back button and the balance. */
@media (max-width: 389px) {
  .pk-neon :deep(.game-shell__title) {
    font-size: 0.82rem;
    letter-spacing: 0.06em;
  }
}
</style>
