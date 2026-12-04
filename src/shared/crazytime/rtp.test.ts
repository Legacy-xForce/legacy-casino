import { describe, expect, it } from 'vitest'
import { createSeededRng } from '../rng'
import { bonusMultiplier, resolveBonus, type BonusPick } from './bonus'
import { CRAZY_SPOTS, TOP_SLOT_SPOTS, type BonusKind } from './config'
import { topSlotSpin } from './resolve'
import { baseDistribution, spotReturns } from './rtp'

const mean = (spot: Parameters<typeof baseDistribution>[0]) =>
  [...baseDistribution(spot)].reduce((sum, [value, p]) => sum + value * p, 0)

describe('return per spot', () => {
  it('has distributions that sum to one', () => {
    for (const { spot } of CRAZY_SPOTS) {
      expect([...baseDistribution(spot).values()].reduce((sum, p) => sum + p, 0)).toBeCloseTo(1, 9)
    }
  })

  it('keeps every spot inside the 96-97% contract (PLAN.md §7.2)', () => {
    for (const { spot, rtp } of spotReturns()) {
      expect(rtp, spot).toBeGreaterThanOrEqual(0.96)
      expect(rtp, spot).toBeLessThanOrEqual(0.97)
    }
  })

  /** Pinned so that any table change is deliberate. */
  it('matches the pinned exact values', () => {
    const returns = Object.fromEntries(spotReturns().map(({ spot, rtp }) => [spot, Number(rtp.toFixed(4))]))
    expect(returns).toEqual({
      ONE: 0.9647,
      TWO: 0.965,
      FIVE: 0.9642,
      TEN: 0.9666,
      COIN_FLIP: 0.9643,
      CASH_HUNT: 0.9646,
      PACHINKO: 0.9666,
      CRAZY_TIME: 0.9636,
    })
  })

  it('draws the top slot spot from its own reel weights', () => {
    expect(TOP_SLOT_SPOTS.map(([spot]) => spot)).toEqual(CRAZY_SPOTS.map(({ spot }) => spot))
    expect(TOP_SLOT_SPOTS.reduce((sum, [, weight]) => sum + weight, 0)).toBe(1000)
    const rng = createSeededRng('top-slot-reel')
    const seen: Partial<Record<string, number>> = {}
    for (let i = 0; i < 100_000; i += 1) {
      const { spot } = topSlotSpin(rng)
      seen[spot] = (seen[spot] ?? 0) + 1
    }
    for (const [spot, weight] of TOP_SLOT_SPOTS) expect(Math.abs((seen[spot] ?? 0) / 100_000 - weight / 1000), spot).toBeLessThan(0.006)
  })

  it('never returns more than it takes on any spot', () => {
    for (const { rtp } of spotReturns()) expect(rtp).toBeLessThan(1)
  })

  it('is what the resolvers actually produce (seeded simulation)', () => {
    const picks: Record<BonusKind, BonusPick | null> = { COIN_FLIP: null, CASH_HUNT: 17, PACHINKO: null, CRAZY_TIME: 'green' }
    // Allowed error is about four standard errors for each bonus.
    const tolerance: Record<BonusKind, number> = { COIN_FLIP: 0.03, CASH_HUNT: 0.05, PACHINKO: 0.05, CRAZY_TIME: 0.04 }
    for (const kind of Object.keys(picks) as BonusKind[]) {
      const rng = createSeededRng(`sim-${kind}`)
      const runs = 60_000
      let total = 0
      for (let i = 0; i < runs; i += 1) total += bonusMultiplier(resolveBonus(kind, rng, `r${i}`), picks[kind])
      expect(Math.abs(total / runs / mean(kind) - 1), kind).toBeLessThan(tolerance[kind])
    }
  }, 60_000)
})
