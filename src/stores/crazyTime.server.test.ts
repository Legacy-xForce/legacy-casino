import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getUser, YOU } from '@/mock/data'
import type { ApiMe } from '@/shared/api'
import type { CrazyEvent } from '@/shared/crazytime/events'
import type { CrazyOpenMessage, CrazySpinMessage, CrazyStateMessage } from '@/shared/crazytime/live'
import { createRoundPayload, resolveRound, settleRound, type CrazyRoundPayload } from '@/shared/crazytime/resolve'
import { WHEEL_ORDER, type CrazySpot } from '@/shared/crazytime/config'
import { createSeededRng } from '@/shared/rng'
import type { Watch } from '@/lib/live/client'
import { useAccountStore } from './account'
import { useCrazyTimeStore } from './crazyTime'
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
const bob = { id: 'sub-bob', username: 'bob', displayName: 'Bob', avatarUrl: null }

function landing(spot: CrazySpot, roundId: string, startedAt: number): CrazyRoundPayload {
  for (let n = 0; ; n += 1) {
    const payload = createRoundPayload(createSeededRng(`${spot}-${n}`), { roundId, startedAt, startAngle: 0 })
    if (WHEEL_ORDER[payload.winningSegment] === spot && payload.topSlot.spot !== spot) return payload
  }
}

