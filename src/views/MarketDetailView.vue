<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ArrowDownRight, ArrowLeft, ArrowUpRight, Flag, Gavel, Send } from '@lucide/vue'
import Avatar from '@/components/Avatar.vue'
import Sparkline from '@/components/Sparkline.vue'
import { getUser } from '@/mock/data'
import { STATUS_LABELS, useMarketsStore } from '@/stores/markets'

const route = useRoute()
const store = useMarketsStore()
const market = computed(() => store.byId(route.params.id as string))
const selected = ref('')
const amount = ref(100)
const comment = ref('')

watch(
  market,
  (value) => {
    if (value && !value.options.some((option) => option.id === selected.value)) selected.value = value.options[0]?.id ?? ''
  },
  { immediate: true },
)

const selectedOption = computed(() => market.value?.options.find((option) => option.id === selected.value))
const position = computed(() => market.value?.yourShares[selected.value])
const positionValue = computed(() =>
  market.value
    ? Object.entries(market.value.yourShares).reduce(
        (sum, [id, pos]) => sum + pos.shares * (market.value!.options.find((o) => o.id === id)?.price ?? 0),
        0,
      )
    : 0,
)
const format = (value: number) => Math.round(value).toLocaleString('en-US')
function timeLeft(at: number) {
  const days = Math.ceil((at - Date.now()) / 86_400_000)
  return days > 0 ? `Locks in ${days} day${days > 1 ? 's' : ''}` : 'Locked'
}
function ago(at: number) {
  const minutes = Math.max(0, Math.round((Date.now() - at) / 60_000))
  return minutes < 60 ? `${minutes}m ago` : `${Math.round(minutes / 60)}h ago`
}
function postComment() {
  if (!market.value || !comment.value.trim()) return
  store.comment(market.value.id, comment.value)
  comment.value = ''
}
</script>

