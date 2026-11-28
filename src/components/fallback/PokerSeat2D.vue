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
  <div
    class="flex min-h-32 flex-col items-center justify-between rounded-xl border border-dashed border-white/15 bg-black/15 p-1.5 text-center"
    :class="[seat.isYou ? '!border-win/70 !bg-win/10' : '', toAct ? '!border-gold ring-2 ring-gold/40' : '', seat.folded ? 'opacity-50' : '']"
  >
    <div class="flex flex-col items-center">
      <Avatar :user="getUser(seat.playerId)" size="xs" :show-online="!!seat.playerId" />
      <p class="mt-0.5 max-w-full truncate text-[9px] font-bold text-white/80">{{ seat.name }}</p>
      <p v-if="seat.playerId" class="text-[9px] tabular text-gold">{{ seat.stack.toLocaleString() }}</p>
      <span v-if="seat.isButton" class="mt-0.5 rounded-full bg-white/90 px-1.5 text-[8px] font-extrabold text-black">D</span>
    </div>
    <div class="mt-1 flex min-h-12 gap-0.5">
      <PlayingCard
        v-for="card in seat.cards"
        :key="card.id"
        :card="card"
        :fresh="card.id === freshId"
        :highlight="winning.has(card.id)"
        :dim="winning.size > 0 && !winning.has(card.id)"
        :size="seat.isYou ? 'md' : 'sm'"
      />
      <button
        v-if="!seat.playerId && canSit"
        class="focus-ring self-center rounded-md bg-white/10 px-1.5 py-0.5 text-[9px] font-bold text-white/70 hover:bg-win hover:text-black"
        @click="$emit('sit')"
      >
        Sit
      </button>
    </div>
    <p class="min-h-3 text-[9px] font-bold text-white/60">
      {{ actionLabel() }}<span v-if="seat.committed" class="text-gold"> · {{ seat.committed }}</span>
    </p>
    <p v-if="seat.shown" class="text-[9px] text-white/70">{{ seat.shown.name }}</p>
    <p v-if="seat.isWinner" class="text-[9px] font-extrabold text-win">WINS {{ seat.won.toLocaleString() }}</p>
  </div>
</template>
