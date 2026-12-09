import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { YOU, displayName } from '@/mock/data'
import type { ApiMe } from '@/shared/api'
import type { ApiMarket, MarketsMessage } from '@/shared/markets/live'
import type { Watch } from '@/lib/live/client'
import { useMarketsStore } from './markets'
import { useSessionStore } from './session'

vi.mock('@/lib/api/config', () => ({ apiUrl: 'https://api.test', serverAccounts: true }))

const live = vi.hoisted(() => ({ intent: vi.fn(), watches: [] as unknown[] }))
vi.mock('@/lib/live/client', () => ({
  createLiveClient: () => ({
    intent: live.intent,
    watch(watch: Watch) {
      live.watches.push(watch)
      queueMicrotask(() => watch.connected())
      return () => {}
    },
    close: () => {},
  }),
}))

const me: ApiMe = {
  id: 'sub-ada',
  username: 'ada',
  displayName: 'Ada',
  avatarUrl: null,
  isAdmin: false,
  balance: 800,
  netWorth: 995,
  tableChips: 0,
  streak: 1,
  dailyAvailable: null,
  bailoutAvailable: false,
}
const ruth = { id: 'sub-ruth', username: 'ruth', displayName: 'Ruth', avatarUrl: null }

const HOUR = 3_600_000
/** A server clock an hour ahead of this one. */
const serverNow = () => Date.now() + HOUR

const market = (): ApiMarket => ({
  id: 'm1',
  question: 'Will it rain?',
  status: 'OPEN',
  creatorId: ruth.id,
  resolverId: ruth.id,
  excludedIds: [],
  options: [
    { id: 'yes', label: 'Yes', shares: 346.5, price: 0.62, history: [0.5, 0.62] },
    { id: 'no', label: 'No', shares: 0, price: 0.38, history: [0.5, 0.38] },
  ],
  createdAt: serverNow() - 24 * HOUR,
  locksAt: serverNow() + 24 * HOUR,
  settlesAt: null,
  voteEndsAt: null,
  resolvedAt: null,
  declaredBy: null,
  resolutionNote: null,
  winningOptionId: null,
  volume: 200,
  trades: [{ optionId: 'yes', side: 'BUY', chips: 200, shares: 346.5, at: serverNow() - HOUR }],
  declarerId: ruth.id,
  canDeclare: false,
  canDispute: false,
  disputedBy: [],
  jury: [],
  yourVote: null,
  voteCount: 0,
  comments: [{ id: 'c1', userId: ruth.id, body: 'Clouds.', createdAt: serverNow() }],
})

describe('markets with a casino server', () => {
  let markets: ApiMarket[]

  beforeEach(() => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
    setActivePinia(createPinia())
    markets = [market()]
    live.intent.mockReset()
    live.watches.length = 0
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.endsWith('/api/v1/me')) return Response.json(me)
      if (url.endsWith('/api/v1/markets'))
        return Response.json({ serverNow: serverNow(), markets, members: [me, ruth] } satisfies MarketsMessage)
      if (url.includes('/ledger')) return Response.json({ entries: [], next: null })
      return Response.json({ standings: [] })
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  async function connected() {
    const auth = (await import('./auth')).useAuthStore()
    auth.getAccessToken = async () => 'token'
    const store = useMarketsStore()
    expect([store.markets, store.loaded]).toEqual([[], false])
    store.connect()
    await vi.waitFor(() => expect(store.loaded).toBe(true))
    await vi.waitFor(() => expect(useSessionStore().balance).toBe(800))
    return store
  }

  it('shows the server’s markets, with members by account and times on this clock', async () => {
    const store = await connected()
    const [shown] = store.markets
    expect(displayName(shown!.resolverId)).toBe('Ruth')
    expect(shown!.trades).toMatchObject([{ userId: YOU.id, chips: 200 }])
    expect(Math.abs(shown!.locksAt - (Date.now() + 24 * HOUR))).toBeLessThan(5_000)
    expect(store.positionCount).toBe(1)
    expect(store.positionValue).toBeGreaterThan(190)
    // Net worth is the server's figure, not this store's sum.
    expect(useSessionStore().netWorth).toBe(995)
  })

  it('asks the server to trade, for no fewer shares than quoted, and says why it was refused', async () => {
    const store = await connected()
    live.intent.mockResolvedValue({ balance: 750 })
    expect(await store.bet('m1', 'no', 50)).toBeNull()
    const [type, data] = live.intent.mock.calls[0]!
    expect(type).toBe('MARKET_BUY')
    expect(data).toMatchObject({ marketId: 'm1', optionId: 'no', chips: 50 })
    expect(data.minShares).toBeGreaterThan(50)
    live.intent.mockRejectedValue(new Error('The odds moved; check the new quote'))
    expect(await store.sellPosition('m1', 'yes', 1)).toBe('The odds moved; check the new quote')
    expect(await store.bet('m1', 'no', 5_000)).toContain('add')
    expect(live.intent).toHaveBeenCalledTimes(2)
  })

  it('names others by their account when creating, and reads again when told of a change', async () => {
    const store = await connected()
    live.intent.mockResolvedValue({ marketId: 'm2' })
    await store.createMarket({ question: 'Who wins?', options: ['Red', 'Blue'], lockDays: 2, resolverId: ruth.id, excludedIds: [YOU.id] })
    expect(live.intent).toHaveBeenCalledWith(
      'MARKET_CREATE',
      { question: 'Who wins?', options: ['Red', 'Blue'], lockDays: 2, resolverId: ruth.id, excludedIds: [me.id] },
      undefined,
    )
    markets = [{ ...market(), status: 'DISPUTED', jury: [me.id], voteCount: 2, yourVote: 'no', declaredBy: ruth.id }]
    ;(live.watches.at(-1) as Watch).events['markets:changed']!({ marketId: 'm1' })
    await vi.waitFor(() => expect(store.markets[0]!.status).toBe('DISPUTED'))
    const [shown] = store.markets
    expect([store.jury(shown!), store.voteCount(shown!), shown!.votes]).toEqual([[YOU.id], 2, { [YOU.id]: 'no' }])
  })
})
