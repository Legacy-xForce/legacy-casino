import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { createSeededRng } from '../../client/src/shared/rng.ts'
import { createRoundPayload, resolveRound } from '../../client/src/shared/crazytime/resolve.ts'
import { WHEEL_ORDER, type CrazySpot } from '../../client/src/shared/crazytime/config.ts'
import { LedgerType } from '../src/db.ts'
import { decideCrazy, PICK_LEAD_MS, type DecideCrazy } from '../src/games/crazytime.ts'
import { post } from '../src/ledger/ledger.ts'
import { findMismatches } from '../src/ledger/reconcile.ts'
import { voidAbandonedRounds } from '../src/ledger/rounds.ts'
import { commitment } from '../src/rng.ts'
import { testApp, testDb, token, wipe } from './helpers.ts'

const db = testDb()

/** The next round lands on this spot; top slot and bonus still come from the rules. */
let landing: CrazySpot = 'TEN'
const rigged: DecideCrazy = (_seed, roundId, options) => {
  for (let n = 0; ; n += 1) {
    const payload = createRoundPayload(createSeededRng(`${landing}-${n}`), { ...options, roundId })
    if (WHEEL_ORDER[payload.winningSegment] === landing && payload.topSlot.spot !== landing) return payload
  }
}

const { call, clock, intents, crazy, sent } = testApp(db, undefined, rigged)

