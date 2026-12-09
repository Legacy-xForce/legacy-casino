import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { YOU } from '@/mock/data'
import type { ApiMe } from '@/shared/api'
import { face, isHidden, Shoe } from '@/shared/cards'
import { PokerHand, redactEvent, visibleHole } from '@/shared/poker/engine'
import type { PokerEvent } from '@/shared/poker/events'
import type { PokerBoard, PokerStateMessage, PokerTurn, PokerUpdate } from '@/shared/poker/live'
import type { Watch } from '@/lib/live/client'
import { useAccountStore } from './account'
import { usePokerStore } from './poker'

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
  netWorth: 2000,
  tableChips: 1000,
  streak: 1,
  dailyAvailable: null,
  bailoutAvailable: false,
}
const bo = { id: 'sub-bo', username: 'bo', displayName: 'Bo', avatarUrl: null }

/** A server table built from the real engine: Bo on the button, Ada in the big blind. */
function serverTable() {
  let version = 0
  let steps: PokerUpdate['steps'] = []
  let engine: PokerHand | null = null
  const players = [me.id, bo.id]
  const board = (): PokerBoard => ({
    tableId: 't1',
    tableName: 'Table 1',
    handId: engine ? 'hand-1' : '',
    handNo: engine ? 1 : 0,
    phase: engine ? 'PREFLOP' : 'WAITING',
    button: 1,
    board: [],
    seats: Array.from({ length: 10 }, (_, seat) => {
      const player = engine?.player(seat)
      return {
        seat,
        userId: players[seat] ?? null,
        stack: player?.stack ?? (players[seat] ? 1000 : 0),
        committed: player?.committed ?? 0,
        inHand: !!player,
        folded: player?.folded ?? false,
        allIn: false,
        cards: player ? visibleHole(player, undefined) : [],
        won: engine?.done ? (player?.won ?? 0) : 0,
        sittingOut: false,
        leaving: false,
        connected: !!players[seat],
      }
    }),
    pots: [],
    potTotal: engine?.potTotal ?? 0,
    winningIds: [],
  })
  const turn = (): PokerTurn | null => {
    const legal = engine?.legal()
    return legal ? { seat: legal.seat, deadline: Date.now() + 15_000, timeoutMs: 15_000, legal } : null
  }
  const update = (): PokerUpdate => ({
    tableId: 't1',
    version: ++version,
    serverNow: Date.now(),
    steps: steps.splice(0),
    board: board(),
    turn: turn(),
    members: [me, bo],
  })
  return {
    update,
    deal() {
      engine = new PokerHand({
        handId: 'hand-1',
        handNo: 1,
        seats: [
          { seat: 0, stack: 1000 },
          { seat: 1, stack: 1000 },
        ],
        button: 1,
        smallBlind: 5,
        bigBlind: 10,
        shoe: new Shoe({ stacked: ['Ks', 'As', 'Kh', 'Ah'].map(face), prefix: 'h' }),
        emit: (event: PokerEvent) => steps.push({ event: redactEvent(event, undefined), board: board() }),
      })
      engine.start()
      return { hole: engine.player(0)!.hole, update: update() }
    },
    act(seat: number, action: 'call' | 'fold', to?: number) {
      engine!.act(seat, action, to)
      return update()
    },
  }
}

describe('poker with a casino server', () => {
  let state: PokerStateMessage
  let server: ReturnType<typeof serverTable>

  const say = (event: string, message: unknown) => (live.watches.at(-1) as Watch).events[event]!(message)
  const settle = () => vi.advanceTimersByTimeAsync(0)

  beforeEach(async () => {
    vi.useFakeTimers()
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
    vi.stubGlobal('document', { documentElement: { dataset: {} } })
    setActivePinia(createPinia())
    server = serverTable()
    state = { serverNow: Date.now(), tables: [server.update()], holes: [] }
    live.intent.mockReset()
    live.watches.length = 0
    vi.stubGlobal('fetch', async (url: string) => {
      const path = new URL(url).pathname
      const body =
        path === '/api/v1/me'
          ? me
          : path === '/api/v1/me/ledger'
            ? { entries: [] }
            : path === '/api/v1/leaderboard'
              ? { standings: [] }
              : state
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    })
    const auth = (await import('./auth')).useAuthStore()
    auth.getAccessToken = async () => 'token'
    await useAccountStore().load()
    usePokerStore().connect()
    await settle()
  })
  afterEach(() => {
    usePokerStore().disconnect()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('shows your own cards from the private message, and nobody else’s', async () => {
    const game = usePokerStore()
    const seen: PokerEvent[] = []
    game.channel.attach(async (event) => void seen.push(event))
    expect(game.yourSeat).toMatchObject({ seat: 0, userId: YOU.id })
    const { hole, update } = server.deal()
    say('poker:hole', { tableId: 't1', handId: 'hand-1', cards: hole })
    say('poker:update', update)
    await settle()
    expect(game.yourHole).toEqual(hole.map(({ id, rank, suit }) => ({ id, rank, suit })))
    expect(game.snapshot.seats[1]!.cards.every(isHidden)).toBe(true)
    const dealt = seen.flatMap((event) => (event.type === 'hole-dealt' ? [[event.seat, isHidden(event.card)]] : []))
    expect(dealt.filter(([seat]) => seat === 0).every(([, hidden]) => !hidden)).toBe(true)
    expect(dealt.filter(([seat]) => seat === 1).every(([, hidden]) => hidden)).toBe(true)
  })

  it('offers your move once the cards are down, and sends it inside the hand', async () => {
    const game = usePokerStore()
    const { update } = server.deal()
    say('poker:update', update)
    await settle()
    expect(game.yourTurn).toBe(false)
    say('poker:update', server.act(1, 'call'))
    await settle()
    expect(game.yourTurn).toBe(true)
    expect(game.countdown).toBe(15)
    live.intent.mockResolvedValue({})
    expect(game.act('FOLD')).toBe(true)
    expect(game.yourTurn).toBe(false)
    expect(live.intent).toHaveBeenCalledWith('POKER_ACT', { tableId: 't1', action: 'fold' }, 'hand-1')
    say('poker:update', server.act(0, 'fold'))
    await settle()
    expect(game.snapshot.result).toBe('Bo won 20')
  })

  it('buys in with an intent and follows the chips', async () => {
    const game = usePokerStore()
    live.intent.mockResolvedValue({ tableId: 't1', balance: 0 })
    game.buyIn = 5000
    expect(game.buyInAmount).toBe(1000)
    game.createTable()
    await settle()
    expect(live.intent).toHaveBeenCalledWith('POKER_JOIN', { buyIn: 1000, fresh: true }, undefined)
    say('poker:chips', { tableId: 't1', balance: 2000 })
    expect(game.snapshot.result).toContain('back in your balance')
  })

  it('says why a move was refused', async () => {
    const game = usePokerStore()
    live.intent.mockRejectedValue(new Error('That seat is taken'))
    game.join('t1', 1)
    await settle()
    expect(game.problem).toBe('That seat is taken')
  })
})
