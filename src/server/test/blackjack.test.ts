import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { face, isHidden, Shoe } from '../../client/src/shared/cards.ts'
import type { BlackjackUpdate } from '../../client/src/shared/blackjack/live.ts'
import { LedgerType } from '../src/db.ts'
import { BETTING_MS, dealShoe, OFFLINE_MS, SHOWING_MS, type DealShoe } from '../src/games/blackjack.ts'
import { post } from '../src/ledger/ledger.ts'
import { findMismatches } from '../src/ledger/reconcile.ts'
import { commitment } from '../src/rng.ts'
import { testApp, testDb, token, wipe } from './helpers.ts'

const db = testDb()

/** Cards in dealing order: each seat, dealer up, each seat, dealer hole, then draws. */
let stacked: string[] = []
const rigged: DealShoe = (_seed, roundId) => new Shoe({ decks: 1, stacked: stacked.map(face), prefix: roundId.slice(0, 8) })

let app = testApp(db, undefined, undefined, undefined, rigged)

beforeEach(async () => {
  await wipe(db)
  app = testApp(db, undefined, undefined, undefined, rigged)
})
afterAll(() => db.$disconnect())

async function member(name: string, chips = 1_000) {
  const bearer = await token(name)
  await app.call('/api/v1/me', bearer)
  const user = await db.user.findUniqueOrThrow({ where: { oidcSub: `sub-${name}` } })
  await post(db, [{ userId: user.id, amount: chips, type: LedgerType.DAILY_CLAIM, idempotencyKey: `chips-${name}-${chips}` }])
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

const updates = () =>
  app.sent.filter((message) => message.event === 'blackjack:update').map((message) => message.payload as BlackjackUpdate)
const last = () => updates().at(-1)!
const events = () => updates().flatMap((update) => update.steps.map((step) => step.event))
const balance = async (who: Member) => (await db.user.findUniqueOrThrow({ where: { id: who.id } })).balance.toNumber()
const pass = async (ms: number) => {
  app.clock.now += ms
  await app.blackjack.advance()
}

async function table(...names: string[]) {
  const players = []
  for (const [seat, name] of names.entries()) {
    const who = await member(name)
    expect(await send(who, 'BJ_SIT', { seat })).toMatchObject({ ok: true })
    players.push(who)
  }
  return players
}

describe('the blackjack table', () => {
  it('lets two members play one hand, in turn, with the hole card hidden until the dealer’s', async () => {
    // Ada 10+6, Bob 10+9, dealer 7 up and 10 in the hole; Ada draws a 5.
    stacked = ['Ts', 'Th', '7d', '6s', '9h', 'Tc', '5c']
    const [ada, bob] = await table('ada', 'bob')
    expect(await send(ada!, 'BJ_BET', { amount: 100 })).toMatchObject({ ok: true, result: { balance: 900 } })
    expect(last()).toMatchObject({ board: { phase: 'WAITING_FOR_BETS' }, closesAt: expect.any(Number) })
    // Everyone seated has bet: no need to wait out the window.
    await send(bob!, 'BJ_BET', { amount: 200 })
    const { turn, board } = last()
    const roundId = board.roundId!
    expect(turn).toMatchObject({ seat: 0, kind: 'play' })
    expect(board.dealer.cards.filter(isHidden)).toHaveLength(1)
    expect(JSON.stringify(updates())).not.toContain('"rank":"10","suit":"clubs"')

    expect(await send(bob!, 'BJ_ACT', { move: 'stand' }, roundId)).toMatchObject({ error: 'round_closed' })
    await send(ada!, 'BJ_ACT', { move: 'hit' }, roundId)
    expect(last().turn).toMatchObject({ seat: 1 })
    app.sent.length = 0
    await send(bob!, 'BJ_ACT', { move: 'stand' }, roundId)
    // Ada's 21 and Bob's 19 beat the dealer's 17.
    expect([await balance(ada!), await balance(bob!)]).toEqual([1_100, 1_200])
    expect(app.sent.filter((message) => message.event === 'blackjack:paid').map((m) => [m.to, m.payload.amount])).toEqual([
      [ada!.id, 200],
      [bob!.id, 400],
    ])
    expect(app.sent.findIndex((message) => message.event === 'blackjack:paid')).toBeLessThan(
      app.sent.findIndex((message) => message.event === 'blackjack:update'),
    )
    expect(last()).toMatchObject({ board: { phase: 'PAYOUT' }, turn: null })
    await pass(30_000)
    expect(last().board).toMatchObject({ roundId: null, phase: 'WAITING_FOR_BETS' })
    expect(await findMismatches(db)).toEqual([])
  })

  it('stands for a player who runs out of time, and settles', async () => {
    stacked = ['Ts', '7d', '9s', 'Tc']
    const [ada] = await table('ada')
    await send(ada!, 'BJ_BET', { amount: 100 })
    await pass(10_000)
    expect(last().turn).not.toBeNull()
    await pass(20_000)
    expect(events()).toContainEqual(expect.objectContaining({ type: 'hand-done', reason: 'timeout', auto: true }))
    expect(await balance(ada!)).toBe(1_100)
  })

  it('protects a disconnected seat for the hand, and gives it up after two missed hands', async () => {
    stacked = ['Ts', 'Th', '7d', '9s', '8h', 'Tc']
    const [ada, bob] = await table('ada', 'bob')
    await send(ada!, 'BJ_BET', { amount: 100 })
    await send(bob!, 'BJ_BET', { amount: 100 })
    app.offline.add(ada!.id)
    await pass(1_000)
    expect(last().board.seats[0]).toMatchObject({ userId: ada!.account, connected: false, playing: true })
    // Ada's turn times out; Bob plays on.
    await pass(30_000)
    await send(bob!, 'BJ_ACT', { move: 'stand' }, last().board.roundId!)
    expect([await balance(ada!), await balance(bob!)]).toEqual([1_100, 1_100])
    await pass(30_000)
    expect(last().board.seats[0]!.userId).toBe(ada!.account)
    // The next hand goes without her: the second miss.
    await send(bob!, 'BJ_BET', { amount: 100 })
    expect(last().board.seats[0]!.userId).toBeNull()
  })

  it('frees an idle seat whose owner has been gone two minutes', async () => {
    const [ada] = await table('ada')
    app.offline.add(ada!.id)
    await pass(1_000)
    await pass(OFFLINE_MS - 1_000)
    expect(last().board.seats[0]!.userId).toBe(ada!.account)
    await pass(2_000)
    expect(last().board.seats[0]!.userId).toBeNull()
  })

  it('deals when the betting window closes without everyone', async () => {
    stacked = ['Ts', '7d', '9s', 'Tc']
    const [ada, bob] = await table('ada', 'bob')
    await send(ada!, 'BJ_BET', { amount: 100 })
    await pass(BETTING_MS)
    expect(
      last()
        .board.seats.map((seat) => seat.playing)
        .slice(0, 2),
    ).toEqual([true, false])
    expect(await send(bob!, 'BJ_BET', { amount: 100 })).toMatchObject({ error: 'round_closed' })
  })

  it('takes the extra chips for a split and a double, and refuses what cannot be paid', async () => {
    // A pair of eights against a six; split, double the first (8+3+9), stand the second (8+10).
    stacked = ['8s', '6d', '8h', 'Tc', '3c', '9c', 'Td', '5d']
    const [ada] = await table('ada')
    await send(ada!, 'BJ_BET', { amount: 300 })
    const roundId = last().board.roundId!
    expect(await send(ada!, 'BJ_ACT', { move: 'split' }, roundId)).toMatchObject({ ok: true, result: { balance: 400 } })
    expect(await send(ada!, 'BJ_ACT', { move: 'double' }, roundId)).toMatchObject({ ok: true, result: { balance: 100 } })
    // 100 left cannot double a 300 hand.
    expect(last().turn!.legal).toEqual(['hit', 'stand'])
    expect(await send(ada!, 'BJ_ACT', { move: 'double' }, roundId)).toMatchObject({ error: 'bad_request' })
    await send(ada!, 'BJ_ACT', { move: 'stand' }, roundId)
    // Dealer 6+10+5 = 21 beats 20 and 18.
    expect(await balance(ada!)).toBe(100)
    const record = (await app.call(`/api/v1/rounds/${roundId}`, ada!.bearer)).body
    expect(record).toMatchObject({ status: 'SETTLED', game: 'BLACKJACK' })
    expect(commitment(record.seed, record.id)).toBe(record.seedHash)
    expect(record.result.actions.map((action: any) => action.move)).toEqual(['split', 'double', 'stand'])
    expect(await findMismatches(db)).toEqual([])
  })

  it('pays insurance against a dealer blackjack', async () => {
    stacked = ['Ts', 'Ad', '9s', 'Kc']
    const [ada] = await table('ada')
    await send(ada!, 'BJ_BET', { amount: 100 })
    expect(last().turn).toMatchObject({ kind: 'insurance', amount: 50, evenMoney: false })
    await send(ada!, 'BJ_INSURE', { take: true }, last().board.roundId!)
    expect(await balance(ada!)).toBe(1_000)
    expect(await findMismatches(db)).toEqual([])
  })

  it('shows a late arrival the table as it stands', async () => {
    stacked = ['Ts', '7d', '9s', 'Tc']
    const [ada] = await table('ada')
    await send(ada!, 'BJ_BET', { amount: 100 })
    const state = (await app.call('/api/v1/games/blackjack', ada!.bearer)).body
    expect(state).toMatchObject({ steps: [], turn: { seat: 0 }, board: { phase: 'PLAYER_TURNS' }, members: [{ id: ada!.account }] })
    expect(state.board.dealer.cards.filter(isHidden)).toHaveLength(1)
  })

  it('keeps one seat per member and one member per seat, and holds a bettor until the hand is over', async () => {
    stacked = ['Ts', '7d', '9s', 'Tc']
    const [ada] = await table('ada')
    const bob = await member('bob')
    expect(await send(bob, 'BJ_SIT', { seat: 0 })).toMatchObject({ error: 'bad_request' })
    expect(await send(ada!, 'BJ_SIT', { seat: 1 })).toMatchObject({ error: 'bad_request' })
    expect(await send(bob, 'BJ_BET', { amount: 100 })).toMatchObject({ error: 'forbidden' })
    expect(await send(ada!, 'BJ_BET', { amount: 2_000 })).toMatchObject({ error: 'insufficient_funds' })
    expect(await db.gameRound.count()).toBe(0)
    await send(ada!, 'BJ_BET', { amount: 100 })
    expect(await send(ada!, 'BJ_LEAVE', {})).toMatchObject({ error: 'bad_request' })
    await pass(30_000)
    await pass(SHOWING_MS + 15_000)
    expect(await send(ada!, 'BJ_LEAVE', {})).toMatchObject({ ok: true })
  })

  it('shuffles six decks from the round’s seed', () => {
    const cards = (seed: string) => Array.from({ length: 8 }, () => dealShoe(seed, 'round-id').draw())
    expect(dealShoe('a'.repeat(64), 'round-id').size).toBe(312)
    expect(cards('a'.repeat(64))).toEqual(cards('a'.repeat(64)))
    const one = dealShoe('a'.repeat(64), 'round-id')
    const two = dealShoe('b'.repeat(64), 'round-id')
    const take = (shoe: Shoe) => Array.from({ length: 20 }, () => shoe.draw()).map((card) => card.rank + card.suit)
    expect(take(one)).not.toEqual(take(two))
  })
})
