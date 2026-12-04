import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { ADMIN, USERS, YOU, displayName } from '@/mock/data'
import { MOCK_MARKETS } from '@/mock/markets'
import { buy, emptyBook, quoteSell, sell, sellValue } from '@/shared/markets/book'
import {
  MARKET_RULES,
  bettors,
  buyBlocker,
  canDispute,
  cancellationDeltas,
  holdings,
  juryFor,
  resolverAt,
  settlementPayouts,
  tallyVotes,
  tradingBlocker,
  type TradingMarket,
} from '@/shared/markets/rules'
import type { ActivityKind, Market, MarketStatus } from '@/types'
import { useActivityStore } from './activity'
import { useSessionStore } from './session'

export type MarketFilter = 'ALL' | 'OPEN' | 'RESOLVING' | 'RESOLVED'

export const STATUS_LABELS: Record<MarketStatus, string> = {
  OPEN: 'Betting open',
  LOCKED: 'Closed · awaiting result',
  PENDING_SETTLEMENT: 'Result declared',
  DISPUTED: 'Disputed · voting',
  RESOLVED: 'Resolved',
  CANCELLED: 'Cancelled',
}

const FILTERS: Record<MarketFilter, MarketStatus[]> = {
  ALL: ['OPEN', 'LOCKED', 'PENDING_SETTLEMENT', 'DISPUTED', 'RESOLVED', 'CANCELLED'],
  OPEN: ['OPEN', 'LOCKED'],
  RESOLVING: ['PENDING_SETTLEMENT', 'DISPUTED'],
  RESOLVED: ['RESOLVED', 'CANCELLED'],
}

const COLORS = ['#10b981', '#f59e0b', '#60a5fa', '#f472b6', '#a78bfa', '#94a3b8']

export interface NewMarket {
  question: string
  options: string[]
  lockDays: number
  resolverId: string
  excludedIds: string[]
}

/** A market as the rule functions see it. */
export function trading(market: Market): TradingMarket {
  return { ...market, open: market.status === 'OPEN' }
}