<template>
  <div v-if="market">
    <RouterLink to="/markets" class="btn btn-quiet -ml-2 text-sm"><ArrowLeft :size="16" /> Markets</RouterLink>

    <header class="mt-3">
      <p class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
        <span>{{ market.category }}</span>
        <span class="text-brass">{{ STATUS_LABELS[market.status] }}</span>
        <span v-if="market.disputeCount" class="text-lose">{{ market.disputeCount }} dispute{{ market.disputeCount > 1 ? 's' : '' }}</span>
      </p>
      <h1 class="h-display mt-2 max-w-4xl text-[2.1rem] leading-[1.08] sm:text-[2.75rem]">{{ market.question }}</h1>
      <dl class="meta mt-5">
        <div><dt class="sr-only">Lock</dt><dd>{{ timeLeft(market.locksAt) }}</dd></div>
        <div><dt class="label">Resolver</dt><dd class="flex items-center gap-1.5"><Avatar :user="getUser(market.resolverId)" size="xs" />{{ getUser(market.resolverId)?.displayName }}</dd></div>
        <div><dt class="label">Created by</dt><dd class="flex items-center gap-1.5"><Avatar :user="getUser(market.creatorId)" size="xs" />{{ getUser(market.creatorId)?.displayName }}</dd></div>
        <div><dt class="label">Traded</dt><dd class="tabular">{{ format(market.volume) }} chips</dd></div>
      </dl>
    </header>

    <div class="mt-10 grid gap-10 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-12">
      <div class="contents min-w-0 lg:block">
        <!-- Chart -->
        <section class="order-1 min-w-0" aria-labelledby="chart-h">
          <h2 id="chart-h" class="sr-only">Probability</h2>
          <div class="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p class="font-display text-[3.5rem] leading-none font-semibold" :style="{ color: selectedOption?.color }">
                {{ Math.round((selectedOption?.price ?? 0) * 100) }}<span class="text-3xl">%</span>
              </p>
              <p class="mt-1 text-muted">{{ selectedOption?.label }} · last 24 hours</p>
            </div>
          </div>
          <div class="tabs mt-5" role="tablist" aria-label="Outcome">
            <button
              v-for="option in market.options"
              :key="option.id"
              type="button"
              role="tab"
              class="tab"
              :aria-selected="selected === option.id"
              @click="selected = option.id"
            >
              <span class="size-2 rounded-full" :style="{ background: option.color }" aria-hidden="true" />
              {{ option.label }}
            </button>
          </div>
          <div class="mt-6 h-48"><Sparkline :values="market.priceHistory[selected] ?? []" :color="selectedOption?.color" dot /></div>
          <p class="mt-3 text-xs text-muted">LMSR, b = 100 chips. Prices clamped to 1–99%.</p>
        </section>

        <!-- Outcomes -->
        <section class="order-3 min-w-0 lg:mt-12" aria-labelledby="out-h">
          <h2 id="out-h" class="h-display text-[1.75rem]">Outcomes</h2>
          <div class="rule mt-3" />
          <ul class="ledger">
            <li v-for="option in market.options" :key="option.id">
              <button type="button" class="outcome" :class="{ 'outcome--on': selected === option.id }" :aria-pressed="selected === option.id" @click="selected = option.id">
                <span class="flex items-center gap-3">
                  <span class="size-2.5 shrink-0 rounded-full" :style="{ background: option.color }" aria-hidden="true" />
                  <span class="min-w-0 flex-1 truncate text-left font-medium">{{ option.label }}</span>
                  <span v-if="market.winningOptionId === option.id" class="text-sm font-semibold text-win">Winner</span>
                  <span class="font-display text-2xl font-semibold">{{ Math.round(option.price * 100) }}%</span>
                </span>
                <span class="mt-2.5 block h-1 overflow-hidden rounded-full bg-surface3" aria-hidden="true">
                  <span class="block h-full rounded-full" :style="{ width: `${option.price * 100}%`, background: option.color }" />
                </span>
                <span v-if="market.yourShares[option.id]" class="mt-2 block text-left text-sm text-muted">
                  You hold <span class="tabular text-ink">{{ market.yourShares[option.id]!.shares.toFixed(1) }}</span> shares at
                  {{ (market.yourShares[option.id]!.avgPrice * 100).toFixed(0) }}%, worth
                  <span class="tabular text-brass">{{ (market.yourShares[option.id]!.shares * option.price).toFixed(0) }} chips</span>
                </span>
              </button>
            </li>
          </ul>
        </section>

        <!-- Discussion -->
        <section class="order-4 min-w-0 lg:mt-12" aria-labelledby="talk-h">
          <h2 id="talk-h" class="h-display text-[1.75rem]">Discussion</h2>
          <div class="rule mt-3" />
          <ul class="ledger">
            <li v-for="item in market.comments" :key="item.id" class="flex items-start gap-3 py-4">
              <Avatar :user="getUser(item.userId)" size="sm" />
              <div>
                <p class="text-sm"><span class="font-semibold">{{ getUser(item.userId)?.displayName }}</span> <span class="text-muted">{{ ago(item.createdAt) }}</span></p>
                <p class="mt-0.5">{{ item.body }}</p>
              </div>
            </li>
            <li v-if="!market.comments.length" class="py-4 text-muted">No comments yet.</li>
          </ul>
          <form class="mt-3 flex gap-2" @submit.prevent="postComment">
            <label for="comment" class="sr-only">Add a comment</label>
            <input id="comment" v-model="comment" class="field" placeholder="Add a comment…" />
            <button class="btn btn-ghost size-11 shrink-0 !p-0" type="submit" :disabled="!comment.trim()" aria-label="Post comment"><Send :size="17" /></button>
          </form>
        </section>
      </div>

      <!-- Trade ticket -->
      <aside class="order-2 space-y-6 lg:order-none lg:sticky lg:top-24 lg:self-start">
        <section class="ticket" aria-labelledby="trade-h">
          <p class="label">Trade</p>
          <h2 id="trade-h" class="mt-0.5 font-display text-2xl font-medium">{{ selectedOption?.label }}</h2>
          <div class="mt-4 grid grid-cols-3 gap-1.5" role="group" aria-label="Quick amount">
            <button
              v-for="value in [50, 100, 500]"
              :key="value"
              type="button"
              class="btn !min-h-10 !py-1 text-sm"
              :class="amount === value ? 'btn-primary' : 'btn-ghost'"
              :aria-pressed="amount === value"
              @click="amount = value"
            >
              {{ value }}
            </button>
          </div>
          <label class="mt-4 block">
            <span class="label">Chips</span>
            <input v-model.number="amount" type="number" min="1" class="field mt-1.5 tabular" />
          </label>
          <div class="mt-4 grid grid-cols-2 gap-2">
            <button type="button" class="btn btn-primary" :disabled="market.status !== 'OPEN'" @click="store.trade(market.id, selected, 'BUY', amount)">
              <ArrowUpRight :size="17" /> Buy
            </button>
            <button type="button" class="btn btn-ghost" :disabled="market.status !== 'OPEN' || !position" @click="store.trade(market.id, selected, 'SELL', amount)">
              <ArrowDownRight :size="17" /> Sell
            </button>
          </div>
          <p v-if="market.status !== 'OPEN'" class="mt-3 text-sm text-gold">Trading is closed for this market.</p>
          <dl class="mt-5 space-y-2 border-t border-line pt-4 text-sm">
            <div class="flex justify-between"><dt class="text-muted">Your position</dt><dd class="font-semibold tabular text-brass">{{ positionValue.toFixed(0) }} chips</dd></div>
            <div class="flex justify-between"><dt class="text-muted">A winning share pays</dt><dd class="tabular">1.00 chip</dd></div>
          </dl>
        </section>

        <section v-if="market.status === 'PENDING_SETTLEMENT'" class="side-note">
          <h2 class="flex items-center gap-2 font-semibold text-gold"><Gavel :size="17" /> Settlement window open</h2>
          <p class="mt-1 text-sm text-muted">Three flags from people other than the resolver pause settlement for a group vote.</p>
          <button type="button" class="btn btn-danger mt-3 w-full" @click="store.dispute(market.id)"><Flag :size="16" /> Flag a dispute ({{ market.disputeCount }}/3)</button>
        </section>

        <section v-if="market.status === 'DISPUTED'" class="side-note">
          <h2 class="flex items-center gap-2 font-semibold text-lose"><Gavel :size="17" /> Group vote</h2>
          <p class="mt-1 text-sm text-muted">Pick the outcome the group agrees on.</p>
          <div class="mt-3 space-y-2">
            <button v-for="option in market.options" :key="option.id" type="button" class="btn btn-ghost w-full !justify-start" @click="store.vote(market.id, option.id)">
              <span class="size-2 rounded-full" :style="{ background: option.color }" aria-hidden="true" /> {{ option.label }}
            </button>
          </div>
        </section>

        <section v-if="market.status === 'OPEN' || market.status === 'LOCKED'" class="side-note">
          <h2 class="label-deco">Demo controls</h2>
          <p class="mt-1 text-sm text-muted">Simulate the resolver settling an outcome.</p>
          <label class="mt-3 block">
            <span class="sr-only">Outcome to resolve</span>
            <select v-model="selected" class="field">
              <option v-for="option in market.options" :key="option.id" :value="option.id">{{ option.label }}</option>
            </select>
          </label>
          <button type="button" class="btn btn-ghost mt-2 w-full" @click="store.resolve(market.id, selected)">Resolve as {{ selectedOption?.label }}</button>
        </section>
      </aside>
    </div>
  </div>
  <div v-else class="py-20 text-center">
    <p class="h-display text-3xl">Market not found.</p>
    <RouterLink to="/markets" class="btn btn-quiet mt-4">Back to markets</RouterLink>
  </div>
</template>

<style scoped>
.meta {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem 2rem;
  font-size: 0.9375rem;
}
.meta > div {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}
.outcome {
  display: block;
  width: 100%;
  padding: 1rem 0.75rem;
  margin-inline: -0.75rem;
  width: calc(100% + 1.5rem);
  border-radius: 4px;
  cursor: pointer;
}
.outcome:hover {
  background: color-mix(in oklab, var(--c-surface-2) 60%, transparent);
}
.outcome--on {
  background: linear-gradient(90deg, color-mix(in oklab, var(--c-brass) 8%, transparent), transparent);
}
.ticket {
  padding: 1.25rem;
  background:
    linear-gradient(180deg, rgb(255 255 255 / 0.03), transparent 120px),
    var(--c-surface);
  border: 1px solid var(--c-line);
  border-top: 2px solid var(--c-brass);
  border-radius: 4px;
}
.side-note {
  padding-top: 1.25rem;
  border-top: 1px solid var(--c-line-strong);
}
</style>
