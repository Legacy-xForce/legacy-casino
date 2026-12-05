import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { ADMIN, USERS, YOU, displayName, registerMembers } from '@/mock/data'
import { MOCK_MARKETS } from '@/mock/markets'
import { buy, emptyBook, quoteBuy, quoteSell, sell, sellValue } from '@/shared/markets/book'
import type { ApiMarket, MarketTradeResult, MarketsMessage } from '@/shared/markets/live'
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
import { useAccountStore } from './account'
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

/** Why something was refused, or null. A casino server takes a moment to say. */
export type Refusal = string | null | Promise<string | null>

export const useMarketsStore = defineStore('markets', () => {
  const account = useAccountStore()
  const server = account.enabled
  const markets = ref<Market[]>(server ? [] : structuredClone(MOCK_MARKETS))
  /** False until a server has sent its markets. */
  const loaded = ref(!server)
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

  // ------------------------------------------------------------ server

  const local = (userId: string) => (userId === account.me?.id ? YOU.id : userId)
  const remote = (userId: string) => (userId === YOU.id ? account.me!.id : userId)

  /** A server's market as the views know one, with its times on this clock. */
  function fromServer(item: ApiMarket, shift: number): Market {
    const at = (time: number | null) => (time === null ? undefined : time + shift)
    return {
      id: item.id,
      question: item.question,
      category: 'Inside jokes',
      status: item.status,
      creatorId: local(item.creatorId),
      resolverId: local(item.resolverId),
      excludedIds: item.excludedIds.map(local),
      options: item.options.map((option, index) => ({
        id: option.id,
        label: option.label,
        shares: option.shares,
        price: option.price,
        color: COLORS[index % COLORS.length]!,
      })),
      trades: item.trades.map((trade) => ({ ...trade, userId: YOU.id, at: trade.at + shift })),
      volume: item.volume,
      priceHistory: Object.fromEntries(item.options.map((option) => [option.id, option.history])),
      createdAt: item.createdAt + shift,
      locksAt: item.locksAt + shift,
      settlesAt: at(item.settlesAt),
      voteEndsAt: at(item.voteEndsAt),
      resolvesAt: at(item.resolvedAt),
      resolutionNote: item.resolutionNote ?? undefined,
      declaredBy: item.declaredBy === null ? undefined : local(item.declaredBy),
      winningOptionId: item.winningOptionId ?? undefined,
      disputedBy: item.disputedBy.map(local),
      votes: item.yourVote ? { [YOU.id]: item.yourVote } : {},
      comments: item.comments.map((comment) => ({ ...comment, userId: local(comment.userId), createdAt: comment.createdAt + shift })),
      rulings: {
        declarerId: local(item.declarerId),
        canDeclare: item.canDeclare,
        canDispute: item.canDispute,
        jury: item.jury.map(local),
        voteCount: item.voteCount,
      },
    }
  }

  let reading: Promise<void> | null = null
  let again = false
  let stop: (() => void) | null = null

  async function readAll() {
    try {
      const message = await account.read<MarketsMessage>('/api/v1/markets')
      registerMembers(message.members.filter((member) => local(member.id) === member.id))
      markets.value = message.markets.map((item) => fromServer(item, Date.now() - message.serverNow))
      loaded.value = true
    } catch {
      // The account store shows when the server is not answering.
    }
  }

  /** Reads the markets, and once more if something changed while reading. */
  function load(): Promise<void> {
    if (reading) {
      again = true
      return reading
    }
    reading = (async () => {
      do {
        again = false
        await readAll()
      } while (again)
      reading = null
    })()
    return reading
  }

  /** A change may have paid or charged us: the chips are read again with the markets. */
  const catchUp = () => Promise.all([load(), account.refresh()])

  function connect() {
    if (stop) return
    stop = account.watch({
      events: { 'markets:changed': () => void catchUp() },
      connected: () => void catchUp(),
    })
  }

  function disconnect() {
    stop?.()
    stop = null
  }

  /** Asks the server to act. Resolves with its reason for refusing, or null. */
  async function send(type: string, data: unknown): Promise<string | null> {
    try {
      const answer = await account.intent<Partial<MarketTradeResult> | undefined>(type, data)
      if (answer?.balance !== undefined) account.settle(answer.balance)
      await catchUp()
      return null
    } catch (failure) {
      await catchUp()
      return failure instanceof Error ? failure.message : 'That did not go through.'
    }
  }

  // ------------------------------------------------------------ actions

  /** Spend chips on an outcome. */
  function bet(marketId: string, optionId: string, chips: number, now = Date.now()): Refusal {
    const market = byId(marketId)
    const option = market?.options.find((item) => item.id === optionId)
    if (!market || !option) return 'Unknown market.'
    const refused = buyBlocker(trading(market), YOU.id, chips, session.spendable, now)
    if (refused) return refused
    if (server) {
      // Not for fewer shares than quoted: another bet may arrive first.
      const minShares = Math.max(0, quoteBuy(market, optionId, chips)!.shares - 1e-4)
      return send('MARKET_BUY', { marketId, optionId, chips, minShares }).then((failure) => {
        if (!failure) announce('MARKET_TRADE', `You bet ${chips} on ${option.label}`, market.question)
        return failure
      })
    }
    buy(market, YOU.id, optionId, chips, now)
    session.applyDelta(-chips, `Bet on ${option.label}`)
    announce('MARKET_TRADE', `You bet ${chips} on ${option.label}`, market.question)
    return null
  }

  /** Sell part (0–1] of your holding back to the market maker. */
  function sellPosition(marketId: string, optionId: string, fraction = 1, now = Date.now()): Refusal {
    const market = byId(marketId)
    const option = market?.options.find((item) => item.id === optionId)
    if (!market || !option) return 'Unknown market.'
    const refused = tradingBlocker(trading(market), YOU.id, now)
    if (refused) return refused
    const quote = quoteSell(market, YOU.id, optionId, fraction)
    if (!quote) return 'You hold nothing on this outcome.'
    if (server) {
      return send('MARKET_SELL', { marketId, optionId, fraction, minChips: Math.max(0, quote.chips - 1) }).then((failure) => {
        if (!failure) announce('MARKET_TRADE', `You sold ${option.label} for ${quote.chips}`, market.question)
        return failure
      })
    }
    const trade = sell(market, YOU.id, optionId, fraction, now)!
    session.applyDelta(trade.chips, `Sold ${option.label}`)
    announce('MARKET_TRADE', `You sold ${option.label} for ${trade.chips}`, market.question)
    return null
  }

  /** Another member's bet arriving over the socket. */
  function applyRemoteTrade(payload: { marketId: string; optionId: string; userId: string; chips: number }) {
    const market = byId(payload.marketId)
    if (server || !market || payload.userId === YOU.id) return
    if (buyBlocker(trading(market), payload.userId, payload.chips, Infinity, Date.now())) return
    buy(market, payload.userId, payload.optionId, payload.chips, Date.now())
  }

  function createMarket(payload: NewMarket, now = Date.now()): Refusal {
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
    if (server) {
      return send('MARKET_CREATE', {
        question,
        options: labels,
        lockDays: payload.lockDays,
        resolverId: remote(payload.resolverId),
        excludedIds: payload.excludedIds.map(remote),
      }).then((failure) => {
        if (!failure) announce('MARKET_CREATED', 'You opened a new market', question)
        return failure
      })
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

  function closeTrading(marketId: string, now = Date.now()): Refusal {
    const market = byId(marketId)
    if (!market || market.status !== 'OPEN') return null
    if (server) return send('MARKET_LOCK', { marketId })
    market.status = 'LOCKED'
    market.locksAt = Math.min(market.locksAt, now)
    return null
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
  const resolverOf = (market: Market, now = Date.now()) => market.rulings?.declarerId ?? resolverAt(market, ADMIN.id, now)

  /** Whether to offer the controls for declaring. Without a server you act for whoever resolves. */
  const canDeclare = (market: Market) => market.rulings?.canDeclare ?? (market.status === 'OPEN' || market.status === 'LOCKED')

  const mayDispute = (market: Market) =>
    market.rulings?.canDispute ?? canDispute(market.trades, market.declaredBy ?? market.resolverId, YOU.id)

  const voteCount = (market: Market) => market.rulings?.voteCount ?? Object.keys(market.votes).length

  /** The resolver names the winner; payment waits for the dispute window. */
  function declare(
    marketId: string,
    optionId: string,
    note: string,
    now = Date.now(),
    extra: { by?: string; photo?: string } = {},
  ): Refusal {
    const market = byId(marketId)
    if (!market || (market.status !== 'OPEN' && market.status !== 'LOCKED')) return 'This market cannot be resolved now.'
    if (!market.options.some((option) => option.id === optionId)) return 'Pick an outcome.'
    if (!note.trim()) return 'Add a short note explaining the result.'
    if (server) return send('MARKET_DECLARE', { marketId, optionId, note: note.trim() })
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

  function flag(marketId: string, userId: string = YOU.id, now = Date.now()): Refusal {
    const market = byId(marketId)
    if (!market || market.status !== 'PENDING_SETTLEMENT') return null
    if (server) return send('MARKET_FLAG', { marketId })
    if (market.disputedBy.includes(userId) || !canDispute(market.trades, market.declaredBy ?? market.resolverId, userId)) return null
    market.disputedBy.push(userId)
    if (market.disputedBy.length >= MARKET_RULES.disputesNeeded) {
      market.status = 'DISPUTED'
      market.voteEndsAt = now + MARKET_RULES.voteWindowMs
    }
    return null
  }

  function jury(market: Market): string[] {
    if (market.rulings) return market.rulings.jury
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

  function vote(marketId: string, optionId: string, userId: string = YOU.id): Refusal {
    const market = byId(marketId)
    if (!market || market.status !== 'DISPUTED') return null
    if (server) return send('MARKET_VOTE', { marketId, optionId })
    const members = jury(market)
    if (!members.includes(userId)) return null
    market.votes[userId] = optionId
    if (members.every((id) => market.votes[id])) closeVote(marketId)
    return null
  }

  /** Apply everything that happens by time alone. */
  function advance(now = Date.now()) {
    if (server) return
    for (const market of markets.value) {
      if (market.status === 'OPEN' && now >= market.locksAt) market.status = 'LOCKED'
      else if (market.status === 'PENDING_SETTLEMENT' && now >= (market.settlesAt ?? Infinity)) finalise(market.id)
      else if (market.status === 'DISPUTED' && now >= (market.voteEndsAt ?? Infinity)) closeVote(market.id)
    }
  }

  function comment(marketId: string, body: string): Refusal {
    const market = byId(marketId)
    if (!market || !body.trim()) return null
    if (server) return send('MARKET_COMMENT', { marketId, body: body.trim() })
    market.comments.push({ id: `c-${Date.now()}`, userId: YOU.id, body: body.trim(), createdAt: Date.now() })
    return null
  }

  /** "Marco, Giulia" for a list of member ids. */
  const names = (ids: string[]) => ids.map(displayName).join(', ')

  return {
    server,
    loaded,
    connect,
    disconnect,
    canDeclare,
    mayDispute,
    voteCount,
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
