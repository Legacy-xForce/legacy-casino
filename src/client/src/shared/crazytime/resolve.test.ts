import { describe, expect, it } from 'vitest'
import { createSeededRng, type Rng } from '../rng'
import {
  bonusMultiplier,
  resolveCashHunt,
  resolveCoinFlip,
  resolveCrazyWheel,
  resolvePachinko,
  type CrazyWheelOutcome,
  type PachinkoOutcome,
} from './bonus'
import {
  CASH_HUNT_TILES,
  COIN_SIDE_TABLE,
  CRAZY_MAX_RESPINS,
  CRAZY_WHEEL_ORDER,
  FLAPPER_COLORS,
  FLAPPER_OFFSETS,
  isBonusSpot,
  MAX_MULTIPLIER,
  PACHINKO_BOARD,
  PACHINKO_MAX_REDROPS,
  spotConfig,
  TOP_SLOT_MULTIPLIERS,
  WHEEL_ORDER,
  type CrazyBet,
} from './config'
import { createCrazyFeed } from './feed'
import {
  applyTopSlot,
  createRoundPayload,
  defaultPick,
  finalMultiplier,
  isValidPayload,
  resolveRound,
  settleRound,
  spinOf,
  type CrazyRoundPayload,
  payoutFor,
} from './resolve'
import { segmentAtAngle, segmentAtFlapper, wheelAngle } from './wheel'

/** An rng that always picks the option `choose` returns. */
const rigged = (choose: (max: number, call: number) => number): Rng => {
  let call = 0
  return { next: () => 0, int: (max) => choose(max, call++) }
}

/** A payload from the real resolver whose first draw, the segment, is fixed. */
const payloadFor = (winningSegment: number): CrazyRoundPayload => {
  const seeded = createSeededRng(`segment-${winningSegment}`)
  const rng = rigged((max, call) => (call === 0 ? winningSegment : seeded.int(max)))
  return createRoundPayload(rng, { roundId: `r-${winningSegment}`, startedAt: 1000 })
}

describe('resolver', () => {
  it('lands the wheel on the announced winner for all 54 segments', () => {
    for (let k = 0; k < 54; k += 1) {
      const payload = payloadFor(k)
      const round = resolveRound(payload, 200)
      expect(isValidPayload(payload)).toBe(true)
      expect(round.winningSpot).toBe(WHEEL_ORDER[k])
      expect(segmentAtAngle(round.targetAngle)).toBe(k)
      expect(segmentAtAngle(wheelAngle(spinOf(round), round.durationMs))).toBe(k)
      expect(round.bonus?.kind ?? null).toBe(isBonusSpot(round.winningSpot) ? round.winningSpot : null)
    }
  })

  it('also does so for every round the mock feed publishes', () => {
    const feed = createCrazyFeed(createSeededRng('feed'))
    const seen = new Set<number>()
    for (let i = 0; i < 2000; i += 1) {
      const payload = feed(i)
      expect(isValidPayload(payload)).toBe(true)
      const round = resolveRound(payload, i * 13)
      expect(segmentAtAngle(round.targetAngle)).toBe(payload.winningSegment)
      seen.add(payload.winningSegment)
    }
    expect(seen.size).toBe(54)
  })

  it('honours a published start angle', () => {
    const payload = { ...payloadFor(3), startAngle: 77 }
    expect(resolveRound(payload, 200).startAngle).toBe(77)
    expect(resolveRound(payload, 200)).toEqual(resolveRound(payload, 10))
  })

  it('draws every top slot multiplier and spot', () => {
    const feed = createCrazyFeed(createSeededRng('top'))
    const multipliers = new Set<number>()
    const spots = new Set<string>()
    for (let i = 0; i < 5000; i += 1) {
      const { topSlot } = feed(i)
      multipliers.add(topSlot.multiplier)
      spots.add(topSlot.spot)
    }
    expect(multipliers.size).toBe(TOP_SLOT_MULTIPLIERS.length)
    expect(spots.size).toBe(8)
  })

  it('rejects inconsistent payloads', () => {
    const number = payloadFor(0)
    const bonus = payloadFor(WHEEL_ORDER.indexOf('CASH_HUNT'))
    expect(isValidPayload({ ...number, winningSegment: 54 })).toBe(false)
    expect(isValidPayload({ ...number, topSlot: { spot: 'ONE', multiplier: 6 } })).toBe(false)
    expect(isValidPayload({ ...number, bonus: bonus.bonus })).toBe(false)
    expect(isValidPayload({ ...bonus, bonus: null })).toBe(false)
    expect(isValidPayload({ ...bonus, winningSegment: WHEEL_ORDER.indexOf('PACHINKO') })).toBe(false)
  })
})

