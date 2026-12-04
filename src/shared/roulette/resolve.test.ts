import { describe, expect, it } from 'vitest'
import { createSeededRng } from '../rng'
import { betByKey, ROULETTE_BETS, WHEEL_ORDER } from './config'
import {
  createRoundPayload,
  isValidPayload,
  resolveRound,
  settleRound,
  winTier,
  yourReturn,
} from './resolve'
import { restingBallAngle, segmentAtAngle } from './wheel'

const straight = (pocket: number | '00') => `STRAIGHT:${pocket}`
const bet = (key: string, amount: number, userId = 'u-you') => ({ key, amount, userId })

describe('roulette resolver', () => {
  it('builds a valid round from a seeded rng and lands on the published pocket', () => {
    const rng = createSeededRng('round-1')
    const payload = createRoundPayload(rng, { roundId: 'R-1', startedAt: 1000 })
    expect(isValidPayload(payload)).toBe(true)
    expect(payload.winningSegment).toBeGreaterThanOrEqual(0)
    expect(payload.winningSegment).toBeLessThan(38)
    const round = resolveRound(payload, 45)
    expect(round.winningPocket).toBe(WHEEL_ORDER[payload.winningSegment])
    expect(segmentAtAngle(round.targetAngle - restingBallAngle(round.roundId))).toBe(payload.winningSegment)
    expect(isValidPayload({ ...payload, winningSegment: 38 })).toBe(false)
    expect(isValidPayload({ ...payload, durationMs: 0 })).toBe(false)
  })

  it('pays straight, split, even money and the first five correctly', () => {
    const round = resolveRound({ roundId: 'R-2', startedAt: 0, durationMs: 100, winningSegment: 0 })
    expect(round.winningPocket).toBe(0)
    const settlements = settleRound(round, [
      bet(straight(0), 100),
      bet('SPLIT:0·00', 100),
      bet('FIVE:0·00·1·2·3', 100),
      bet('EVEN_MONEY:1·3·5·7·9·11·13·15·17·19·21·23·25·27·29·31·33·35', 100), // odd loses on zero
      bet(straight(1), 100),
    ])
    const got = new Map(settlements.map((row) => [row.key, row.payout]))
    expect(got.get(straight(0))).toBe(3600)
    expect(got.get('SPLIT:0·00')).toBe(1800)
    expect(got.get('FIVE:0·00·1·2·3')).toBe(700)
    expect(got.has('EVEN_MONEY:1·3·5·7·9·11·13·15·17·19·21·23·25·27·29·31·33·35')).toBe(false)
    expect(got.has(straight(1))).toBe(false)
    expect(yourReturn(settlements, 'u-you')).toBe(6100)
  })

  it('merges repeated stakes and keeps players separate', () => {
    const round = resolveRound({ roundId: 'R-3', startedAt: 0, durationMs: 100, winningSegment: WHEEL_ORDER.indexOf(17) })
    const settlements = settleRound(round, [
      bet(straight(17), 100),
      bet(straight(17), 50),
      bet(straight(17), 200, 'u-marco'),
    ])
    expect(settlements).toHaveLength(2)
    expect(settlements.find((row) => row.userId === 'u-you')?.stake).toBe(150)
    expect(settlements.find((row) => row.userId === 'u-you')?.payout).toBe(5400)
    expect(settlements.find((row) => row.userId === 'u-marco')?.payout).toBe(7200)
  })

  it('never lets an unknown bet settle or a payout exceed the cap', () => {
    const round = resolveRound({ roundId: 'R-4', startedAt: 0, durationMs: 100, winningSegment: 0 })
    expect(settleRound(round, [bet('NOPE:1', 10)])).toEqual([])
    const huge = settleRound(round, [bet(straight(0), 1000)])
    expect(huge[0]!.multiplier).toBe(36)
    expect(huge[0]!.capped).toBe(false)
  })

  it('covers every pocket with at least one outside bet that wins on it', () => {
    for (const pocket of WHEEL_ORDER) {
      const winners = ROULETTE_BETS.filter((definition) => definition.covers.includes(pocket))
      expect(winners.length).toBeGreaterThan(0)
    }
    expect(betByKey('STRAIGHT:00')?.covers).toEqual(['00'])
  })

  it('ranks win tiers by total return', () => {
    expect(winTier(0)).toBe('none')
    expect(winTier(2)).toBe('small')
    expect(winTier(3)).toBe('big')
    expect(winTier(36)).toBe('huge')
  })
})
