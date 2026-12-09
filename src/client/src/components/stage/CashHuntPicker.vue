<script setup lang="ts">
/**
 * Cash Hunt choice over the 3D wall: 108 see-through buttons laid exactly on the
 * tiles (the room's camera is level, so two anchors fix the whole grid).
 */
import { computed } from 'vue'
import { CASH_HUNT_COLUMNS, CASH_HUNT_ROWS } from '@/shared/crazytime/config'
import { useCrazyTimeStore } from '@/stores/crazyTime'
import type { Anchor } from '@/three/core/types'

const props = defineProps<{ anchors: readonly Anchor[] }>()
const game = useCrazyTimeStore()

const box = computed(() => {
  const from = props.anchors.find((anchor) => anchor.id === 'tiles:tl')
  const to = props.anchors.find((anchor) => anchor.id === 'tiles:br')
  if (!from || !to) return null
  return { left: `${from.x}px`, top: `${from.y}px`, width: `${to.x - from.x}px`, height: `${to.y - from.y}px` }
})
</script>

<template>
  <div
    v-if="box"
    class="hunt"
    :style="{ ...box, gridTemplate: `repeat(${CASH_HUNT_ROWS}, 1fr) / repeat(${CASH_HUNT_COLUMNS}, 1fr)` }"
    role="group"
    aria-label="Pick a tile"
  >
    <button
      v-for="n in CASH_HUNT_COLUMNS * CASH_HUNT_ROWS"
      :key="n"
      type="button"
      class="hunt__tile focus-ring"
      :aria-label="`Tile ${n}`"
      :aria-pressed="game.pick?.selection === n - 1"
      @click="game.choosePick(n - 1)"
    />
  </div>
</template>

<style scoped>
.hunt {
  position: absolute;
  z-index: 3;
  display: grid;
  pointer-events: auto;
}
.hunt__tile {
  border-radius: 4px;
  cursor: pointer;
}
.hunt__tile:hover {
  box-shadow: inset 0 0 0 2px var(--c-neon-cyan);
}
.hunt__tile[aria-pressed='true'] {
  box-shadow:
    inset 0 0 0 2px var(--c-gold),
    0 0 10px var(--c-gold);
}
</style>
