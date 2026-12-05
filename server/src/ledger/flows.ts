/**
 * Chips in and chips out, read from the ledger (PLAN.md §5.1): what was minted, what
 * the games kept, and what the market maker has paid for on each settled market.
 * Read-only; the review of limits and liquidity starts from this.
 */
import type { Db, LedgerType } from '../db.ts'

export interface MarketFlow {
  marketId: string
  question: string
  status: string
  /** Chips the maker lost on it; negative when it kept some. */
  subsidy: number
}

export interface Flows {
  since: Date
  /** Net chips per kind of entry; positive reached members. */
  byType: Partial<Record<LedgerType, number>>
  /** Daily drops and bailouts. */
  minted: number
  /** Stakes less payouts and refunds. */
  gamesKept: number
  markets: MarketFlow[]
  /** The subsidy of the markets that closed in the period. */
  subsidy: number
}

export async function chipFlows(db: Db, since: Date): Promise<Flows> {
  const sums = await db.ledgerTransaction.groupBy({ by: ['type'], where: { createdAt: { gte: since } }, _sum: { amount: true } })
  const byType: Flows['byType'] = Object.fromEntries(sums.map((row) => [row.type, row._sum.amount?.toNumber() ?? 0]))
  const total = (...types: LedgerType[]) => types.reduce((sum, type) => sum + (byType[type] ?? 0), 0)

  const closed = await db.predictionMarket.findMany({
    where: { status: { in: ['RESOLVED', 'CANCELLED'] }, settledAt: { gte: since } },
    orderBy: { settledAt: 'asc' },
    select: { id: true, question: true, status: true },
  })
  const paid = await db.ledgerTransaction.groupBy({
    by: ['referenceId'],
    where: { referenceType: 'MARKET', referenceId: { in: closed.map((market) => market.id) } },
    _sum: { amount: true },
  })
  const markets = closed.map((market) => ({
    marketId: market.id,
    question: market.question,
    status: market.status,
    subsidy: paid.find((row) => row.referenceId === market.id)?._sum.amount?.toNumber() ?? 0,
  }))
  return {
    since,
    byType,
    minted: total('DAILY_CLAIM', 'BAILOUT_CLAIM'),
    gamesKept: -total('BET_PLACED', 'GAME_PAYOUT', 'BET_REFUND') || 0,
    markets,
    subsidy: markets.reduce((sum, market) => sum + market.subsidy, 0),
  }
}
