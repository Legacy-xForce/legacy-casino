/** Daily claim and bailout (PLAN.md §5.2). The rules are `src/shared/economy.ts`. */
import { LedgerType, type Db, type Prisma, type Tx } from '../db.ts'
import { tableChips } from '../networth.ts'
import { canBailout, currentStreak, dailyClaim, FAUCETS, romeDay } from '../shared.ts'
import { applyEntry, lockUser } from './ledger.ts'

export interface ClaimResult {
  /** False when there was nothing to collect; nothing moved. */
  claimed: boolean
  amount: number
  balance: Prisma.Decimal
  streak: number
}

const lastClaimDay = async (db: Db | Tx, userId: string, type: LedgerType) => {
  const claim = await db.dailyClaim.findFirst({ where: { userId, type }, orderBy: { claimDate: 'desc' } })
  return claim?.claimDate ?? null
}

export interface FaucetState {
  streak: number
  /** What today's drop pays, or null once collected. */
  dailyAvailable: number | null
  bailoutAvailable: boolean
}

export async function faucetState(db: Db, user: { id: string; balance: Prisma.Decimal; loginStreak: number }, now: number) {
  const today = romeDay(now)
  const [lastDaily, lastBailout, seated] = await Promise.all([
    lastClaimDay(db, user.id, LedgerType.DAILY_CLAIM),
    lastClaimDay(db, user.id, LedgerType.BAILOUT_CLAIM),
    tableChips(db, user.id),
  ])
  const daily = { lastClaim: lastDaily, streak: user.loginStreak }
  return {
    streak: currentStreak(daily, today),
    dailyAvailable: dailyClaim(daily, today)?.amount ?? null,
    // Chips on a poker table can be taken home at once: they count as held.
    bailoutAvailable: canBailout(user.balance.toNumber() + (seated.get(user.id) ?? 0), lastBailout, today),
  } satisfies FaucetState
}

async function collect(tx: Tx, userId: string, type: LedgerType, day: string, amount: number) {
  await tx.dailyClaim.create({ data: { userId, claimDate: day, type } })
  return applyEntry(tx, { userId, amount, type, idempotencyKey: `${type}:${userId}:${day}`, reference: { type: 'SYSTEM', id: day } })
}

export async function claimDaily(db: Db, userId: string, now: number): Promise<ClaimResult> {
  return db.$transaction(async (tx) => {
    // Locked before reading the last claim: a second request waits, then sees it.
    const user = await lockUser(tx, userId)
    const today = romeDay(now)
    const state = { lastClaim: await lastClaimDay(tx, userId, LedgerType.DAILY_CLAIM), streak: user.loginStreak }
    const claim = dailyClaim(state, today)
    if (!claim) return { claimed: false, amount: 0, balance: user.balance, streak: currentStreak(state, today) }
    const { balance } = await collect(tx, userId, LedgerType.DAILY_CLAIM, today, claim.amount)
    await tx.user.update({ where: { id: userId }, data: { loginStreak: claim.streak } })
    return { claimed: true, amount: claim.amount, balance, streak: claim.streak }
  })
}

export async function claimBailout(db: Db, userId: string, now: number): Promise<ClaimResult> {
  return db.$transaction(async (tx) => {
    const user = await lockUser(tx, userId)
    const today = romeDay(now)
    const streak = currentStreak({ lastClaim: await lastClaimDay(tx, userId, LedgerType.DAILY_CLAIM), streak: user.loginStreak }, today)
    const liquid = user.balance.toNumber() + ((await tableChips(tx, userId)).get(userId) ?? 0)
    if (!canBailout(liquid, await lastClaimDay(tx, userId, LedgerType.BAILOUT_CLAIM), today)) {
      return { claimed: false, amount: 0, balance: user.balance, streak }
    }
    const { balance } = await collect(tx, userId, LedgerType.BAILOUT_CLAIM, today, FAUCETS.bailout)
    return { claimed: true, amount: FAUCETS.bailout, balance, streak }
  })
}
