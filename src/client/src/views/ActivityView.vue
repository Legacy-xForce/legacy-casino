<script setup lang="ts">
import { computed, ref } from 'vue'
import Avatar from '@/components/Avatar.vue'
import TableChat from '@/components/TableChat.vue'
import { activityMeta } from '@/components/activityMeta'
import { getUser } from '@/mock/data'
import { useActivityStore } from '@/stores/activity'
import type { ActivityKind } from '@/types'

const store = useActivityStore()
const filters: { id: 'ALL' | 'WINS' | 'MARKETS' | 'CLAIMS'; label: string; kinds?: ActivityKind[] }[] = [
  { id: 'ALL', label: 'Everything' },
  { id: 'WINS', label: 'Wins', kinds: ['BIG_WIN', 'SLOT_WIN', 'CRAZY_WIN', 'ROULETTE_WIN', 'BLACKJACK_WIN', 'POKER_WIN'] },
  { id: 'MARKETS', label: 'Markets', kinds: ['MARKET_CREATED', 'MARKET_RESOLVED'] },
  { id: 'CLAIMS', label: 'Claims and trades', kinds: ['DAILY_CLAIM', 'MARKET_TRADE'] },
]
type Filter = (typeof filters)[number]['id']
const active = ref<Filter>('ALL')

const matches = (id: Filter) => {
  const kinds = filters.find((filter) => filter.id === id)?.kinds
  return store.events.filter((event) => !kinds || kinds.includes(event.kind))
}
const events = computed(() => matches(active.value))
const clock = (at: number) => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
</script>

<template>
  <div>
    <header class="max-w-xl">
      <h1 class="h-neon text-[2.5rem] sm:text-[3.5rem]">Activity</h1>
      <p class="mt-2 text-muted">What the group has been up to, as it happens.</p>
    </header>

    <div class="mt-10 grid gap-12 xl:grid-cols-[minmax(0,1fr)_360px]">
      <section aria-labelledby="feed-h">
        <h2 id="feed-h" class="sr-only">Feed</h2>
        <div class="tabs" role="group" aria-label="Filter activity">
          <button
            v-for="filter in filters"
            :key="filter.id"
            type="button"
            class="tab"
            :aria-pressed="active === filter.id"
            @click="active = filter.id"
          >
            {{ filter.label }}
            <span class="text-sm tabular text-muted">{{ matches(filter.id).length }}</span>
          </button>
        </div>

        <ol class="ledger" aria-live="polite" aria-relevant="additions">
          <li v-for="event in events" :key="event.id" class="flex items-center gap-4 py-4">
            <span class="w-12 shrink-0 text-sm tabular text-muted">{{ clock(event.createdAt) }}</span>
            <div class="relative shrink-0">
              <Avatar :user="getUser(event.userId)" size="md" />
              <span
                class="absolute -bottom-1 -right-1 grid size-5 place-items-center rounded-full border border-line-strong bg-surface"
                :class="activityMeta(event.kind).tone"
                aria-hidden="true"
              >
                <component :is="activityMeta(event.kind).icon" :size="11" />
              </span>
            </div>
            <div class="min-w-0 flex-1">
              <p class="font-medium leading-snug">{{ event.title }}</p>
              <p class="mt-0.5 truncate text-sm text-muted">
                <span class="sr-only">{{ activityMeta(event.kind).label }}: </span>{{ event.detail }}
              </p>
            </div>
            <span v-if="event.multiplier" class="font-display text-2xl leading-none font-semibold text-gold"
              >{{ event.multiplier }}<span class="ml-px font-sans text-[0.6em] font-medium">×</span></span
            >
          </li>
          <li v-if="!events.length" class="py-14 text-center text-muted">Nothing here yet.</li>
        </ol>
      </section>

      <aside class="xl:sticky xl:top-24 xl:self-start">
        <TableChat title="Lobby chat" class="xl:h-[calc(100dvh-8rem)]" />
      </aside>
    </div>
  </div>
</template>
