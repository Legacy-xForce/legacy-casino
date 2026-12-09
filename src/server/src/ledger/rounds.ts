/**
 * Chips going into and out of a game round (PLAN.md §5.1, §6). A round commits to
 * its seed when it opens, reveals it when it ends, and ends exactly once: settled,
 * or void with every stake returned. The ledger itself refuses a payout above the
 * ceiling, voiding the whole round.
 *
 * Everything here runs inside the caller's transaction, so a game whose round is
 * decided at once (slots) can open, stake and settle atomically.
 */
import { randomUUID } from 'node:crypto'
import { LedgerType, Prisma, type Db, type GameKind, type RoundStatus, type Tx } from '../db.ts'
import { ApiError } from '../errors.ts'
import { commitment, newSeed } from '../rng.ts'
import { ceilingFor } from './caps.ts'
import { applyEntry, lockUser } from './ledger.ts'

export interface OpenedRound {
  id: string
  /** Secret until the round ends. */
  seed: string
  seedHash: string
}

export async function openRound(tx: Tx, round: { game: GameKind; tableId?: string }): Promise<OpenedRound> {
  const id = randomUUID()
  const seed = newSeed()
  const seedHash = commitment(seed, id)
  await tx.gameRound.create({ data: { id, game: round.game, tableId: round.tableId, status: 'ACTIVE', seedHash } })
  return { id, seed, seedHash }
}

interface LockedRound {
  id: string
  game: GameKind
  status: RoundStatus
  seedHash: string
}

/** Stakes and the end of a round queue up behind this lock. Taken before any member's row. */
async function lockRound(tx: Tx, roundId: string): Promise<LockedRound> {
  const [round] = await tx.$queryRaw<LockedRound[]>`
    SELECT "id", "game", "status", "seedHash" FROM "GameRound" WHERE "id" = ${roundId} FOR UPDATE`
  if (!round) throw new ApiError('not_found', 'No such round')
  return round
}

const isOver = (status: RoundStatus) => status === 'SETTLED' || status === 'VOID'

const key = (roundId: string, userId: string, action: string, betKey: string) => `${roundId}:${userId}:${action}:${betKey}`

export interface Stake {
  roundId: string
  userId: string
  betKey: string
  amount: number
  /**
   * What the ceiling is a multiple of, when a bet costs more than the game's stake
   * (ante, feature buy). Never above `amount`.
   */
  capStake?: number
  data?: Prisma.InputJsonObject
  /** Names this addition to a bet already placed (more chips on a spot); each name counts once. */
  addition?: string
}

/** Debits a bet. Repeating it with the same amount changes nothing. */
export async function placeBet(tx: Tx, { roundId, userId, betKey, amount, capStake = amount, data, addition }: Stake) {
  if (!(amount > 0)) throw new RangeError('a stake is positive')
  if (!(capStake > 0 && capStake <= amount)) throw new RangeError('capStake lies in (0, amount]')
  const round = await lockRound(tx, roundId)
  if (isOver(round.status)) throw new ApiError('round_closed', 'That round has ended')
  const posted = await applyEntry(tx, {
    userId,
    amount: new Prisma.Decimal(amount).negated(),
    type: LedgerType.BET_PLACED,
    idempotencyKey: key(roundId, userId, 'bet', betKey) + (addition ? `:${addition}` : ''),
    reference: { type: 'GAME_ROUND', id: roundId },
  })
  if (posted.replayed) return posted
  const where = { roundId_userId_betKey: { roundId, userId, betKey } }
  const placed = addition ? await tx.gameBet.findUnique({ where }) : null
  if (!placed) {
    await tx.gameBet.create({ data: { roundId, userId, betKey, amount, data: { ...data, capStake } } })
    return posted
  }
  const held = placed.data as { capStake: number }
  await tx.gameBet.update({
    where,
    data: { amount: { increment: amount }, data: { ...held, ...data, capStake: held.capStake + capStake } },
  })
  return posted
}

const betsOf = (tx: Tx, roundId: string) => tx.gameBet.findMany({ where: { roundId }, orderBy: [{ userId: 'asc' }, { betKey: 'asc' }] })

type Bet = Awaited<ReturnType<typeof betsOf>>[number]

