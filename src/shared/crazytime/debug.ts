/**
 * Rounds with a chosen result, for the development debug panel. Built by the real
 * resolver, so what is animated and paid is exactly what such a round would be.
 */
import { createSeededRng, type Rng } from '../rng'
import { TIMING, TOP_SLOT_MULTIPLIERS, WHEEL_ORDER, type CrazySpot } from './config'
import { createRoundPayload, type CrazyRoundPayload } from './resolve'

export interface ForcedRound {
  spot: CrazySpot
  roundId: string
  now: number
  /** Make the top slot hit this spot with this multiplier. */
  topMultiplier?: number
  /** Pachinko and Crazy Time: look for an outcome with at least one DOUBLE / re-drop. */
  rerun?: boolean
  /** Join the spin this close to its end instead of watching all of it. */
  lastMs?: number
}

export const DEBUG_TOP_MULTIPLIERS: readonly number[] = TOP_SLOT_MULTIPLIERS.map(([multiplier]) => multiplier)

const reruns = ({ bonus }: CrazyRoundPayload) =>
  (bonus?.kind === 'PACHINKO' && bonus.drops.length > 1) || (bonus?.kind === 'CRAZY_TIME' && bonus.spins.length > 1)

export function forcedPayload(options: ForcedRound): CrazyRoundPayload {
  const { spot, roundId, now, topMultiplier, rerun, lastMs } = options
  const startedAt = now - (lastMs === undefined ? 0 : Math.max(0, TIMING.spinMs - lastMs))
  const canRerun = spot === 'PACHINKO' || spot === 'CRAZY_TIME'
  let payload!: CrazyRoundPayload
  for (let attempt = 0; attempt < 500; attempt += 1) {
    // The bonus is seeded by the round id too, so each attempt needs its own.
    const id = attempt ? `${roundId}.${attempt}` : roundId
    const seeded = createSeededRng(id)
    let first = true
    // The resolver's first draw is the winning segment.
    const rng: Rng = { next: seeded.next, int: (max) => (first ? ((first = false), WHEEL_ORDER.indexOf(spot)) : seeded.int(max)) }
    payload = createRoundPayload(rng, { roundId: id, startedAt })
    if (!rerun || !canRerun || reruns(payload)) break
  }
  if (topMultiplier !== undefined) payload.topSlot = { spot, multiplier: topMultiplier }
  else if (payload.topSlot.spot === spot) payload.topSlot = { ...payload.topSlot, spot: spot === 'ONE' ? 'TWO' : 'ONE' }
  return payload
}
