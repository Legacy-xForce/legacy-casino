<script setup lang="ts">
import { computed } from 'vue'
import { TrendingUp } from '@lucide/vue'
import Avatar from '@/components/Avatar.vue'
import DecoFan from '@/components/DecoFan.vue'
import { USERS } from '@/mock/data'
import type { User } from '@/types'
import { useSessionStore } from '@/stores/session'

const session = useSessionStore()
const scores: Record<string, { worth: number; multiplier: number; winRate: number }> = {
  'u-elia': { worth: 48200, multiplier: 50, winRate: 61 },
  'u-marco': { worth: 31900, multiplier: 22, winRate: 57 },
  'u-giulia': { worth: 15100, multiplier: 12, winRate: 52 },
  'u-sara': { worth: 12400, multiplier: 18, winRate: 49 },
  'u-luca': { worth: 9800, multiplier: 9, winRate: 47 },
  'u-davide': { worth: 8200, multiplier: 14, winRate: 45 },
  'u-anna': { worth: 7100, multiplier: 7, winRate: 43 },
  'u-paolo': { worth: 5400, multiplier: 6, winRate: 41 },
  'u-nora': { worth: 4300, multiplier: 11, winRate: 38 },
  'u-tom': { worth: 2900, multiplier: 5, winRate: 35 },
  'u-sofia': { worth: 1800, multiplier: 4, winRate: 33 },
}

const ranked = computed(() =>
  USERS.map((user: User) => ({
    user,
    ...(user.isYou ? { worth: session.netWorth, multiplier: 22, winRate: 54 } : (scores[user.id] ?? { worth: 0, multiplier: 0, winRate: 0 })),
  }))
    .sort((a, b) => b.worth - a.worth)
    .map((entry, index) => ({ ...entry, rank: index + 1 })),
)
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
        <h1 class="h-display text-[2.75rem] sm:text-[3.5rem]">Leaderboard</h1>
        <p class="mt-2 text-muted">Net worth: chips in hand plus market shares at today’s prices.</p>
      </div>
      <div class="flex items-center gap-4">
        <Avatar :user="session.user" size="md" show-online />
        <div>
          <p class="label">Your place</p>
          <p class="font-display text-[2rem] leading-none font-semibold">
            {{ you?.rank }}<span class="ml-1.5 font-sans text-base font-normal text-muted">of {{ ranked.length }}</span>
          </p>
        </div>
      </div>
    </header>

    <!-- Podium -->
    <section class="podium mt-12" aria-label="Top three">
      <div v-for="entry in podium" :key="entry!.user.id" class="podium__place" :class="`podium__place--${entry!.rank}`">
        <div class="podium__who">
          <DecoFan v-if="entry!.rank === 1" class="mb-2 w-14 text-brass" :rays="13" />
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
    <section class="mt-14" aria-labelledby="table-h">
      <h2 id="table-h" class="sr-only">Everyone else</h2>
      <div class="row row--head label" aria-hidden="true">
        <span>#</span><span>Player</span><span class="text-right">Net worth</span><span class="col-wide text-right">Best hit</span><span class="col-wide text-right">Win rate</span><span class="text-right">Week</span>
      </div>
      <ol class="ledger border-t border-line-strong">
        <li v-for="entry in rest" :key="entry.user.id" class="row" :class="{ 'row--you': entry.user.isYou }">
          <span class="font-display text-xl font-semibold text-muted">{{ entry.rank }}</span>
          <span class="flex min-w-0 items-center gap-3">
            <Avatar :user="entry.user" size="sm" />
            <span class="truncate font-medium">{{ entry.user.displayName }}</span>
            <span v-if="entry.user.isYou && entry.user.displayName !== 'You'" class="text-sm text-brass">you</span>
          </span>
          <span class="text-right font-semibold tabular">{{ format(entry.worth) }}</span>
          <span class="col-wide text-right font-display text-lg font-semibold text-gold">{{ entry.multiplier }}<span class="ml-px font-sans text-[0.6em] font-medium">×</span></span>
          <span class="col-wide text-right tabular text-muted">{{ entry.winRate }}%</span>
          <span class="flex items-center justify-end gap-1 text-sm tabular text-win">
            <TrendingUp :size="14" aria-hidden="true" /> {{ (entry.rank % 4) * 3 + 1 }}%
          </span>
        </li>
      </ol>
    </section>

    <dl class="totals mt-14">
      <div><dt class="label">Biggest hit this month</dt><dd class="totals__v text-gold">50<span class="ml-px font-sans text-[0.6em] font-medium">×</span></dd></div>
      <div><dt class="label">Longest streak</dt><dd class="totals__v">6 <span class="font-sans text-base font-normal text-muted">nights</span></dd></div>
      <div><dt class="label">Wagered today</dt><dd class="totals__v">128,400</dd></div>
    </dl>
  </div>
</template>

<style scoped>
.podium {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  align-items: end;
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
  background:
    linear-gradient(180deg, rgb(255 255 255 / 0.05), transparent 40%),
    linear-gradient(90deg, var(--c-surface), var(--c-surface-3) 30%, var(--c-surface-2) 45%, var(--c-surface));
  border-top: 3px solid var(--c-brass);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.15);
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
  font-family: var(--font-display);
  font-style: italic;
  font-weight: 600;
  font-size: 4rem;
  line-height: 1;
  color: var(--c-brass);
  opacity: 0.9;
}
.podium__place--1 .podium__numeral {
  font-size: 6rem;
  color: var(--c-brass-hi);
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
.row--you {
  background: linear-gradient(90deg, color-mix(in oklab, var(--c-brass) 10%, transparent), transparent 70%);
  box-shadow: inset 2px 0 0 var(--c-brass);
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
