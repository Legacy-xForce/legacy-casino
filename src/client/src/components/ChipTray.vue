<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Repeat2, Undo2, X } from '@lucide/vue'
import CasinoChip from '@/components/stage/hud/CasinoChip.vue'
import { tap } from '@/components/stage/hud/shell'

/**
 * Bet builder. Tapping a chip ADDS it to the bet (capped at `max`).
 * Undo steps back one change, Clear empties, Rebet restores `lastBet` (or the last
 * bet that was cleared, by the player or by the game), Max bets `max`.
 */
const props = withDefaults(
  defineProps<{
    max?: number
    chips?: number[]
    /** Disable all controls while a round is in play. */
    disabled?: boolean
    /** Amount Rebet restores; defaults to the last non-zero bet seen. */
    lastBet?: number
    label?: string
  }>(),
  { max: 5000, chips: () => [10, 50, 100, 500, 1000], disabled: false, lastBet: undefined, label: 'Bet' },
)
const amount = defineModel<number>({ default: 100 })

const history = ref<number[]>([])
const remembered = ref(amount.value > 0 ? amount.value : 0)
/** Value we last wrote ourselves; any other change came from the game. */
let written: number | null = null

function commit(next: number, sound: 'chip-place' | 'chip-collect' | 'ui-tap' = 'chip-place') {
  const clamped = Math.max(0, Math.min(props.max, Math.round(next)))
  if (clamped === amount.value) return
  history.value.push(amount.value)
  if (history.value.length > 50) history.value.shift()
  if (amount.value > 0) remembered.value = amount.value
  written = clamped
  amount.value = clamped
  tap(sound)
}

watch(amount, (value, old) => {
  if (value === written) {
    written = null
    return
  }
  written = null
  // Changed by the game (e.g. bet settled and reset): history no longer applies.
  if (old > 0 && value !== old) remembered.value = old
  history.value = []
})

const rebetValue = computed(() => Math.min(props.max, props.lastBet ?? remembered.value))
const canRebet = computed(() => rebetValue.value > 0 && rebetValue.value !== amount.value)

function add(chip: number) {
  commit(amount.value + chip)
}
function undo() {
  const previous = history.value.pop()
  if (previous === undefined) return
  written = previous
  amount.value = previous
  tap('chip-collect')
}
function clear() {
  commit(0, 'chip-collect')
}
function rebet() {
  commit(rebetValue.value)
}
function maxOut() {
  commit(props.max)
}

const format = (value: number) => value.toLocaleString('en-US')
</script>

<template>
  <div class="chip-tray" role="group" :aria-label="`${label} amount`">
    <div class="chip-tray__amount">
      <span class="label">{{ label }}</span>
      <span class="font-display text-[1.75rem] leading-none font-semibold tabular text-ink" aria-hidden="true">{{ format(amount) }}</span>
      <span class="sr-only" aria-live="polite">{{ label }} {{ format(amount) }} chips</span>
    </div>

    <div class="chip-tray__chips">
      <button
        v-for="chip in chips"
        :key="chip"
        type="button"
        class="chip-btn"
        :disabled="disabled || amount >= max"
        :aria-label="`Add ${format(chip)}`"
        @click="add(chip)"
      >
        <CasinoChip :value="chip" :size="50" />
      </button>
    </div>

    <div class="chip-tray__tools">
      <button type="button" class="tool" :disabled="disabled || !history.length" aria-label="Undo" title="Undo" @click="undo">
        <Undo2 :size="18" />
      </button>
      <button type="button" class="tool" :disabled="disabled || amount === 0" aria-label="Clear bet" title="Clear" @click="clear">
        <X :size="18" />
      </button>
      <button
        type="button"
        class="tool"
        :disabled="disabled || !canRebet"
        :aria-label="`Rebet ${format(rebetValue)}`"
        title="Rebet"
        @click="rebet"
      >
        <Repeat2 :size="18" />
      </button>
      <button
        type="button"
        class="tool tool--text"
        :disabled="disabled || amount >= max"
        :aria-label="`Max bet ${format(max)}`"
        title="Max"
        @click="maxOut"
      >
        Max
      </button>
    </div>
  </div>
</template>

<style scoped>
.chip-tray {
  display: grid;
  grid-template-columns: 1fr auto;
  grid-template-areas:
    'amount tools'
    'chips chips';
  align-items: center;
  gap: 0.25rem 0.75rem;
  flex: 1 1 100%;
  min-width: 0;
}
@media (min-width: 768px) {
  .chip-tray {
    grid-template-columns: auto auto auto;
    grid-template-areas: 'amount chips tools';
    gap: 1rem;
    flex: 0 1 auto;
  }
}
.chip-tray__amount {
  grid-area: amount;
  display: flex;
  align-items: baseline;
  gap: 0.6rem;
  min-width: 0;
}
@media (min-width: 768px) {
  .chip-tray__amount {
    flex-direction: column;
    align-items: flex-start;
    gap: 0.25rem;
    min-width: 5.5rem;
  }
}
.chip-tray__chips {
  grid-area: chips;
  display: flex;
  justify-content: center;
  gap: 0.375rem;
}
.chip-tray__tools {
  grid-area: tools;
  display: flex;
  justify-content: flex-end;
  gap: 0.125rem;
}

.chip-btn {
  display: grid;
  place-items: center;
  min-width: 52px;
  min-height: 56px;
  border-radius: 999px;
  cursor: pointer;
  filter: drop-shadow(0 6px 6px rgb(0 0 0 / 0.55));
  transition:
    transform 0.16s var(--ease-out-quint),
    filter 0.16s ease;
}
.chip-btn:hover:not(:disabled) {
  transform: translateY(-3px);
  filter: drop-shadow(0 10px 8px rgb(0 0 0 / 0.6));
}
.chip-btn:active:not(:disabled) {
  transform: translateY(1px) scale(0.97);
}
.chip-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.tool {
  display: grid;
  place-items: center;
  min-width: 44px;
  height: 44px;
  border-radius: 6px;
  color: var(--c-muted);
  cursor: pointer;
}
.tool--text {
  padding-inline: 0.5rem;
  font-weight: 600;
  font-size: 0.9375rem;
  color: var(--c-accent);
}
.tool:hover:not(:disabled) {
  color: var(--c-ink);
  background: color-mix(in oklab, var(--c-surface-3) 70%, transparent);
}
.tool:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}
</style>
