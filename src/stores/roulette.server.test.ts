import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { YOU } from '@/mock/data'
import type { ApiMe } from '@/shared/api'
import { straightKey, WHEEL_ORDER, type RouletteBet } from '@/shared/roulette/config'
import type { RouletteEvent } from '@/shared/roulette/events'
import type { RouletteOpenMessage, RouletteSpinMessage, RouletteStateMessage } from '@/shared/roulette/live'
import { resolveRound, settleRound, type RouletteRoundPayload } from '@/shared/roulette/resolve'
import type { Watch } from '@/lib/live/client'
import { useAccountStore } from './account'
import { useRouletteStore } from './roulette'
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
  balance: 1000,
  netWorth: 1000,
  tableChips: 0,
  streak: 1,
  dailyAvailable: null,
  bailoutAvailable: false,
}
const ada: RouletteBet = { userId: 'sub-ada', key: straightKey(17), amount: 10 }

describe('roulette with a casino server', () => {
  let saved: ApiMe
  let state: RouletteStateMessage

  const say = (event: string, message: unknown) => (live.watches.at(-1) as Watch).events[event]!(message)
  const open = (roundId = 'round-1'): RouletteOpenMessage => ({
    roundId,
    seedHash: 'h',
    closesAt: Date.now() + 20_000,
    serverNow: Date.now(),
    bets: [],
    members: [],
  })

  function spin(roundId: string, startedAt = Date.now()): RouletteSpinMessage {
    const payload: RouletteRoundPayload = { roundId, startedAt, durationMs: 6500, startAngle: 0, winningSegment: WHEEL_ORDER.indexOf(17) }
    const winners = settleRound(resolveRound(payload), [ada])
    return {
      roundId,
      serverNow: Date.now(),
      payload,
      bets: [ada],
      members: [me],
      pickDeadline: null,
      outcome: { roundId, winners, seed: 's' },
    }
  }

  beforeEach(async () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
    setActivePinia(createPinia())
    saved = me
    state = { serverNow: Date.now(), nextOpensAt: null, open: null, spin: null, history: ['00'] }
    live.intent.mockReset()
    live.watches.length = 0
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.endsWith('/api/v1/me')) return Response.json(saved)
      if (url.endsWith('/roulette')) return Response.json(state)
      if (url.includes('/ledger')) return Response.json({ entries: [], next: null })
      return Response.json({ standings: [] })
    })
    const auth = (await import('./auth')).useAuthStore()
    auth.getAccessToken = async () => 'token'
  })
  afterEach(() => vi.unstubAllGlobals())

  async function connected() {
    const game = useRouletteStore()
    game.connect()
    await vi.waitFor(() => expect(game.history).toEqual(['00']))
    return game
  }

  it('takes bets only on a round the server opened, and sends them there', async () => {
    const game = await connected()
    expect([game.bets, game.bettingOpen, game.placeBet(ada.key, 10)]).toEqual([[], false, false])
    await expect(game.spinNow()).resolves.toBe(false)
    say('roulette:open', open())
    saved = { ...me, balance: 990 }
    live.intent.mockResolvedValue({ balance: 990 })
    expect(game.placeBet(ada.key, 10)).toBe(true)
    await vi.waitFor(() => expect(useSessionStore().balance).toBe(990))
    expect(live.intent).toHaveBeenCalledWith('ROULETTE_BET', { key: ada.key, amount: 10 }, 'round-1')
    say('roulette:bets', { roundId: 'round-1', bets: [ada], members: [me] })
    expect(game.bets).toEqual([{ ...ada, userId: YOU.id }])
  })

  it('shows a win only once the ball has landed, then opens the round that was waiting', async () => {
    const [game, session] = [await connected(), useSessionStore()]
    saved = { ...me, balance: 990 }
    await useAccountStore().refresh()
    say('roulette:open', open())
    let finish = () => {}
    const ball = new Promise<void>((resolve) => (finish = resolve))
    const detach = game.channel.attach((event: RouletteEvent) => (event.type === 'spin' ? ball : Promise.resolve()))

    saved = { ...me, balance: 1350 }
    say('roulette:paid', { roundId: 'round-1', amount: 360, balance: 1350 })
    say('roulette:spin', spin('round-1'))
    await vi.waitFor(() => expect(game.phase).toBe('spinning'))
    expect([session.balance, session.visibleBalance, game.bettingOpen]).toEqual([1350, 990, false])
    say('roulette:open', open('round-2'))
    expect(game.roundId).toBe('round-1')

    finish()
    await vi.waitFor(() => expect(game.roundId).toBe('round-2'))
    expect(session.visibleBalance).toBe(1350)
    expect(game.lastResult).toMatchObject({ winningPocket: 17, won: 360, stake: 10, multiplier: 36 })
    expect([session.practice, game.bettingOpen, game.bets]).toEqual([0, true, []])
    detach()
  })

  it('shows a spin still turning when it arrives, and not one that has landed', async () => {
    state = { ...state, spin: spin('round-5', Date.now() - 60_000) }
    const game = await connected()
    expect([game.phase, game.roundId, game.lastResult]).toEqual(['betting', '', null])
    state = { ...state, spin: spin('round-6', Date.now() - 1000), history: ['00'] }
    let finish = () => {}
    const ball = new Promise<void>((resolve) => (finish = resolve))
    const detach = game.channel.attach(() => ball)
    // The server has already paid; this browser was not there to be told.
    saved = { ...me, balance: 1350 }
    ;(live.watches.at(-1) as Watch).connected()
    await vi.waitFor(() => expect(game.roundId).toBe('round-6'))
    await vi.waitFor(() => expect(useSessionStore().balance).toBe(1350))
    expect(useSessionStore().visibleBalance).toBe(990)
    finish()
    await vi.waitFor(() => expect(game.lastResult).toMatchObject({ winningPocket: 17, won: 360 }))
    detach()
  })
})
