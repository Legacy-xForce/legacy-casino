/** Checks every stored balance against the ledger, which is the record (PLAN.md §5.1). */
import { Prisma, type Db } from '../db.ts'
import { lockUser } from './ledger.ts'

export interface Mismatch {
  userId: string
  stored: Prisma.Decimal
  ledger: Prisma.Decimal
  /** Entries whose `balanceAfter` is not the running total. */
  brokenEntries: number
}

export async function findMismatches(db: Db): Promise<Mismatch[]> {
  // One statement, so it reads one snapshot even while chips are moving.
  const rows = await db.$queryRaw<{ userId: string; stored: Prisma.Decimal; ledger: Prisma.Decimal; broken: bigint }[]>`
    WITH running AS (
      SELECT "userId", "amount", "balanceAfter", SUM("amount") OVER (PARTITION BY "userId" ORDER BY "seq") AS total
      FROM "LedgerTransaction"
    ), totals AS (
      SELECT "userId", SUM("amount") AS ledger, COUNT(*) FILTER (WHERE "balanceAfter" <> total) AS broken
      FROM running GROUP BY "userId"
    )
    SELECT u."id" AS "userId", u."balance" AS stored, COALESCE(t.ledger, 0) AS ledger, COALESCE(t.broken, 0) AS broken
    FROM "User" u LEFT JOIN totals t ON t."userId" = u."id"
    WHERE u."balance" <> COALESCE(t.ledger, 0) OR COALESCE(t.broken, 0) > 0
    ORDER BY u."id"`
  return rows.map((row) => ({
    userId: row.userId,
    stored: new Prisma.Decimal(row.stored),
    ledger: new Prisma.Decimal(row.ledger),
    brokenEntries: Number(row.broken),
  }))
}

/** Sets one balance to the sum of that member's entries, and returns it. */
export async function rebuildBalance(db: Db, userId: string): Promise<Prisma.Decimal> {
  return db.$transaction(async (tx) => {
    await lockUser(tx, userId)
    const { _sum } = await tx.ledgerTransaction.aggregate({ where: { userId }, _sum: { amount: true } })
    const balance = _sum.amount ?? new Prisma.Decimal(0)
    await tx.user.update({ where: { id: userId }, data: { balance } })
    return balance
  })
}