describe('Crazy Time with a casino server', () => {
  let saved: ApiMe
  let state: CrazyStateMessage

  const say = (event: string, message: unknown) => (live.watches.at(-1) as Watch).events[event]!(message)
  const open = (roundId = 'round-1'): CrazyOpenMessage => ({
    roundId,
    seedHash: 'h',
    closesAt: Date.now() + 15_000,
    serverNow: Date.now(),
    bets: [],
    members: [],
  })
  const ada = { userId: 'sub-ada', spot: 'TEN' as const, amount: 100 }

  function spin(payload: CrazyRoundPayload, extra: Partial<CrazySpinMessage> = {}): CrazySpinMessage {
    const winners = settleRound(resolveRound(payload), [ada])
    return {
      roundId: payload.roundId,
      serverNow: Date.now(),
      payload,
      bets: [ada, { userId: 'sub-bob', spot: 'ONE', amount: 5 }],
      members: [me, bob],
      pickDeadline: null,
      outcome: { roundId: payload.roundId, bonus: payload.bonus, winners, seed: 's' },
      ...extra,
    }
  }

  beforeEach(async () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
    setActivePinia(createPinia())
    saved = me
    state = { serverNow: Date.now(), nextOpensAt: null, open: null, spin: null, pick: null, history: ['ONE'] }
    live.intent.mockReset()
    live.watches.length = 0
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.endsWith('/api/v1/me')) return Response.json(saved)
      if (url.endsWith('/crazy-time')) return Response.json(state)
      if (url.includes('/ledger')) return Response.json({ entries: [], next: null })
      return Response.json({ standings: [] })
    })
    const auth = (await import('./auth')).useAuthStore()
    auth.getAccessToken = async () => 'token'
  })
  afterEach(() => vi.unstubAllGlobals())

  async function connected() {
    const game = useCrazyTimeStore()
    game.connect()
    await vi.waitFor(() => expect(game.history).toEqual(['ONE']))
    return game
  }

  it('starts with an empty felt and nothing to bet on until the server opens a round', async () => {
    const game = await connected()
    expect([game.bets, game.bettingOpen]).toEqual([[], false])
    expect(game.placeBet('TEN', 100)).toBe(false)
    await expect(game.spinNow()).resolves.toBe(false)
    say('crazy:open', open())
    expect([game.bettingOpen, game.roundId]).toEqual([true, 'round-1'])
    game.tick()
    expect(game.countdown).toBe(15)
  })

  it('sends a bet for the open round and shows the felt the server reports', async () => {
    const game = await connected()
    say('crazy:open', open())
    saved = { ...me, balance: 900 }
    live.intent.mockResolvedValue({ balance: 900 })
    expect(game.placeBet('TEN', 100)).toBe(true)
    await vi.waitFor(() => expect(useSessionStore().balance).toBe(900))
    expect(live.intent).toHaveBeenCalledWith('CRAZY_BET', { spot: 'TEN', amount: 100 }, 'round-1')
    say('crazy:bets', { roundId: 'round-1', bets: [ada, { userId: 'sub-bob', spot: 'ONE', amount: 5 }], members: [me, bob] })
    expect(game.bets.map((bet) => bet.userId)).toEqual([YOU.id, 'sub-bob'])
    expect(getUser('sub-bob')?.displayName).toBe('Bob')
    expect(game.yourTotalBet).toBe(100)
  })

  it('shows a win only once the wheel has', async () => {
    const [game, session] = [await connected(), useSessionStore()]
    await useAccountStore().refresh()
    saved = { ...me, balance: 900 }
    await useAccountStore().refresh()
    say('crazy:open', open())
    let finish = () => {}
    const wheel = new Promise<void>((resolve) => (finish = resolve))
    const detach = game.channel.attach((event: CrazyEvent) => (event.type === 'spin' ? wheel : Promise.resolve()))

    saved = { ...me, balance: 2000 }
    say('crazy:paid', { roundId: 'round-1', amount: 1100, balance: 2000 })
    say('crazy:spin', spin(landing('TEN', 'round-1', Date.now())))
    await vi.waitFor(() => expect(game.phase).toBe('spinning'))
    expect([session.balance, session.visibleBalance, game.bettingOpen]).toEqual([2000, 900, false])
    // The next round may open before this one has been watched.
    say('crazy:open', open('round-2'))
    expect(game.roundId).toBe('round-1')

    finish()
    await vi.waitFor(() => expect(game.roundId).toBe('round-2'))
    expect(session.visibleBalance).toBe(2000)
    expect(game.lastResult).toMatchObject({ winningSpot: 'TEN', won: 1100, stake: 100 })
    expect(session.practice).toBe(0)
    expect([game.bettingOpen, game.bets]).toEqual([true, []])
    detach()
  })

  it('waits for the server to end the pick window, and sends the choice', async () => {
    const game = await connected()
    say('crazy:open', open())
    const payload = landing('CASH_HUNT', 'round-1', Date.now())
    const hidden = { ...payload, bonus: null }
    const stake = { userId: 'sub-ada', spot: 'CASH_HUNT' as const, amount: 10 }
    live.intent.mockResolvedValue({})
    say('crazy:spin', spin(hidden, { bets: [stake], pickDeadline: Date.now() + 60_000, outcome: null }))
    await vi.waitFor(() => expect(game.pick?.open).toBe(true))
    expect(game.snapshot.bonus).toBeNull()
    expect(game.choosePick(5)).toBe(true)
    expect(live.intent).toHaveBeenCalledWith('CRAZY_PICK', { pick: 5 }, 'round-1')
    game.lockPick()
    await vi.waitFor(() => expect(game.pick?.open).toBe(false))
    expect(game.phase).toBe('bonus-pick')

    const winners = settleRound(resolveRound(payload), [stake], { 'sub-ada': 5 })
    say('crazy:outcome', { roundId: 'round-1', bonus: payload.bonus, winners, seed: 's' })
    await vi.waitFor(() => expect(game.phase).toBe('betting'))
    expect(game.lastResult).toMatchObject({ pick: 5, pickedByDefault: false, won: winners[0]!.amount })
  })

  it('goes back to the felt when a round is voided', async () => {
    const game = await connected()
    say('crazy:open', open())
    const payload = { ...landing('CASH_HUNT', 'round-1', Date.now()), bonus: null }
    say('crazy:spin', spin(payload, { outcome: null }))
    await vi.waitFor(() => expect(game.phase).not.toBe('betting'))
    say('crazy:void', { roundId: 'round-1' })
    await vi.waitFor(() => expect(game.phase).toBe('betting'))
    expect(game.problem).toContain('voided')
    expect(game.lastResult).toBeNull()
  })

  it('picks up a round that is open when it arrives', async () => {
    state = { ...state, open: open('round-9') }
    const game = useCrazyTimeStore()
    game.connect()
    await vi.waitFor(() => expect(game.roundId).toBe('round-9'))
    expect(game.bettingOpen).toBe(true)
  })
})
