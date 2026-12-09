<script setup lang="ts">
/**
 * Development only: starts a Crazy Time round that lands on a chosen spot, to watch
 * its animation. The round goes through the store like any other and moves the mock
 * balance.
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Bug, RotateCcw, X } from '@lucide/vue'
import { spotConfig, type CrazySpot } from '@/shared/crazytime/config'
import { DEBUG_TOP_MULTIPLIERS, forcedPayload } from '@/shared/crazytime/debug'
import { useCrazyTimeStore } from '@/stores/crazyTime'

const game = useCrazyTimeStore()
const BONUSES: CrazySpot[] = ['COIN_FLIP', 'CASH_HUNT', 'PACHINKO', 'CRAZY_TIME']
const NUMBERS: CrazySpot[] = ['ONE', 'TWO', 'FIVE', 'TEN']
const STAKE = 10

const open = ref(false)
const quick = ref(true)
const backIt = ref(true)
const rerun = ref(false)
const top = ref(0)
const hold = ref(true)
const last = ref<CrazySpot | null>(null)
const note = ref('')
let runs = 0

// Once used, the countdown stays put so no ordinary round cuts in between replays.
const used = ref(false)
watch([open, used, hold], () => (game.held = hold.value && (open.value || used.value)))
onBeforeUnmount(() => (game.held = false))

const busy = computed(() => game.spinning)

function run(spot: CrazySpot) {
  if (busy.value) return
  used.value = true
  last.value = spot
  const backed = !backIt.value || game.placeBet(spot, STAKE)
  note.value = backed ? '' : 'Not enough chips to back it: running without your stake.'
  runs += 1
  void game.startRound(
    forcedPayload({
      spot,
      roundId: `CT-DBG${runs}-${Date.now().toString(36)}`,
      now: Date.now(),
      topMultiplier: top.value || undefined,
      rerun: rerun.value,
      lastMs: quick.value ? 2500 : undefined,
    }),
  )
  open.value = false
}
</script>

<template>
  <div class="debug">
    <div class="debug__bar">
      <button type="button" class="debug__btn" :aria-expanded="open" @click="open = !open">
        <component :is="open ? X : Bug" :size="15" aria-hidden="true" /> Debug
      </button>
      <button v-if="last && !open" type="button" class="debug__btn" :disabled="busy" @click="run(last)">
        <RotateCcw :size="15" aria-hidden="true" /> {{ spotConfig(last).label }}
      </button>
    </div>

    <div v-if="open" class="debug__panel" role="group" aria-label="Crazy Time debug">
      <p class="debug__title">Bonus rounds</p>
      <div class="debug__grid">
        <button
          v-for="spot in BONUSES"
          :key="spot"
          type="button"
          class="debug__btn debug__spot"
          :style="{ '--tint': spotConfig(spot).color }"
          :disabled="busy"
          @click="run(spot)"
        >
          {{ spotConfig(spot).label }}
        </button>
      </div>
      <p class="debug__title">Numbers</p>
      <div class="debug__grid debug__grid--four">
        <button
          v-for="spot in NUMBERS"
          :key="spot"
          type="button"
          class="debug__btn debug__spot"
          :style="{ '--tint': spotConfig(spot).color }"
          :aria-label="spotConfig(spot).label"
          :disabled="busy"
          @click="run(spot)"
        >
          {{ spotConfig(spot).short }}
        </button>
      </div>
      <label class="debug__row">
        Top slot hit
        <select v-model.number="top" class="debug__select">
          <option :value="0">None</option>
          <option v-for="value in DEBUG_TOP_MULTIPLIERS" :key="value" :value="value">{{ value }}×</option>
        </select>
      </label>
      <label class="debug__row">Skip most of the wheel spin <input v-model="quick" type="checkbox" /></label>
      <label class="debug__row">Bet {{ STAKE }} on it (lets you pick) <input v-model="backIt" type="checkbox" /></label>
      <label class="debug__row">Force a Double (Pachinko, Crazy Time) <input v-model="rerun" type="checkbox" /></label>
      <label class="debug__row">Pause the countdown <input v-model="hold" type="checkbox" /></label>
      <p v-if="busy" class="debug__note">A round is running: let it finish or press Skip.</p>
    </div>
    <p v-if="note" class="debug__note" role="status">{{ note }}</p>
  </div>
</template>

<style scoped>
.debug {
  position: absolute;
  left: 0.75rem;
  top: 0.5rem;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.375rem;
  max-height: calc(100% - 1rem);
  pointer-events: auto;
}
.debug__bar {
  display: flex;
  gap: 0.375rem;
}
.debug__btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.375rem;
  min-height: 2.25rem;
  padding: 0 0.75rem;
  border: 1px solid var(--c-line-strong);
  border-radius: 4px;
  background: var(--c-surface);
  color: var(--c-ink);
  font-size: 0.8125rem;
  font-weight: 600;
  cursor: pointer;
}
.debug__btn:disabled {
  opacity: 0.45;
  cursor: default;
}
.debug__panel {
  width: min(17rem, calc(100cqw - 1.5rem));
  min-height: 0;
  overflow-y: auto;
  padding: 0.75rem;
  border: 1px solid var(--c-line-strong);
  border-radius: 6px;
  background: var(--c-surface);
  color: var(--c-ink);
  font-size: 0.8125rem;
}
.debug__title {
  margin-bottom: 0.375rem;
  color: var(--c-muted);
}
.debug__grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 0.375rem;
  margin-bottom: 0.75rem;
}
.debug__grid--four {
  grid-template-columns: repeat(4, 1fr);
}
.debug__spot {
  border-color: var(--tint);
}
.debug__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  min-height: 2rem;
}
.debug__select {
  background: var(--c-surface);
  border: 1px solid var(--c-line-strong);
  border-radius: 4px;
  padding: 0.125rem 0.25rem;
}
.debug__note {
  max-width: 17rem;
  color: var(--c-muted);
  font-size: 0.75rem;
}
</style>