export const useMarketsStore = defineStore('markets', () => {
  const markets = ref<Market[]>(structuredClone(MOCK_MARKETS))
  const filter = ref<MarketFilter>('ALL')
  const query = ref('')
  const session = useSessionStore()

  const filtered = computed(() =>
    markets.value.filter(
      (market) => FILTERS[filter.value].includes(market.status) && market.question.toLowerCase().includes(query.value.toLowerCase()),
    ),
  )

  const unsettled = computed(() => markets.value.filter((market) => market.status !== 'RESOLVED' && market.status !== 'CANCELLED'))

  /** Chips you would receive by selling everything you hold in unsettled markets. */
  const positionValue = computed(() => unsettled.value.reduce((total, market) => total + sellValue(market, YOU.id), 0))

  const positionCount = computed(() =>
    unsettled.value.reduce((total, market) => total + Object.keys(holdings(market.trades, YOU.id)).length, 0),
  )

  const myOpenMarkets = computed(() => markets.value.filter((market) => market.creatorId === YOU.id && market.status === 'OPEN').length)

  watch(positionValue, (value) => (session.marketValue = value), { immediate: true, flush: 'sync' })

  function byId(id: string) {
    return markets.value.find((market) => market.id === id)
  }

  function announce(kind: ActivityKind, title: string, detail: string, userId: string = YOU.id) {
    useActivityStore().add({
      id: `act-${Date.now()}-${Math.random()}`,
      kind,
      userId,
      title,
      detail,
      createdAt: Date.now(),
    })
  }

  /** Spend chips on an outcome. Returns why it was refused, or null. */
  function bet(marketId: string, optionId: string, chips: number, now = Date.now()): string | null {
    const market = byId(marketId)
    const option = market?.options.find((item) => item.id === optionId)
    if (!market || !option) return 'Unknown market.'
    const refused = buyBlocker(trading(market), YOU.id, chips, session.balance, now)
    if (refused) return refused
    buy(market, YOU.id, optionId, chips, now)
    session.applyDelta(-chips, `Bet on ${option.label}`)
    announce('MARKET_TRADE', `You bet ${chips} on ${option.label}`, market.question)
    return null
  }

  /** Sell part (0–1] of your holding back to the market maker. */
  function sellPosition(marketId: string, optionId: string, fraction = 1, now = Date.now()): string | null {
    const market = byId(marketId)
    const option = market?.options.find((item) => item.id === optionId)
    if (!market || !option) return 'Unknown market.'
    const refused = tradingBlocker(trading(market), YOU.id, now)
    if (refused) return refused
    if (!quoteSell(market, YOU.id, optionId, fraction)) return 'You hold nothing on this outcome.'
    const trade = sell(market, YOU.id, optionId, fraction, now)!
    session.applyDelta(trade.chips, `Sold ${option.label}`)
    announce('MARKET_TRADE', `You sold ${option.label} for ${trade.chips}`, market.question)
    return null
  }

  /** Another member's bet arriving over the socket. */
  function applyRemoteTrade(payload: { marketId: string; optionId: string; userId: string; chips: number }) {
    const market = byId(payload.marketId)
    if (!market || payload.userId === YOU.id) return
    if (buyBlocker(trading(market), payload.userId, payload.chips, Infinity, Date.now())) return
    buy(market, payload.userId, payload.optionId, payload.chips, Date.now())
  }

  function createMarket(payload: NewMarket, now = Date.now()): string | null {
    const labels = payload.options.map((label) => label.trim()).filter(Boolean)
    const question = payload.question.trim()
    if (!question) return 'Write a question.'
    if (labels.length < MARKET_RULES.minOutcomes || labels.length > MARKET_RULES.maxOutcomes) {
      return `Give ${MARKET_RULES.minOutcomes} to ${MARKET_RULES.maxOutcomes} outcomes.`
    }
    if (payload.excludedIds.includes(payload.resolverId)) return 'The resolver cannot be someone who can influence the outcome.'
    if (myOpenMarkets.value >= MARKET_RULES.maxOpenPerCreator) {
      return `You already have ${MARKET_RULES.maxOpenPerCreator} open markets.`
    }
    const id = `m-${now}`
    const book = emptyBook(labels.map((_, index) => `${id}o${index}`))
    markets.value.unshift({
      ...book,
      id,
      question,
      category: 'Inside jokes',
      status: 'OPEN',
      creatorId: YOU.id,
      resolverId: payload.resolverId,
      excludedIds: [...payload.excludedIds],
      options: book.options.map((option, index) => ({ ...option, label: labels[index]!, color: COLORS[index]! })),
      createdAt: now,
      locksAt: now + payload.lockDays * 86_400_000,
      disputedBy: [],
      votes: {},
      comments: [],
    })
    announce('MARKET_CREATED', 'You opened a new market', question)
    return null
  }

  function closeTrading(marketId: string, now = Date.now()) {
    const market = byId(marketId)
    if (!market || market.status !== 'OPEN') return
    market.status = 'LOCKED'
    market.locksAt = Math.min(market.locksAt, now)
  }

  function cancel(market: Market) {
    const deltas = cancellationDeltas(market.trades, (userId) => (userId === YOU.id ? session.balance : Infinity))
    const yours = deltas[YOU.id]
    if (yours) session.applyDelta(yours, `Market cancelled · ${market.question}`)
    market.status = 'CANCELLED'
    market.winningOptionId = undefined
    market.resolvesAt = Date.now()
    announce('MARKET_RESOLVED', 'Market cancelled', market.question, market.resolverId)
  }

  /** Who may declare this market's result right now (the resolver, or whoever took over). */
  const resolverOf = (market: Market, now = Date.now()) => resolverAt(market, ADMIN.id, now)

  /** The resolver names the winner; payment waits for the dispute window. */
  function declare(
    marketId: string,
    optionId: string,
    note: string,
    now = Date.now(),
    extra: { by?: string; photo?: string } = {},
  ): string | null {
    const market = byId(marketId)
    if (!market || (market.status !== 'OPEN' && market.status !== 'LOCKED')) return 'This market cannot be resolved now.'
    if (!market.options.some((option) => option.id === optionId)) return 'Pick an outcome.'
    if (!note.trim()) return 'Add a short note explaining the result.'
    const allowed = resolverOf(market, now)
    const by = extra.by ?? allowed
    if (by !== allowed) return `Only ${displayName(allowed)} can declare this result now.`
    closeTrading(marketId, now)
    if (bettors(market.trades).length < MARKET_RULES.minBettors) {
      cancel(market)
      return null
    }
    market.status = 'PENDING_SETTLEMENT'
    market.winningOptionId = optionId
    market.resolutionNote = note.trim()
    market.resolutionPhoto = extra.photo
    market.declaredBy = by
    market.settlesAt = now + MARKET_RULES.settlementDelayMs
    market.disputedBy = []
    market.votes = {}
    return null
  }

  function settle(market: Market, optionId: string) {
    market.status = 'RESOLVED'
    market.winningOptionId = optionId
    market.resolvesAt = Date.now()
    const yours = settlementPayouts(market.trades, optionId)[YOU.id]
    if (yours) session.applyDelta(yours, `Market payout · ${market.question}`)
    const label = market.options.find((option) => option.id === optionId)?.label ?? ''
    announce('MARKET_RESOLVED', 'Market resolved', `${market.question} → ${label}`, market.resolverId)
  }

  /** The dispute window passed without enough flags. */
  function finalise(marketId: string) {
    const market = byId(marketId)
    if (market?.status === 'PENDING_SETTLEMENT' && market.winningOptionId) settle(market, market.winningOptionId)
  }

  function flag(marketId: string, userId: string = YOU.id, now = Date.now()) {
    const market = byId(marketId)
    if (!market || market.status !== 'PENDING_SETTLEMENT') return
    if (market.disputedBy.includes(userId) || !canDispute(market.trades, market.declaredBy ?? market.resolverId, userId)) return
    market.disputedBy.push(userId)
    if (market.disputedBy.length >= MARKET_RULES.disputesNeeded) {
      market.status = 'DISPUTED'
      market.voteEndsAt = now + MARKET_RULES.voteWindowMs
    }
  }

  function jury(market: Market): string[] {
    return juryFor(
      USERS.map((user) => user.id),
      market.trades,
      market.declaredBy ?? market.resolverId,
    )
  }

  function closeVote(marketId: string) {
    const market = byId(marketId)
    if (!market || market.status !== 'DISPUTED') return
    const winner = tallyVotes(market.votes)
    if (winner) settle(market, winner)
    else cancel(market)
  }

  function vote(marketId: string, optionId: string, userId: string = YOU.id) {
    const market = byId(marketId)
    if (!market || market.status !== 'DISPUTED') return
    const members = jury(market)
    if (!members.includes(userId)) return
    market.votes[userId] = optionId
    if (members.every((id) => market.votes[id])) closeVote(marketId)
  }

  /** Apply everything that happens by time alone. */
  function advance(now = Date.now()) {
    for (const market of markets.value) {
      if (market.status === 'OPEN' && now >= market.locksAt) market.status = 'LOCKED'
      else if (market.status === 'PENDING_SETTLEMENT' && now >= (market.settlesAt ?? Infinity)) finalise(market.id)
      else if (market.status === 'DISPUTED' && now >= (market.voteEndsAt ?? Infinity)) closeVote(market.id)
    }
  }

  function comment(marketId: string, body: string) {
    const market = byId(marketId)
    if (!market || !body.trim()) return
    market.comments.push({ id: `c-${Date.now()}`, userId: YOU.id, body: body.trim(), createdAt: Date.now() })
  }

  /** "Marco, Giulia" for a list of member ids. */
  const names = (ids: string[]) => ids.map(displayName).join(', ')

  return {
    markets,
    filter,
    query,
    filtered,
    positionValue,
    positionCount,
    myOpenMarkets,
    byId,
    setFilter: (value: MarketFilter) => (filter.value = value),
    bet,
    sellPosition,
    applyRemoteTrade,
    createMarket,
    closeTrading,
    declare,
    resolverOf,
    finalise,
    flag,
    jury,
    vote,
    closeVote,
    advance,
    comment,
    names,
  }
})
