import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ApiMe } from '@/shared/api'
import { useAccountStore } from './account'
import { useAuthStore } from './auth'
import { useSessionStore } from './session'
import { useStandings } from './useStandings'

vi.mock('@/lib/api/config', () => ({ apiUrl: 'https://api.test', serverAccounts: true }))

/** A casino server with one member, who has not collected today. */
function fakeServer() {
  const me: ApiMe = {
    id: 'sub-ada',
    username: 'ada',
    displayName: 'Ada',
    avatarUrl: null,
    isAdmin: false,
    balance: 500,
    netWorth: 560,
    tableChips: 0,
    streak: 2,
    dailyAvailable: 1200,
    bailoutAvailable: false,
  }
  const calls: string[] = []
  const state = { me, calls, down: false, refuseOnce: false }
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const path = url.replace('https://api.test', '')
    calls.push(`${init.method} ${path} ${(init.headers as Record<string, string>).authorization}`)
    if (state.down) throw new TypeError('fetch failed')
    if (state.refuseOnce) {
      state.refuseOnce = false
      return Response.json({ error: 'unauthorized', message: 'The access token was not accepted' }, { status: 401 })
    }
    if (path === '/api/v1/me') return Response.json(state.me)
    if (path.startsWith('/api/v1/me/ledger')) {
      const entry = { id: 'e1', type: 'DAILY_CLAIM', amount: 500, balanceAfter: 500, referenceType: null, referenceId: null }
      return Response.json({ entries: [{ ...entry, createdAt: '2026-12-04T09:00:00.000Z' }], next: null })
    }
    if (path === '/api/v1/leaderboard') {
      const { id, username, displayName, avatarUrl, netWorth } = state.me
      const bo = { id: 'sub-bo', username: 'bo', displayName: 'Bo', avatarUrl: 'https://auth.test/bo', netWorth: 900, rank: 1 }
      return Response.json({ standings: [bo, { id, username, displayName, avatarUrl, netWorth, rank: 2 }] })
    }
    if (path === '/api/v1/claims/daily') {
      const amount = state.me.dailyAvailable ?? 0
      state.me = { ...state.me, balance: state.me.balance + amount, netWorth: state.me.netWorth + amount, streak: 3, dailyAvailable: null }
      return Response.json({ claimed: amount > 0, amount, balance: state.me.balance, streak: 3 })
    }
    return Response.json({ error: 'not_found', message: 'No such route' }, { status: 404 })
  })
  return state
}

describe('with a casino server', () => {
  let server: ReturnType<typeof fakeServer>
  beforeEach(() => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
    setActivePinia(createPinia())
    server = fakeServer()
    const auth = useAuthStore()
    auth.getAccessToken = async () => 'token'
    auth.refresh = vi.fn(async () => {})
  })
  afterEach(() => vi.unstubAllGlobals())

  it('shows nothing of the mock wallet, then the server’s figures', async () => {
    const session = useSessionStore()
    expect([session.balance, session.netWorth, session.history, session.dailyClaimed]).toEqual([0, 0, [], true])
    await useAccountStore().load()
    expect([session.balance, session.marketValue, session.netWorth]).toEqual([500, 60, 560])
    expect([session.loginStreak, session.dailyClaimed, session.dailyAmount]).toEqual([2, false, 1200])
    expect(session.history.map((entry) => [entry.label, entry.amount])).toEqual([['Daily drop', 500]])
    expect(server.calls[0]).toBe('GET /api/v1/me Bearer token')
  })

  it('lets the server pay the daily drop, once', async () => {
    const session = useSessionStore()
    await useAccountStore().load()
    await Promise.all([session.claimDaily(), session.claimDaily()])
    expect(server.calls.filter((call) => call.startsWith('POST'))).toHaveLength(1)
    expect([session.balance, session.loginStreak, session.dailyClaimed]).toEqual([1700, 3, true])
  })

  it('keeps practice chips apart from the saved balance', async () => {
    const session = useSessionStore()
    const account = useAccountStore()
    await account.load()
    session.applyDelta(-200, 'Crazy Time bet')
    expect([session.balance, session.practice]).toEqual([300, -200])
    await account.load()
    expect([session.balance, session.practice]).toEqual([300, -200])
    session.applyDelta(-1000, 'All of it')
    expect(session.balance).toBe(0)
    expect(account.me!.balance).toBe(500)
  })

  it('keeps the last figures and says so when the server is gone', async () => {
    const session = useSessionStore()
    const account = useAccountStore()
    await account.load()
    server.down = true
    await session.claimDaily()
    expect(account.error).toBe('The casino server isn’t answering.')
    expect([session.balance, session.dailyClaimed]).toEqual([500, false])
    server.down = false
    await account.load()
    expect(account.error).toBeNull()
  })

  it('renews a refused token once and retries', async () => {
    server.refuseOnce = true
    const account = useAccountStore()
    await account.load()
    expect(useAuthStore().refresh).toHaveBeenCalledTimes(1)
    expect(account.me?.balance).toBe(500)
  })

  it('ranks the server’s members, with your own row as you', async () => {
    const session = useSessionStore()
    const standings = useStandings()
    expect(standings.value).toEqual([])
    await useAccountStore().load()
    expect(standings.value.map((row) => [row.rank, row.user.displayName, row.worth, !!row.user.isYou])).toEqual([
      [1, 'Bo', 900, false],
      [2, session.user.displayName, 560, true],
    ])
  })
})
