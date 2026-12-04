<script setup lang="ts">
import Avatar from '@/components/Avatar.vue'
import PlayingCard from '@/components/PlayingCard.vue'
import { getUser } from '@/mock/data'
import type { PokerSeatView } from '@/shared/poker/events'

const props = defineProps<{ seat: PokerSeatView; toAct: boolean; freshId: string; winning: Set<string>; canSit: boolean }>()
defineEmits<{ sit: [] }>()

function actionLabel() {
  const seat = props.seat
  if (seat.folded) return 'Folded'
  if (seat.allIn) return 'All-in'
  return seat.lastAction ? seat.lastAction[0]!.toUpperCase() + seat.lastAction.slice(1) : ''
}
</script>

<template>
  <div class="poker-seat" :class="{ 'is-you': seat.isYou, 'is-acting': toAct, 'is-folded': seat.folded, 'is-winner': seat.isWinner }">
    <div class="poker-seat__head">
      <Avatar :user="getUser(seat.playerId)" size="xs" :show-online="!!seat.playerId" />
      <span v-if="seat.isButton" class="poker-seat__button" title="Dealer button" aria-label="Dealer button">D</span>
      <span class="poker-seat__name">{{ seat.name }}</span>
    </div>
    <div class="poker-seat__stack tabular">{{ seat.playerId ? seat.stack.toLocaleString() : '—' }}</div>
    <div class="poker-seat__cards">
      <PlayingCard
        v-for="card in seat.cards"
        :key="card.id"
        :card="card"
        :fresh="card.id === freshId"
        :highlight="winning.has(card.id)"
        :dim="winning.size > 0 && !winning.has(card.id)"
        :size="seat.isYou ? 'md' : 'sm'"
      />
      <button v-if="!seat.playerId && canSit" class="poker-seat__sit" aria-label="Take this seat" @click="$emit('sit')">Sit</button>
    </div>
    <div class="poker-seat__foot">
      <span>{{ actionLabel() }}</span>
      <span v-if="seat.committed" class="poker-seat__bet tabular">{{ seat.committed }}</span>
    </div>
    <div v-if="seat.shown" class="poker-seat__shown">{{ seat.shown.name }}</div>
    <div v-if="seat.isWinner" class="poker-seat__win tabular">WINS {{ seat.won.toLocaleString() }}</div>
  </div>
</template>

<style scoped>
.poker-seat {
  display: grid;
  gap: 0.12rem;
  padding: 0.3rem 0.35rem 0.25rem;
  border-radius: 8px;
  text-align: center;
  color: var(--c-ink);
  background: rgba(var(--c-scrim), 0.88);
  box-shadow:
    inset 0 0 0 1px var(--c-line),
    0 4px 12px -8px rgba(var(--c-scrim), 1);
}
.poker-seat.is-you {
  box-shadow:
    inset 0 0 0 1px var(--c-win),
    0 0 16px -8px var(--c-win);
}
.poker-seat.is-acting {
  box-shadow:
    inset 0 0 0 2px var(--c-gold),
    0 0 20px -6px var(--c-gold);
  animation: seat-pulse 1.8s ease-in-out infinite;
}
.poker-seat.is-folded {
  opacity: 0.45;
}
.poker-seat.is-winner {
  box-shadow:
    inset 0 0 0 2px var(--c-win),
    0 0 22px -6px var(--c-win);
}
.poker-seat__head {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.2rem;
  min-width: 0;
}
.poker-seat__name {
  overflow: hidden;
  max-width: 100%;
  font-family: var(--font-sans);
  font-size: 0.625rem;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.poker-seat__button {
  display: grid;
  place-items: center;
  width: 14px;
  height: 14px;
  flex: none;
  border-radius: 999px;
  font-family: var(--font-sans);
  font-size: 0.5rem;
  font-weight: 800;
  color: var(--c-on-accent);
  background: var(--c-accent-hi);
}
.poker-seat__stack {
  font-size: 0.625rem;
  font-weight: 600;
  color: var(--c-gold);
}
.poker-seat__cards {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.1rem;
  min-height: 2.1rem;
}
.poker-seat__sit {
  padding: 0.1rem 0.4rem;
  border-radius: 4px;
  font-family: var(--font-sans);
  font-size: 0.5625rem;
  font-weight: 700;
  color: var(--c-muted);
  background: rgb(255 255 255 / 0.08);
}
.poker-seat__sit:hover {
  color: var(--c-on-win);
  background: var(--c-win);
}
.poker-seat__foot {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.25rem;
  min-height: 0.8rem;
  font-family: var(--font-sans);
  font-size: 0.5625rem;
  font-weight: 600;
  color: color-mix(in oklab, white 70%, transparent);
}
.poker-seat__bet {
  color: var(--c-gold);
}
.poker-seat__shown,
.poker-seat__win {
  font-size: 0.5625rem;
}
.poker-seat__win {
  font-weight: 800;
  color: var(--c-win);
}
@keyframes seat-pulse {
  0%,
  100% {
    box-shadow:
      inset 0 0 0 2px var(--c-gold),
      0 0 14px -8px var(--c-gold);
  }
  50% {
    box-shadow:
      inset 0 0 0 2px var(--c-gold),
      0 0 24px -4px var(--c-gold);
  }
}
@media (max-width: 767px) {
  .poker-seat {
    padding: 0.2rem 0.15rem 0.15rem;
    gap: 0.05rem;
  }
  .poker-seat__name {
    font-size: 0.5rem;
  }
  .poker-seat__stack {
    font-size: 0.5rem;
  }
  .poker-seat__cards {
    min-height: 1.5rem;
  }
  .poker-seat__foot {
    font-size: 0.5rem;
  }
  .poker-seat__sit {
    padding: 0.05rem 0.25rem;
    font-size: 0.5rem;
  }
  .poker-seat__cards :deep(.h-16.w-11) {
    height: 2.75rem;
    width: 2rem;
    font-size: 0.75rem;
  }
  .poker-seat__cards :deep(.h-12.w-9) {
    height: 2.5rem;
    width: 1.85rem;
    font-size: 0.75rem;
  }
}
@media (prefers-reduced-motion: reduce) {
  .poker-seat.is-acting {
    animation: none;
  }
}
</style>
