import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { CALIBRATION } from '../../client/src/shared/explosivo/calibration.ts'
import { decide, playSpin, registerSlots } from '../src/games/slots.ts'
import { LedgerType } from '../src/db.ts'
import { post } from '../src/ledger/ledger.ts'
import { findMismatches } from '../src/ledger/reconcile.ts'
import { silentLogger } from '../src/log.ts'
import { createIntents } from '../src/live/intents.ts'
import { commitment } from '../src/rng.ts'
import { configFingerprint, type SpinIntentData, type SpinIntentResult } from '../src/shared.ts'
import { testApp, testDb, token, wipe } from './helpers.ts'

const db = testDb()
const { call, clock, intents } = testApp(db)
registerSlots(intents, { db, log: silentLogger })

beforeEach(async () => {
  await wipe(db)
  clock.now += 60_000
})
afterAll(() => db.$disconnect())

async function member(name = 'ada', chips = 100_000) {
  const bearer = await token(name)
  await call('/api/v1/me', bearer)
  const user = await db.user.findUniqueOrThrow({ where: { oidcSub: `sub-${name}` } })
  if (chips) await post(db, [{ userId: user.id, amount: chips, type: LedgerType.DAILY_CLAIM, idempotencyKey: `chips-${name}` }])
  return { bearer, id: user.id }
}

let seq = 0
const send = (userId: string, data: unknown, to = intents) =>
  to.dispatch(
    { userId, clientId: 'client-one', connectionId: 'c1', scopes: new Set(['casino.write']) },
    { type: 'SPIN', epoch: to.epoch, seq: ++seq, data },
  )

async function play(userId: string, data: SpinIntentData) {
  const ack = await send(userId, data)
  if (!ack.ok) throw new Error(ack.error)
  return ack.result as SpinIntentResult
}

const balance = async (id: string) => (await db.user.findUniqueOrThrow({ where: { id } })).balance.toNumber()

describe('slot rounds', () => {
  it('runs the calibrated rules', () => {
    expect(configFingerprint()).toBe(CALIBRATION.fingerprint)
  })

  const modes: [SpinIntentData['mode'], number][] = [
    ['base', 100],
    ['ante', 125],
    ['buy', 7_910],
  ]

  it.each(modes)('charges, decides, pays and reveals a %s round at once', async (mode, cost) => {
    const ada = await member()
    const result = await play(ada.id, { bet: 100, mode })
    const { outcome } = result
    expect(outcome).toMatchObject({ bet: 100, cost, ante: mode === 'ante', bonusBuy: mode === 'buy' })
    expect(result.balance).toBe(100_000 - cost + outcome.win)
    expect(await balance(ada.id)).toBe(result.balance)

    const round = await db.gameRound.findUniqueOrThrow({ where: { id: outcome.roundId }, include: { bets: true } })
    expect(round).toMatchObject({ game: 'SLOTS', status: 'SETTLED', seed: outcome.seed, seedHash: result.seedHash })
    expect(round.bets).toHaveLength(1)
    expect([round.bets[0]!.amount.toNumber(), round.bets[0]!.payout.toNumber()]).toEqual([cost, outcome.win])
    expect(await findMismatches(db)).toEqual([])
  })

  it('can be checked by its owner from the revealed seed, and by no one else', async () => {
    const ada = await member()
    const { outcome } = await play(ada.id, { bet: 200, mode: 'ante' })
    const record = (await call(`/api/v1/rounds/${outcome.roundId}`, ada.bearer)).body
    expect(record).toMatchObject({ status: 'SETTLED', bets: [{ betKey: 'SPIN', amount: 250, payout: outcome.win }] })
    expect(commitment(record.seed, record.id)).toBe(record.seedHash)
    expect(JSON.parse(JSON.stringify(decide(record.seed, record.id, { bet: 200, mode: 'ante' })))).toEqual(record.result)
    expect(record.result).toEqual(JSON.parse(JSON.stringify(outcome)))

    const bob = await member('bob', 0)
    expect((await call(`/api/v1/rounds/${outcome.roundId}`, bob.bearer)).status).toBe(404)
    expect((await call('/api/v1/rounds/nope', ada.bearer)).status).toBe(404)
  })

  it('leaves nothing behind when the chips are not there', async () => {
    const ada = await member('ada', 99)
    expect(await send(ada.id, { bet: 100, mode: 'base' })).toMatchObject({ ok: false, error: 'insufficient_funds' })
    expect(await balance(ada.id)).toBe(99)
    expect(await db.gameRound.count()).toBe(0)
  })

  it('refuses a bet that is not a level, and a mode it does not know', async () => {
    const ada = await member()
    for (const data of [{ bet: 101, mode: 'base' }, { bet: -100, mode: 'base' }, { bet: 100, mode: 'free' }, { bet: 100 }]) {
      expect(await send(ada.id, data)).toMatchObject({ ok: false, error: 'bad_request' })
    }
    expect(await db.gameRound.count()).toBe(0)
  })

  it('never spends past the balance when many arrive together', async () => {
    const ada = await member('ada', 1000)
    const results = await Promise.allSettled(
      Array.from({ length: 8 }, () => playSpin(db, silentLogger, ada.id, { bet: 500, mode: 'base' })),
    )
    expect(await balance(ada.id)).toBeGreaterThanOrEqual(0)
    expect(await findMismatches(db)).toEqual([])
    expect(await db.gameRound.count()).toBe(results.filter((result) => result.status === 'fulfilled').length)
  })

  it('voids a round that would pay above the ceiling, and returns the stake', async () => {
    const rigged = createIntents({ db, log: silentLogger })
    registerSlots(rigged, {
      db,
      log: silentLogger,
      decide: (seed, id, data) => ({ ...decide(seed, id, data), win: data.bet * 2_000 + 1_000 }),
    })
    const ada = await member()
    expect(await send(ada.id, { bet: 100, mode: 'base' }, rigged)).toMatchObject({ ok: false, error: 'round_voided' })
    expect(await balance(ada.id)).toBe(100_000)
    expect(await db.gameRound.findFirstOrThrow()).toMatchObject({ status: 'VOID' })
  })
})