describe('settlement', () => {
  const ten = WHEEL_ORDER.indexOf('TEN')
  const bets: CrazyBet[] = [
    { spot: 'TEN', userId: 'a', amount: 100 },
    { spot: 'TEN', userId: 'b', amount: 640 },
    { spot: 'TEN', userId: 'a', amount: 20 },
    { spot: 'ONE', userId: 'c', amount: 500 },
  ]

  it('pays each backer only their own stake', () => {
    const round = resolveRound({ ...payloadFor(ten), topSlot: { spot: 'ONE', multiplier: 5 } })
    expect(settleRound(round, bets).map(({ userId, stake, amount }) => ({ userId, stake, amount }))).toEqual([
      { userId: 'a', stake: 120, amount: 1320 },
      { userId: 'b', stake: 640, amount: 7040 },
    ])
  })

  it('applies the top slot only when its spot matches the result', () => {
    const matched = resolveRound({ ...payloadFor(ten), topSlot: { spot: 'TEN', multiplier: 50 } })
    expect(matched.topSlotApplies).toBe(true)
    expect(finalMultiplier(matched)).toEqual({ multiplier: 500, capped: false })
    const missed = resolveRound({ ...payloadFor(ten), topSlot: { spot: 'FIVE', multiplier: 50 } })
    expect(missed.topMultiplier).toBe(1)
    expect(finalMultiplier(missed).multiplier).toBe(spotConfig('TEN').multiplier)
  })

  it('caps bonus results at the game ceiling', () => {
    const segment = WHEEL_ORDER.indexOf('CASH_HUNT')
    const round = resolveRound({ ...payloadFor(segment), topSlot: { spot: 'CASH_HUNT', multiplier: 50 } })
    const tiles = round.bonus?.kind === 'CASH_HUNT' ? round.bonus.tiles : []
    const best = tiles.indexOf(200)
    const [winner] = settleRound(round, [{ spot: 'CASH_HUNT', userId: 'a', amount: 10 }], { a: best })
    // 50x top slot on the 200 tile: 10,000× total, under the 20,000× ceiling.
    expect(winner).toMatchObject({ multiplier: 10_000, amount: 100_010, capped: false, pickedByDefault: false })
    // Anything past the ceiling is held there.
    expect(applyTopSlot(1500, 50)).toEqual({ multiplier: MAX_MULTIPLIER, capped: true })
  })

  it('draws a stable default pick for anyone who did not choose, or chose nonsense', () => {
    for (const spot of ['CASH_HUNT', 'CRAZY_TIME'] as const) {
      const round = resolveRound(payloadFor(WHEEL_ORDER.indexOf(spot)))
      const stake: CrazyBet[] = [{ spot, userId: 'a', amount: 10 }]
      const [first] = settleRound(round, stake)
      const [junk] = settleRound(round, stake, { a: 9999 })
      expect(first!.pickedByDefault).toBe(true)
      expect(first).toEqual(junk)
      expect(first!.pick).toBe(defaultPick(round, 'a'))
      expect(first!.amount).toBe(payoutFor(10, finalMultiplier(round, first!.pick).multiplier))
    }
  })
})

describe('coin flip', () => {
  it('can land either side, each showing a value from the table', () => {
    const values = COIN_SIDE_TABLE.map(([value]) => value)
    for (const side of [0, 1]) {
      const outcome = resolveCoinFlip(rigged((max) => (max === 2 ? side : 0)))
      expect(outcome.winner).toBe(side === 0 ? 'red' : 'blue')
      expect(bonusMultiplier(outcome, null)).toBe(outcome[outcome.winner])
    }
    const rng = createSeededRng('coin')
    const seen = new Set<number>()
    for (let i = 0; i < 3000; i += 1) {
      const outcome = resolveCoinFlip(rng)
      seen.add(outcome.red)
      seen.add(outcome.blue)
    }
    expect([...seen].sort((a, b) => a - b)).toEqual(values)
  })
})

describe('cash hunt', () => {
  it('shuffles exactly the 108 tiles and pays the picked one', () => {
    const outcome = resolveCashHunt(createSeededRng('hunt'))
    expect(outcome.tiles).toHaveLength(108)
    for (const [value, count] of CASH_HUNT_TILES) expect(outcome.tiles.filter((tile) => tile === value)).toHaveLength(count)
    outcome.tiles.forEach((value, tile) => expect(bonusMultiplier(outcome, tile)).toBe(value))
    expect(() => bonusMultiplier(outcome, 108)).toThrow()
    expect(resolveCashHunt(createSeededRng('hunt2')).tiles).not.toEqual(outcome.tiles)
  })
})

