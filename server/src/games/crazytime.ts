/**
 * Crazy Time on the shared wheel (`wheel.ts`, PLAN.md §7.2). Cash Hunt and Crazy
 * Time rounds that someone backs wait for their picks before they are settled.
 */
import { z } from '@hono/zod-openapi'
import { ApiError } from '../errors.ts'
import type { Intents } from '../live/intents.ts'
import { roundRng } from '../rng.ts'
import {
  CRAZY_SPOTS,
  createRoundPayload,
  CRAZY_TIMING,
  isValidPick,
  needsPick,
  resolveRound,
  settleCrazy,
  type BonusPick,
  type CrazyBet,
  type CrazyBetData,
  type CrazyPickData,
  type CrazyRound,
  type CrazyRoundPayload,
  type CrazyOutcomeMessage,
  type CrazySettlement,
  type CrazySpot,
  type CrazyStateMessage,
} from '../shared.ts'
import { createWheel, type WheelDeps, type WheelRules } from './wheel.ts'

export const MAX_BET = 100_000
/** Time a client takes to show the spin, top slot and bonus entrance before the pick window. */
export const PICK_LEAD_MS = CRAZY_TIMING.spinMs + 8_000

export type DecideCrazy = (seed: string, roundId: string, options: { startedAt: number; startAngle: number }) => CrazyRoundPayload

/** The round a seed decides. */
export const decideCrazy: DecideCrazy = (seed, roundId, options) => createRoundPayload(roundRng(seed, roundId), { ...options, roundId })

const backs = (round: CrazyRound, bets: CrazyBet[], member: string) =>
  bets.some((bet) => bet.userId === member && bet.spot === round.winningSpot)

const rules = (
  decide: DecideCrazy,
): WheelRules<CrazyBet, CrazyRound, CrazyRoundPayload, CrazySettlement, Pick<CrazyOutcomeMessage, 'bonus'>, CrazySpot> => ({
  game: 'CRAZY_TIME',
  name: 'crazy',
  bettingMs: CRAZY_TIMING.bettingSeconds * 1000,
  maxPerBet: MAX_BET,
  stake: (userId, betKey, amount) => ({ userId, spot: betKey as CrazySpot, amount }),
  decide: (seed, roundId, options) => resolveRound(decide(seed, roundId, options)),
  restAngle: (round) => ((round.targetAngle % 360) + 360) % 360,
  payload: ({ roundId, winningSegment, topSlot, startedAt, durationMs, startAngle, bonus }, hidden) => ({
    roundId,
    winningSegment,
    topSlot,
    startedAt,
    durationMs,
    startAngle,
    bonus: hidden ? null : bonus,
  }),
  deadline: (round, bets) =>
    needsPick(round) && bets.some((bet) => bet.spot === round.winningSpot)
      ? round.startedAt + PICK_LEAD_MS + CRAZY_TIMING.pickWindowMs
      : null,
  checkChoice(round, bets, member, choice) {
    if (!backs(round, bets, member)) throw new ApiError('forbidden', 'Only a backer of this bonus picks')
    if (!isValidPick(round.bonus!.kind, choice)) throw new ApiError('bad_request', 'That is not a choice in this bonus')
  },
  settle(round, bets, choices) {
    const winners = settleCrazy(round, bets, choices as Record<string, BonusPick>)
    return { winners, payouts: winners.map(({ userId, amount }) => ({ userId, betKey: round.winningSpot, amount })) }
  },
  reveal: (round) => ({ bonus: round.bonus }),
  result: (round, winners, picks) => ({ ...round, picks, winners }),
  past: (result) => (result as CrazyRound).winningSpot,
})

export function createCrazyTable({ decide = decideCrazy, ...deps }: WheelDeps & { decide?: DecideCrazy }) {
  const wheel = createWheel(rules(decide), deps)
  return {
    ...wheel,
    bet: (userId: string, roundId: string, { spot, amount }: CrazyBetData) => wheel.bet(userId, roundId, spot, amount),
    pick(userId: string, roundId: string, { pick }: CrazyPickData) {
      wheel.choose(userId, roundId, pick)
      return { pick }
    },
    snapshot: async (userId: string) => (await wheel.snapshot(userId)) as CrazyStateMessage,
  }
}

export type CrazyTable = ReturnType<typeof createCrazyTable>

const BetData = z.object({
  spot: z.enum(CRAZY_SPOTS.map((spot) => spot.spot) as [CrazySpot, ...CrazySpot[]]),
  amount: z.int().min(1).max(MAX_BET),
}) satisfies z.ZodType<CrazyBetData>

const PickData = z.object({
  pick: z.union([z.int().min(0), z.enum(['green', 'blue', 'yellow'])]),
}) satisfies z.ZodType<CrazyPickData>

export function registerCrazyTime(intents: Intents, table: CrazyTable) {
  intents.register('CRAZY_BET', {
    data: BetData,
    inRound: true,
    handle: ({ userId, roundId, data }) => table.bet(userId, roundId!, data),
  })
  intents.register('CRAZY_PICK', {
    data: PickData,
    inRound: true,
    handle: async ({ userId, roundId, data }) => table.pick(userId, roundId!, data),
  })
}
