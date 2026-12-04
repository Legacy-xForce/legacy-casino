<script setup lang="ts">
import { computed } from 'vue'
import { ArrowRight } from '@lucide/vue'
import Sparkline from '@/components/Sparkline.vue'
import { YOU } from '@/mock/data'
import { position, quoteSell } from '@/shared/markets/book'
import { holdings } from '@/shared/markets/rules'
import { useMarketsStore } from '@/stores/markets'

/** Open market positions at what they would sell for now, with the held option's line. */
const markets = useMarketsStore()
const format = (value: number) => Math.round(value).toLocaleString('en-US')

const rows = computed(() =>
  markets.markets
    .filter((market) => market.status !== 'RESOLVED' && market.status !== 'CANCELLED')
    .flatMap((market) =>
      Object.keys(holdings(market.trades, YOU.id)).map((optionId) => {
        const option = market.options.find((item) => item.id === optionId)
        const { shares, cost } = position(market.trades, YOU.id, optionId)
        const value = quoteSell(market, YOU.id, optionId)?.chips ?? 0
        return {
          key: `${market.id}-${optionId}`,
          id: market.id,
          question: market.question,
          option: option?.label ?? '',
          pays: Math.floor(shares),
          price: option?.price ?? 0,
          value,
          pnl: value - Math.round(cost),
          history: market.priceHistory[optionId] ?? [],
        }
      }),
    ),
)
</script>

<template>
  <section aria-labelledby="positions-title">
    <div class="flex items-baseline justify-between gap-4">
      <h2 id="positions-title" class="h-display text-[1.75rem]">Your positions</h2>
      <RouterLink to="/markets" class="btn-quiet inline-flex min-h-11 items-center gap-1 text-sm font-medium">
        All markets <ArrowRight :size="15" aria-hidden="true" />
      </RouterLink>
    </div>
    <ul class="ledger mt-3 border-y border-line">
      <li v-for="row in rows" :key="row.key">
        <RouterLink :to="`/markets/${row.id}`" class="pos">
          <span class="pos__text">
            <span class="pos__q">{{ row.question }}</span>
            <span class="text-sm text-muted tabular"
              >Pays {{ format(row.pays) }} if “{{ row.option }}” · now {{ Math.round(row.price * 100) }}%</span
            >
          </span>
          <span class="pos__spark" aria-hidden="true">
            <Sparkline :values="row.history" :color="row.pnl >= 0 ? 'var(--c-win)' : 'var(--c-lose)'" dot />
          </span>
          <span class="pos__num tabular">
            <span class="block text-ink">{{ format(row.value) }}</span>
            <span class="block text-sm" :class="row.pnl >= 0 ? 'text-win' : 'text-lose'">
              {{ row.pnl >= 0 ? '+' : '−' }}{{ format(Math.abs(row.pnl)) }}
            </span>
          </span>
        </RouterLink>
      </li>
      <li v-if="!rows.length" class="py-4 text-sm text-muted">No open positions.</li>
    </ul>
  </section>
</template>

<style scoped>
.pos {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 96px auto;
  align-items: center;
  gap: 1.25rem;
  padding-block: 0.875rem;
  transition: background-color 0.2s ease;
}
.pos:hover .pos__q {
  color: var(--c-accent-hi);
}
.pos__text {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 0.125rem;
}
.pos__q {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  font-weight: 500;
  line-height: 1.35;
  transition: color 0.2s ease;
}
.pos__spark {
  height: 30px;
}
.pos__num {
  min-width: 4.5rem;
  text-align: right;
  font-size: 1.0625rem;
  font-weight: 500;
  line-height: 1.3;
}
@container (max-width: 520px) {
  .pos {
    grid-template-columns: minmax(0, 1fr) auto;
    row-gap: 0.5rem;
  }
  .pos__spark {
    grid-column: 1 / -1;
    grid-row: 2;
    height: 26px;
  }
}
</style>