beforeEach(async () => {
  await crazy.reveal()
  await crazy.close()
  await crazy.reveal()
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
const intent = (userId: string, type: string, roundId: string, data: unknown) =>
  intents.dispatch(
    { userId, clientId: `client-${userId}`.slice(0, 20), connectionId: userId, scopes: new Set(['casino.write']) },
    { type, epoch: intents.epoch, seq: ++seq, roundId, data },
  )

const balance = async (id: string) => (await db.user.findUniqueOrThrow({ where: { id } })).balance.toNumber()
const last = (event: string) => sent.filter((message) => message.event === event).at(-1)

describe('Crazy Time rounds', () => {
  it('commits as bets open, takes stakes from several members, then pays the winners', async () => {
    landing = 'TEN'
    const [ada, bob] = [await member('ada'), await member('bob')]
    const { round } = await crazy.open()
    expect(last('crazy:open')?.payload).toMatchObject({ roundId: round.id, seedHash: round.seedHash, bets: [] })
    expect(JSON.stringify(sent)).not.toContain(round.seed)

    expect(await intent(ada.id, 'CRAZY_BET', round.id, { spot: 'TEN', amount: 100 })).toMatchObject({
      ok: true,
      result: { balance: 9_900 },
    })
    expect(await intent(ada.id, 'CRAZY_BET', round.id, { spot: 'TEN', amount: 100 })).toMatchObject({
      ok: true,
      result: { balance: 9_800 },
    })
    await intent(bob.id, 'CRAZY_BET', round.id, { spot: 'ONE', amount: 50 })
    expect(last('crazy:bets')?.payload.bets).toEqual([
      { userId: ada.account, spot: 'TEN', amount: 200 },
      { userId: bob.account, spot: 'ONE', amount: 50 },
    ])

    clock.now += 15_000
    sent.length = 0
    await crazy.close()
    // The winner hears of their chips first, and no one else does.
    expect(sent.map((message) => [message.to, message.event])).toEqual([
      [ada.id, 'crazy:paid'],
      ['lobby', 'crazy:spin'],
    ])
    expect(sent[0]!.payload).toMatchObject({ amount: 2_200, balance: 12_000 })
    const spin = sent[1]!.payload
    expect(spin).toMatchObject({ roundId: round.id, pickDeadline: null, outcome: { seed: round.seed, winners: [{ userId: ada.account }] } })
    expect([await balance(ada.id), await balance(bob.id)]).toEqual([12_000, 9_950])
    expect(await findMismatches(db)).toEqual([])
  })

  it('can be replayed from the revealed seed', async () => {
    const ada = await member('ada')
    const { round } = await crazy.open()
    await intent(ada.id, 'CRAZY_BET', round.id, { spot: 'TWO', amount: 10 })
    const real = testApp(db)
    await crazy.close()
    const record = (await call(`/api/v1/rounds/${round.id}`, ada.bearer)).body
    expect(commitment(record.seed, record.id)).toBe(record.seedHash)
    const { startedAt, startAngle } = record.result
    // The unrigged decision, run on a real table.
    const { round: other } = await real.crazy.open()
    sent.length = 0
    await real.crazy.close()
    const published = real.sent.find((message) => message.event === 'crazy:spin')!.payload
    const replay = decideCrazy(published.outcome.seed, other.id, published.payload)
    expect(JSON.parse(JSON.stringify(resolveRound(replay)))).toMatchObject({
      winningSegment: published.payload.winningSegment,
      topSlot: published.payload.topSlot,
      bonus: published.payload.bonus,
    })
    expect([startedAt, startAngle]).toEqual([expect.any(Number), expect.any(Number)])
  })

  it('refuses bets once they are closed, for another round, or without the chips', async () => {
    const ada = await member('ada', 100)
    const { round } = await crazy.open()
    expect(await intent(ada.id, 'CRAZY_BET', round.id, { spot: 'ONE', amount: 101 })).toMatchObject({ error: 'insufficient_funds' })
    expect(await intent(ada.id, 'CRAZY_BET', round.id, { spot: 'SIX', amount: 1 })).toMatchObject({ error: 'bad_request' })
    expect(await intent(ada.id, 'CRAZY_BET', 'another', { spot: 'ONE', amount: 1 })).toMatchObject({ error: 'round_closed' })
    clock.now += 15_000
    expect(await intent(ada.id, 'CRAZY_BET', round.id, { spot: 'ONE', amount: 1 })).toMatchObject({ error: 'round_closed' })
    await crazy.close()
    expect(await intent(ada.id, 'CRAZY_BET', round.id, { spot: 'ONE', amount: 1 })).toMatchObject({ error: 'round_closed' })
    expect(await balance(ada.id)).toBe(100)
  })

  it('counts a bet that was still being written when bets closed', async () => {
    landing = 'ONE'
    const ada = await member('ada', 100)
    const { round } = await crazy.open()
    const betting = crazy.bet(ada.id, round.id, { spot: 'ONE', amount: 100 })
    await crazy.close()
    await betting
    expect(await balance(ada.id)).toBe(200)
  })

  it.each(['CASH_HUNT', 'CRAZY_TIME'] as const)('holds %s open for picks, hiding the bonus until they close', async (spot) => {
    landing = spot
    const [ada, bob] = [await member('ada'), await member('bob')]
    const { round } = await crazy.open()
    await intent(ada.id, 'CRAZY_BET', round.id, { spot, amount: 100 })
    clock.now += 15_000
    sent.length = 0
    await crazy.close()
    const spin = last('crazy:spin')!.payload
    expect(spin).toMatchObject({ payload: { bonus: null }, outcome: null })
    expect(spin.pickDeadline).toBe(spin.payload.startedAt + PICK_LEAD_MS + 10_000)
    expect(JSON.stringify(sent)).not.toContain(round.seed)
    expect((await call(`/api/v1/rounds/${round.id}`, ada.bearer)).body).toMatchObject({ seed: null, result: null })
    expect((await call('/api/v1/games/crazy-time', ada.bearer)).body.spin.payload.bonus).toBeNull()

    const choice = spot === 'CASH_HUNT' ? 7 : 'yellow'
    expect(await intent(bob.id, 'CRAZY_PICK', round.id, { pick: choice })).toMatchObject({ error: 'forbidden' })
    expect(await intent(ada.id, 'CRAZY_PICK', round.id, { pick: spot === 'CASH_HUNT' ? 500 : 1 })).toMatchObject({ error: 'bad_request' })
    expect(await intent(ada.id, 'CRAZY_PICK', round.id, { pick: choice })).toMatchObject({ ok: true })
    expect((await call('/api/v1/games/crazy-time', ada.bearer)).body.pick).toBe(choice)
    expect((await call('/api/v1/games/crazy-time', bob.bearer)).body.pick).toBeNull()

    clock.now = spin.pickDeadline
    expect(await intent(ada.id, 'CRAZY_PICK', round.id, { pick: choice })).toMatchObject({ error: 'round_closed' })
    await crazy.reveal()
    const outcome = last('crazy:outcome')!.payload
    expect(outcome.winners).toMatchObject([{ userId: ada.account, pick: choice, pickedByDefault: false }])
    expect(outcome.bonus.kind).toBe(spot)
    expect(await balance(ada.id)).toBe(9_900 + outcome.winners[0].amount)
    expect(await findMismatches(db)).toEqual([])
  })

  it('does not wait for picks nobody can make', async () => {
    landing = 'CASH_HUNT'
    await crazy.open()
    await crazy.close()
    expect(last('crazy:spin')!.payload).toMatchObject({
      pickDeadline: null,
      outcome: { winners: [] },
      payload: { bonus: { kind: 'CASH_HUNT' } },
    })
  })

  it('tells a late arrival where the wheel is', async () => {
    landing = 'FIVE'
    const ada = await member('ada')
    const first = await crazy.open()
    await intent(ada.id, 'CRAZY_BET', first.round.id, { spot: 'ONE', amount: 10 })
    expect((await call('/api/v1/games/crazy-time', ada.bearer)).body).toMatchObject({
      open: { roundId: first.round.id, bets: [{ userId: ada.account, spot: 'ONE', amount: 10 }] },
      spin: null,
      history: [],
    })
    await crazy.close()
    expect((await call('/api/v1/games/crazy-time', ada.bearer)).body).toMatchObject({
      open: null,
      spin: { roundId: first.round.id },
      history: [],
    })
    await crazy.open()
    expect((await call('/api/v1/games/crazy-time', ada.bearer)).body).toMatchObject({ spin: null, history: ['FIVE'] })
  })

  it('returns the stakes of a round a restart interrupted, and carries on', async () => {
    const ada = await member('ada')
    const { round } = await crazy.open()
    await intent(ada.id, 'CRAZY_BET', round.id, { spot: 'ONE', amount: 100 })
    expect(await voidAbandonedRounds(db)).toBe(1)
    expect(await balance(ada.id)).toBe(10_000)
    const restarted = testApp(db)
    await restarted.crazy.open()
    await restarted.crazy.close()
    expect(restarted.sent.at(-1)!.event).toBe('crazy:spin')
  })

  it('voids a round the ledger cannot settle, and says so', async () => {
    const ada = await member('ada')
    const broken = testApp(db, clock.now, () => {
      throw new Error('boom')
    })
    const { round } = await broken.crazy.open()
    await broken.crazy.bet(ada.id, round.id, { spot: 'ONE', amount: 100 })
    await broken.crazy.close()
    expect(broken.sent.at(-1)).toMatchObject({ event: 'crazy:void', payload: { roundId: round.id } })
    expect(await balance(ada.id)).toBe(10_000)
    await expect(broken.crazy.open()).resolves.toBeTruthy()
  })
})
