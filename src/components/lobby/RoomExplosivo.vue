<script setup lang="ts">
import { computed } from 'vue'
import GameCard from '@/components/GameCard.vue'
import LivePresence from '@/components/LivePresence.vue'
import { EXPLOSIVO_CONFIG } from '@/shared/explosivo/config'
import ExplosivoArt from './art/ExplosivoArt.vue'
import EnterMark from './EnterMark.vue'
import { namesOf, ROOMS } from './useClub'

const props = defineProps<{ players: string[] }>()
const grid = `${EXPLOSIVO_CONFIG.columns}×${EXPLOSIVO_CONFIG.rows}`
const maxWin = EXPLOSIVO_CONFIG.maxWin.toLocaleString('en-US')
const label = computed(
  () =>
    `Esqueleto Explosivo, the new slot. ${grid} cluster pays, up to ${maxWin} times the stake. ${props.players.length} players at the machines.`,
)
</script>

<template>
  <GameCard :to="ROOMS.slots.to" still="slots" :label="label" shape="arch" class="room-explosivo">
    <template #art>
      <ExplosivoArt />
    </template>

    <h2 class="h-display room__title">Esqueleto <em>Explosivo</em></h2>
    <p class="room__facts"><span class="room__badge">New</span>{{ grid }} clusters, avalanche multipliers, up to {{ maxWin }}×</p>
    <div class="room__foot">
      <div class="flex min-w-0 items-center gap-3">
        <LivePresence v-if="players.length" :user-ids="players" :max="3" size="sm" />
        <span class="room__muted truncate text-sm">{{ players.length ? namesOf(players, 1) : 'Every machine is free' }}</span>
      </div>
      <EnterMark />
    </div>
  </GameCard>
</template>

<style scoped>
.room-explosivo {
  min-height: 560px;
}
.room__badge {
  display: inline-block;
  margin-right: 0.5rem;
  padding: 0.0625rem 0.5rem;
  border-radius: 999px;
  font-size: 0.8125rem;
  font-weight: 500;
  color: #1a0d04;
  background: linear-gradient(180deg, #ffd27a, #ffa424);
  box-shadow: 0 0 24px rgb(255 164 36 / 0.45);
}
.room__title {
  font-size: clamp(2.375rem, 10.5cqw, 3.25rem);
  line-height: 0.95;
}
.room__title em {
  display: block;
  font-style: italic;
  color: #ffc477;
}
.room__facts {
  margin-top: 0.75rem;
  max-width: 24rem;
  font-size: 0.9375rem;
  line-height: 1.45;
  color: color-mix(in oklab, var(--c-overlay-ink) 84%, transparent);
}
.room__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  margin-top: 1.25rem;
}
.room__muted {
  color: color-mix(in oklab, var(--c-overlay-ink) 74%, transparent);
}
@container (max-width: 560px) {
  .room-explosivo {
    min-height: 540px;
  }
}
</style>
