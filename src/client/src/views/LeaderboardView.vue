<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { TrendingUp } from '@lucide/vue'
import Avatar from '@/components/Avatar.vue'
import SunMark from '@/components/SunMark.vue'
import { useAccountStore } from '@/stores/account'
import { useSessionStore } from '@/stores/session'
import { useStandings } from '@/stores/useStandings'

const session = useSessionStore()
const account = useAccountStore()
/** Best hit, win rate and the totals are mock figures: a server has none yet. */
const records = !account.enabled
onMounted(() => void account.load())
const ranked = useStandings()
/** Podium order on screen: second, first, third. */
const podium = computed(() => {
  const [first, second, third] = ranked.value
  return [second, first, third].filter((entry) => !!entry)
})
const rest = computed(() => ranked.value.slice(3))
const format = (value: number) => Math.round(value).toLocaleString('en-US')
const you = computed(() => ranked.value.find((entry) => entry.user.isYou))
</script>

<template>
  <div>
    <header class="flex flex-wrap items-end justify-between gap-6">
      <div class="max-w-xl">
        <h1 class="h-neon text-[2.5rem] sm:text-[3.5rem]">Leaderboard</h1>
        <p class="mt-2 text-muted">Net worth: chips in hand plus what your market positions would sell for now.</p>
      </div>
      <div class="flex items-center gap-4">
        <Avatar :user="session.user" size="md" show-online />
        <div>
          <p class="label">Your place</p>
          <p class="font-display text-[2rem] leading-none font-semibold">
            {{ you?.rank ?? '—'
            }}<span v-if="ranked.length" class="ml-1.5 font-sans text-base font-normal text-muted">of {{ ranked.length }}</span>
          </p>
        </div>
      </div>
    </header>

    <p v-if="!ranked.length" class="mt-12 text-muted" role="status">
      {{ account.error ? 'The standings aren’t available right now.' : 'Loading the standings…' }}
    </p>

    <!-- Podium -->
    <section v-else class="podium mt-12" aria-label="Top three">
      <div v-for="entry in podium" :key="entry!.user.id" class="podium__place" :class="`podium__place--${entry!.rank}`">
        <div class="podium__who">
          <SunMark v-if="entry!.rank === 1" class="mb-2 w-16" />
          <Avatar :user="entry!.user" :size="entry!.rank === 1 ? 'xl' : 'lg'" />
          <p class="mt-3 max-w-full truncate font-display text-lg font-medium sm:text-2xl">{{ entry!.user.displayName }}</p>
          <p class="mt-0.5 text-sm tabular text-muted sm:text-base">
            <span class="text-ink">{{ format(entry!.worth) }}</span><span class="hidden sm:inline"> chips</span>
          </p>
        </div>
        <div class="podium__plinth">
          <span class="podium__numeral" aria-hidden="true">{{ entry!.rank }}</span>
          <span class="sr-only">Place {{ entry!.rank }}</span>
        </div>
      </div>
    </section>

    <!-- The rest -->
    <section v-if="rest.length" class="mt-14" :class="{ 'table--plain': !records }" aria-labelledby="table-h">
      <h2 id="table-h" class="sr-only">Everyone else</h2>
      <div class="row row--head label" aria-hidden="true">
        <span>#</span><span>Player</span><span class="text-right">Net worth</span>
        <template v-if="records">
          <span class="col-wide text-right">Best hit</span><span class="col-wide text-right">Win rate</span
          ><span class="text-right">Week</span>
        </template>
      </div>
      <ol class="ledger border-t border-line-strong">
        <li v-for="entry in rest" :key="entry.user.id" class="row" :class="{ 'row--you': entry.user.isYou }">
          <span class="font-display text-xl font-semibold text-muted">{{ entry.rank }}</span>
          <span class="flex min-w-0 items-center gap-3">
            <Avatar :user="entry.user" size="sm" />
            <span class="truncate font-medium">{{ entry.user.displayName }}</span>
            <span v-if="entry.user.isYou && entry.user.displayName !== 'You'" class="text-sm text-accent">you</span>
          </span>
          <span class="text-right font-semibold tabular">{{ format(entry.worth) }}</span>
          <template v-if="records">
            <span class="col-wide text-right font-display text-lg font-semibold text-gold"
              >{{ entry.multiplier }}<span class="ml-px font-sans text-[0.6em] font-medium">×</span></span
            >
            <span class="col-wide text-right tabular text-muted">{{ entry.winRate }}%</span>
            <span class="flex items-center justify-end gap-1 text-sm tabular text-win">
              <TrendingUp :size="14" aria-hidden="true" /> {{ (entry.rank % 4) * 3 + 1 }}%
            </span>
          </template>
        </li>
      </ol>
    </section>

    <dl v-if="records" class="totals mt-14">
      <div>
        <dt class="label">Biggest hit this month</dt>
        <dd class="totals__v text-gold">50<span class="ml-px font-sans text-[0.6em] font-medium">×</span></dd>
      </div>
      <div>
        <dt class="label">Longest streak</dt>
        <dd class="totals__v">6 <span class="font-sans text-base font-normal text-muted">nights</span></dd>
      </div>
      <div>
        <dt class="label">Wagered today</dt>
        <dd class="totals__v">128,400</dd>
      </div>
    </dl>
  </div>
