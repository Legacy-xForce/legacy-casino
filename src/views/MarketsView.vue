<script setup lang="ts">
import { computed, ref } from 'vue'
import { Plus, Search, X } from '@lucide/vue'
import Avatar from '@/components/Avatar.vue'
import Sparkline from '@/components/Sparkline.vue'
import SlideOver from '@/components/stage/hud/SlideOver.vue'
import { USERS, YOU, getUser } from '@/mock/data'
import { displayPercent } from '@/shared/markets/lmsr'
import { MARKET_RULES, holdings } from '@/shared/markets/rules'
import { useAccountStore } from '@/stores/account'
import { STATUS_LABELS, useMarketsStore, type MarketFilter } from '@/stores/markets'
import type { Market, MarketStatus } from '@/types'

const store = useMarketsStore()
const showCreate = ref(false)
const question = ref('')
const options = ref(['', ''])
const lockDays = ref(3)
const account = useAccountStore()
/** Who else can be named: the server's members, or the mock cast. */
const others = computed(() =>
  store.server
    ? account.standings.filter((row) => row.id !== account.me?.id).map((row) => ({ id: row.id, displayName: row.displayName }))
    : USERS.filter((user) => !user.isYou),
)
const chosen = ref('')
const resolver = computed({
  get: () => chosen.value || (others.value[0]?.id ?? ''),
  set: (id: string) => (chosen.value = id),
})
const sending = ref(false)
const excluded = ref<string[]>([])
const error = ref('')
const atLimit = computed(() => store.myOpenMarkets >= MARKET_RULES.maxOpenPerCreator)

const filters: { id: MarketFilter; label: string }[] = [
  { id: 'ALL', label: 'All' },
  { id: 'OPEN', label: 'Open' },
  { id: 'RESOLVING', label: 'Resolving' },
  { id: 'RESOLVED', label: 'Resolved' },
]

const tone = (status: MarketStatus) =>
  ({ OPEN: 'bg-win', LOCKED: 'bg-gold', PENDING_SETTLEMENT: 'bg-info', DISPUTED: 'bg-lose', RESOLVED: 'bg-muted', CANCELLED: 'bg-muted' })[
    status
  ]

function timeLeft(at: number) {
  const days = Math.ceil((at - Date.now()) / 86_400_000)
  return days > 1 ? `${days} days left` : days === 1 ? '1 day left' : 'Closing soon'
}
function leader(market: Market) {
  return [...market.options].sort((a, b) => b.price - a.price)[0]!
}
async function create() {
  if (sending.value) return
  sending.value = true
  try {
    error.value =
      (await store.createMarket({
        question: question.value,
        options: options.value,
        lockDays: lockDays.value,
        resolverId: resolver.value,
        excludedIds: excluded.value,
      })) ?? ''
  } finally {
    sending.value = false
  }
  if (error.value) return
  question.value = ''
  options.value = ['', '']
  excluded.value = []
  showCreate.value = false
}
const canCreate = computed(
  () =>
    !atLimit.value &&
    !excluded.value.includes(resolver.value) &&
    question.value.trim().length > 4 &&
    options.value.filter((option) => option.trim()).length >= MARKET_RULES.minOutcomes,
)
const format = (value: number) => Math.round(value).toLocaleString('en-US')
</script>

