import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { MOCK_MARKETS, YOU } from '@/mock/data'
import type { Market, MarketStatus } from '@/types'
import { useActivityStore } from './activity'
import { useSessionStore } from './session'

export type MarketFilter = 'ALL' | 'OPEN' | 'RESOLVING' | 'RESOLVED'

export const STATUS_LABELS: Record<MarketStatus, string> = {
  OPEN: 'Trading open',
  LOCKED: 'Locked · awaiting result',
  PENDING_SETTLEMENT: 'Pending settlement',
  DISPUTED: 'Disputed · voting',
  RESOLVED: 'Resolved',
}

export const useMarketsStore = defineStore('markets', () => {
  const markets = ref<Market[]>(structuredClone(MOCK_MARKETS))
  const filter = ref<MarketFilter>('ALL')
  const query = ref('')

  const filtered = computed(() =>
    markets.value.filter((market) => {
      const matchesQuery = market.question.toLowerCase().includes(query.value.toLowerCase())
      const matchesFilter =
        filter.value === 'ALL' ||
        (filter.value === 'OPEN' && (market.status === 'OPEN' || market.status === 'LOCKED')) ||
        (filter.value === 'RESOLVING' &&
          (market.status === 'PENDING_SETTLEMENT' || market.status === 'DISPUTED')) ||
        (filter.value === 'RESOLVED' && market.status === 'RESOLVED')
      return matchesQuery && matchesFilter
    }),
  )

  const positionValue = computed(() =>
    markets.value.reduce((total, market) => {
      for (const option of market.options) {
        const position = market.yourShares[option.id]
        if (position) total += position.shares * option.price
      }
      return total
    }, 0),
  )

  const positionCount = computed(() =>
    markets.value.reduce((total, market) => total + Object.keys(market.yourShares).length, 0),
  )

  const session = useSessionStore()
  watch(positionValue, (value) => (session.marketValue = Math.round(value)), { immediate: true })

  function byId(id: string) {
    return markets.value.find((market) => market.id === id)
  }

  function trade(marketId: string, optionId: string, side: 'BUY' | 'SELL', chips: number) {
    const market = byId(marketId)
    const option = market?.options.find((item) => item.id === optionId)
    if (!market || !option || chips <= 0 || market.status !== 'OPEN') return

    if (side === 'BUY') {
      if (chips > session.balance) return
      const shares = chips / option.price
      const position = market.yourShares[optionId] ?? { shares: 0, avgPrice: option.price }
      const totalCost = position.shares * position.avgPrice + chips
      position.shares += shares
      position.avgPrice = totalCost / position.shares
      market.yourShares[optionId] = position
      option.shares += shares
      option.price = Math.min(0.97, Number((option.price + 0.01).toFixed(3)))
      market.volume += chips
      session.applyDelta(-chips, `Bought ${option.label}`)
    } else {
      const position = market.yourShares[optionId]
      if (!position) return
      const shares = Math.min(position.shares, chips / option.price)
      const value = shares * option.price
      position.shares -= shares
      if (position.shares < 0.001) delete market.yourShares[optionId]
      option.shares -= shares
      option.price = Math.max(0.03, Number((option.price - 0.01).toFixed(3)))
      market.volume += value
      session.applyDelta(value, `Sold ${option.label}`)
    }

    useActivityStore().add({
      id: `act-${Date.now()}`,
      kind: 'MARKET_TRADE',
      userId: YOU.id,
      title: `You ${side === 'BUY' ? 'bought' : 'sold'} ${option.label}`,
      detail: market.question,
      createdAt: Date.now(),
    })
  }

  function createMarket(payload: { question: string; options: string[]; lockDays: number; resolverId: string }) {
    const clean = payload.options.map((label) => label.trim()).filter(Boolean)
    if (!payload.question.trim() || clean.length < 2) return
    const id = `m-${Date.now()}`
    const price = 1 / clean.length
    const colors = ['#10b981', '#f59e0b', '#60a5fa', '#f472b6', '#a78bfa', '#94a3b8']
    const options = clean.map((label, index) => ({
      id: `${id}o${index}`,
      label,
      price: Number(price.toFixed(3)),
      shares: 0,
      color: colors[index] ?? '#94a3b8',
    }))
    const history = Object.fromEntries(options.map((option) => [option.id, Array(24).fill(option.price)]))
    markets.value.unshift({
      id,
      question: payload.question.trim(),
      category: 'Inside jokes',
      status: 'OPEN',
      creatorId: YOU.id,
      resolverId: payload.resolverId,
      options,
      locksAt: Date.now() + payload.lockDays * 86_400_000,
      volume: 0,
      disputeCount: 0,
      yourShares: {},
      priceHistory: history,
      comments: [],
    })
    useActivityStore().add({
      id: `act-${Date.now()}`,
      kind: 'MARKET_CREATED',
      userId: YOU.id,
      title: 'You opened a new market',
      detail: payload.question.trim(),
      createdAt: Date.now(),
    })
  }

  function dispute(marketId: string) {
    const market = byId(marketId)
    if (!market || market.status !== 'PENDING_SETTLEMENT') return
    market.disputeCount += 1
    if (market.disputeCount >= 3) market.status = 'DISPUTED'
  }

  function resolve(marketId: string, optionId: string) {
    const market = byId(marketId)
    if (!market) return
    market.status = 'RESOLVED'
    market.winningOptionId = optionId
    market.resolvesAt = Date.now()
    for (const [id, position] of Object.entries(market.yourShares)) {
      if (id === optionId) session.applyDelta(position.shares, `Market payout · ${market.question}`)
    }
    useActivityStore().add({
      id: `act-${Date.now()}`,
      kind: 'MARKET_RESOLVED',
      userId: YOU.id,
      title: 'Market resolved',
      detail: market.question,
      createdAt: Date.now(),
    })
  }

  function vote(marketId: string, optionId: string) {
    const market = byId(marketId)
    if (!market || market.status !== 'DISPUTED') return
    market.disputeCount = 0
    resolve(marketId, optionId)
  }

  function comment(marketId: string, body: string) {
    const market = byId(marketId)
    if (!market || !body.trim()) return
    market.comments.push({
      id: `c-${Date.now()}`,
      userId: YOU.id,
      body: body.trim(),
      createdAt: Date.now(),
    })
  }

  function tick(payload: { marketId: string; optionId: string; price: number }) {
    const option = byId(payload.marketId)?.options.find((item) => item.id === payload.optionId)
    if (!option) return
    option.price = Number(payload.price.toFixed(3))
    const history = byId(payload.marketId)?.priceHistory[payload.optionId]
    if (history) {
      history.push(option.price)
      if (history.length > 24) history.shift()
    }
  }

  return {
    markets,
    filter,
    query,
    filtered,
    positionValue,
    positionCount,
    byId,
    setFilter: (value: MarketFilter) => (filter.value = value),
    trade,
    createMarket,
    dispute,
    resolve,
    vote,
    comment,
    tick,
  }
})
