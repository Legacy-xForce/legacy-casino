<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import GameCard from '@/components/GameCard.vue'
import LivePresence from '@/components/LivePresence.vue'
import { spotConfig, TIMING } from '@/shared/crazytime/config'
import { wheelAngle } from '@/shared/crazytime/wheel'
import { useCrazyTimeStore } from '@/stores/crazyTime'
import StudioArt from './art/StudioArt.vue'
import { namesOf, ROOMS } from './useClub'

const props = defineProps<{ players: string[] }>()
const crazy = useCrazyTimeStore()

/**
 * The lobby wheel mirrors the live one: same landing maths, same clock. It only
 * animates while a spin is in flight; reduced motion jumps to the resting angle.
 */
const angle = ref(crazy.angle)
const inFlight = ref(false)
const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
let raf = 0

function follow() {
  cancelAnimationFrame(raf)
  const view = crazy.round
  const elapsed = view ? Date.now() - view.startedAt : Infinity
  if (!view || reduced || elapsed >= view.spin.durationMs || elapsed < 0) {
    inFlight.value = false
    angle.value = crazy.angle
    return
  }
  inFlight.value = true
  const step = () => {
    const now = Date.now() - view.startedAt
    angle.value = wheelAngle(view.spin, now)
    if (now < view.spin.durationMs && !document.hidden) raf = requestAnimationFrame(step)
    else {
      angle.value = view.spin.toAngle
      inFlight.value = false
    }
  }
  raf = requestAnimationFrame(step)
}

watch(() => crazy.round?.roundId, follow)
watch(
  () => crazy.angle,
  () => !inFlight.value && follow(),
)
onMounted(follow)
onBeforeUnmount(() => cancelAnimationFrame(raf))

const live = computed(() => crazy.spinning || inFlight.value)
const seconds = computed(() => Math.max(0, crazy.countdown))
const RING = 2 * Math.PI * 34
const ringOffset = computed(() => RING * (1 - Math.min(1, seconds.value / TIMING.bettingSeconds)))
const recent = computed(() => crazy.history.slice(0, 7).map((spot) => spotConfig(spot)))
const LAST: Record<string, string> = { ONE: '1', TWO: '2', FIVE: '5', TEN: '10' }

const waitingFor = computed(() => (crazy.bettingOpen ? 'the next spin' : 'bets to open'))
const label = computed(
  () =>
    `Crazy Time, live. ${live.value ? 'The wheel is spinning' : `${seconds.value} seconds to ${waitingFor.value}`}. ${props.players.length} players at the wheel.`,
)
</script>

<template>
  <GameCard :to="ROOMS.crazy.to" still="crazy" :label="label" scrim="left" class="room-crazy">
    <template #art>
      <StudioArt :angle="angle" :spinning="live" />
    </template>

    <div class="crazy">
      <p class="crazy__live">
        <span class="live-dot size-2 rounded-full bg-lose" aria-hidden="true" />
        Live now <span class="crazy__round tabular">· Round {{ crazy.roundLabel }}</span>
      </p>
      <h2 class="h-display crazy__title">Crazy Time</h2>

      <div class="crazy__clock">
        <svg viewBox="0 0 80 80" class="crazy__ring" aria-hidden="true">
          <circle cx="40" cy="40" r="34" fill="none" stroke="rgb(255 255 255 / 0.12)" stroke-width="2" />
          <circle
            cx="40"
            cy="40"
            r="34"
            fill="none"
            stroke="var(--c-accent)"
            stroke-width="2.5"
            stroke-linecap="round"
            :stroke-dasharray="RING"
            :stroke-dashoffset="live ? 0 : ringOffset"
            transform="rotate(-90 40 40)"
            class="crazy__ring-arc"
          />
        </svg>
        <span class="crazy__secs tabular" aria-hidden="true">{{ live ? '' : seconds }}</span>
        <p class="crazy__clock-text">
          <template v-if="live">The wheel is turning.<br /><span class="crazy__muted">Results land in a moment</span></template>
          <template v-else
            >seconds to {{ waitingFor }}<br /><span class="crazy__muted"
              >{{ crazy.totalBets.toLocaleString('en-US') }} chips on the felt</span
            ></template
          >
        </p>
      </div>

      <div class="crazy__foot">
        <div v-if="players.length" class="flex items-center gap-3">
          <LivePresence :user-ids="players" :max="5" size="sm" />
          <span class="crazy__muted text-sm">{{ namesOf(players) }}</span>
        </div>
        <div class="crazy__recent" aria-hidden="true">
          <span class="crazy__muted mr-1 text-sm">Last spins</span>
          <span v-for="(spot, i) in recent" :key="i" class="token tabular" :style="{ '--tone': spot.color }" :title="spot.label">{{
            LAST[spot.spot] ?? spot.short
          }}</span>
        </div>
      </div>
    </div>
  </GameCard>
</template>

<style scoped>
.room-crazy {
  min-height: 440px;
}
.crazy {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  max-width: 30rem;
  height: 100%;
}
.crazy__live {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.875rem;
  font-weight: 500;
  color: var(--c-accent-hi);
}
.crazy__round {
  color: color-mix(in oklab, var(--c-overlay-ink) 70%, transparent);
  font-weight: 400;
}
.crazy__title {
  margin-top: 0.75rem;
  font-size: clamp(2.75rem, 8cqw, 4.75rem);
  font-weight: 500;
  text-shadow: 0 2px 30px rgb(0 0 0 / 0.6);
}
.crazy__clock {
  position: relative;
  display: flex;
  align-items: center;
  gap: 1rem;
  margin-top: 1.5rem;
}
.crazy__ring {
  width: 76px;
  height: 76px;
  flex: none;
}
.crazy__ring-arc {
  transition: stroke-dashoffset 1s linear;
}
.crazy__secs {
  position: absolute;
  left: 0;
  width: 76px;
  text-align: center;
  font-family: var(--font-display);
  font-size: 2rem;
  font-weight: 500;
  line-height: 1;
  color: var(--c-accent-hi);
}
.crazy__clock-text {
  font-size: 1rem;
  line-height: 1.35;
}
.crazy__muted {
  color: color-mix(in oklab, var(--c-overlay-ink) 74%, transparent);
}
.crazy__foot {
  display: flex;
  flex-direction: column;
  gap: 0.875rem;
  margin-top: auto;
  padding-top: 1.75rem;
}
.crazy__recent {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.3rem;
}
.token {
  display: inline-grid;
  place-items: center;
  min-width: 1.625rem;
  height: 1.625rem;
  padding: 0 0.3rem;
  border-radius: 999px;
  font-size: 0.75rem;
  font-weight: 600;
  color: #0e0622;
  background: radial-gradient(circle at 35% 30%, color-mix(in oklab, var(--tone) 60%, white), var(--tone) 60%);
  box-shadow:
    inset 0 0 0 1px rgb(255 255 255 / 0.3),
    inset 0 -2px 0 rgb(0 0 0 / 0.18),
    0 0 0 1px rgb(0 0 0 / 0.5);
}
.token:first-of-type {
  outline: 1px solid var(--c-accent);
  outline-offset: 2px;
}

@container (max-width: 560px) {
  .room-crazy {
    min-height: 0;
  }
  .crazy {
    padding-top: min(108cqw, 410px);
  }
  .crazy__title {
    margin-top: 0.5rem;
  }
  .crazy__clock {
    margin-top: 1rem;
  }
  .crazy__foot {
    padding-top: 1.25rem;
  }
}
</style>
