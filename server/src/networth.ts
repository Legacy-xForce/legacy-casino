/** Net worth: balance plus what selling every held market share now would pay (PLAN.md §5.2). */
import type { Db, Prisma } from './db.ts'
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

export async function netWorth(db: Db, user: { id: string; balance: Prisma.Decimal }): Promise<number> {
  return user.balance.toNumber() + ((await marketValues(db, user.id)).get(user.id) ?? 0)
}
