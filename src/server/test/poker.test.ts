import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { face, Shoe } from '../../client/src/shared/cards.ts'
import type { PokerHistoryMessage, PokerHoleMessage, PokerStateMessage, PokerUpdate } from '../../client/src/shared/poker/live.ts'
import { LedgerType } from '../src/db.ts'
import { NEXT_HAND_MS, START_MS, type DeckShoe } from '../src/games/poker.ts'
import { post } from '../src/ledger/ledger.ts'
import { findMismatches } from '../src/ledger/reconcile.ts'
import { voidAbandonedRounds } from '../src/ledger/rounds.ts'
import { testApp, testDb, token, wipe } from './helpers.ts'

const db = testDb()

/** Cards in dealing order: hole cards from the small blind, twice round; then burn, flop, burn, turn, burn, river. */
let stacked: string[] = []
const rigged: DeckShoe = (_seed, roundId) => new Shoe({ stacked: stacked.map(face), prefix: roundId.slice(0, 8) })

let app = testApp(db, undefined, undefined, undefined, undefined, rigged)

beforeEach(async () => {
  await wipe(db)
  app = testApp(db, undefined, undefined, undefined, undefined, rigged)
})
afterAll(() => db.$disconnect())

/** Heads-up: Bob is the button and small blind, Ada the big blind. Bob gets kings, Ada aces. */
const ACES_V_KINGS = ['Ks', 'As', 'Kh', 'Ah', '6c', '2c', '2d', '3h', '6d', '3s', '7c', '4c']

async function member(name: string, chips = 2_000) {
  const bearer = await token(name)
  await app.call('/api/v1/me', bearer)
  const user = await db.user.findUniqueOrThrow({ where: { oidcSub: `sub-${name}` } })
  await post(db, [{ userId: user.id, amount: chips, type: LedgerType.DAILY_CLAIM, idempotencyKey: `chips-${name}` }])
  return { bearer, id: user.id, account: user.oidcSub }
}
type Member = Awaited<ReturnType<typeof member>>

let seq = 0
function send(who: Member, type: string, data: unknown, roundId?: string) {
  app.clock.now += 300
  return app.intents.dispatch(
    { userId: who.id, clientId: `client-${who.id}`.slice(0, 20), connectionId: who.id, scopes: new Set(['casino.write']) },
    { type, epoch: app.intents.epoch, seq: ++seq, roundId, data },
  )
}

const updates = () => app.sent.filter((message) => message.event === 'poker:update').map((message) => message.payload as PokerUpdate)
const last = () => updates().at(-1)!
const holes = (who: Member) =>
  app.sent.filter((message) => message.event === 'poker:hole' && message.to === who.id).map((m) => m.payload as PokerHoleMessage)
const balance = async (who: Member) => (await db.user.findUniqueOrThrow({ where: { id: who.id } })).balance.toNumber()
const state = async (who: Member) => (await app.call('/api/v1/games/poker', who.bearer)).body as PokerStateMessage
const history = async (who: Member) => (await app.call('/api/v1/games/poker/hands', who.bearer)).body as PokerHistoryMessage
const me = async (who: Member) => (await app.call('/api/v1/me', who.bearer)).body
const pass = async (ms: number) => {
  app.clock.now += ms
  await app.poker.advance()
}

async function join(who: Member, data: Record<string, unknown> = {}) {
  const ack = await send(who, 'POKER_JOIN', { buyIn: 1_000, ...data })
  expect(ack).toMatchObject({ ok: true })
  return (ack as { result: { tableId: string; balance: number } }).result.tableId
}

/** Whoever's turn it is acts; `players` are in seat order from 0. */
async function move(players: Member[], action: string, to?: number) {
  const { tableId, turn, board } = last()
  return send(players[turn!.seat]!, 'POKER_ACT', { tableId, action, to }, board.handId)
}

async function headsUp() {
  stacked = ACES_V_KINGS
  const ada = await member('ada')
  const bob = await member('bob')
  const tableId = await join(ada)
  expect(await join(bob)).toBe(tableId)
  await pass(START_MS)
  return { ada, bob, tableId }
}

