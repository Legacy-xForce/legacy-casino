import { describe, expect, it } from 'vitest'
import { createSeededRng } from '../rng'
import { LIQUIDITY, cost, maxMakerLoss, only, prices, quantitiesForPrices, saleProceeds, sharesForChips, shifted } from './lmsr'
import {
  MARKET_RULES,
  bettors,
  buyBlocker,
  canDispute,
  cancellationDeltas,
  holdings,
  juryFor,
  netSpend,
  remainingLimit,
  settlementPayouts,
  tallyVotes,
  type MarketTrade,
  type TradingMarket,
} from './rules'

const HOUR = 3_600_000
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)

describe('LMSR', () => {
  it('prices sum to one and start equal', () => {
    expect(prices([0, 0, 0, 0])).toEqual([0.25, 0.25, 0.25, 0.25])
    expect(sum(prices([900, 10, 4000]))).toBeCloseTo(1, 12)
  })

  it('stays finite for very large quantities', () => {
    const q = [5_000_000, 4_999_000]
    expect(Number.isFinite(cost(q))).toBe(true)
    expect(sum(prices(q))).toBeCloseTo(1, 12)
    expect(sharesForChips(q, 1, 100)).toBeGreaterThan(100)
    expect(Number.isFinite(sharesForChips([2_000_000, 0], 1, 100))).toBe(true)
  })

  it('moves a yes/no price as documented in PLAN.md', () => {
    for (const [chips, percent, pays] of [
      [50, 53, 96],
      [200, 62, 355],
      [1000, 88, 1395],
    ] as const) {
      const shares = sharesForChips([0, 0], 0, chips)
      expect(Math.round(prices([shares, 0])[0]! * 100)).toBe(percent)
      expect(Math.floor(shares)).toBe(pays)
    }
  })

  it('charges the cost difference for the shares it quotes', () => {
    const q = [300, 0, 120]
    const shares = sharesForChips(q, 2, 250)
    expect(cost(shifted(q, only(2, shares, 3))) - cost(q)).toBeCloseTo(250, 4)
  })

  it('never returns more than was paid on an immediate sale', () => {
    const rng = createSeededRng('round-trips')
    for (let k = 0; k < 2000; k += 1) {
      const q = Array.from({ length: 2 + rng.int(5) }, () => rng.int(3000))
      const i = rng.int(q.length)
      const chips = MARKET_RULES.minTrade + rng.int(990)
      const shares = sharesForChips(q, i, chips)
      const held = only(i, shares, q.length)
      const back = saleProceeds(shifted(q, held), held)
      expect(back).toBeLessThanOrEqual(chips)
      expect(back).toBeGreaterThanOrEqual(chips - 1)
    }
  })

  it('cannot be drained by one trader, and never loses more than b·ln n', () => {
    const rng = createSeededRng('maker-loss')
    for (let market = 0; market < 300; market += 1) {
      const n = 2 + rng.int(5)
      let q = Array<number>(n).fill(0)
      const held = [Array<number>(n).fill(0), Array<number>(n).fill(0), Array<number>(n).fill(0)]
      let collected = 0
      for (let step = 0; step < 40; step += 1) {
        const user = rng.int(held.length)
        const i = rng.int(n)
        if (rng.int(3) > 0 || held[user]![i]! === 0) {
          const chips = 10 + rng.int(500)
          const shares = sharesForChips(q, i, chips)
          q = shifted(q, only(i, shares, n))
          held[user]![i]! += shares
          collected += chips
        } else {
          const shares = rng.int(2) ? held[user]![i]! : held[user]![i]! / 2
          collected -= saleProceeds(q, only(i, shares, n))
          q = shifted(q, only(i, -shares, n))
          held[user]![i]! -= shares
        }
      }
      for (let winner = 0; winner < n; winner += 1) {
        const paid = sum(held.map((shares) => Math.floor(shares[winner]!)))
        expect(paid - collected).toBeLessThanOrEqual(maxMakerLoss(n))
      }
      // Everyone selling out returns no more than the maker took in.
      let left = q
      let refunded = 0
      for (const shares of held) {
        refunded += saleProceeds(left, shares)
        left = shifted(
          left,
          shares.map((value) => -value),
        )
      }
      expect(refunded).toBeLessThanOrEqual(collected)
    }
  })

  it('seeds quantities that reproduce the requested prices', () => {
    const q = quantitiesForPrices([0.18, 0.61, 0.21], 400)
    prices(q).forEach((price, i) => expect(price).toBeCloseTo([0.18, 0.61, 0.21][i]!, 10))
    expect(Math.min(...q)).toBe(400)
  })

  it('keeps the documented worst-case losses', () => {
    expect([2, 3, 4, 6].map((n) => Math.round(maxMakerLoss(n, LIQUIDITY)))).toEqual([485, 769, 970, 1254])
  })
})

