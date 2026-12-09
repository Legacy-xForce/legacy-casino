<script setup lang="ts">
/**
 * DOM board for blackjack. Reads `snapshot` and attaches a simple presenter
 * that paces events with short delays, so cards arrive one at a time.
 * Replaced by the 3D stage later; it stays as the low-end fallback.
 */
import { onBeforeUnmount, onMounted, ref } from 'vue'
import Avatar from '@/components/Avatar.vue'
import PlayingCard from '@/components/PlayingCard.vue'
import { getUser } from '@/mock/data'
import type { BlackjackEvent, BlackjackHandView } from '@/shared/blackjack/events'
import { useBlackjackStore } from '@/stores/blackjack'

const table = useBlackjackStore()
const freshId = ref('')
const flash = ref<Record<string, string>>({})

const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

const DELAYS: Partial<Record<BlackjackEvent['type'], number>> = {
  shuffle: 600,
  'bet-placed': 120,
  'card-dealt': 300,
  'hole-revealed': 450,
  split: 350,
  double: 200,
  'hand-done': 150,
  peek: 500,
  'hand-settled': 380,
  'insurance-settled': 250,
  'round-end': 200,
}

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, reduced ? Math.min(ms, 60) : ms)
    signal.addEventListener('abort', () => (clearTimeout(timer), resolve()), { once: true })
  })
}

let detach: (() => void) | undefined
onMounted(() => {
  detach = table.channel.attach(async (event, { signal }) => {
    if (event.type === 'card-dealt') freshId.value = event.card.id
    if (event.type === 'hole-revealed') freshId.value = event.card.id
    if (event.type === 'hand-settled') flash.value = { ...flash.value, [event.handId]: event.outcome }
    if (event.type === 'table-cleared') flash.value = {}
    await wait(DELAYS[event.type] ?? 80, signal)
  })
})
onBeforeUnmount(() => detach?.())

function outcomeLabel(hand: BlackjackHandView) {
  if (!hand.outcome) return ''
  const net = (hand.paid ?? 0) - hand.bet
  const text = { blackjack: 'Blackjack', win: 'Win', push: 'Push', lose: 'Lose', bust: 'Bust', 'even-money': 'Even money' }[hand.outcome]
  return net > 0 ? `${text} +${net}` : net < 0 ? `${text} −${-net}` : text
}

function isTurn(seat: number, handId: string) {
  const turn = table.snapshot.turn
  return turn?.kind === 'play' && turn.seat === seat && turn.handId === handId
}

const phaseLabel: Record<string, string> = {
  WAITING_FOR_BETS: 'Place your bets',
  DEALING: 'Dealing',
  INSURANCE: 'Insurance?',
  PLAYER_TURNS: 'Player turns',
  DEALER_TURN: 'Dealer turn',
  PAYOUT: 'Payout',
}
</script>

<template>
  <section
    class="relative overflow-hidden rounded-3xl border border-white/10 p-5"
    style="background: radial-gradient(ellipse at 50% 0%, var(--c-felt), color-mix(in oklab, var(--c-felt) 55%, black) 70%)"
    aria-label="Blackjack table"
  >
    <div class="flex flex-col items-center">
      <p class="text-[10px] font-bold tracking-[0.2em] text-white/60">
        DEALER<template v-if="table.snapshot.dealer.cards.length">
          · {{ table.snapshot.dealer.visibleTotal }}{{ table.snapshot.dealer.holeRevealed ? '' : ' showing' }}</template
        >
      </p>
      <div class="mt-2 flex min-h-16 gap-1.5">
        <PlayingCard v-for="card in table.snapshot.dealer.cards" :key="card.id" :card="card" :fresh="card.id === freshId" size="md" />
        <span v-if="!table.snapshot.dealer.cards.length" class="self-center text-xs text-white/40">Cards appear when the hand starts</span>
      </div>
      <p class="mt-2 rounded-full bg-black/25 px-3 py-1 text-[11px] font-extrabold text-white/80">
        {{ phaseLabel[table.snapshot.phase] }} · shoe {{ table.snapshot.shoe.remaining }}/{{ table.snapshot.shoe.size }}
      </p>
    </div>

    <div class="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-5">
      <div
        v-for="seat in table.snapshot.seats"
        :key="seat.seat"
        class="flex min-h-40 flex-col items-center justify-between rounded-2xl border border-dashed border-white/15 bg-black/15 p-2"
        :class="[seat.isYou ? '!border-win/70 !bg-win/10' : '', table.snapshot.turn?.seat === seat.seat ? 'ring-2 ring-gold/60' : '']"
      >
        <div class="flex flex-col items-center gap-1">
          <Avatar :user="getUser(seat.playerId)" size="sm" :show-online="!!seat.playerId && seat.connected" />
          <p class="text-[10px] font-bold text-white/80">{{ seat.name }}</p>
          <p v-if="seat.playerId" class="text-[10px] tabular text-gold">{{ seat.stack.toLocaleString() }} chips</p>
          <p v-if="seat.playerId && !seat.connected" class="text-[9px] text-white/40">away · sitting out</p>
          <p v-if="seat.insurance" class="text-[9px] font-bold text-gold">Insured {{ seat.insurance }}</p>
        </div>

        <div class="mt-2 flex w-full flex-col items-center gap-2">
          <div
            v-for="hand in seat.hands"
            :key="hand.id"
            class="flex flex-col items-center rounded-lg px-1 py-0.5"
            :class="isTurn(seat.seat, hand.id) ? 'bg-gold/15 ring-1 ring-gold' : ''"
          >
            <div class="flex gap-0.5">
              <PlayingCard v-for="card in hand.cards" :key="card.id" :card="card" :fresh="card.id === freshId" size="sm" />
            </div>
            <p class="mt-0.5 text-[10px] font-extrabold tabular" :class="hand.total > 21 ? 'text-lose' : 'text-win'">
              {{ hand.cards.length ? (hand.soft && hand.total < 21 ? `soft ${hand.total}` : hand.total) : '' }}
              <span class="font-bold text-gold">· {{ hand.bet }}{{ hand.doubled ? ' (2×)' : '' }}</span>
            </p>
            <p
              v-if="hand.outcome"
              class="text-[9px] font-extrabold"
              :class="(hand.paid ?? 0) > hand.bet ? 'text-win' : (hand.paid ?? 0) === hand.bet ? 'text-white/80' : 'text-lose'"
            >
              {{ outcomeLabel(hand) }}
            </p>
          </div>
          <button
            v-if="!seat.playerId && !table.yourSeat"
            class="focus-ring rounded-lg border border-white/20 bg-white/10 px-2 py-1 text-[10px] font-bold text-white/80 hover:bg-win hover:text-black"
            @click="table.sit(seat.seat)"
          >
            Sit here
          </button>
        </div>
      </div>
    </div>

    <div
      v-if="table.snapshot.result"
      class="mt-4 rounded-xl bg-black/30 py-2 text-center text-sm font-extrabold"
      :class="table.snapshot.result.includes('+') ? 'text-win' : 'text-white/80'"
      aria-live="polite"
    >
      {{ table.snapshot.result }}
    </div>
  </section>
</template>
