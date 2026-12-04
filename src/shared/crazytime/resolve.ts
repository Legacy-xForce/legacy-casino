/**
 * The one resolver. The demo spin, the mock realtime feed and (later) the server
 * all build rounds here, so wheel, result and payout cannot disagree.
 */
import { createSeededRng, pick, pickWeighted, type Rng } from '../rng'
import {
  CASH_HUNT_COLUMNS,
  CASH_HUNT_ROWS,
  CRAZY_SPOTS,
  FLAPPER_COLORS,
  isBonusSpot,
  MAX_MULTIPLIER,
  SEGMENT_COUNT,
  spotConfig,
  TIMING,
  TOP_SLOT_MULTIPLIERS,
  TOP_SLOT_SPOTS,
  WHEEL_ORDER,
  WIN_TIERS,
  type CrazyBet,
  type CrazySpot,
} from './config'
import { bonusMultiplier, isValidPick, resolveBonus, type BonusOutcome, type BonusPick } from './bonus'
import { mod, planSpin, type WheelSpin } from './wheel'

export interface TopSlot {
  spot: CrazySpot
  multiplier: number
}

/** What the server publishes when a round starts. */
export interface CrazyRoundPayload {
  roundId: string
  /** Server clock, ms since epoch. Late joiners seek by `now - startedAt`. */
  startedAt: number
  durationMs: number
  /** Index into WHEEL_ORDER. */
  winningSegment: number
  topSlot: TopSlot
  /** Wheel angle at `startedAt`. Defaults to the client's current resting angle. */
  startAngle?: number
  /** Present exactly when the winning segment is a bonus. */
  bonus: BonusOutcome | null
}

export interface CrazyRound extends Omit<CrazyRoundPayload, 'startAngle'> {
  winningSpot: CrazySpot
  /** The top slot spot equals the winning spot. */
  topSlotApplies: boolean
  /** topSlot.multiplier when it applies, else 1. */
  topMultiplier: number
  startAngle: number
  targetAngle: number
}

export function topSlotSpin(rng: Rng): TopSlot {
  return {
    spot: pickWeighted(rng, TOP_SLOT_SPOTS),
    multiplier: pickWeighted(rng, TOP_SLOT_MULTIPLIERS),
  }
}

export function createRoundPayload(
  rng: Rng,
  options: { roundId: string; startedAt: number; durationMs?: number; startAngle?: number },
): CrazyRoundPayload {
  const winningSegment = rng.int(SEGMENT_COUNT)
  const topSlot = topSlotSpin(rng)
  const spot = WHEEL_ORDER[winningSegment]!
  return {
    durationMs: TIMING.spinMs,
    ...options,
    winningSegment,
    topSlot,
    bonus: isBonusSpot(spot) ? resolveBonus(spot, rng, options.roundId) : null,
  }
}

/** Guards the feed: a payload that cannot be settled consistently is dropped. */
export function isValidPayload(payload: CrazyRoundPayload | null | undefined): payload is CrazyRoundPayload {
  if (!payload || typeof payload.roundId !== 'string' || !payload.roundId) return false
  const { winningSegment, durationMs, startedAt, topSlot, bonus } = payload
  if (!Number.isInteger(winningSegment) || winningSegment < 0 || winningSegment >= SEGMENT_COUNT) return false
  if (!Number.isFinite(startedAt) || !(durationMs > 0)) return false
  if (!topSlot || !CRAZY_SPOTS.some((item) => item.spot === topSlot.spot)) return false
  if (!TOP_SLOT_MULTIPLIERS.some(([multiplier]) => multiplier === topSlot.multiplier)) return false
  const spot = WHEEL_ORDER[winningSegment]!
  if (!isBonusSpot(spot)) return !bonus
  if (bonus?.kind !== spot) return false
  if (bonus.kind === 'CASH_HUNT') return bonus.tiles.length === CASH_HUNT_COLUMNS * CASH_HUNT_ROWS
  if (bonus.kind === 'PACHINKO') return bonus.drops.length > 0 && typeof bonus.drops.at(-1)!.hit === 'number'
  if (bonus.kind === 'CRAZY_TIME') return bonus.spins.length > 0 && FLAPPER_COLORS.every((color) => bonus.multipliers[color] > 0)
  return bonus[bonus.winner] > 0
}

