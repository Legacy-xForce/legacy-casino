import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MOCK_MARKETS } from '@/mock/markets'
import { MARKET_RULES, holdings, buyBlocker, resolverAt, type MarketTrade } from '@/shared/markets/rules'
import { trading, useMarketsStore } from './markets'
import { useSessionStore } from './session'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })

describe('mock markets', () => {
  it('only contain trades the rules would have allowed', () => {
    for (const market of MOCK_MARKETS) {
      const before: MarketTrade[] = []
      for (const trade of market.trades) {
        const view = { ...trading(market), open: true, locksAt: trade.at + 1, trades: before }
        if (trade.side === 'BUY') {
          expect(buyBlocker(view, trade.userId, trade.chips, Infinity, trade.at), `${market.id} ${trade.userId}`).toBeNull()
        } else {
          expect(trade.shares).toBeLessThanOrEqual((holdings(before, trade.userId)[trade.optionId] ?? 0) + 1e-6)
        }
        before.push(trade)
      }
      expect(market.options.reduce((sum, option) => sum + option.price, 0)).toBeCloseTo(1, 9)
    }
  })
})

describe('markets store', () => {
  beforeEach(() => setActivePinia(createPinia()))

  const newMarket = { question: 'Will it snow?', options: ['Yes', 'No'], lockDays: 1, resolverId: 'u-marco', excludedIds: [] }

  it('charges a bet, moves the odds and never raises net worth', () => {
    const store = useMarketsStore()
    const session = useSessionStore()
    const { balance, netWorth } = session
    const price = store.byId('m2')!.options[0]!.price
    expect(store.bet('m2', 'm2a', 200)).toBeNull()
    expect(session.balance).toBe(balance - 200)
    expect(store.byId('m2')!.options[0]!.price).toBeGreaterThan(price)
    expect(session.netWorth).toBeLessThanOrEqual(netWorth)
    expect(session.netWorth).toBeGreaterThanOrEqual(netWorth - 2)
  })

  it('returns no more than was bet when selling straight away', () => {
    const store = useMarketsStore()
    const session = useSessionStore()
    const { balance } = session
    store.bet('m2', 'm2a', 250)
    expect(store.sellPosition('m2', 'm2a', 0.5)).toBeNull()
    expect(store.sellPosition('m2', 'm2a', 1)).toBeNull()
    expect(session.balance).toBeLessThanOrEqual(balance)
    expect(session.balance).toBeGreaterThanOrEqual(balance - 2)
    expect(store.sellPosition('m2', 'm2a', 1)).toMatch(/nothing/)
  })

  it('refuses a locked market without moving chips', () => {
    const store = useMarketsStore()
    const session = useSessionStore()
    const { balance } = session
    expect(store.bet('m4', 'm4a', 50)).toMatch(/closed/)
    expect(store.sellPosition('m4', 'm4a')).toMatch(/closed/)
    expect(session.balance).toBe(balance)
  })

  it('limits open markets per creator and bars an excluded resolver', () => {
    const store = useMarketsStore()
    expect(store.createMarket({ ...newMarket, excludedIds: ['u-marco'] })).toMatch(/resolver/)
    expect(store.createMarket(newMarket, 1)).toBeNull()
    expect(store.createMarket(newMarket, 2)).toBeNull()
    expect(store.createMarket(newMarket, 3)).toMatch(/already/)
  })

  it('pays one chip per winning share once the dispute window ends', () => {
    const store = useMarketsStore()
    const session = useSessionStore()
    const now = Date.now()
    expect(store.declare('m4', 'm4a', 'Elia topped the board.', now)).toBeNull()
    const { balance } = session
    const owed = Math.floor(holdings(store.byId('m4')!.trades, 'u-you').m4a!)
    store.advance(now + 60_000)
    expect(session.balance).toBe(balance)
    store.advance(now + 13 * 3_600_000)
    expect(store.byId('m4')!.status).toBe('RESOLVED')
    expect(session.balance).toBe(balance + owed)
    store.finalise('m4')
    expect(session.balance).toBe(balance + owed)
  })

  it('cancels and returns stakes when fewer than three people bet', () => {
    const store = useMarketsStore()
    const session = useSessionStore()
    store.createMarket(newMarket, 10)
    const market = store.byId('m-10')!
    const { balance } = session
    expect(store.bet(market.id, market.options[0]!.id, 100, 20)).toBeNull()
    expect(store.declare(market.id, market.options[0]!.id, 'Snowed.', 30)).toBeNull()
    expect(market.status).toBe('CANCELLED')
    expect(session.balance).toBe(balance)
    expect(session.marketValue).toBeGreaterThan(0)
  })

  it('goes to a vote after two bettors flag it', () => {
    const store = useMarketsStore()
    const market = store.byId('m5')!
    store.flag('m5', 'u-tom')
    expect(market.disputedBy).toEqual([])
    store.flag('m5', 'u-you')
    store.flag('m5', 'u-you')
    store.flag('m5', 'u-davide')
    expect(market.status).toBe('DISPUTED')
    const jurors = store.jury(market)
    expect(jurors).not.toContain('u-giulia')
    expect(jurors).not.toContain('u-you')
    for (const id of jurors.slice(0, 3)) store.vote('m5', 'm5b', id)
    store.closeVote('m5')
    expect(market.status).toBe('RESOLVED')
    expect(market.winningOptionId).toBe('m5b')
  })
})

describe('an abandoned market', () => {
  beforeEach(() => setActivePinia(createPinia()))

  const idle = MARKET_RULES.resolverIdleMs
  const base = { resolverId: 'u-marco', creatorId: 'u-giulia', excludedIds: [] as string[], trades: [] as MarketTrade[], locksAt: 0 }

  it('stays with the resolver for 48 hours after betting closes', () => {
    expect(resolverAt(base, 'u-admin', idle - 1)).toBe('u-marco')
    expect(resolverAt(base, 'u-admin', idle)).toBe('u-giulia')
  })

  it('goes to the admin when the creator traded, is excluded or is the resolver', () => {
    const traded = [{ userId: 'u-giulia', optionId: 'a', side: 'BUY' as const, chips: 10, shares: 15, at: 0 }]
    expect(resolverAt({ ...base, trades: traded }, 'u-admin', idle)).toBe('u-admin')
    expect(resolverAt({ ...base, excludedIds: ['u-giulia'] }, 'u-admin', idle)).toBe('u-admin')
    expect(resolverAt({ ...base, creatorId: 'u-marco' }, 'u-admin', idle)).toBe('u-admin')
  })

  it('refuses a declaration from anyone but whoever holds it, and keeps the photo', () => {
    const store = useMarketsStore()
    const market = store.byId('m2')!
    const late = market.locksAt + idle
    const holder = store.resolverOf(market, late)
    expect(holder).not.toBe(market.resolverId)
    expect(store.declare('m2', 'm2a', 'Seen it', late, { by: market.resolverId })).toMatch(/can declare/)
    expect(store.declare('m2', 'm2a', 'Seen it', late, { by: holder, photo: 'blob:proof' })).toBeNull()
    if (market.status === 'PENDING_SETTLEMENT') {
      expect(market.resolutionPhoto).toBe('blob:proof')
      expect(market.declaredBy).toBe(holder)
      expect(store.jury(market)).not.toContain(holder)
    }
  })
})
