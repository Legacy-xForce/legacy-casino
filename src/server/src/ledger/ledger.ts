/**
 * The only code that moves chips (PLAN.md §5.1). Every change locks the member's
 * row, writes an append-only entry with the balance after it, and carries a key
 * that makes a retry a no-op.
 */
import { Prisma, type Db, type LedgerType, type Tx } from '../db.ts'
import { ApiError } from '../errors.ts'

export type ReferenceType = 'GAME_ROUND' | 'GAME_TABLE' | 'MARKET' | 'SYSTEM'

export interface Entry {
  userId: string
  /** Signed chips; negative debits. At most two decimals. */
  amount: number | Prisma.Decimal
  type: LedgerType
  idempotencyKey: string
  reference?: { type: ReferenceType; id: string }
}

export interface Posted {
  balance: Prisma.Decimal
  /** The key had already been used for this same entry; nothing moved. */
  replayed: boolean
}

export interface LockedUser {
  id: string
  balance: Prisma.Decimal
  loginStreak: number
}

/** Holds the member's row until the transaction ends, so changes to one balance queue up. */
export async function lockUser(tx: Tx, userId: string): Promise<LockedUser> {
  const [row] = await tx.$queryRaw<LockedUser[]>`SELECT "id", "balance", "loginStreak" FROM "User" WHERE "id" = ${userId} FOR UPDATE`
  if (!row) throw new ApiError('not_found', 'No such member')
  return { id: row.id, loginStreak: row.loginStreak, balance: new Prisma.Decimal(row.balance) }
}

/** Applies one entry inside the caller's transaction. */
export async function applyEntry(tx: Tx, entry: Entry): Promise<Posted> {
  const amount = new Prisma.Decimal(entry.amount)
  if (!amount.isFinite() || amount.decimalPlaces() > 2) throw new RangeError('a ledger amount has at most two decimals')
  const user = await lockUser(tx, entry.userId)
  const used = await tx.ledgerTransaction.findUnique({ where: { idempotencyKey: entry.idempotencyKey } })
  if (used) {
    if (used.userId !== entry.userId || used.type !== entry.type || !used.amount.equals(amount)) {
      throw new ApiError('idempotency_conflict', 'That key already stands for a different change')
    }
    return { balance: user.balance, replayed: true }
  }
  const balance = user.balance.plus(amount)
  if (balance.isNegative() && !balance.isZero()) throw new ApiError('insufficient_funds', 'Not enough chips')
  await tx.user.update({ where: { id: user.id }, data: { balance } })
  await tx.ledgerTransaction.create({
    data: {
      userId: user.id,
      amount,
      type: entry.type,
      referenceType: entry.reference?.type,
      referenceId: entry.reference?.id,
      idempotencyKey: entry.idempotencyKey,
      balanceAfter: balance,
    },
  })
  return { balance, replayed: false }
}

/**
 * Applies entries for any number of members as one transaction. Rows are locked
 * in id order first, so two settlements cannot deadlock; entries then apply in
 * the order given.
 */
export async function post(db: Db, entries: Entry[]): Promise<Posted[]> {
  return db.$transaction(async (tx) => {
    for (const userId of [...new Set(entries.map((entry) => entry.userId))].sort()) await lockUser(tx, userId)
    const results: Posted[] = []
    for (const entry of entries) results.push(await applyEntry(tx, entry))
    return results
  })
}
