<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ArrowLeft, Flag, Gavel, Send } from '@lucide/vue'
import Avatar from '@/components/Avatar.vue'
import Sparkline from '@/components/Sparkline.vue'
import { YOU, getUser } from '@/mock/data'
import { position, quoteBuy, quoteSell } from '@/shared/markets/book'
import { LIQUIDITY, displayPercent } from '@/shared/markets/lmsr'
import { MARKET_RULES, buyBlocker, positionLimit, remainingLimit, tradingBlocker } from '@/shared/markets/rules'
import { createSeededRng } from '@/shared/rng'
import { STATUS_LABELS, trading, useMarketsStore, type Refusal } from '@/stores/markets'
import { useSessionStore } from '@/stores/session'

const route = useRoute()
const store = useMarketsStore()
const session = useSessionStore()
const market = computed(() => store.byId(route.params.id as string))
const selected = ref('')
const amount = ref(100)
const comment = ref('')
const feedback = ref('')
const declared = ref('')
const note = ref('')
const demoError = ref('')
const photo = ref<string>()
const sending = ref(false)
function pickPhoto(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]
  photo.value = file ? URL.createObjectURL(file) : undefined
}

watch(
  market,
  (value) => {
    if (!value) return
    if (!value.options.some((option) => option.id === selected.value)) selected.value = value.options[0]!.id
    if (!value.options.some((option) => option.id === declared.value)) declared.value = value.options[0]!.id
  },
  { immediate: true },
)
watch([selected, amount, () => route.params.id], () => (feedback.value = ''))

const optionOf = (id?: string) => market.value?.options.find((option) => option.id === id)
const selectedOption = computed(() => optionOf(selected.value))

/** Why you cannot trade at all in this market. */
const barred = computed(() => (market.value ? tradingBlocker(trading(market.value), YOU.id, Date.now()) : null))
const refused = computed(() =>
  market.value ? buyBlocker(trading(market.value), YOU.id, amount.value, session.spendable, Date.now()) : null,
)
const quote = computed(() => (market.value ? quoteBuy(market.value, selected.value, amount.value) : null))
const limit = computed(() => {
  if (!market.value) return { room: 0, early: false }
  const { createdAt, trades } = market.value
  return {
    room: remainingLimit(createdAt, trades, YOU.id, Date.now()),
    early: positionLimit(createdAt, Date.now()) === MARKET_RULES.earlyCap,
  }
})

const settled = computed(() => market.value?.status === 'RESOLVED' || market.value?.status === 'CANCELLED')
const holding = (optionId: string) => {
  if (!market.value || settled.value) return null
  const { shares, cost } = position(market.value.trades, YOU.id, optionId)
  if (!shares) return null
  return { pays: Math.floor(shares), cost: Math.round(cost), sellsFor: quoteSell(market.value, YOU.id, optionId)?.chips ?? 0 }
}
const held = computed(() => holding(selected.value))
const sellHalf = computed(() => (market.value ? (quoteSell(market.value, YOU.id, selected.value, 0.5)?.chips ?? 0) : 0))

/** One request at a time; resolves with the reason it was refused, or null. */
async function act(request: () => Refusal): Promise<string | null> {
  sending.value = true
  try {
    return await request()
  } finally {
    sending.value = false
  }
}
async function placeBet() {
  const current = market.value
  if (!current || sending.value) return
  const chips = amount.value
  const pays = quote.value?.pays ?? 0
  const label = selectedOption.value?.label
  const error = await act(() => store.bet(current.id, selected.value, chips))
  feedback.value = error ?? `Bet placed: ${format(chips)} chips on ${label}, paying ${format(pays)} if it wins.`
}
async function sellHeld(fraction: number) {
  const current = market.value
  if (!current || sending.value) return
  const chips = fraction < 1 ? sellHalf.value : (held.value?.sellsFor ?? 0)
  const error = await act(() => store.sellPosition(current.id, selected.value, fraction))
  feedback.value = error ?? `Sold for ${format(chips)} chips.`
}
/** Flags and votes: only a refusal needs saying. */
async function quietly(request: () => Refusal) {
  ruling.value = (await act(request)) ?? ''
}

