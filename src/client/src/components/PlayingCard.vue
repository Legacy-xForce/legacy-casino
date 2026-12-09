<script setup lang="ts">
import { computed } from 'vue'
import { cardLabel, suitColor, suitGlyph } from '@/lib/cards'
import type { SeenCard } from '@/shared/cards'
import type { Card } from '@/types'

/**
 * Accepts a shared `SeenCard` (`{ id, hidden: true }` draws a back) or the
 * legacy `Card` with `faceDown`.
 */
const props = withDefaults(
  defineProps<{
    card: SeenCard | Card
    size?: 'sm' | 'md' | 'lg'
    /** Raised and outlined (winning five). */
    highlight?: boolean
    /** Dimmed (not part of the winning hand). */
    dim?: boolean
    /** Plays the deal-in animation. */
    fresh?: boolean
  }>(),
  { size: 'md', highlight: false, dim: false, fresh: false },
)

const face = computed(() => {
  const card = props.card as Partial<Card> & { hidden?: boolean }
  if (card.hidden || card.faceDown || !card.rank || !card.suit) return null
  return { rank: card.rank, suit: card.suit }
})
const label = computed(() => (face.value ? cardLabel({ id: '', rank: face.value.rank as never, suit: face.value.suit }) : 'face-down card'))
</script>

<template>
  <div
    class="playing-card grid shrink-0 place-items-center rounded-lg border-2 shadow-lg transition duration-300"
    role="img"
    :aria-label="label"
    :class="{
      'h-12 w-9 text-sm': size === 'sm',
      'h-16 w-11 text-lg': size === 'md',
      'h-24 w-16 text-2xl': size === 'lg',
      '-translate-y-1.5 !border-gold ring-2 ring-gold/60': highlight,
      'opacity-40 saturate-50': dim,
      'card-fresh': fresh,
    }"
    :style="
      face
        ? { background: 'var(--c-card-face)', borderColor: 'var(--c-card-edge)' }
        : { background: 'var(--c-surface-2)', borderColor: 'var(--c-line)' }
    "
  >
    <template v-if="!face">
      <span class="text-xs text-win/60" aria-hidden="true">✦</span>
    </template>
    <template v-else>
      <div class="flex flex-col items-center leading-none" :style="{ color: suitColor(face.suit) }" aria-hidden="true">
        <span class="font-display font-extrabold">{{ face.rank }}</span>
        <span>{{ suitGlyph(face.suit) }}</span>
      </div>
    </template>
  </div>
</template>

<style scoped>
.card-fresh {
  animation: card-in 260ms ease-out;
}
@keyframes card-in {
  from {
    transform: translateY(-14px) scale(0.9);
    opacity: 0;
  }
}
@media (prefers-reduced-motion: reduce) {
  .card-fresh {
    animation: none;
  }
}
</style>