describe('pachinko', () => {
  const check = (outcome: PachinkoOutcome) => {
    expect(outcome.drops.length).toBeLessThanOrEqual(1 + PACHINKO_MAX_REDROPS)
    let board = PACHINKO_BOARD.slice()
    outcome.drops.forEach((drop, i) => {
      expect(drop.index).toBe(i)
      expect(drop.board).toEqual(board)
      expect(drop.hit).toBe(board[drop.pocket])
      const doubled = board.map((value) => (typeof value === 'number' ? Math.min(MAX_MULTIPLIER, value * 2) : value))
      board = drop.hit === 'DOUBLE' ? doubled : board
      expect(drop.nextBoard).toEqual(board)
      expect(typeof drop.hit === 'number').toBe(i === outcome.drops.length - 1)
    })
    expect(outcome.multiplier).toBe(outcome.drops.at(-1)!.hit)
    expect(outcome.multiplier).toBeLessThanOrEqual(MAX_MULTIPLIER)
  }

  it('lands every bucket', () => {
    PACHINKO_BOARD.forEach((value, pocket) => {
      // First draw picks the bucket; every later draw takes option 0 (a number).
      const outcome = resolvePachinko(rigged((_, call) => (call === 0 ? pocket : 0)))
      expect(outcome.drops[0]!.pocket).toBe(pocket)
      expect(outcome.drops[0]!.hit).toBe(value)
      check(outcome)
    })
  })

  it('re-drops after DOUBLE and BONUS, at most 10 times, never above the cap', () => {
    for (const special of ['DOUBLE', 'BONUS'] as const) {
      const pocket = PACHINKO_BOARD.indexOf(special)
      // Keep asking for the special bucket; on the forced last drop pick the first number.
      const outcome = resolvePachinko(rigged((max) => (max === PACHINKO_BOARD.length ? pocket : 0)))
      check(outcome)
      expect(outcome.drops).toHaveLength(11)
      expect(outcome.drops.slice(0, 10).every((drop) => drop.hit === special)).toBe(true)
      // Ten doublings multiply the first bucket by 1,024, still under the cap.
      expect(outcome.multiplier).toBe((PACHINKO_BOARD[0] as number) * (special === 'DOUBLE' ? 1024 : 1))
    }
  })

  it('stays consistent over many rounds', () => {
    const rng = createSeededRng('pachinko')
    for (let i = 0; i < 3000; i += 1) check(resolvePachinko(rng))
  })
})

describe('crazy time wheel', () => {
  const check = (outcome: CrazyWheelOutcome) => {
    expect(outcome.spins.length).toBeLessThanOrEqual(1 + CRAZY_MAX_RESPINS)
    const factor = { green: 1, blue: 1, yellow: 1 }
    const done: Record<string, number> = {}
    outcome.spins.forEach((spin) => {
      for (const color of FLAPPER_COLORS) {
        const read = spin.reads[color]
        // What the picture shows is what is paid.
        expect(segmentAtFlapper(wheelAngle(spin.spin, spin.spin.durationMs), FLAPPER_OFFSETS[color])).toBe(read.segment)
        expect(read.value).toBe(CRAZY_WHEEL_ORDER[read.segment])
        if (color in done) {
          expect(read.status).toBe('done')
          continue
        }
        expect(read.factorBefore).toBe(factor[color])
        if (typeof read.value === 'number') done[color] = Math.min(MAX_MULTIPLIER, read.value * factor[color])
        else {
          factor[color] *= read.value === 'DOUBLE' ? 2 : 3
          if (factor[color] >= MAX_MULTIPLIER) done[color] = MAX_MULTIPLIER
        }
        expect(read.status).toBe(color in done ? 'settled' : 'respin')
        expect(read.multiplier).toBe(done[color] ?? null)
      }
    })
    expect(outcome.multipliers).toEqual(done)
  }

  it('lands every position with all three flappers reading it', () => {
    for (let position = 0; position < 54; position += 1) {
      const outcome = resolveCrazyWheel(
        rigged((_, call) => (call === 0 ? position : 0)),
        `p${position}`,
      )
      expect(outcome.spins[0]!.position).toBe(position)
      check(outcome)
    }
  })

  it('re-spins on DOUBLE and TRIPLE with the factor applied, and stops by the cap', () => {
    const triple = CRAZY_WHEEL_ORDER.indexOf('TRIPLE')
    const outcome = resolveCrazyWheel(
      rigged((max) => (max === 54 ? triple : 0)),
      'triple',
    )
    check(outcome)
    expect(outcome.spins.length).toBeGreaterThan(1)
    expect(outcome.multipliers.blue).toBe(MAX_MULTIPLIER)
  })

  it('stays consistent over many rounds', () => {
    const rng = createSeededRng('flappers')
    let respins = 0
    for (let i = 0; i < 3000; i += 1) {
      const outcome = resolveCrazyWheel(rng, `c${i}`)
      respins += outcome.spins.length - 1
      check(outcome)
    }
    expect(respins).toBeGreaterThan(0)
  })
})