const trade = (userId: string, side: 'BUY' | 'SELL', chips: number, shares: number, optionId = 'yes'): MarketTrade => ({
  userId,
  optionId,
  side,
  chips,
  shares,
  at: 0,
})

describe('market rules', () => {
  const now = 100 * HOUR
  const open = (trades: MarketTrade[] = [], createdAt = 0): TradingMarket => ({
    open: true,
    createdAt,
    locksAt: now + HOUR,
    resolverId: 'res',
    excludedIds: ['subject'],
    trades,
  })

  it('refuses the resolver, excluded people and locked markets', () => {
    expect(buyBlocker(open(), 'res', 50, 500, now)).toMatch(/resolve/)
    expect(buyBlocker(open(), 'subject', 50, 500, now)).toMatch(/influence/)
    expect(buyBlocker(open(), 'a', 50, 500, now + 2 * HOUR)).toMatch(/closed/)
    expect(buyBlocker({ ...open(), open: false }, 'a', 50, 500, now)).toMatch(/closed/)
    expect(buyBlocker(open(), 'a', 50, 500, now)).toBeNull()
  })

  it('enforces minimum, whole chips, balance and position limits', () => {
    expect(buyBlocker(open(), 'a', 9, 500, now)).toMatch(/smallest/)
    expect(buyBlocker(open(), 'a', 10.5, 500, now)).toMatch(/whole/)
    expect(buyBlocker(open(), 'a', 50, 40, now)).toMatch(/Not enough/)
    expect(buyBlocker(open([trade('a', 'BUY', 900, 1)]), 'a', 101, 500, now)).toMatch(/100 more/)
    expect(buyBlocker(open([], now - HOUR), 'a', 251, 500, now)).toMatch(/first 12 hours/)
    expect(buyBlocker(open([], now - HOUR), 'a', 250, 500, now)).toBeNull()
  })

  it('frees room by selling, but profit does not raise the limit', () => {
    expect(remainingLimit(0, [trade('a', 'BUY', 800, 900), trade('a', 'SELL', 300, 300)], 'a', now)).toBe(500)
    expect(remainingLimit(0, [trade('a', 'BUY', 100, 200), trade('a', 'SELL', 180, 200)], 'a', now)).toBe(1000)
  })

  it('derives holdings, bettors and payouts from trades', () => {
    const trades = [trade('a', 'BUY', 100, 180.9), trade('a', 'SELL', 30, 50), trade('b', 'BUY', 40, 70, 'no'), trade('c', 'BUY', 20, 30)]
    expect(netSpend(trades, 'a')).toBe(70)
    expect(holdings(trades, 'a').yes).toBeCloseTo(130.9, 6)
    expect(bettors(trades)).toEqual(['a', 'b', 'c'])
    expect(settlementPayouts(trades, 'yes')).toEqual({ a: 130, c: 30 })
    expect(settlementPayouts(trades, 'no')).toEqual({ b: 70 })
  })

  it('reverses cash flows on cancellation, so a cancelled market mints nothing', () => {
    // a buys, b pushes the price up, a sells at a profit.
    const trades = [trade('a', 'BUY', 100, 190), trade('b', 'BUY', 400, 600), trade('a', 'SELL', 140, 190)]
    const deltas = cancellationDeltas(trades, () => 1000)
    expect(deltas).toEqual({ a: -40, b: 400 })
    expect(sum(Object.values(deltas))).toBe(100 + 400 - 140)
    // A spent-out balance is never driven below zero.
    expect(cancellationDeltas(trades, () => 15).a).toBe(-15)
  })

  it('limits disputes to traders and builds the jury', () => {
    const trades = [trade('a', 'BUY', 10, 20), trade('b', 'BUY', 10, 20)]
    expect(canDispute(trades, 'res', 'a')).toBe(true)
    expect(canDispute(trades, 'res', 'c')).toBe(false)
    expect(canDispute(trades, 'a', 'a')).toBe(false)
    expect(juryFor(['a', 'b', 'c', 'd', 'e', 'res'], trades, 'res')).toEqual(['c', 'd', 'e'])
    expect(juryFor(['a', 'b', 'c', 'res'], trades, 'res')).toEqual(['a', 'b', 'c'])
  })

  it('cancels on a tie or too few votes', () => {
    expect(tallyVotes({ a: 'yes', b: 'yes', c: 'no' })).toBe('yes')
    expect(tallyVotes({ a: 'yes', b: 'yes' })).toBeNull()
    expect(tallyVotes({ a: 'yes', b: 'yes', c: 'no', d: 'no' })).toBeNull()
  })
})
