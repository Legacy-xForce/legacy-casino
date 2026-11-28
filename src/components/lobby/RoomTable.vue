<script setup lang="ts">
import { computed } from 'vue'
import GameCard from '@/components/GameCard.vue'
import LivePresence from '@/components/LivePresence.vue'
import { BLACKJACK_RULES } from '@/shared/blackjack/rules'
import { useBlackjackStore } from '@/stores/blackjack'
import { usePokerStore } from '@/stores/poker'
import BlackjackArt from './art/BlackjackArt.vue'
import PokerArt from './art/PokerArt.vue'
import EnterMark from './EnterMark.vue'
import { namesOf, ROOMS } from './useClub'

/** The card room: Blackjack or Poker. Facts come from the table stores. */
const props = defineProps<{ game: 'blackjack' | 'poker'; players: string[] }>()

const blackjack = useBlackjackStore()
const poker = usePokerStore()

const blackjackSeats = computed(() => blackjack.seats.filter((seat) => seat.userId).length)
const pokerTables = computed(() => poker.tables.filter((table) => table.seats.some((seat) => seat.userId)))
const pokerSeated = computed(() => poker.tables.reduce((sum, table) => sum + table.seats.filter((seat) => seat.userId).length, 0))
const blinds = computed(() => poker.tables[0]?.blinds.replace(/\s/g, '') ?? '')

const title = computed(() => (props.game === 'blackjack' ? 'Blackjack' : "Texas Hold'em"))
const facts = computed(() =>
  props.game === 'blackjack'
    ? `${blackjackSeats.value} of ${BLACKJACK_RULES.seats} seats taken · 3:2 naturals · ${BLACKJACK_RULES.dealerHitsSoft17 ? 'H17' : 'S17'}`
    : `${pokerTables.value.length} tables running · ${pokerSeated.value} seated · blinds ${blinds.value}`,
)
const label = computed(() => `${title.value}. ${facts.value.replace(/·/g, ',')}.`)
</script>

<template>
  <GameCard :to="ROOMS[game].to" :still="game" :label="label" scrim="left" class="room-table">
    <template #art>
      <BlackjackArt v-if="game === 'blackjack'" :stands-soft17="!BLACKJACK_RULES.dealerHitsSoft17" :seats-taken="blackjackSeats" />
      <PokerArt v-else />
    </template>

    <div class="table">
      <h2 class="h-display table__title">{{ title }}</h2>
      <p class="table__facts tabular">{{ facts }}</p>
    </div>
    <div class="table__foot">
        <div class="flex min-w-0 items-center gap-3">
          <LivePresence v-if="players.length" :user-ids="players" :max="4" size="sm" />
          <span class="table__muted truncate text-sm">{{ namesOf(players, 1) }}</span>
        </div>
        <EnterMark />
    </div>
  </GameCard>
</template>

<style scoped>
.room-table {
  min-height: 272px;
}
.table {
  display: flex;
  flex-direction: column;
  max-width: 22rem;
}
.table__title {
  font-size: clamp(2rem, 6.4cqw, 2.75rem);
}
.table__facts {
  margin-top: 0.5rem;
  font-size: 0.9375rem;
  color: color-mix(in oklab, var(--c-overlay-ink) 84%, transparent);
}
.table__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  margin-top: 1.125rem;
}
.table__muted {
  color: color-mix(in oklab, var(--c-overlay-ink) 74%, transparent);
}
@container (max-width: 560px) {
  .room-table {
    min-height: 360px;
  }
  /* Phones: the table sits above the facts instead of under them. */
  .room-table :deep(.entrance__art) {
    bottom: 128px;
  }
  .table {
    max-width: none;
  }
}
</style>