const jurors = computed(() => (market.value ? store.jury(market.value) : []))
const flagged = computed(() => market.value?.disputedBy.includes(YOU.id) ?? false)
const mayFlag = computed(() => !!market.value && store.mayDispute(market.value))
const ruling = ref('')

/** Who may declare now, and whether the named resolver has handed over. */
const acting = computed(() => (market.value ? store.resolverOf(market.value) : ''))
const handedOver = computed(
  () => !!market.value && (market.value.status === 'LOCKED' || market.value.status === 'OPEN') && acting.value !== market.value.resolverId,
)

/* Declaring is the resolver's. Without a server the demo controls act for the others. */
async function declare() {
  const current = market.value
  if (!current || sending.value) return
  demoError.value = (await act(() => store.declare(current.id, declared.value, note.value, Date.now(), { photo: photo.value }))) ?? ''
  if (!demoError.value) {
    note.value = ''
    photo.value = undefined
  }
}
function otherFlag() {
  if (!market.value) return
  const next = market.value.trades.find(
    (trade) => trade.userId !== YOU.id && trade.userId !== market.value!.resolverId && !market.value!.disputedBy.includes(trade.userId),
  )
  if (next) store.flag(market.value.id, next.userId)
}
function otherVotes() {
  const current = market.value
  if (!current) return
  const rng = createSeededRng(current.id)
  for (const id of jurors.value) {
    if (id === YOU.id || current.votes[id]) continue
    store.vote(current.id, current.options[rng.int(current.options.length)]!.id, id)
  }
  store.closeVote(current.id)
}

const format = (value: number) => Math.round(value).toLocaleString('en-US')
const percent = (price: number) => displayPercent(price)
function timeUntil(at: number) {
  const hours = Math.ceil((at - Date.now()) / 3_600_000)
  if (hours <= 0) return 'moments'
  return hours < 48 ? `${hours} hour${hours > 1 ? 's' : ''}` : `${Math.ceil(hours / 24)} days`
}
function ago(at: number) {
  const minutes = Math.max(0, Math.round((Date.now() - at) / 60_000))
  return minutes < 60 ? `${minutes}m ago` : `${Math.round(minutes / 60)}h ago`
}
async function postComment() {
  const current = market.value
  if (!current || !comment.value.trim() || sending.value) return
  const error = await act(() => store.comment(current.id, comment.value))
  if (!error) comment.value = ''
  ruling.value = error ?? ''
}
const showControls = computed(() => !!market.value && !settled.value && (!store.server || store.canDeclare(market.value)))
</script>

