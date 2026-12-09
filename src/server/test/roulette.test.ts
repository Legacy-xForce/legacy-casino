import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { pocketKey, WHEEL_ORDER, type Pocket } from '../../client/src/shared/roulette/config.ts'
import { LedgerType } from '../src/db.ts'
import { decideRoulette, type DecideRoulette } from '../src/games/roulette.ts'
import { post } from '../src/ledger/ledger.ts'
import { findMismatches } from '../src/ledger/reconcile.ts'
import { commitment } from '../src/rng.ts'
import { testApp, testDb, token, wipe } from './helpers.ts'

const db = testDb()

let landing: Pocket = 17
const rigged: DecideRoulette = (_seed, roundId, options) => ({
  ...options,
  roundId,
  durationMs: 6500,
  winningSegment: WHEEL_ORDER.indexOf(landing),
})

const { call, clock, intents, roulette, sent } = testApp(db, undefined, undefined, rigged)

beforeEach(async () => {
  await roulette.close()
  await wipe(db)
  sent.length = 0
  clock.now += 60_000
})
afterAll(() => db.$disconnect())

async function member(name: string, chips = 10_000) {
  const bearer = await token(name)
  await call('/api/v1/me', bearer)
  const user = await db.user.findUniqueOrThrow({ where: { oidcSub: `sub-${name}` } })
  if (chips) await post(db, [{ userId: user.id, amount: chips, type: LedgerType.DAILY_CLAIM, idempotencyKey: `chips-${name}` }])
  return { bearer, id: user.id, account: user.oidcSub }
}

let seq = 0
const bet = (userId: string, roundId: string, key: string, amount: number) =>
  intents.dispatch(
    { userId, clientId: `client-${userId}`.slice(0, 20), connectionId: userId, scopes: new Set(['casino.write']) },
    { type: 'ROULETTE_BET', epoch: intents.epoch, seq: ++seq, roundId, data: { key, amount } },
  )

const balance = async (id: string) => (await db.user.findUniqueOrThrow({ where: { id } })).balance.toNumber()

describe('roulette rounds', () => {
  it('settles every bet that covers the pocket, and tells each winner their total once', async () => {
    landing = 17
    const [ada, bob] = [await member('ada'), await member('bob')]
    const { round } = await roulette.open()
    for (const [key, amount] of [
      ['STRAIGHT:17', 10],
      ['EVEN_MONEY:' + [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36].join('·'), 100],
      ['STRAIGHT:00', 10],
    ] as const) {
      await bet(ada.id, round.id, key, amount)
    }
    await bet(bob.id, round.id, 'DOZEN:' + Array.from({ length: 12 }, (_, i) => i + 13).join('·'), 50)
    clock.now += 20_000
    sent.length = 0
    await roulette.close()
    const paid = sent.filter((message) => message.event === 'roulette:paid')
    expect(paid.map((message) => [message.to, message.payload.amount])).toContainEqual([bob.id, 150])
    const spin = sent.at(-1)!
    expect(spin).toMatchObject({ to: 'lobby', event: 'roulette:spin', payload: { pickDeadline: null, outcome: { seed: round.seed } } })
    const mine = spin.payload.outcome.winners.filter((row: any) => row.userId === ada.account)
    const won = mine.reduce((sum: number, row: any) => sum + row.payout, 0)
    expect(paid.filter((message) => message.to === ada.id)).toMatchObject([{ payload: { amount: won, balance: 9_880 + won } }])
    expect([await balance(ada.id), await balance(bob.id)]).toEqual([9_880 + won, 10_100])
    expect(await findMismatches(db)).toEqual([])
  })

  it('runs server-side with a seed committed before the bets, which replays the pocket', async () => {
    const ada = await member('ada')
    const real = testApp(db)
    const { round } = await real.roulette.open()
    expect(real.sent[0]).toMatchObject({ event: 'roulette:open', payload: { seedHash: round.seedHash } })
    await real.roulette.bet(ada.id, round.id, { key: 'STRAIGHT:17', amount: 10 })
    await real.roulette.close()
    const record = (await call(`/api/v1/rounds/${round.id}`, ada.bearer)).body
    expect(record).toMatchObject({ status: 'SETTLED', game: 'ROULETTE' })
    expect(commitment(record.seed, record.id)).toBe(record.seedHash)
    const replay = decideRoulette(record.seed, record.id, record.result)
    expect(replay.winningSegment).toBe(record.result.winningSegment)
    expect(pocketKey(WHEEL_ORDER[replay.winningSegment]!)).toBe(pocketKey(record.result.winningPocket))
  })

  it('keeps the felt’s limits', async () => {
    const ada = await member('ada', 20_000)
    const { round } = await roulette.open()
    expect(await bet(ada.id, round.id, 'STRAIGHT:37', 10)).toMatchObject({ error: 'bad_request' })
    expect(await bet(ada.id, round.id, 'STRAIGHT:1', 9)).toMatchObject({ error: 'bad_request' })
    expect(await bet(ada.id, round.id, 'STRAIGHT:1', 4_000)).toMatchObject({ ok: true })
    expect(await bet(ada.id, round.id, 'STRAIGHT:1', 1_001)).toMatchObject({ error: 'bad_request' })
    expect(await bet(ada.id, round.id, 'STRAIGHT:1', 1_000)).toMatchObject({ ok: true, result: { balance: 15_000 } })
    clock.now += 20_000
    expect(await bet(ada.id, round.id, 'STRAIGHT:2', 10)).toMatchObject({ error: 'round_closed' })
    expect(await findMismatches(db)).toEqual([])
  })

  it('shows a late arrival the felt, then the spin, then the history', async () => {
    landing = '00'
    const ada = await member('ada')
    const first = await roulette.open()
    expect((await call('/api/v1/games/roulette', ada.bearer)).body).toMatchObject({
      open: { roundId: first.round.id },
      spin: null,
      history: [],
    })
    await roulette.close()
    expect((await call('/api/v1/games/roulette', ada.bearer)).body).toMatchObject({
      open: null,
      spin: { roundId: first.round.id },
      history: [],
    })
    await roulette.open()
    expect((await call('/api/v1/games/roulette', ada.bearer)).body).toMatchObject({ spin: null, history: ['00'] })
  })
})
