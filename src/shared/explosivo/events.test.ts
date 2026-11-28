import { describe, expect, it } from 'vitest'
import { createSeededRng } from '../rng'
import { roundEvents } from './events'
import { spin } from './spin'

describe('round events', () => {
  it('follow SPIN_START (CASCADE WILD? DROP)* FREE_SPINS? RESULT per spin, carrying ids and chips', () => {
    let features = 0
    for (let i = 0; i < 3000; i += 1) {
      const round = spin(createSeededRng(`events-${i}`), { bet: 200 })
      const events = roundEvents(round, 1234)
      const grammar = events
        .map((event) => ({ SPIN_START: 'S', CASCADE: 'C', WILD: 'W', DROP: 'D', FREE_SPINS: 'F', RESULT: 'R' })[event.type])
        .join('')
      expect(grammar).toMatch(/^(S(CW?D)*F?R)+$/)
      expect(events.every((event) => event.roundId === round.roundId && event.startedAt === 1234)).toBe(true)
      const results = events.filter((event) => event.type === 'RESULT')
      expect(results).toHaveLength(round.spins.length)
      expect(results.map((event) => event.roundComplete)).toEqual(round.spins.map((_, k) => k === round.spins.length - 1))
      const last = results.at(-1)!
      expect(last.roundWin).toBe(round.win)
      expect(last.tier).toBe(round.tier)
      const cascadeTotal = events.reduce((sum, event) => sum + (event.type === 'CASCADE' ? event.win : 0), 0)
      expect(cascadeTotal).toBe(round.win)
      const starts = events.filter((event) => event.type === 'SPIN_START')
      expect(starts[0]!.cost).toBe(round.cost)
      expect(starts.slice(1).every((event) => event.cost === 0 && event.free)).toBe(true)
      if (round.freeSpins) features += 1
    }
    expect(features).toBeGreaterThan(0)
  })
})
