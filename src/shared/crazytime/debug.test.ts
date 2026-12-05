import { describe, expect, it } from 'vitest'
import { CRAZY_SPOTS, TIMING } from './config'
import { forcedPayload } from './debug'
import { isValidPayload, resolveRound } from './resolve'

describe('forced rounds', () => {
  it('land on the chosen spot with a settleable payload', () => {
    for (const { spot } of CRAZY_SPOTS) {
      const payload = forcedPayload({ spot, roundId: `t-${spot}`, now: 100_000 })
      expect(isValidPayload(payload)).toBe(true)
      const round = resolveRound(payload)
      expect(round.winningSpot).toBe(spot)
      expect(round.topSlotApplies).toBe(false)
    }
  })

  it('apply the top slot and join near the end of the spin when asked', () => {
    const payload = forcedPayload({ spot: 'COIN_FLIP', roundId: 't', now: 100_000, topMultiplier: 10, lastMs: 2000 })
    expect(resolveRound(payload).topMultiplier).toBe(10)
    expect(payload.startedAt).toBe(100_000 - (TIMING.spinMs - 2000))
  })

  it('find a re-run for the bonuses that have one', () => {
    const drop = forcedPayload({ spot: 'PACHINKO', roundId: 't', now: 0, rerun: true }).bonus
    const spin = forcedPayload({ spot: 'CRAZY_TIME', roundId: 't', now: 0, rerun: true }).bonus
    expect(drop?.kind === 'PACHINKO' && drop.drops.length).toBeGreaterThan(1)
    expect(spin?.kind === 'CRAZY_TIME' && spin.spins.length).toBeGreaterThan(1)
  })
})
