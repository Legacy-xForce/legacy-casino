<script setup lang="ts">
/**
 * DOM board for poker. Reads `snapshot` and attaches a simple presenter with
 * short delays. Your seat is always drawn in the bottom row, centred.
 * Replaced by the 3D stage later; it stays as the low-end fallback.
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import PlayingCard from '@/components/PlayingCard.vue'
import type { PokerEvent } from '@/shared/poker/events'
import PokerSeat2D from './PokerSeat2D.vue'
import { usePokerStore } from '@/stores/poker'

const emit = defineEmits<{ sit: [] }>()
const game = usePokerStore()
const snap = computed(() => game.snapshot)
const freshId = ref('')
const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

const DELAYS: Partial<Record<PokerEvent['type'], number>> = {
  'hand-start': 250,
  'blind-posted': 200,
  'hole-dealt': 110,
  action: 320,
  'uncalled-returned': 250,
  'bets-collected': 420,
  burn: 120,
  street: 520,
  showdown: 900,
  'pot-awarded': 1000,
  'hand-end': 200,
}

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, reduced ? Math.min(ms, 60) : ms)
    signal.addEventListener('abort', () => (clearTimeout(timer), resolve()), { once: true })
  })
}

let detach: (() => void) | undefined
onMounted(() => {
  detach = game.channel.attach(async (event, { signal }) => {
    if (event.type === 'hole-dealt') freshId.value = event.card.id
    if (event.type === 'street') freshId.value = event.cards[event.cards.length - 1]!.id
    await wait(DELAYS[event.type] ?? 80, signal)
  })
})
onBeforeUnmount(() => detach?.())

/** Rotate so your seat sits bottom-centre; without a seat, natural order. */
const rows = computed(() => {
  const seats = snap.value.seats
  const n = seats.length
  const you = snap.value.yourSeat ?? 7
  const at = (offset: number) => seats[(you + offset + n) % n]!
  return {
    top: [3, 4, 5, 6, 7].map(at),
    bottom: [2, 1, 0, -1, -2].map(at),
  }
})

const winning = computed(() => new Set(snap.value.winningIds))
const showdownDim = computed(() => winning.value.size > 0)

</script>

<template>
  <section
    class="relative overflow-hidden rounded-3xl border border-white/10 p-4"
    style="background: radial-gradient(ellipse at 50% 0%, var(--c-felt), color-mix(in oklab, var(--c-felt) 55%, black) 75%)"
    aria-label="Poker table"
  >
    <div class="space-y-3">
      <div class="grid grid-cols-5 gap-2">
        <PokerSeat2D v-for="seat in rows.top" :key="seat.seat" :seat="seat" :to-act="snap.toAct?.seat === seat.seat" :fresh-id="freshId" :winning="winning" :can-sit="snap.yourSeat === undefined" @sit="emit('sit')" />
      </div>

      <div class="flex flex-wrap items-center justify-center gap-3 py-2">
        <div class="flex min-h-16 items-center gap-1">
          <PlayingCard
            v-for="card in snap.board"
            :key="card.id"
            :card="card"
            :fresh="card.id === freshId"
            :highlight="winning.has(card.id)"
            :dim="showdownDim && !winning.has(card.id)"
            size="md"
          />
          <span v-if="!snap.board.length" class="text-[11px] text-white/40">{{ snap.phase === 'WAITING' ? 'Waiting for players' : 'Board deals on the flop' }}</span>
        </div>
        <div class="rounded-full bg-black/30 px-3 py-1.5 text-center">
          <p class="text-[9px] font-bold tracking-widest text-white/50">POT</p>
          <p class="text-sm font-extrabold tabular text-gold">{{ snap.potTotal.toLocaleString() }}</p>
        </div>
        <div v-if="snap.pots.length > 1" class="flex gap-1">
          <span v-for="(pot, index) in snap.pots" :key="index" class="rounded-full bg-black/30 px-2 py-1 text-[9px] font-bold text-white/80">
            {{ index === 0 ? 'Main' : `Side ${index}` }} {{ pot.amount.toLocaleString() }}
          </span>
        </div>
        <span class="rounded-full bg-black/30 px-3 py-1.5 text-[10px] font-extrabold text-white/80">{{ snap.phase }} · #{{ snap.handNo }}</span>
      </div>

      <div class="grid grid-cols-5 gap-2">
        <PokerSeat2D v-for="seat in rows.bottom" :key="seat.seat" :seat="seat" :to-act="snap.toAct?.seat === seat.seat" :fresh-id="freshId" :winning="winning" :can-sit="snap.yourSeat === undefined" @sit="emit('sit')" />
      </div>
    </div>

    <p v-if="snap.result" class="mt-3 rounded-xl bg-black/30 py-2 text-center text-sm font-extrabold text-white/90" aria-live="polite">{{ snap.result }}</p>
  </section>
</template>