export function resolveRound(payload: CrazyRoundPayload, restAngle = 0): CrazyRound {
  const winningSpot = WHEEL_ORDER[payload.winningSegment]!
  const topSlotApplies = payload.topSlot.spot === winningSpot
  const startAngle = payload.startAngle ?? mod(restAngle, 360)
  const spin = planSpin(startAngle, payload.winningSegment, payload.roundId, payload.durationMs)
  return {
    ...payload,
    winningSpot,
    topSlotApplies,
    topMultiplier: topSlotApplies ? payload.topSlot.multiplier : 1,
    startAngle,
    targetAngle: spin.toAngle,
  }
}

export function spinOf(round: CrazyRound): WheelSpin {
  return { fromAngle: round.startAngle, toAngle: round.targetAngle, durationMs: round.durationMs }
}

export function needsPick(round: CrazyRound): boolean {
  return round.bonus?.kind === 'CASH_HUNT' || round.bonus?.kind === 'CRAZY_TIME'
}

/** Chips a winning stake gets back: it pays multiplier:1 and the stake returns. */
export function payoutFor(stake: number, multiplier: number): number {
  return stake * (multiplier + 1)
}

/** Applies the top slot and the cap to a base multiplier. */
export function applyTopSlot(base: number, topMultiplier: number): { multiplier: number; capped: boolean } {
  const raw = base * topMultiplier
  return { multiplier: Math.min(MAX_MULTIPLIER, raw), capped: raw > MAX_MULTIPLIER }
}

/** Win multiplier of the winning spot. Pick bonuses need the pick. */
export function finalMultiplier(round: CrazyRound, choice: BonusPick | null = null): { multiplier: number; capped: boolean } {
  const base = round.bonus ? bonusMultiplier(round.bonus, choice) : spotConfig(round.winningSpot).multiplier
  return applyTopSlot(base, round.topMultiplier)
}

/** The pick made for a backer who did not choose in time. */
export function defaultPick(round: CrazyRound, userId: string): BonusPick | null {
  const rng = createSeededRng(`${round.roundId}:pick:${userId}`)
  if (round.bonus?.kind === 'CASH_HUNT') return rng.int(round.bonus.tiles.length)
  if (round.bonus?.kind === 'CRAZY_TIME') return pick(rng, FLAPPER_COLORS)
  return null
}

export interface Settlement {
  userId: string
  /** That player's own stake on the winning spot. */
  stake: number
  pick: BonusPick | null
  pickedByDefault: boolean
  multiplier: number
  /** Chips returned: the win (stake × multiplier) plus the stake. */
  amount: number
  capped: boolean
}

/** One entry per backer of the winning spot, from that backer's own stake. */
export function settleRound(round: CrazyRound, bets: readonly CrazyBet[], picks: Record<string, BonusPick> = {}): Settlement[] {
  const stakes = new Map<string, number>()
  for (const bet of bets) {
    if (bet.spot === round.winningSpot) stakes.set(bet.userId, (stakes.get(bet.userId) ?? 0) + bet.amount)
  }
  return [...stakes].map(([userId, stake]) => {
    const wanted = picks[userId]
    const chosen = needsPick(round) && isValidPick(round.bonus!.kind, wanted)
    const choice = chosen ? wanted! : defaultPick(round, userId)
    const { multiplier, capped } = finalMultiplier(round, choice)
    return {
      userId,
      stake,
      pick: choice,
      pickedByDefault: needsPick(round) && !chosen,
      multiplier,
      amount: payoutFor(stake, multiplier),
      capped,
    }
  })
}

export function winTier(multiplier: number): 'none' | 'small' | 'big' | 'huge' {
  if (multiplier <= 0) return 'none'
  if (multiplier >= WIN_TIERS.huge) return 'huge'
  return multiplier >= WIN_TIERS.big ? 'big' : 'small'
}
