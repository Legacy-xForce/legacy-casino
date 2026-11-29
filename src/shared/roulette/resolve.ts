/**
 * The single resolver: a demo spin, the mock realtime feed and (later) the server
 * all build and settle rounds here, so the pocket, the wheel and the payout cannot
 * disagree. The client decides nothing that the server will not decide later.
 */
import type { Rng } from '../rng'
import {
  betByKey,
  MAX_PAYOUT_MULTIPLIER,
  SEGMENT_COUNT,
  TIMING,
  WHEEL_ORDER,
  WIN_TIERS,
  type Pocket,
  type RouletteBet,
} from './config'
import { mod, planSpin, type WheelSpin } from './wheel'

/** What the server publishes when a round starts. `winningSegment` is hidden until reveal. */
export interface RouletteRoundPayload {
  roundId: string
  /** Server clock, ms since epoch; late joiners seek by `now - startedAt`. */
  startedAt: number
  durationMs: number
  /** Index into WHEEL_ORDER. */
  winningSegment: number
  /** Wheel angle at `startedAt`; defaults to the client's resting angle. */
  startAngle?: number
}

export interface RouletteRound extends Omit<RouletteRoundPayload, 'startAngle'> {
  winningPocket: Pocket
  startAngle: number
  targetAngle: number
}

export function createRoundPayload(
  rng: Rng,
  options: { roundId: string; startedAt: number; durationMs?: number; startAngle?: number },
): RouletteRoundPayload {
  return {
    durationMs: TIMING.spinMs,
    ...options,
    winningSegment: rng.int(SEGMENT_COUNT),
  }
}

/** Drops payloads that could not be settled consistently. */
export function isValidPayload(payload: RouletteRoundPayload | null | undefined): payload is RouletteRoundPayload {
  if (!payload || typeof payload.roundId !== 'string' || !payload.roundId) return false
  const { winningSegment, startedAt, durationMs, startAngle } = payload
  if (!Number.isInteger(winningSegment) || winningSegment < 0 || winningSegment >= SEGMENT_COUNT) return false
  if (!Number.isFinite(startedAt) || !(durationMs > 0)) return false
  if (startAngle !== undefined && !Number.isFinite(startAngle)) return false
  return true
}

export function resolveRound(payload: RouletteRoundPayload, restAngle = 0): RouletteRound {
  const startAngle = payload.startAngle ?? mod(restAngle, 360)
  const spin = planSpin(startAngle, payload.winningSegment, payload.roundId, payload.durationMs)
  return {
    ...payload,
    winningPocket: WHEEL_ORDER[payload.winningSegment]!,
    startAngle,
    targetAngle: spin.toAngle,
  }
}

export function spinOf(round: RouletteRound): WheelSpin {
  return { fromAngle: round.startAngle, toAngle: round.targetAngle, durationMs: round.durationMs }
}

export interface RouletteSettlement {
  userId: string
  key: string
  /** That player's own stake on this bet. */
  stake: number
  /** Total chips returned: stake x totalReturn. */
  payout: number
  /** payout - stake. */
  profit: number
  /** Total return multiplier (36 for a straight up, 2 for red/black). */
  multiplier: number
  capped: boolean
}

/**
 * One entry per winning (player, bet) pair. A bet covering the pocket returns
 * `stake x totalReturn`; everything else returns nothing. The ledger-level cap is
 * applied here too, so a future bet cannot silently bypass it.
 */
export function settleRound(round: RouletteRound, bets: readonly RouletteBet[]): RouletteSettlement[] {
  const stakes = new Map<string, number>()
  for (const bet of bets) {
    const id = `${bet.userId}|${bet.key}`
    stakes.set(id, (stakes.get(id) ?? 0) + bet.amount)
  }
  const out: RouletteSettlement[] = []
  for (const [id, stake] of stakes) {
    const [userId, ...rest] = id.split('|')
    const key = rest.join('|')
    const definition = betByKey(key)
    if (!definition || !definition.covers.includes(round.winningPocket)) continue
    const raw = stake * definition.totalReturn
    const payout = Math.min(stake * MAX_PAYOUT_MULTIPLIER, raw)
    out.push({
      userId: userId!,
      key,
      stake,
      payout,
      profit: payout - stake,
      multiplier: definition.totalReturn,
      capped: raw > payout,
    })
  }
  return out
}

/** Your net chips returned across all of your winning bets. */
export function yourReturn(settlements: readonly RouletteSettlement[], userId: string): number {
  return settlements.reduce((sum, row) => sum + (row.userId === userId ? row.payout : 0), 0)
}

export function winTier(multiplier: number): 'none' | 'small' | 'big' | 'huge' {
  if (multiplier <= 0) return 'none'
  if (multiplier >= WIN_TIERS.huge) return 'huge'
  return multiplier >= WIN_TIERS.big ? 'big' : 'small'
}
