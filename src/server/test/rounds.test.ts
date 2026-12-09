import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { createSeededRng } from '../../client/src/shared/rng.ts'
import { spin } from '../../client/src/shared/explosivo/spin.ts'
import { LedgerType, type GameKind, type Prisma } from '../src/db.ts'
import { post } from '../src/ledger/ledger.ts'
import { findMismatches } from '../src/ledger/reconcile.ts'
import { openRound, placeBet, settleRound, voidAbandonedRounds, voidRound, type Payout, type Stake } from '../src/ledger/rounds.ts'
import { commitment, newSeed, roundRng } from '../src/rng.ts'
import { addUser, testDb, wipe } from './helpers.ts'

const db = testDb()

beforeEach(() => wipe(db))
afterAll(() => db.$disconnect())

async function member(name: string, chips = 1000) {
  const user = await addUser(db, name)
  await post(db, [{ userId: user.id, amount: chips, type: LedgerType.DAILY_CLAIM, idempotencyKey: `seed-${name}` }])
  return user.id
}

const open = (game: GameKind = 'SLOTS') => db.$transaction((tx) => openRound(tx, { game }))
const stake = (bet: Stake) => db.$transaction((tx) => placeBet(tx, bet))
const settle = (round: { id: string; seed: string }, payouts: Payout[], result: Prisma.InputJsonValue = { ok: true }) =>
  db.$transaction((tx) => settleRound(tx, { roundId: round.id, seed: round.seed, result, payouts }))
const cancel = (roundId: string) => db.$transaction((tx) => voidRound(tx, roundId))

const balance = async (id: string) => (await db.user.findUniqueOrThrow({ where: { id } })).balance.toNumber()
const row = (id: string) => db.gameRound.findUniqueOrThrow({ where: { id } })

