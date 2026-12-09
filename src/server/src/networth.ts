/**
 * Net worth: balance, chips sitting on poker tables, and what selling every held
 * market share now would pay (PLAN.md §5.2).
 */
import type { Db, Tx } from './db.ts'
import { saleProceeds } from './shared.ts'

const SETTLED = ['RESOLVED', 'CANCELLED'] as const

/** Sell-now value of open positions, by member. Members holding nothing are absent. */
export async function marketValues(db: Db, userId?: string): Promise<Map<string, number>> {
  const held = userId ? { userId, shares: { gt: 0 } } : { shares: { gt: 0 } }
  const markets = await db.predictionMarket.findMany({
    where: { status: { notIn: [...SETTLED] }, positions: { some: held } },
    include: { options: { orderBy: { id: 'asc' } }, positions: { where: held } },
  })
  const values = new Map<string, number>()
  for (const market of markets) {
    const q = market.options.map((option) => option.totalShares.toNumber())
    const byUser = Map.groupBy(market.positions, (position) => position.userId)
    for (const [holder, positions] of byUser) {
      const shares = market.options.map((option) => positions.find((position) => position.optionId === option.id)?.shares.toNumber() ?? 0)
      values.set(holder, (values.get(holder) ?? 0) + saleProceeds(q, shares, market.liquidityParam.toNumber()))
    }
  }
  return values
}

/** Chips in poker seats, by member. Members without any are absent. */
export async function tableChips(db: Db | Tx, userId?: string): Promise<Map<string, number>> {
  const rows = await db.gameSeat.groupBy({ by: ['userId'], where: { userId, stack: { gt: 0 } }, _sum: { stack: true } })
  return new Map(rows.map((row) => [row.userId, row._sum.stack?.toNumber() ?? 0]))
}
