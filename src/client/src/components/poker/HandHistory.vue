<script setup lang="ts">
/** The last hands you were dealt into, from the casino server, for the table drawer. */
import { computed, watch } from 'vue'
import { displayName, YOU } from '@/mock/data'
import { cardLabel } from '@/shared/cards'
import type { PokerHandRecord } from '@/shared/poker/live'
import { usePokerStore } from '@/stores/poker'

const props = defineProps<{ open: boolean }>()
const game = usePokerStore()
watch(
  () => props.open,
  (open) => open && void game.loadHistory(),
  { immediate: true },
)

const name = (userId: string) => (userId === YOU.id ? 'You' : displayName(userId))
const cards = (list: PokerHandRecord['board']) => list.map(cardLabel).join(' ')
const signed = (value: number) => `${value > 0 ? '+' : ''}${value.toLocaleString('en-US')}`

const hands = computed(() =>
  (game.history?.hands ?? []).map((hand) => {
    const mine = hand.seats.find((seat) => seat.userId === YOU.id)
    const at = new Map(hand.seats.map((seat) => [seat.seat, seat.userId]))
    return {
      ...hand,
      net: mine ? mine.end - mine.start : 0,
      when: new Date(hand.playedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      moves: hand.actions.map(
        (a) =>
          `${a.street}: ${name(at.get(a.seat)!)} ${a.action}${a.amount ? ` ${a.amount.toLocaleString('en-US')}` : ''}${a.auto ? ' (clock)' : ''}`,
      ),
    }
  }),
)
</script>

<template>
  <h3>Your last hands</h3>
  <p v-if="!game.history">Fetching your hands…</p>
  <p v-else-if="!hands.length">No hands yet.</p>
  <ul v-else class="history">
    <li v-for="hand in hands" :key="hand.handId">
      <details>
        <summary class="tabular">{{ hand.when }} · {{ hand.tableName }} #{{ hand.handNo }} · {{ signed(hand.net) }}</summary>
        <p>Board: {{ hand.board.length ? cards(hand.board) : 'none dealt' }}</p>
        <ul>
          <li v-for="seat in hand.seats" :key="seat.seat" class="tabular">
            {{ name(seat.userId) }}: {{ signed(seat.end - seat.start) }}
            <template v-if="seat.cards.length"> · {{ cards(seat.cards) }}</template>
            <template v-if="seat.handName"> · {{ seat.handName }}</template>
            <template v-if="seat.folded"> · folded</template>
          </li>
        </ul>
        <ol>
          <li v-for="(move, index) in hand.moves" :key="index">{{ move }}</li>
        </ol>
      </details>
    </li>
  </ul>
</template>

<style scoped>
.history {
  list-style: none;
  padding-left: 0;
}
.history summary {
  cursor: pointer;
}
</style>
