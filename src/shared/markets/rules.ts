/**
 * Market rules (PLAN.md §7.5). Everything is derived from the append-only trade
 * list, so the mockup and a later server reach the same answers.
 */

const HOUR = 3_600_000

export const MARKET_RULES = {
  minOutcomes: 2,
  maxOutcomes: 6,
  maxOpenPerCreator: 2,
  minTrade: 10,
  /** Net chips (bought minus sold) one user may have in one market. */
  netSpendCap: 1000,
  /** Lower cap while the market is new. */
  earlyCap: 250,
  earlyWindowMs: 12 * HOUR,
  /** Distinct buyers needed, otherwise the market is cancelled. */
  minBettors: 3,
  settlementDelayMs: 12 * HOUR,
  disputesNeeded: 2,
  minJury: 3,
  voteWindowMs: 24 * HOUR,
  /** After betting closes, how long the resolver has before someone else may declare. */
  resolverIdleMs: 48 * HOUR,
} as const

export interface MarketTrade {
  userId: string
  optionId: string
  side: 'BUY' | 'SELL'
  /** Whole chips: paid on a buy, received on a sale. */
  chips: number
  shares: number
  at: number
}

/** Chips a user has put in and not taken back. Negative once they are in profit. */
export function netSpend(trades: MarketTrade[], userId: string): number {
  return trades.reduce((sum, trade) => (trade.userId === userId ? sum + (trade.side === 'BUY' ? trade.chips : -trade.chips) : sum), 0)
}

/** Shares each user holds, per option. */
export function holdings(trades: MarketTrade[], userId: string): Record<string, number> {
  const held: Record<string, number> = {}
  for (const trade of trades) {
    if (trade.userId !== userId) continue
    held[trade.optionId] = (held[trade.optionId] ?? 0) + (trade.side === 'BUY' ? trade.shares : -trade.shares)
  }
  for (const [id, shares] of Object.entries(held)) if (shares < 1e-6) delete held[id]
  return held
}

export function bettors(trades: MarketTrade[]): string[] {
  return [...new Set(trades.filter((trade) => trade.side === 'BUY').map((trade) => trade.userId))]
}

export function positionLimit(createdAt: number, now: number): number {
  return now - createdAt < MARKET_RULES.earlyWindowMs ? MARKET_RULES.earlyCap : MARKET_RULES.netSpendCap
}

/** How many more chips this user may put into the market now. */
export function remainingLimit(createdAt: number, trades: MarketTrade[], userId: string, now: number): number {
  return Math.max(0, positionLimit(createdAt, now) - Math.max(0, netSpend(trades, userId)))
}

export interface TradingMarket {
  open: boolean
  createdAt: number
  locksAt: number
  resolverId: string
  excludedIds: string[]
  trades: MarketTrade[]
}

/** Why this user cannot trade at all, or null when they can. */
export function tradingBlocker(market: TradingMarket, userId: string, now: number): string | null {
  if (!market.open || now >= market.locksAt) return 'Trading is closed for this market.'
  if (userId === market.resolverId) return 'You resolve this market, so you cannot trade in it.'
  if (market.excludedIds.includes(userId)) return 'You can influence this outcome, so you cannot trade in it.'
  return null
}

/** Why this purchase is refused, or null when it is allowed. */
export function buyBlocker(market: TradingMarket, userId: string, chips: number, balance: number, now: number): string | null {
  const blocked = tradingBlocker(market, userId, now)
  if (blocked) return blocked
  if (!Number.isInteger(chips)) return 'Bet a whole number of chips.'
  if (chips < MARKET_RULES.minTrade) return `The smallest bet is ${MARKET_RULES.minTrade} chips.`
  const room = remainingLimit(market.createdAt, market.trades, userId, now)
  if (chips > room) {
    const early = positionLimit(market.createdAt, now) === MARKET_RULES.earlyCap
    return room === 0
      ? `You are at your limit for this market${early ? ' for its first 12 hours' : ''}.`
      : `You can add ${room} more chips${early ? ' in the first 12 hours' : ''}.`
  }
  if (chips > balance) return 'Not enough chips.'
  return null
}

/** Whole chips owed to each holder of the winning option. One share pays one chip. */
export function settlementPayouts(trades: MarketTrade[], winningOptionId: string): Record<string, number> {
  const payouts: Record<string, number> = {}
  for (const userId of new Set(trades.map((trade) => trade.userId))) {
    const chips = Math.floor(holdings(trades, userId)[winningOptionId] ?? 0)
    if (chips > 0) payouts[userId] = chips
  }
  return payouts
}

/**
 * Cancellation reverses cash flows: each user gets their net spend back. Profit
 * already taken is clawed back, never below a zero balance.
 */
export function cancellationDeltas(trades: MarketTrade[], balanceOf: (userId: string) => number): Record<string, number> {
  const deltas: Record<string, number> = {}
  for (const userId of new Set(trades.map((trade) => trade.userId))) {
    const net = netSpend(trades, userId)
    const delta = net >= 0 ? net : -Math.min(-net, Math.max(0, balanceOf(userId)))
    if (delta !== 0) deltas[userId] = delta
  }
  return deltas
}

/**
 * Who may declare the result at `now`. A resolver who has not acted 48 h after
 * betting closed hands over to the creator, if they never traded here and cannot
 * influence the outcome, and otherwise to the admin.
 */
export function resolverAt(
  market: { resolverId: string; creatorId: string; excludedIds: string[]; trades: MarketTrade[]; locksAt: number },
  adminId: string,
  now: number,
): string {
  if (now < market.locksAt + MARKET_RULES.resolverIdleMs) return market.resolverId
  const { creatorId } = market
  const neutral =
    creatorId !== market.resolverId && !market.excludedIds.includes(creatorId) && !market.trades.some((trade) => trade.userId === creatorId)
  return neutral ? creatorId : adminId
}

/** Only people who have traded may dispute; the resolver never. */
export function canDispute(trades: MarketTrade[], resolverId: string, userId: string): boolean {
  return userId !== resolverId && trades.some((trade) => trade.userId === userId)
}

/** Members who never traded; if too few, everyone but the resolver. */
export function juryFor(memberIds: string[], trades: MarketTrade[], resolverId: string): string[] {
  const others = memberIds.filter((id) => id !== resolverId)
  const neutral = others.filter((id) => !trades.some((trade) => trade.userId === id))
  return neutral.length >= MARKET_RULES.minJury ? neutral : others
}

/** The winning option, or null (cancel) on a tie or too few votes. */
export function tallyVotes(votes: Record<string, string>): string | null {
  const counts = new Map<string, number>()
  for (const option of Object.values(votes)) counts.set(option, (counts.get(option) ?? 0) + 1)
  if (Object.keys(votes).length < MARKET_RULES.minJury) return null
  const ranked = [...counts].sort((a, b) => b[1] - a[1])
  return ranked.length > 1 && ranked[0]![1] === ranked[1]![1] ? null : ranked[0]![0]
}
