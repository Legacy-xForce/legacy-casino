import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { YOU } from '@/mock/data'
import type { ApiMe } from '@/shared/api'
import { BlackjackRound } from '@/shared/blackjack/engine'
import type { BlackjackEvent } from '@/shared/blackjack/events'
import type { BlackjackBoard, BlackjackTurn, BlackjackUpdate } from '@/shared/blackjack/live'
import { face, Shoe } from '@/shared/cards'
import type { Watch } from '@/lib/live/client'
import { useAccountStore } from './account'
import { useBlackjackStore } from './blackjack'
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

/** A server table built from the real engine: Ada alone in seat 0, 19 against 17. */
function serverHand() {
  let version = 0
  let steps: BlackjackUpdate['steps'] = []
  let engine: BlackjackRound | null = null
  const board = (bet = 0, seated = true): BlackjackBoard => ({
    roundId: bet ? 'round-1' : null,
    handNo: engine ? 1 : 0,
    phase: engine ? engine.phase : 'WAITING_FOR_BETS',
    seats: Array.from({ length: 5 }, (_, seat) => ({
      seat,
      userId: seat === 0 && seated ? me.id : null,
      connected: seat === 0 && seated,
      stack: 900,
      bet: seat === 0 ? bet : 0,
      playing: seat === 0 && !!engine,
      hands: engine?.handViews(seat) ?? [],
      insurance: 0,
      insuranceDecided: false,
    })),
    dealer: { cards: engine?.dealerView() ?? [], holeRevealed: engine?.holeRevealed ?? false, visibleTotal: 0, soft: false, bust: false },
    shoe: { remaining: 312, size: 312, cutCard: 0 },
  })
  const update = (bet: number, turn: BlackjackTurn | null = null, seated = true): BlackjackUpdate => ({
    version: ++version,
    serverNow: Date.now(),
    steps: steps.splice(0),
    board: board(bet, seated),
    turn,
    closesAt: bet && !engine ? Date.now() + 15_000 : null,
    members: seated ? [me] : [],
  })
  return {
    update,
    deal() {
      const shoe = new Shoe({ decks: 1, stacked: ['Ts', '7d', '9s', 'Tc'].map(face), prefix: 'r' })
      engine = new BlackjackRound({
        roundId: 'round-1',
        handNo: 1,
        shoe,
        seats: [{ seat: 0, bet: 100 }],
        emit: (event: BlackjackEvent) => steps.push({ event, board: board(100) }),
      })
      engine.start()
      const pending = engine.pending()!
      return update(100, {
        seat: 0,
        kind: 'play',
        handId: pending.kind === 'play' ? pending.handId : '',
        handIndex: 0,
        deadline: Date.now() + 15_000,
        legal: ['hit', 'stand', 'double'],
        amount: 0,
        evenMoney: false,
      })
    },
    stand() {
      engine!.act(0, 'stand')
      return update(100)
    },
  }
}

describe('blackjack with a casino server', () => {
  let saved: ApiMe
  let state: BlackjackUpdate
  let server: ReturnType<typeof serverHand>

  const say = (event: string, message: unknown) => (live.watches.at(-1) as Watch).events[event]!(message)

  beforeEach(() => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
    setActivePinia(createPinia())
    saved = me
    server = serverHand()
    state = server.update(0, null, false)
    live.intent.mockReset()
    live.watches.length = 0
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.endsWith('/api/v1/me')) return Response.json(saved)
      if (url.endsWith('/blackjack')) return Response.json(state)
      if (url.includes('/ledger')) return Response.json({ entries: [], next: null })
      return Response.json({ standings: [] })
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  async function connected() {
    const auth = (await import('./auth')).useAuthStore()
    auth.getAccessToken = async () => 'token'
    const table = useBlackjackStore()
    table.connect()
    await vi.waitFor(() => expect(useSessionStore().balance).toBe(1000))
    return table
  }

  it('starts with an empty table and asks the server for a seat', async () => {
    const table = await connected()
    expect([table.occupied, table.yourSeat, table.canBet]).toEqual([0, undefined, false])
    live.intent.mockResolvedValue({})
    table.sit(0)
    expect(live.intent).toHaveBeenCalledWith('BJ_SIT', { seat: 0 }, undefined)
    expect(table.yourSeat).toBeUndefined()
    say('blackjack:update', server.update(0))
    expect(table.yourSeat?.userId).toBe(YOU.id)
    await vi.waitFor(() => expect(table.canBet).toBe(true))
  })

  it('bets, plays its turn through the server, and shows a win only after the settlement', async () => {
    const [table, session] = [await connected(), useSessionStore()]
    say('blackjack:update', server.update(0))
    await vi.waitFor(() => expect(table.canBet).toBe(true))
    saved = { ...me, balance: 900 }
    live.intent.mockResolvedValue({ balance: 900 })
    table.start()
    expect(live.intent).toHaveBeenCalledWith('BJ_BET', { amount: 100 }, undefined)
    say('blackjack:update', server.deal())
    await vi.waitFor(() => expect(table.canAct).toBe(true))
    expect(table.legal).toEqual(['hit', 'stand', 'double'])
    expect(table.countdown).toBe(15)

    let finish = () => {}
    const cards = new Promise<void>((resolve) => (finish = resolve))
    table.channel.attach((event) => (event.type === 'hole-revealed' ? cards : Promise.resolve()))
    live.intent.mockResolvedValue({ balance: 900 })
    table.stand()
    expect(live.intent).toHaveBeenLastCalledWith('BJ_ACT', { move: 'stand' }, 'round-1')
    expect(table.canAct).toBe(false)
    saved = { ...me, balance: 1100 }
    say('blackjack:paid', { roundId: 'round-1', amount: 200, balance: 1100 })
    say('blackjack:update', server.stand())
    await vi.waitFor(() => expect(table.animating).toBe(true))
    expect([session.balance, session.visibleBalance]).toEqual([1100, 900])
    expect(table.snapshot.seats[0]!.stack).toBe(900)
    finish()
    await vi.waitFor(() => expect(table.result).toBe('Win — +100 chips'))
    expect(session.visibleBalance).toBe(1100)
    expect(session.practice).toBe(0)
  })

  it('drops a replayed update, and goes back to the felt when a hand is voided', async () => {
    const table = await connected()
    const seated = server.update(0)
    say('blackjack:update', seated)
    say('blackjack:update', server.deal())
    await vi.waitFor(() => expect(table.canAct).toBe(true))
    say('blackjack:update', seated)
    expect(table.canAct).toBe(true)
    say('blackjack:update', { ...serverHand().update(0), version: 99, voided: true })
    await vi.waitFor(() => expect(table.phase).toBe('WAITING_FOR_BETS'))
    expect(table.problem).toContain('voided')
    expect(table.canAct).toBe(false)
  })

  it('says why a bet was refused and reads the table again', async () => {
    const table = await connected()
    say('blackjack:update', server.update(0))
    await vi.waitFor(() => expect(table.canBet).toBe(true))
    live.intent.mockRejectedValue(new Error('Bets are closed until the next hand'))
    state = { ...serverHand().update(0), version: 7 }
    table.start()
    await vi.waitFor(() => expect(table.problem).toBe('Bets are closed until the next hand'))
    await vi.waitFor(() => expect(table.canBet).toBe(true))
    expect(useAccountStore().me?.balance).toBe(1000)
  })
})
