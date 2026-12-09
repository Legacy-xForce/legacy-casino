import { describe, expect, it } from 'vitest'
import { createSeededRng } from '../rng'
import { ROULETTE_BETS, SEGMENT_COUNT, WHEEL_ORDER } from './config'
import { betReturns, expectedReturn, FIRST_FIVE_RTP, STANDARD_RTP } from './rtp'
import { createRoundPayload, resolveRound, settleRound } from './resolve'

describe('roulette payout table', () => {
  it('defines every legal bet exactly once', () => {
    expect(ROULETTE_BETS.length).toBe(158)
    const count = (kind: string) => ROULETTE_BETS.filter((bet) => bet.kind === kind).length
    // American felt: 62 splits (57 between numbers, 5 touching a zero), 11 six lines.
    expect(count('SPLIT')).toBe(62)
    expect(count('LINE')).toBe(11)
    expect(new Set(ROULETTE_BETS.map((bet) => bet.key)).size).toBe(ROULETTE_BETS.length)
    for (const bet of ROULETTE_BETS) {
      expect(bet.covers.length).toBeGreaterThan(0)
      expect(new Set(bet.covers).size).toBe(bet.covers.length)
      for (const pocket of bet.covers) expect(WHEEL_ORDER).toContain(pocket)
    }
  })

  it('returns 36/38 on every bet except the first five', () => {
    for (const bet of ROULETTE_BETS) {
      const expected = bet.kind === 'FIVE' ? FIRST_FIVE_RTP : STANDARD_RTP
      expect(expectedReturn(bet), bet.key).toBeCloseTo(expected, 12)
      expect(bet.kind === 'FIVE' ? expectedReturn(bet) : 1 - expectedReturn(bet)).toBeGreaterThan(0)
    }
    expect(STANDARD_RTP).toBeCloseTo(0.9473684210526315, 12)
    expect(FIRST_FIVE_RTP).toBeCloseTo(0.9210526315789473, 12)
  })

  it('exhaustively pays exactly the table total on each pocket for a full felt', () => {
    const outcomes = ROULETTE_BETS.map((definition) => ({ key: definition.key, userId: 'u-you', amount: 1 }))
    for (let segment = 0; segment < SEGMENT_COUNT; segment += 1) {
      const round = resolveRound({ roundId: `RTP-${segment}`, startedAt: 0, durationMs: 100, winningSegment: segment })
      const paid = settleRound(round, outcomes)
      const total = paid.reduce((sum, row) => sum + row.payout, 0)
      const expected = ROULETTE_BETS.filter((bet) => bet.covers.includes(round.winningPocket)).reduce(
        (sum, bet) => sum + bet.totalReturn,
        0,
      )
      expect(total, String(round.winningPocket)).toBe(expected)
    }
  })

  it('pays what the table says over a seeded simulation', () => {
    const rng = createSeededRng('roulette-rtp-sim')
    const returns = betReturns()
    const fullFeltRtp = returns.reduce((sum, row) => sum + row.rtp, 0) / returns.length
    const outcomes = ROULETTE_BETS.map((definition) => ({ key: definition.key, userId: 'u-you', amount: 1 }))
    const runs = 4000
    let returned = 0
    for (let i = 0; i < runs; i += 1) {
      const round = resolveRound(createRoundPayload(rng, { roundId: `SIM-${i}`, startedAt: 0 }), 0)
      returned += settleRound(round, outcomes).reduce((sum, row) => sum + row.payout, 0)
    }
    expect(returned / (runs * ROULETTE_BETS.length)).toBeCloseTo(fullFeltRtp, 2)
    expect(returns).toHaveLength(ROULETTE_BETS.length)
  }, 30_000)
})