<template>
  <div>
    <header class="flex flex-wrap items-end justify-between gap-4">
      <div class="max-w-xl">
        <h1 class="h-neon text-[2.5rem] sm:text-[3.5rem]">Markets</h1>
        <p class="mt-2 text-muted">Back what the group will do. Bet chips on an outcome, and sell any time before betting closes.</p>
      </div>
      <button type="button" class="btn btn-primary" @click="showCreate = true"><Plus :size="17" /> New market</button>
    </header>

    <div class="mt-8 flex flex-wrap items-end gap-x-6 gap-y-3 border-b border-line">
      <div class="tabs -mb-px border-b-0" role="group" aria-label="Filter markets">
        <button
          v-for="filter in filters"
          :key="filter.id"
          type="button"
          class="tab"
          :aria-pressed="store.filter === filter.id"
          @click="store.setFilter(filter.id)"
        >
          {{ filter.label }}
        </button>
      </div>
      <label class="search mb-1.5 ml-auto">
        <Search :size="16" class="text-muted" aria-hidden="true" />
        <span class="sr-only">Search markets</span>
        <input
          v-model="store.query"
          type="search"
          class="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted"
          placeholder="Search"
        />
      </label>
    </div>

    <ul class="ledger">
      <li v-for="market in store.filtered" :key="market.id">
        <RouterLink :to="`/markets/${market.id}`" class="market group">
          <div class="market__main">
            <p class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
              <span>{{ market.category }}</span>
              <span class="flex items-center gap-1.5"
                ><span class="size-1.5 rounded-full" :class="tone(market.status)" aria-hidden="true" />{{
                  STATUS_LABELS[market.status]
                }}</span
              >
              <span v-if="market.status === 'OPEN'">{{ timeLeft(market.locksAt) }}</span>
              <span class="tabular sm:hidden">{{ format(market.volume) }} traded</span>
              <span
                v-if="market.status !== 'RESOLVED' && market.status !== 'CANCELLED' && Object.keys(holdings(market.trades, YOU.id)).length"
                class="text-accent"
                >You hold a position</span
              >
            </p>
            <h2 class="mt-1.5 text-[1.0625rem] leading-snug font-medium text-ink group-hover:text-accent-hi">{{ market.question }}</h2>

            <div class="mt-3 flex h-1.5 overflow-hidden rounded-full bg-surface3" aria-hidden="true">
              <span
                v-for="option in market.options"
                :key="option.id"
                class="h-full"
                :style="{ width: `${option.price * 100}%`, background: option.color }"
              />
            </div>
            <ul class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
              <li v-for="option in market.options" :key="option.id" class="flex items-center gap-1.5">
                <span class="size-2 rounded-full" :style="{ background: option.color }" aria-hidden="true" />
                <span class="text-muted">{{ option.label }}</span>
                <span class="tabular text-ink">{{ displayPercent(option.price) }}%</span>
              </li>
            </ul>
          </div>

          <div class="market__chart" aria-hidden="true">
            <Sparkline :values="Object.values(market.priceHistory)[0] ?? []" :color="market.options[0]?.color" dot />
          </div>

          <div class="market__lead">
            <p class="font-display text-[2.1rem] leading-none font-semibold" :style="{ color: leader(market).color }">
              {{ displayPercent(leader(market).price) }}<span class="text-xl">%</span>
            </p>
            <p class="mt-1 hidden max-w-[9rem] truncate text-sm text-muted sm:block">{{ leader(market).label }}</p>
            <p class="mt-2 hidden items-center justify-end gap-1.5 text-xs text-muted sm:flex">
              <Avatar :user="getUser(market.resolverId)" size="xs" />
              <span class="tabular">{{ format(market.volume) }} traded</span>
            </p>
          </div>
        </RouterLink>
      </li>
      <li v-if="!store.filtered.length" class="py-14 text-center text-muted">
        {{
          store.loaded
            ? store.markets.length
              ? 'No markets match that filter.'
              : 'No markets yet. Open the first one.'
            : 'Fetching the markets…'
        }}
      </li>
    </ul>

    <SlideOver v-model:open="showCreate" title="Open a market" :width="460">
      <form class="space-y-5 px-5 py-5" @submit.prevent="canCreate && create()">
        <label class="block">
          <span class="label">Question</span>
          <input v-model="question" class="field mt-1.5" placeholder="Will Marco be on time on Sunday?" />
        </label>
        <fieldset>
          <legend class="label">Outcomes, two to six</legend>
          <div class="mt-1.5 space-y-2">
            <div v-for="(_, index) in options" :key="index" class="flex gap-2">
              <input v-model="options[index]" class="field" :placeholder="`Outcome ${index + 1}`" :aria-label="`Outcome ${index + 1}`" />
              <button
                v-if="options.length > 2"
                type="button"
                class="btn btn-ghost size-11 shrink-0 !p-0"
                :aria-label="`Remove outcome ${index + 1}`"
                @click="options.splice(index, 1)"
              >
                <X :size="16" />
              </button>
            </div>
          </div>
          <button v-if="options.length < 6" type="button" class="btn btn-quiet mt-1 !px-0" @click="options.push('')">
            <Plus :size="15" /> Add outcome
          </button>
        </fieldset>
        <div class="grid grid-cols-2 gap-3">
          <label class="block">
            <span class="label">Betting closes in</span>
            <select v-model.number="lockDays" class="field mt-1.5">
              <option :value="1">1 day</option>
              <option :value="3">3 days</option>
              <option :value="7">7 days</option>
              <option :value="14">14 days</option>
            </select>
          </label>
          <label class="block">
            <span class="label">Resolver</span>
            <select v-model="resolver" class="field mt-1.5">
              <option v-for="user in others" :key="user.id" :value="user.id" :disabled="excluded.includes(user.id)">
                {{ user.displayName }}
              </option>
            </select>
          </label>
        </div>
        <fieldset>
          <legend class="label">Can’t bet, because they can influence it</legend>
          <div class="mt-1.5 flex flex-wrap gap-x-4">
            <label v-for="user in others" :key="user.id" class="flex min-h-11 items-center gap-2 text-sm">
              <input v-model="excluded" type="checkbox" :value="user.id" :disabled="user.id === resolver" class="size-4 accent-accent" />
              {{ user.displayName }}
            </label>
          </div>
        </fieldset>
        <p class="flex items-start gap-2 text-sm text-muted">
          <Avatar :user="getUser(resolver)" size="xs" />
          <span
            >{{ getUser(resolver)?.displayName }} settles it and cannot bet. Close betting before the event starts. All outcomes start at
            equal odds, and it needs {{ MARKET_RULES.minBettors }} bettors to count.</span
          >
        </p>
        <p v-if="atLimit" class="text-sm text-gold">
          You already have {{ MARKET_RULES.maxOpenPerCreator }} open markets. Wait for one to close.
        </p>
        <p v-if="error" class="text-sm text-lose" role="alert">{{ error }}</p>
        <div class="rule" />
        <button type="submit" class="btn btn-primary w-full" :disabled="!canCreate || sending">Create market</button>
      </form>
    </SlideOver>
  </div>
</template>

<style scoped>
.search {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  width: 100%;
  min-height: 40px;
  padding: 0 0.75rem;
  border-radius: 6px;
  border: 1px solid var(--c-line);
  background: var(--c-surface);
}
@media (min-width: 640px) {
  .search {
    width: 16rem;
  }
}
.search:focus-within {
  border-color: var(--c-accent);
}
.market {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 1rem;
  padding: 1.4rem 0;
}
.market__chart {
  display: none;
}
.market__lead {
  text-align: right;
}
@media (min-width: 900px) {
  .market {
    grid-template-columns: minmax(0, 1fr) 150px 140px;
    align-items: center;
    gap: 2.5rem;
  }
  .market__chart {
    display: block;
    height: 44px;
  }
}
</style>
