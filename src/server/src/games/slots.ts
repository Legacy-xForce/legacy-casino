/**
 * Esqueleto Explosivo rounds (PLAN.md §7.3). One `SPIN` intent is a whole round:
 * commit, stake, decide, pay and reveal in one database transaction, so there is
 * never a half-played one. The rules are `src/shared/explosivo/`; the outcome comes
 * from the round's committed seed.
 */
import { z } from '@hono/zod-openapi'
import type { Db, Prisma } from '../db.ts'
import { ApiError } from '../errors.ts'
import { openRound, placeBet, settleRound } from '../ledger/rounds.ts'
import type { Intents } from '../live/intents.ts'
import type { Logger } from '../log.ts'
import { roundRng } from '../rng.ts'
import {
  buyBonus,
  configFingerprint,
  EXPLOSIVO_CONFIG,
  spin,
  type RoundOutcome,
  type SpinIntentData,
  type SpinIntentResult,
} from '../shared.ts'

export const SLOT_BET = 'SPIN'

const Data = z.object({
  bet: z.int().refine((bet) => EXPLOSIVO_CONFIG.betLevels.includes(bet), 'not a bet level'),
  mode: z.enum(['base', 'ante', 'buy']),
}) satisfies z.ZodType<SpinIntentData>

export type Decide = (seed: string, roundId: string, data: SpinIntentData) => RoundOutcome

/** The round a seed decides. Anyone holding the revealed seed gets the same one. */
export const decide: Decide = (seed, roundId, { bet, mode }) => {
  const rng = roundRng(seed, roundId)
  const params = { bet, roundId, seed }
  return mode === 'buy' ? buyBonus(rng, params) : spin(rng, { ...params, ante: mode === 'ante' })
}

export async function playSpin(db: Db, log: Logger, userId: string, data: SpinIntentData, decideRound: Decide = decide) {
  const played = await db.$transaction(async (tx) => {
    const round = await openRound(tx, { game: 'SLOTS' })
    const outcome = decideRound(round.seed, round.id, data)
    // The ceiling is a multiple of the bet, not of the dearer ante or feature price.
    await placeBet(tx, {
      roundId: round.id,
      userId,
      betKey: SLOT_BET,
      amount: outcome.cost,
      capStake: data.bet,
      data: { ...data, rules: configFingerprint() },
    })
    const ending = await settleRound(tx, {
      roundId: round.id,
      seed: round.seed,
      result: JSON.parse(JSON.stringify(outcome)) as Prisma.InputJsonObject,
      payouts: [{ userId, betKey: SLOT_BET, amount: outcome.win }],
    })
    const { balance } = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { balance: true } })
    return { outcome, seedHash: round.seedHash, balance: balance.toNumber(), ending }
  })
  const { ending, ...result } = played
  // Outside the transaction: the void and the refund must stand.
  if (ending.status === 'VOID') {
    log.error('round voided: payout above the ceiling', { userId, roundId: result.outcome.roundId })
    throw new ApiError('round_voided', 'The round was voided and your stake returned')
  }
  return result satisfies SpinIntentResult
}

export function registerSlots(intents: Intents, { db, log, decide: decideRound }: { db: Db; log: Logger; decide?: Decide }) {
  intents.register('SPIN', { data: Data, handle: ({ userId, data }) => playSpin(db, log, userId, data, decideRound) })
}
