<script setup lang="ts">
/**
 * DOM board for poker: an oval felt with ten seats around it, the pot and board
 * in the middle. Reads `snapshot` and attaches a simple presenter with short
 * delays. Your seat is always drawn bottom-centre. The 3D stage replaces this
 * later; it stays as the low-end fallback.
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
const toActName = computed(() => snap.value.seats.find((seat) => seat.seat === snap.value.toAct?.seat)?.name ?? '')
const SEAT_X = [12, 31, 50, 69, 88]
const seatStyle = (index: number, edge: 'top' | 'bottom') => ({
  left: `${SEAT_X[index]}%`,
  [edge]: index === 0 || index === 4 ? '8%' : '2%',
})
</script>

<template>
  <section class="poker-table" aria-label="Poker table">
    <div class="poker-table__shadow" aria-hidden="true" />
    <div class="poker-table__felt" aria-hidden="true" />
    <div class="poker-table__rail" aria-hidden="true" />

    <div v-for="(seat, index) in rows.top" :key="`t-${seat.seat}`" class="poker-table__seat" :style="seatStyle(index, 'top')">
      <PokerSeat2D
        :seat="seat"
        :to-act="snap.toAct?.seat === seat.seat"
        :fresh-id="freshId"
        :winning="winning"
        :can-sit="snap.yourSeat === undefined"
        @sit="emit('sit')"
      />
    </div>

    <div class="poker-table__centre">
      <div class="poker-table__pot">
        <span class="poker-table__pot-label">Pot</span>
        <strong class="tabular">{{ snap.potTotal.toLocaleString() }}</strong>
        <span v-if="snap.pots.length > 1" class="poker-table__side tabular">
          <span v-for="(pot, index) in snap.pots" :key="index"
            >{{ index === 0 ? 'Main' : `Side ${index}` }} {{ pot.amount.toLocaleString() }}</span
          >
        </span>
      </div>

      <div class="poker-table__board">
        <PlayingCard
          v-for="card in snap.board"
          :key="card.id"
          :card="card"
          :fresh="card.id === freshId"
          :highlight="winning.has(card.id)"
          :dim="showdownDim && !winning.has(card.id)"
          size="md"
        />
        <span v-if="!snap.board.length" class="poker-table__waiting">{{
          snap.phase === 'WAITING' ? 'Waiting for players' : 'Board deals on the flop'
        }}</span>
      </div>

      <span class="poker-table__phase tabular">{{ snap.phase }} <span aria-hidden="true">·</span> Hand #{{ snap.handNo }}</span>
      <span v-if="!game.yourTurn && snap.toAct" class="poker-table__turn" aria-live="polite">
        Waiting for {{ toActName }} <span class="tabular">· {{ game.countdown }}s</span>
      </span>
    </div>

    <div v-for="(seat, index) in rows.bottom" :key="`b-${seat.seat}`" class="poker-table__seat" :style="seatStyle(index, 'bottom')">
      <PokerSeat2D
        :seat="seat"
        :to-act="snap.toAct?.seat === seat.seat"
        :fresh-id="freshId"
        :winning="winning"
        :can-sit="snap.yourSeat === undefined"
        @sit="emit('sit')"
      />
    </div>

    <p v-if="snap.result" class="poker-table__result" aria-live="polite">{{ snap.result }}</p>
  </section>
</template>

<style scoped>
.poker-table {
  position: relative;
  /* Leaves room for the header above and the action dock below. */
  height: clamp(410px, calc(100dvh - 21rem), 560px);
  min-width: 0;
  isolation: isolate;
}
.poker-table__shadow,
.poker-table__felt,
.poker-table__rail {
  position: absolute;
  pointer-events: none;
}
.poker-table__shadow {
  inset: 15% 3% 7%;
  border-radius: 50%;
  background: var(--c-accent-lo);
  filter: blur(36px);
  opacity: 0.35;
}
.poker-table__felt {
  inset: 12% 3.5% 9%;
  border-radius: 50%;
  background:
    radial-gradient(ellipse at 50% 32%, color-mix(in oklab, var(--c-felt-hi) 70%, transparent), transparent 62%),
    radial-gradient(ellipse at 50% 100%, color-mix(in oklab, var(--c-accent) 12%, transparent), transparent 55%), var(--c-felt);
  box-shadow: inset 0 0 60px rgba(var(--c-scrim), 0.65);
}
.poker-table__rail {
  inset: 10.5% 2% 7.5%;
  border-radius: 50%;
  border: clamp(6px, 1vw, 12px) solid color-mix(in oklab, var(--c-accent-lo) 45%, var(--c-base));
  box-shadow:
    inset 0 0 0 2px var(--c-accent-2),
    inset 0 0 18px -4px var(--c-accent-2),
    0 0 0 2px var(--c-accent),
    0 0 26px -4px var(--c-accent);
}