describe('poker tables', () => {
  it('moves a buy-in from the balance to the seat, still counted in net worth', async () => {
    const ada = await member('ada')
    const tableId = await join(ada, { seat: 4 })
    expect(await me(ada)).toMatchObject({ balance: 1_000, tableChips: 1_000, netWorth: 2_000 })
    expect((await state(ada)).tables[0]!.board.seats[4]).toMatchObject({ userId: ada.account, stack: 1_000 })
    expect(await send(ada, 'POKER_JOIN', { buyIn: 399 })).toMatchObject({ ok: false, error: 'bad_request' })
    expect(await send(ada, 'POKER_JOIN', { buyIn: 1_001, fresh: true })).toMatchObject({ ok: false })
    expect(await send(ada, 'POKER_LEAVE', { tableId })).toMatchObject({ ok: true })
    expect(await me(ada)).toMatchObject({ balance: 2_000, tableChips: 0, netWorth: 2_000 })
    expect(await findMismatches(db)).toEqual([])
  })

  it('tells each member their own cards only, and never publishes a card that was not shown', async () => {
    const { ada, bob, tableId } = await headsUp()
    const [adaCards] = holes(ada)
    const [bobCards] = holes(bob)
    expect(adaCards!.cards.map((card) => card.rank)).toEqual(['A', 'A'])
    expect(bobCards!.cards.map((card) => card.rank)).toEqual(['K', 'K'])
    const publicly = () => JSON.stringify(app.sent.filter((message) => message.event === 'poker:update'))
    expect(publicly()).not.toContain('"rank"')
    expect((await state(bob)).holes).toEqual([bobCards])
    const handId = last().board.handId
    expect(last().turn).toMatchObject({ seat: 1, timeoutMs: 15_000 })
    expect(await send(ada, 'POKER_ACT', { tableId, action: 'fold' }, handId)).toMatchObject({ ok: false, error: 'round_closed' })
    expect(await send(bob, 'POKER_ACT', { tableId, action: 'check' }, handId)).toMatchObject({ ok: false, error: 'bad_request' })
    await send(bob, 'POKER_ACT', { tableId, action: 'raise', to: 40 }, handId)
    await move([ada, bob], 'fold')
    // Ada folded aces face down; nobody's cards were published.
    expect(publicly()).not.toContain('"rank"')
    expect(
      last()
        .board.seats.slice(0, 2)
        .map((seat) => seat.stack),
    ).toEqual([990, 1_010])

    // The seed would give the folded cards away.
    expect((await app.call(`/api/v1/rounds/${handId}`, ada.bearer)).status).toBe(404)
    const mine = (await history(bob)).hands[0]!
    expect(mine).toMatchObject({ handId, handNo: 1, tableName: 'Table 1' })
    expect(mine.seats.map((seat) => [seat.userId, seat.end, seat.cards.length])).toEqual([
      [ada.account, 990, 0],
      [bob.account, 1_010, 2],
    ])
    expect(mine.actions.map((a) => a.action)).toEqual(['raise', 'fold'])
    expect((await history(await member('cyn'))).hands).toEqual([])
    await pass(30_000)
    expect(last().board).toMatchObject({ phase: 'WAITING', handId: '' })
    expect(await findMismatches(db)).toEqual([])
  })

  it('shows the cards at showdown, saves the stacks and sends the broke home', async () => {
    const { ada, bob } = await headsUp()
    await move([ada, bob], 'all-in')
    await move([ada, bob], 'call')
    expect(last().board.seats[1]!.cards.map((card) => 'rank' in card && card.rank)).toEqual(['K', 'K'])
    expect(last().board.seats[0]).toMatchObject({ stack: 2_000, won: 2_000 })
    expect((await me(ada)).tableChips).toBe(2_000)
    expect((await history(ada)).hands[0]!.seats.map((seat) => seat.cards.length)).toEqual([2, 2])
    await pass(30_000)
    expect(last().board.seats[1]).toMatchObject({ userId: null })
    expect(await db.gameSeat.count()).toBe(1)
    expect(await balance(bob)).toBe(1_000)
  })

  it('splits a ten-way all-in into exact side pots', async () => {
    // First hand: button seat 1, so dealing starts at seat 2. Seat 0 holds aces, seat 1 kings, and so on down to fives.
    const ranks = ['A', 'K', 'Q', 'J', 'T', '9', '8', '7', '6', '5']
    const order = [2, 3, 4, 5, 6, 7, 8, 9, 0, 1]
    stacked = [...order.map((seat) => `${ranks[seat]}s`), ...order.map((seat) => `${ranks[seat]}h`)]
    stacked.push('4d', '2c', '2d', '3h', '4s', '3s', '7c', '4c')
    const players: Member[] = []
    for (let seat = 0; seat < 10; seat += 1) {
      players.push(await member(`p${seat}`))
      await join(players[seat]!, { seat, buyIn: 400 + seat * 100 })
    }
    await pass(START_MS)
    for (let moves = 0; last().turn && moves < 20; moves += 1) expect(await move(players, 'all-in')).toMatchObject({ ok: true })
    expect(last().board.phase).toBe('SHOWDOWN')
    // Each better hand takes the layer it paid into; the deepest stack gets its uncalled hundred back.
    expect(last().board.seats.map((seat) => seat.stack)).toEqual([4_000, 900, 800, 700, 600, 500, 400, 300, 200, 100])
    expect(await findMismatches(db)).toEqual([])
  })

  it('opens a second table when the first is full, and removes it once empty', async () => {
    const players: Member[] = []
    for (let i = 0; i < 11; i += 1) players.push(await member(`p${i}`))
    stacked = []
    const first = await join(players[0]!)
    for (const player of players.slice(1, 10)) expect(await join(player)).toBe(first)
    const second = await join(players[10]!)
    expect(second).not.toBe(first)
    expect((await state(players[0]!)).tables.map((table) => table.board.tableName)).toEqual(['Table 1', 'Table 2'])
    expect(await send(players[10]!, 'POKER_JOIN', { buyIn: 400, tableId: first })).toMatchObject({ ok: false })
    await send(players[10]!, 'POKER_LEAVE', { tableId: second })
    expect(app.sent.at(-1)).toMatchObject({ event: 'poker:closed', payload: { tableId: second } })
    expect((await state(players[0]!)).tables).toHaveLength(1)
  })

  it('acts for a seat that runs out of time, and sits it out after three hands', async () => {
    const ada = await member('ada')
    const bob = await member('bob')
    const tableId = await join(ada)
    await join(bob)
    stacked = ACES_V_KINGS
    app.offline.add(bob.id)
    let hands = 0
    for (let step = 0; step < 200 && hands < 8; step += 1) {
      const turn = updates().at(-1)?.turn
      if (turn?.seat === 0) {
        // Ada keeps playing: check when possible, otherwise call.
        await move([ada, bob], turn.legal.check ? 'check' : 'call')
      } else await pass(Math.max(START_MS, NEXT_HAND_MS, 30_000))
      hands = await db.gameRound.count({ where: { game: 'POKER', status: 'SETTLED' } })
      if (last().board.seats[1]!.sittingOut) break
    }
    expect(last().board.seats[1]).toMatchObject({ userId: bob.account, sittingOut: true, connected: false })
    expect(await db.gameRound.count({ where: { game: 'POKER', status: 'SETTLED' } })).toBe(3)
    await pass(60_000)
    await pass(60_000)
    expect(last().board.phase).toBe('WAITING')
    app.offline.delete(bob.id)
    expect(await send(bob, 'POKER_BACK', { tableId })).toMatchObject({ ok: true })
    await pass(START_MS)
    expect(last().turn).not.toBeNull()
  })

  it('folds a member who leaves mid-hand, and pays the seat out when the hand ends', async () => {
    const { ada, bob, tableId } = await headsUp()
    expect(await send(bob, 'POKER_LEAVE', { tableId })).toMatchObject({ ok: true })
    expect(last()).toMatchObject({ turn: null })
    await pass(30_000)
    expect([await balance(ada), await balance(bob)]).toEqual([1_000, 1_995])
    expect(last().board.seats[1]).toMatchObject({ userId: null })
  })

  it('keeps seats over a restart, with the stacks from before an unfinished hand', async () => {
    const { ada, bob } = await headsUp()
    await move([ada, bob], 'raise', 100)
    expect(await voidAbandonedRounds(db)).toBe(1)
    app = testApp(db, app.clock.now, undefined, undefined, undefined, rigged)
    const [table] = (await state(ada)).tables
    expect(table!.board.seats.slice(0, 2).map((seat) => seat.stack)).toEqual([1_000, 1_000])
    expect([await balance(ada), await balance(bob)]).toEqual([1_000, 1_000])
  })
})