<template>
  <div v-if="market">
    <RouterLink to="/markets" class="btn btn-quiet -ml-2 text-sm"><ArrowLeft :size="16" /> Markets</RouterLink>

    <header class="mt-3">
      <p class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
        <span>{{ market.category }}</span>
        <span class="text-accent">{{ STATUS_LABELS[market.status] }}</span>
        <span v-if="market.disputedBy.length" class="text-lose"
          >{{ market.disputedBy.length }} dispute{{ market.disputedBy.length > 1 ? 's' : '' }}</span
        >
      </p>
      <h1 class="h-display h-sentence mt-2 max-w-4xl text-[2.1rem] leading-[1.08] sm:text-[2.75rem]">{{ market.question }}</h1>
      <dl class="meta mt-5">
        <div>
          <dt class="sr-only">Betting</dt>
          <dd>{{ market.status === 'OPEN' ? `Closes in ${timeUntil(market.locksAt)}` : 'Betting closed' }}</dd>
        </div>
        <div>
          <dt class="label">Resolver</dt>
          <dd class="flex items-center gap-1.5">
            <Avatar :user="getUser(market.resolverId)" size="xs" />{{ getUser(market.resolverId)?.displayName }}
          </dd>
        </div>
        <div v-if="handedOver">
          <dt class="label">Now declares</dt>
          <dd class="flex items-center gap-1.5">
            <Avatar :user="getUser(acting)" size="xs" />{{ getUser(acting)?.displayName }}
            <span class="text-muted">(resolver quiet for {{ MARKET_RULES.resolverIdleMs / 3_600_000 }} h)</span>
          </dd>
        </div>
        <div>
          <dt class="label">Created by</dt>
          <dd class="flex items-center gap-1.5">
            <Avatar :user="getUser(market.creatorId)" size="xs" />{{ getUser(market.creatorId)?.displayName }}
          </dd>
        </div>
        <div>
          <dt class="label">Traded</dt>
          <dd class="tabular">{{ format(market.volume) }} chips</dd>
        </div>
        <div v-if="market.excludedIds.length">
          <dt class="label">Can’t bet</dt>
          <dd>{{ store.names(market.excludedIds) }}</dd>
        </div>
      </dl>
      <p v-if="market.resolutionNote" class="mt-4 max-w-2xl border-l-2 border-accent pl-3">
        <span class="font-semibold">{{ optionOf(market.winningOptionId)?.label }}.</span>
        {{ market.resolutionNote }}
        <span v-if="market.declaredBy" class="block text-sm text-muted">Declared by {{ getUser(market.declaredBy)?.displayName }}</span>
      </p>
      <img
        v-if="market.resolutionPhoto"
        :src="market.resolutionPhoto"
        alt="Photo attached to the result"
        class="mt-3 max-h-64 max-w-full rounded-lg border border-line"
      />
      <p v-if="market.status === 'CANCELLED'" class="mt-4 text-muted">Cancelled. Everyone’s net spend was returned.</p>
    </header>

    <div class="mt-10 grid gap-10 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-12">
      <div class="contents min-w-0 lg:block">
        <!-- Chart -->
        <section class="order-1 min-w-0" aria-labelledby="chart-h">
          <h2 id="chart-h" class="sr-only">Probability</h2>
          <div class="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p class="font-display text-[3.5rem] leading-none font-semibold" :style="{ color: selectedOption?.color }">
                {{ percent(selectedOption?.price ?? 0) }}<span class="text-3xl">%</span>
              </p>
              <p class="mt-1 text-muted">{{ selectedOption?.label }} · price after each trade</p>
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
          <p class="mt-3 text-xs text-muted">
            Odds come from an automated market maker (LMSR, b = {{ LIQUIDITY }}), so you can always bet or sell.
          </p>
        </section>

        <!-- Outcomes -->
        <section class="order-3 min-w-0 lg:mt-12" aria-labelledby="out-h">
          <h2 id="out-h" class="h-display text-[1.75rem]">Outcomes</h2>
          <div class="rule mt-3" />
          <ul class="ledger">
            <li v-for="option in market.options" :key="option.id">
              <button
                type="button"
                class="outcome"
                :class="{ 'outcome--on': selected === option.id }"
                :aria-pressed="selected === option.id"
                @click="selected = option.id"
              >
                <span class="flex items-center gap-3">
                  <span class="size-2.5 shrink-0 rounded-full" :style="{ background: option.color }" aria-hidden="true" />
                  <span class="min-w-0 flex-1 truncate text-left font-medium">{{ option.label }}</span>
                  <span v-if="market.winningOptionId === option.id" class="text-sm font-semibold text-win">Winner</span>
                  <span class="font-display text-2xl font-semibold">{{ percent(option.price) }}%</span>
                </span>
                <span class="mt-2.5 block h-1 overflow-hidden rounded-full bg-surface3" aria-hidden="true">
                  <span class="block h-full rounded-full" :style="{ width: `${option.price * 100}%`, background: option.color }" />
                </span>
                <span v-if="holding(option.id)" class="mt-2 block text-left text-sm text-muted">
                  Pays you <span class="tabular text-ink">{{ format(holding(option.id)!.pays) }}</span> if it wins · sells now for
                  <span class="tabular text-accent">{{ format(holding(option.id)!.sellsFor) }} chips</span>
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
                <p class="text-sm">
                  <span class="font-semibold">{{ getUser(item.userId)?.displayName }}</span>
                  <span class="text-muted">{{ ago(item.createdAt) }}</span>
                </p>
                <p class="mt-0.5">{{ item.body }}</p>
              </div>
            </li>
            <li v-if="!market.comments.length" class="py-4 text-muted">No comments yet.</li>
          </ul>
          <form class="mt-3 flex gap-2" @submit.prevent="postComment">
            <label for="comment" class="sr-only">Add a comment</label>
            <input id="comment" v-model="comment" class="field" placeholder="Add a comment…" />
            <button
              class="btn btn-ghost size-11 shrink-0 !p-0"
              type="submit"
              :disabled="!comment.trim() || sending"
              aria-label="Post comment"
            >
              <Send :size="17" />
            </button>
          </form>
        </section>
      </div>

      <!-- Trade ticket -->
      <aside class="order-2 space-y-6 lg:order-none lg:sticky lg:top-24 lg:self-start">
        <section v-if="!settled" class="ticket" aria-labelledby="trade-h">
          <p class="label">{{ barred ? 'Betting' : 'Bet on' }}</p>
          <h2 id="trade-h" class="mt-0.5 font-display text-2xl font-medium">{{ selectedOption?.label }}</h2>

          <p v-if="barred" class="mt-3 text-sm text-gold">{{ barred }}</p>
          <form v-else @submit.prevent="placeBet">
            <div class="mt-4 grid grid-cols-3 gap-1.5" role="group" aria-label="Quick amount">
              <button
                v-for="value in [50, 100, 250]"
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
              <input v-model.number="amount" type="number" :min="MARKET_RULES.minTrade" step="1" class="field mt-1.5 tabular" />
            </label>
            <dl class="mt-4 space-y-2 text-sm" aria-live="polite">
              <div class="flex justify-between">
                <dt class="text-muted">Pays if it wins</dt>
                <dd class="font-semibold tabular text-accent">{{ format(quote?.pays ?? 0) }} chips</dd>
              </div>
              <div class="flex justify-between">
                <dt class="text-muted">Odds move</dt>
                <dd class="tabular">{{ percent(quote?.priceBefore ?? 0) }}% → {{ percent(quote?.priceAfter ?? 0) }}%</dd>
              </div>
              <div class="flex justify-between">
                <dt class="text-muted">Your limit left{{ limit.early ? ' (first 12 hours)' : '' }}</dt>
                <dd class="tabular">{{ format(limit.room) }}</dd>
              </div>
            </dl>
            <button type="submit" class="btn btn-primary mt-4 w-full" :disabled="!!refused || sending">
              Bet {{ format(amount || 0) }} chips
            </button>
            <p v-if="refused" class="mt-2 text-sm text-gold">{{ refused }}</p>
          </form>

          <div v-if="held" class="mt-5 border-t border-line pt-4">
            <p class="text-sm text-muted">
              You put in <span class="tabular text-ink">{{ format(held.cost) }}</span>; it pays
              <span class="tabular text-ink">{{ format(held.pays) }}</span> if it wins.
            </p>
            <div v-if="!barred" class="mt-3 grid grid-cols-2 gap-2">
              <button type="button" class="btn btn-ghost !px-2 text-sm" :disabled="sending" @click="sellHeld(0.5)">
                Sell half · {{ format(sellHalf) }}
              </button>
              <button type="button" class="btn btn-ghost !px-2 text-sm" :disabled="sending" @click="sellHeld(1)">
                Sell all · {{ format(held.sellsFor) }}
              </button>
            </div>
          </div>
          <p class="mt-3 text-sm" role="status">{{ feedback }}</p>
        </section>

        <section v-if="market.status === 'PENDING_SETTLEMENT'" class="side-note">
          <h2 class="flex items-center gap-2 font-semibold text-gold">
            <Gavel :size="17" /> Pays out in {{ timeUntil(market.settlesAt ?? 0) }}
          </h2>
          <p class="mt-1 text-sm text-muted">{{ MARKET_RULES.disputesNeeded }} flags from people who bet here pause it for a vote.</p>
          <button
            type="button"
            class="btn btn-danger mt-3 w-full"
            :disabled="!mayFlag || flagged || sending"
            @click="quietly(() => store.flag(market!.id))"
          >
            <Flag :size="16" /> {{ flagged ? 'Flagged' : 'Flag a dispute' }} ({{ market.disputedBy.length }}/{{
              MARKET_RULES.disputesNeeded
            }})
          </button>
          <p v-if="!mayFlag" class="mt-2 text-sm text-muted">Only people who bet on this market can flag it.</p>
        </section>

        <section v-if="market.status === 'DISPUTED'" class="side-note">
          <h2 class="flex items-center gap-2 font-semibold text-lose">
            <Gavel :size="17" /> Vote closes in {{ timeUntil(market.voteEndsAt ?? 0) }}
          </h2>
          <p class="mt-1 text-sm text-muted">
            {{ store.voteCount(market) }} of {{ jurors.length }} jurors have voted. A tie, or fewer than {{ MARKET_RULES.minJury }} votes,
            cancels the market.
          </p>
          <div v-if="jurors.includes(YOU.id)" class="mt-3 space-y-2">
            <button
              v-for="option in market.options"
              :key="option.id"
              type="button"
              class="btn w-full !justify-start"
              :class="market.votes[YOU.id] === option.id ? 'btn-primary' : 'btn-ghost'"
              :aria-pressed="market.votes[YOU.id] === option.id"
              :disabled="sending"
              @click="quietly(() => store.vote(market!.id, option.id))"
            >
              <span class="size-2 rounded-full" :style="{ background: option.color }" aria-hidden="true" /> {{ option.label }}
            </button>
          </div>
          <p v-else class="mt-2 text-sm text-muted">You are not on this jury.</p>
        </section>

        <p v-if="ruling" class="text-sm text-lose" role="alert">{{ ruling }}</p>

        <section v-if="showControls" class="side-note">
          <h2 class="label-neon">{{ store.server ? 'Declare the result' : 'Demo controls' }}</h2>
          <template v-if="market.status === 'OPEN' || market.status === 'LOCKED'">
            <p class="mt-1 text-sm text-muted">
              {{ store.server ? 'The result is yours to declare.' : 'Act as the resolver.' }} With fewer than
              {{ MARKET_RULES.minBettors }} bettors the market is cancelled.
            </p>
            <button
              v-if="market.status === 'OPEN'"
              type="button"
              class="btn btn-ghost mt-3 w-full"
              :disabled="sending"
              @click="quietly(() => store.closeTrading(market!.id))"
            >
              Close betting now
            </button>
            <form class="mt-3 space-y-2" @submit.prevent="declare">
              <label class="block">
                <span class="sr-only">Winning outcome</span>
                <select v-model="declared" class="field">
                  <option v-for="option in market.options" :key="option.id" :value="option.id">{{ option.label }}</option>
                </select>
              </label>
              <label class="block">
                <span class="sr-only">Note explaining the result</span>
                <input v-model="note" class="field" placeholder="What happened?" />
              </label>
              <label v-if="!store.server" class="block text-sm text-muted">
                Photo (optional)
                <input type="file" accept="image/*" class="field mt-1" @change="pickPhoto" />
              </label>
              <button type="submit" class="btn btn-ghost w-full" :disabled="!note.trim() || sending">Declare result</button>
              <p v-if="demoError" class="text-sm text-lose" role="alert">{{ demoError }}</p>
            </form>
          </template>
          <template v-else-if="market.status === 'PENDING_SETTLEMENT'">
            <button type="button" class="btn btn-ghost mt-3 w-full" @click="otherFlag">Another bettor flags it</button>
            <button type="button" class="btn btn-ghost mt-2 w-full" @click="store.finalise(market.id)">Skip the wait and pay out</button>
          </template>
          <button v-else type="button" class="btn btn-ghost mt-3 w-full" @click="otherVotes">Collect the other votes</button>
        </section>
      </aside>
    </div>
  </div>
  <div v-else class="py-20 text-center">
    <p class="h-display text-3xl">{{ store.loaded ? 'Market not found.' : 'Fetching the market…' }}</p>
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
  background: linear-gradient(90deg, color-mix(in oklab, var(--c-accent) 8%, transparent), transparent);
}
.ticket {
  padding: 1.25rem;
  background: linear-gradient(180deg, rgb(255 255 255 / 0.03), transparent 120px), var(--c-surface);
  border: 1px solid var(--c-line);
  border-top: 2px solid var(--c-accent);
  border-radius: 4px;
}
.side-note {
  padding-top: 1.25rem;
  border-top: 1px solid var(--c-line-strong);
}
</style>
