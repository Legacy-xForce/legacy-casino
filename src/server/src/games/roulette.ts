/** American roulette on the shared wheel (`wheel.ts`, PLAN.md §7.6). Settled as the wheel starts to turn. */
import { z } from '@hono/zod-openapi'
import { ApiError } from '../errors.ts'
import type { Intents } from '../live/intents.ts'
import { roundRng } from '../rng.ts'
import {
  betExists,
  createRoulettePayload,
  resolveRoulette,
  ROULETTE_MAX_BET,
  ROULETTE_MIN_BET,
  ROULETTE_TIMING,
  settleRoulette,
  type Pocket,
  type RouletteBet,
  type RouletteBetData,
  type RouletteRound,
  type RouletteRoundPayload,
  type RouletteSettlement,
  type RouletteStateMessage,
} from '../shared.ts'
import { createWheel, type WheelDeps, type WheelRules } from './wheel.ts'

export type DecideRoulette = (seed: string, roundId: string, options: { startedAt: number; startAngle: number }) => RouletteRoundPayload

/** The round a seed decides. */
export const decideRoulette: DecideRoulette = (seed, roundId, options) =>
  createRoulettePayload(roundRng(seed, roundId), { ...options, roundId })

const rules = (
  decide: DecideRoulette,
): WheelRules<RouletteBet, RouletteRound, RouletteRoundPayload, RouletteSettlement, object, Pocket> => ({
  game: 'ROULETTE',
  name: 'roulette',
  bettingMs: ROULETTE_TIMING.bettingSeconds * 1000,
  maxPerBet: ROULETTE_MAX_BET,
  stake: (userId, key, amount) => ({ userId, key, amount }),
  decide: (seed, roundId, options) => resolveRoulette(decide(seed, roundId, options)),
  restAngle: (round) => ((round.targetAngle % 360) + 360) % 360,
  payload: ({ roundId, winningSegment, startedAt, durationMs, startAngle }) => ({
    roundId,
    winningSegment,
    startedAt,
    durationMs,
    startAngle,
  }),
  deadline: () => null,
  checkChoice() {
    throw new ApiError('bad_request', 'Roulette has nothing to choose')
  },
  settle(round, bets) {
    const winners = settleRoulette(round, bets)
    return { winners, payouts: winners.map(({ userId, key, payout }) => ({ userId, betKey: key, amount: payout })) }
  },
  reveal: () => ({}),
  result: (round, winners) => ({ ...round, winners }),
  past: (result) => (result as RouletteRound).winningPocket,
})

export function createRouletteTable({ decide = decideRoulette, ...deps }: WheelDeps & { decide?: DecideRoulette }) {
  const wheel = createWheel(rules(decide), deps)
  return {
    ...wheel,
    bet: (userId: string, roundId: string, { key, amount }: RouletteBetData) => wheel.bet(userId, roundId, key, amount),
    snapshot: async (userId: string): Promise<RouletteStateMessage> => {
      const { pick: _, ...state } = await wheel.snapshot(userId)
      return state as RouletteStateMessage
    },
  }
}

export type RouletteTable = ReturnType<typeof createRouletteTable>

const BetData = z.object({
  key: z.string().max(60).refine(betExists, 'not a bet on this felt'),
  amount: z.int().min(ROULETTE_MIN_BET).max(ROULETTE_MAX_BET),
}) satisfies z.ZodType<RouletteBetData>

export function registerRoulette(intents: Intents, table: RouletteTable) {
  intents.register('ROULETTE_BET', {
    data: BetData,
    inRound: true,
    handle: ({ userId, roundId, data }) => table.bet(userId, roundId!, data),
  })
}
