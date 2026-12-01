import { describe, expect, it } from 'vitest'
import { createSeededRng } from '../rng'
import { bonusMultiplier, resolveBonus, type BonusPick } from './bonus'
import { CRAZY_SPOTS, type BonusKind } from './config'
import { baseDistribution, spotReturns } from './rtp'

const mean = (spot: Parameters<typeof baseDistribution>[0]) =>
  [...baseDistribution(spot)].reduce((sum, [value, p]) => sum + value * p, 0)

describe('return per spot', () => {
  it('has distributions that sum to one', () => {
    for (const { spot } of CRAZY_SPOTS) {
      expect([...baseDistribution(spot).values()].reduce((sum, p) => sum + p, 0)).toBeCloseTo(1, 9)
    }
  })

  /**
   * PLAN.md §7.2 asks for 96-97% on every spot, but its own wheel counts and bonus
   * tables cannot give that (Crazy Time stays below 38% even with a 50× top slot on
   * every match). These are the exact current values, pinned so that any table
   * change is deliberate. The tables need a product decision.
   */
  it('matches the pinned exact values', () => {
    const returns = Object.fromEntries(spotReturns().map(({ spot, rtp }) => [spot, Number(rtp.toFixed(4))]))
    expect(returns).toEqual({
      ONE: 0.9848,
      TWO: 0.9382,
      FIVE: 0.9792,
      TEN: 0.9569,
      COIN_FLIP: 0.6744,
      CASH_HUNT: 0.6799,
      PACHINKO: 0.9838,
      CRAZY_TIME: 0.2097,
    })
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