</template>

<style scoped>
.podium {
  display: flex;
  justify-content: center;
  align-items: flex-end;
  gap: 0.5rem;
}
@media (min-width: 640px) {
  .podium {
    gap: 1rem;
    max-width: 880px;
    margin-inline: auto;
  }
}
.podium__place {
  display: flex;
  flex-direction: column;
  align-items: center;
  /* A third each, centred while the club has fewer than three members. */
  flex: 0 1 33.333%;
  min-width: 0;
}
.podium__who {
  display: flex;
  flex-direction: column;
  align-items: center;
  max-width: 100%;
  padding: 0 0.25rem 1rem;
  text-align: center;
}
.podium__plinth {
  position: relative;
  display: grid;
  place-items: center;
  width: 100%;
  overflow: hidden;
  border-radius: 10px 10px 0 0;
  /* A grid-lit block with a neon top edge. */
  background:
    linear-gradient(180deg, color-mix(in oklab, var(--c-accent) 24%, transparent), transparent 70%),
    repeating-linear-gradient(90deg, color-mix(in oklab, var(--c-accent-2) 12%, transparent) 0 1px, transparent 1px 28px), var(--c-surface);
  border-top: 2px solid var(--c-accent);
  box-shadow: 0 -8px 30px -14px var(--c-accent);
}
.podium__place--1 .podium__plinth {
  height: 10rem;
}
.podium__place--2 .podium__plinth {
  height: 7rem;
}
.podium__place--3 .podium__plinth {
  height: 5rem;
}
.podium__numeral {
  padding-right: 0.1em;
  font-family: var(--font-display);
  font-style: italic;
  font-weight: 700;
  font-size: 4rem;
  line-height: 1;
  background: var(--g-chrome);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  filter: drop-shadow(0 0 12px color-mix(in oklab, var(--c-accent) 55%, transparent));
}
.podium__place--1 .podium__numeral {
  font-size: 6rem;
}
@media (max-width: 639px) {
  .podium__place--1 .podium__plinth {
    height: 7rem;
  }
  .podium__place--2 .podium__plinth {
    height: 5rem;
  }
  .podium__place--3 .podium__plinth {
    height: 3.75rem;
  }
  .podium__numeral {
    font-size: 2.75rem;
  }
  .podium__place--1 .podium__numeral {
    font-size: 4rem;
  }
}

.row {
  display: grid;
  grid-template-columns: 2rem minmax(0, 1fr) 5.5rem 4.5rem;
  align-items: center;
  gap: 0.75rem;
  padding: 0.85rem 0.5rem;
}
.row--head {
  padding-block: 0.5rem;
}
.col-wide {
  display: none;
}
@media (min-width: 640px) {
  .row {
    grid-template-columns: 3rem minmax(0, 1fr) 8rem 7rem 6rem 6rem;
    gap: 1rem;
  }
  .col-wide {
    display: block;
  }
}
.table--plain .row {
  grid-template-columns: 2rem minmax(0, 1fr) 6rem;
}
@media (min-width: 640px) {
  .table--plain .row {
    grid-template-columns: 3rem minmax(0, 1fr) 8rem;
  }
}
.row--you {
  background: linear-gradient(90deg, color-mix(in oklab, var(--c-accent) 10%, transparent), transparent 70%);
  box-shadow: inset 2px 0 0 var(--c-accent);
}

.totals {
  display: grid;
  gap: 1.5rem;
  border-top: 1px solid var(--c-line-strong);
  padding-top: 1.5rem;
}
@media (min-width: 640px) {
  .totals {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .totals > div + div {
    border-left: 1px solid var(--c-line);
    padding-left: 1.5rem;
  }
}
.totals__v {
  margin-top: 0.25rem;
  font-family: var(--font-display);
  font-weight: 600;
  font-size: 2.25rem;
  line-height: 1;
  font-variant-numeric: lining-nums proportional-nums;
}
</style>