describe('rounds', () => {
  it('commits at the start and reveals only at the end', async () => {
    const round = await open()
    expect(await row(round.id)).toMatchObject({ status: 'ACTIVE', seed: null, seedHash: commitment(round.seed, round.id) })
    await settle(round, [])
    expect(await row(round.id)).toMatchObject({ status: 'SETTLED', seed: round.seed, result: { ok: true } })
  })

  it('verifies a round from its revealed seed', async () => {
    const ada = await member('ada')
    const round = await open()
    await stake({ roundId: round.id, userId: ada, betKey: 'SPIN', amount: 100 })
    const outcome = spin(roundRng(round.seed, round.id), { bet: 100, roundId: round.id })
    await settle(round, [{ userId: ada, betKey: 'SPIN', amount: outcome.win }], JSON.parse(JSON.stringify(outcome)))

    const stored = await row(round.id)
    expect(commitment(stored.seed!, stored.id)).toBe(stored.seedHash)
    const replay = spin(roundRng(stored.seed!, stored.id), { bet: 100, roundId: stored.id })
    expect(JSON.parse(JSON.stringify(replay))).toEqual(stored.result)
    expect(spin(createSeededRng('other'), { bet: 100, roundId: stored.id }).spins).not.toEqual(replay.spins)
    expect(await balance(ada)).toBe(900 + outcome.win)
  })

  it('debits a stake once, and only what the member has', async () => {
    const ada = await member('ada', 150)
    const round = await open()
    const bet = { roundId: round.id, userId: ada, betKey: 'SPIN', amount: 100 }
    await Promise.all([stake(bet), stake(bet), stake(bet)])
    expect(await balance(ada)).toBe(50)
    expect(await db.gameBet.count()).toBe(1)
    await expect(stake({ ...bet, amount: 120 })).rejects.toMatchObject({ code: 'idempotency_conflict' })
    await expect(stake({ ...bet, betKey: 'MORE' })).rejects.toMatchObject({ code: 'insufficient_funds' })
    expect(await db.gameBet.count()).toBe(1)
  })

  it('pays once however often settlement is asked for', async () => {
    const [ada, bob] = [await member('ada'), await member('bob')]
    const round = await open('ROULETTE')
    await stake({ roundId: round.id, userId: ada, betKey: 'RED', amount: 100 })
    await stake({ roundId: round.id, userId: bob, betKey: 'BLACK', amount: 100 })
    const payouts = [{ userId: ada, betKey: 'RED', amount: 200 }]
    const endings = await Promise.all([settle(round, payouts), settle(round, payouts), settle(round, payouts)])
    expect(endings.filter((ending) => !ending.replayed)).toHaveLength(1)
    expect([await balance(ada), await balance(bob)]).toEqual([1100, 900])
    await expect(stake({ roundId: round.id, userId: ada, betKey: 'LATE', amount: 10 })).rejects.toMatchObject({ code: 'round_closed' })
    expect(await cancel(round.id)).toEqual({ status: 'SETTLED', replayed: true })
    expect(await findMismatches(db)).toEqual([])
  })

  it('refuses a seed other than the committed one', async () => {
    const round = await open()
    await expect(settle({ id: round.id, seed: newSeed() }, [])).rejects.toThrow(/committed/)
    expect((await row(round.id)).status).toBe('ACTIVE')
  })

  it('pays nothing for a bet that was never placed, or twice for one that was', async () => {
    const ada = await member('ada')
    const round = await open()
    await stake({ roundId: round.id, userId: ada, betKey: 'SPIN', amount: 100 })
    const win = { userId: ada, betKey: 'SPIN', amount: 50 }
    await expect(settle(round, [{ ...win, betKey: 'GHOST' }])).rejects.toThrow(/placed/)
    await expect(settle(round, [win, win])).rejects.toThrow(/once/)
    expect(await balance(ada)).toBe(900)
  })

  const ceilings: [string, GameKind, string, number][] = [
    ['a slot spin', 'SLOTS', 'SPIN', 2_000],
    ['a Crazy Time number', 'CRAZY_TIME', 'TEN', 2_000],
    ['a Crazy Time bonus', 'CRAZY_TIME', 'PACHINKO', 20_000],
  ]

  it.each(ceilings)('lets %s win up to its ceiling', async (_name, game, betKey, ceiling) => {
    const ada = await member('ada')
    const round = await open(game)
    await stake({ roundId: round.id, userId: ada, betKey, amount: 10 })
    expect(await settle(round, [{ userId: ada, betKey, amount: 10 * (ceiling + 1) }])).toMatchObject({ status: 'SETTLED' })
    expect(await balance(ada)).toBe(990 + 10 * (ceiling + 1))
  })

  it.each(ceilings)('voids the whole round when %s would win more', async (_name, game, betKey, ceiling) => {
    const [ada, bob] = [await member('ada'), await member('bob')]
    const round = await open(game)
    await stake({ roundId: round.id, userId: ada, betKey, amount: 10 })
    await stake({ roundId: round.id, userId: bob, betKey, amount: 10 })
    const ending = await settle(round, [
      { userId: ada, betKey, amount: 10 * (ceiling + 1) + 0.01 },
      { userId: bob, betKey, amount: 20 },
    ])
    expect(ending).toMatchObject({ status: 'VOID', violations: [{ userId: ada, ceiling }] })
    expect([await balance(ada), await balance(bob)]).toEqual([1000, 1000])
    expect(await row(round.id)).toMatchObject({ status: 'VOID', seed: round.seed })
    expect(await db.ledgerTransaction.count({ where: { type: 'GAME_PAYOUT' } })).toBe(0)
  })

  it('measures the ceiling from the game stake, not from a dearer price', async () => {
    const ada = await member('ada', 10_000)
    const round = await open()
    await stake({ roundId: round.id, userId: ada, betKey: 'BUY', amount: 791, capStake: 10 })
    expect(await settle(round, [{ userId: ada, betKey: 'BUY', amount: 10 * 2_000 + 792 }])).toMatchObject({ status: 'VOID' })
    await expect(stake({ roundId: round.id, userId: ada, betKey: 'X', amount: 10, capStake: 11 })).rejects.toThrow(RangeError)
  })

  it('returns the stakes of rounds a restart left open', async () => {
    const ada = await member('ada')
    const [left, done] = [await open(), await open()]
    await stake({ roundId: left.id, userId: ada, betKey: 'SPIN', amount: 100 })
    await settle(done, [])
    expect(await voidAbandonedRounds(db)).toBe(1)
    expect(await voidAbandonedRounds(db)).toBe(0)
    expect(await balance(ada)).toBe(1000)
    expect((await row(left.id)).status).toBe('VOID')
    expect((await row(done.id)).status).toBe('SETTLED')
    expect(await findMismatches(db)).toEqual([])
  })
})