async function lockBettors(tx: Tx, bets: Bet[]) {
  for (const userId of [...new Set(bets.map((bet) => bet.userId))].sort()) await lockUser(tx, userId)
}

async function refund(tx: Tx, roundId: string, bets: Bet[]) {
  for (const bet of bets) {
    await applyEntry(tx, {
      userId: bet.userId,
      amount: bet.amount,
      type: LedgerType.BET_REFUND,
      idempotencyKey: key(roundId, bet.userId, 'refund', bet.betKey),
      reference: { type: 'GAME_ROUND', id: roundId },
    })
  }
}

export interface Payout {
  userId: string
  betKey: string
  /** Everything the bet gets back, its stake included. Bets not listed get nothing. */
  amount: number
}

export interface Violation extends Payout {
  ceiling: number
}

export type Ending =
  | { status: 'SETTLED' | 'VOID'; replayed: true }
  | { status: 'SETTLED'; replayed: false }
  | { status: 'VOID'; replayed: false; violations: Violation[] }

export interface Settlement {
  roundId: string
  seed: string
  /** The authoritative outcome, written once. */
  result: Prisma.InputJsonValue
  payouts: Payout[]
}

export async function settleRound(tx: Tx, { roundId, seed, result, payouts }: Settlement): Promise<Ending> {
  const round = await lockRound(tx, roundId)
  if (isOver(round.status)) return { status: round.status as 'SETTLED' | 'VOID', replayed: true }
  if (commitment(seed, roundId) !== round.seedHash) throw new Error('the seed is not the one this round committed to')

  const bets = await betsOf(tx, roundId)
  const owed = new Map<Bet, Prisma.Decimal>()
  const violations: Violation[] = []
  for (const payout of payouts) {
    const bet = bets.find((b) => b.userId === payout.userId && b.betKey === payout.betKey)
    if (!bet || owed.has(bet)) throw new Error('a payout names a bet once, and one that was placed')
    const amount = new Prisma.Decimal(payout.amount)
    if (amount.isNegative() && !amount.isZero()) throw new RangeError('a payout is not negative')
    owed.set(bet, amount)
    const { capStake } = bet.data as { capStake: number }
    const ceiling = ceilingFor(round.game, bet.betKey)
    if (amount.minus(bet.amount).greaterThan(new Prisma.Decimal(capStake).times(ceiling))) violations.push({ ...payout, ceiling })
  }

  await lockBettors(tx, bets)
  const ended = { seed, result, settledAt: new Date() }
  if (violations.length) {
    await refund(tx, roundId, bets)
    await tx.gameRound.update({ where: { id: roundId }, data: { ...ended, status: 'VOID' } })
    return { status: 'VOID', replayed: false, violations }
  }
  for (const [bet, amount] of owed) {
    if (amount.isZero()) continue
    await applyEntry(tx, {
      userId: bet.userId,
      amount,
      type: LedgerType.GAME_PAYOUT,
      idempotencyKey: key(roundId, bet.userId, 'payout', bet.betKey),
      reference: { type: 'GAME_ROUND', id: roundId },
    })
    await tx.gameBet.update({ where: { id: bet.id }, data: { payout: amount } })
  }
  await tx.gameRound.update({ where: { id: roundId }, data: { ...ended, status: 'SETTLED' } })
  return { status: 'SETTLED', replayed: false }
}

/** Ends a round without an outcome and returns every stake. */
export async function voidRound(tx: Tx, roundId: string): Promise<Ending> {
  const round = await lockRound(tx, roundId)
  if (isOver(round.status)) return { status: round.status as 'SETTLED' | 'VOID', replayed: true }
  const bets = await betsOf(tx, roundId)
  await lockBettors(tx, bets)
  await refund(tx, roundId, bets)
  await tx.gameRound.update({ where: { id: roundId }, data: { status: 'VOID', settledAt: new Date() } })
  return { status: 'VOID', replayed: false, violations: [] }
}

/**
 * At start: a round still open belonged to a process that is gone, and its seed with
 * it. One process runs in v1, so none can be live. Returns how many were voided.
 */
export async function voidAbandonedRounds(db: Db): Promise<number> {
  const open = await db.gameRound.findMany({ where: { status: { in: ['PENDING', 'ACTIVE'] } }, select: { id: true } })
  for (const { id } of open) await db.$transaction((tx) => voidRound(tx, id))
  return open.length
}