.poker-table__seat {
  position: absolute;
  z-index: 2;
  width: clamp(92px, 10vw, 124px);
  transform: translateX(-50%);
}
.poker-table__centre {
  position: absolute;
  left: 50%;
  top: 48%;
  z-index: 1;
  display: grid;
  justify-items: center;
  gap: 0.5rem;
  width: min(90%, 520px);
  transform: translate(-50%, -50%);
}
.poker-table__pot {
  display: grid;
  justify-items: center;
  gap: 0.05rem;
  padding: 0.1rem 1.1rem 0.2rem;
  border-radius: 999px;
  background: rgba(var(--c-scrim), 0.55);
  box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--c-accent) 28%, transparent);
}
.poker-table__pot-label {
  font-family: var(--font-sans);
  font-size: 0.56rem;
  font-weight: 700;
  letter-spacing: 0.3em;
  text-transform: uppercase;
  color: var(--c-accent);
}
.poker-table__pot strong {
  font-family: var(--font-display);
  font-size: clamp(1.4rem, 3vw, 2.1rem);
  font-weight: 600;
  line-height: 1.05;
  color: var(--c-gold);
  text-shadow: 0 0 18px color-mix(in oklab, var(--c-gold) 45%, transparent);
}
.poker-table__side {
  display: flex;
  gap: 0.6rem;
  font-size: 0.56rem;
  color: var(--c-muted);
}
.poker-table__board {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.3rem;
  min-height: 3.6rem;
  padding: 0.35rem 0.5rem;
  border-radius: 10px;
  background: rgba(var(--c-scrim), 0.45);
  box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.06);
}
.poker-table__waiting {
  font-size: 0.6875rem;
  color: color-mix(in oklab, white 55%, transparent);
}
.poker-table__phase {
  padding: 0.15rem 0.7rem;
  border-radius: 999px;
  font-size: 0.625rem;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--c-ink);
  background: rgba(var(--c-scrim), 0.6);
}
.poker-table__turn {
  padding: 0.2rem 0.7rem;
  border-radius: 999px;
  font-family: var(--font-sans);
  font-size: 0.625rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--c-muted);
  background: rgba(var(--c-scrim), 0.65);
  box-shadow: inset 0 0 0 1px var(--c-line);
}
.poker-table__result {
  position: absolute;
  left: 50%;
  top: 66%;
  z-index: 3;
  margin: 0;
  padding: 0.4rem 1rem;
  transform: translateX(-50%);
  border-radius: 8px;
  font-size: 0.8125rem;
  font-weight: 700;
  text-align: center;
  white-space: nowrap;
  color: var(--c-ink);
  background: rgba(var(--c-scrim), 0.9);
  box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--c-accent) 40%, transparent);
}
@media (max-width: 767px) {
  .poker-table {
    height: clamp(330px, 47vh, 410px);
  }
  .poker-table__seat {
    width: 70px;
  }
  .poker-table__centre {
    gap: 0.25rem;
    width: 94%;
  }
  .poker-table__felt {
    inset: 14% 2% 10%;
  }
  .poker-table__rail {
    inset: 12.5% 0.5% 8.5%;
  }
  .poker-table__board {
    min-height: 0;
  }
}
</style>
