<script setup lang="ts">
/** The 2D lobby entrance for roulette: a live countdown beside a flat wheel. */
import { computed } from 'vue'
import GameCard from '@/components/GameCard.vue'
import LivePresence from '@/components/LivePresence.vue'
import { pocketColor, pocketKey, TIMING } from '@/shared/roulette/config'
import { useRouletteStore } from '@/stores/roulette'
import { namesOf, ROOMS } from './useClub'

const props = defineProps<{ players: string[] }>()
const game = useRouletteStore()

const seconds = computed(() => Math.max(0, game.countdown))
const RING = 2 * Math.PI * 32
const offset = computed(() => RING * (1 - Math.min(1, seconds.value / TIMING.bettingSeconds)))
const waitingFor = computed(() => (game.bettingOpen ? 'the next spin' : 'bets to open'))
const recent = computed(() => game.history.slice(0, 7))
const label = computed(
  () =>
    `Roulette, live. ${game.spinning ? 'The ball is rolling' : `${seconds.value} seconds to ${waitingFor.value}`}. ${props.players.length} players at the table.`,
)
</script>

<template>
  <GameCard :to="ROOMS.roulette.to" still="roulette" :label="label" scrim="left" class="room-roulette">
    <template #art>
      <div class="rr-art" aria-hidden="true">
        <div class="rr-art__wheel" />
        <div class="rr-art__ball" />
      </div>
    </template>

    <div class="rr">
      <p class="rr__live">
        <span class="live-dot size-2 rounded-full bg-lose" aria-hidden="true" />
        Live now <span class="rr__round tabular">· Round {{ game.roundLabel }}</span>
      </p>
      <h2 class="h-display rr__title">Roulette</h2>
      <div class="rr__clock">
        <svg viewBox="0 0 80 80" class="rr__ring" aria-hidden="true">
          <circle cx="40" cy="40" r="32" fill="none" stroke="var(--c-line)" stroke-width="2" />
          <circle
            cx="40"
            cy="40"
            r="32"
            fill="none"
            stroke="var(--c-accent)"
            stroke-width="2.5"
            stroke-linecap="round"
            :stroke-dasharray="RING"
            :stroke-dashoffset="game.spinning ? 0 : offset"
            transform="rotate(-90 40 40)"
          />
        </svg>
        <span class="rr__secs tabular" aria-hidden="true">{{ game.spinning ? '' : seconds }}</span>
        <p class="rr__clock-text">
          <template v-if="game.spinning">The ball is turning.<br /><span class="rr__muted">Results land in a moment</span></template>
          <template v-else
            >seconds to {{ waitingFor }}<br /><span class="rr__muted"
              >{{ game.totalBets.toLocaleString('en-US') }} chips on the felt</span
            ></template
          >
        </p>
      </div>
      <div class="rr__foot">
        <div v-if="players.length" class="flex items-center gap-3">
          <LivePresence :user-ids="players" :max="5" size="sm" />
          <span class="rr__muted text-sm">{{ namesOf(players) }}</span>
        </div>
        <div class="rr__recent" aria-hidden="true">
          <span class="rr__muted mr-1 text-sm">Last pockets</span>
          <span v-for="(pocket, index) in recent" :key="index" class="rr__chip tabular" :class="`rr__chip--${pocketColor(pocket)}`">{{
            pocketKey(pocket)
          }}</span>
        </div>
      </div>
    </div>
  </GameCard>
</template>

<style scoped>
.room-roulette {
  --c-accent: var(--c-win);
  --c-accent-hi: color-mix(in oklab, var(--c-win) 60%, white);
}
.rr-art {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  background:
    radial-gradient(60% 50% at 62% 35%, color-mix(in oklab, var(--c-felt-hi) 45%, transparent), transparent 70%),
    linear-gradient(160deg, var(--c-surface-2), var(--c-base) 70%);
}
.rr-art__wheel {
  width: min(74%, 380px);
  aspect-ratio: 1;
  border-radius: 50%;
  background: repeating-conic-gradient(from 0deg, var(--c-neon-pink) 0deg 9deg, var(--c-surface-2) 9deg 18deg);
  border: 8px solid var(--c-accent);
  box-shadow:
    0 0 0 10px var(--c-surface-3),
    0 20px 50px rgba(var(--c-scrim), 0.8);
  opacity: 0.45;
  transform: translate(18%, -6%);
}
.rr-art__ball {
  position: absolute;
  top: 26%;
  left: 54%;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: var(--c-ink);
  box-shadow: 0 0 18px var(--c-ink);
}
.rr {
  display: grid;
  gap: 0.75rem;
}
.rr__live {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  font-family: var(--font-sans);
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--c-win);
}
.rr__round {
  color: var(--c-muted);
  font-weight: 500;
}
.rr__title {
  font-size: clamp(2.4rem, 7cqw, 4rem);
}
.rr__clock {
  position: relative;
  width: 82px;
  height: 82px;
}
.rr__ring {
  width: 100%;
  height: 100%;
}
.rr__secs {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  font-size: 1.4rem;
  font-weight: 600;
}
.rr__clock-text {
  position: absolute;
  left: 98px;
  top: 50%;
  transform: translateY(-50%);
  font-size: 0.9375rem;
  line-height: 1.45;
  white-space: nowrap;
}
.rr__muted {
  color: var(--c-muted);
  font-size: 0.8125rem;
}
.rr__foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.75rem 1.5rem;
}
.rr__recent {
  display: inline-flex;
  align-items: center;
  gap: 0.2rem;
}
.rr__chip {
  display: inline-grid;
  place-items: center;
  min-width: 1.4rem;
  height: 1.4rem;
  padding: 0 0.2rem;
  border-radius: 4px;
  font-size: 0.625rem;
  font-weight: 700;
  color: var(--c-ink);
  background: var(--c-surface-3);
}
.rr__chip--red {
  color: var(--c-lose);
}
.rr__chip--black {
  color: var(--c-ink);
}
.rr__chip--green {
  color: var(--c-win);
}
@media (max-width: 479px) {
  .rr__clock-text {
    display: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  .rr-art__wheel {
    transform: none;
  }
}
</style>
