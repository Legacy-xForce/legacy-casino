import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { LedgerType } from '../src/db.ts'
import { applyEntry, post, type Entry } from '../src/ledger/ledger.ts'
import { findMismatches, rebuildBalance } from '../src/ledger/reconcile.ts'
import { addUser, testDb, wipe } from './helpers.ts'

const db = testDb()

beforeEach(() => wipe(db))
afterAll(() => db.$disconnect())

const credit = (userId: string, amount: number, key: string): Entry => ({
  userId,
  amount,
  type: LedgerType.GAME_PAYOUT,
  idempotencyKey: key,
})
const bet = (userId: string, amount: number, key: string): Entry => ({
  userId,
  amount: -amount,
  type: LedgerType.BET_PLACED,
  idempotencyKey: key,
  reference: { type: 'GAME_ROUND', id: 'r1' },
})

const balance = async (id: string) => (await db.user.findUniqueOrThrow({ where: { id } })).balance.toNumber()

describe('ledger', () => {
  it('writes the entry and the balance together', async () => {
    const ada = await addUser(db, 'ada')
    await post(db, [credit(ada.id, 500, 'a')])
    await post(db, [bet(ada.id, 120.5, 'b')])
    expect(await balance(ada.id)).toBe(379.5)
    const entries = await db.ledgerTransaction.findMany({ orderBy: { seq: 'asc' } })
    expect(entries.map((entry) => [entry.amount.toNumber(), entry.balanceAfter.toNumber()])).toEqual([
      [500, 500],
      [-120.5, 379.5],
    ])
    expect(await findMismatches(db)).toEqual([])
  })

  it('makes a retry a no-op', async () => {
    const ada = await addUser(db, 'ada')
    await post(db, [credit(ada.id, 500, 'a')])
    const [again] = await post(db, [credit(ada.id, 500, 'a')])
    expect(again).toMatchObject({ replayed: true })
    expect(await balance(ada.id)).toBe(500)
    expect(await db.ledgerTransaction.count()).toBe(1)
  })

  it('refuses a key reused for something else', async () => {
    const ada = await addUser(db, 'ada')
    const bo = await addUser(db, 'bo')
    await post(db, [credit(ada.id, 500, 'a')])
    for (const entry of [credit(ada.id, 900, 'a'), credit(bo.id, 500, 'a'), bet(ada.id, -500, 'a')]) {
      await expect(post(db, [entry])).rejects.toMatchObject({ code: 'idempotency_conflict' })
    }
    expect(await balance(ada.id)).toBe(500)
    expect(await balance(bo.id)).toBe(0)
  })

  it('never goes below zero, even under concurrent bets', async () => {
    const ada = await addUser(db, 'ada')
    await post(db, [credit(ada.id, 100, 'a')])
    const results = await Promise.allSettled(Array.from({ length: 8 }, (_, i) => post(db, [bet(ada.id, 30, `bet-${i}`)])))
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(3)
    for (const result of results) {
      if (result.status === 'rejected') expect(result.reason).toMatchObject({ code: 'insufficient_funds' })
    }
    expect(await balance(ada.id)).toBe(10)
    expect(await findMismatches(db)).toEqual([])
  })

  it('applies one key once when it arrives many times together', async () => {
    const ada = await addUser(db, 'ada')
    const results = await Promise.all(Array.from({ length: 8 }, () => post(db, [credit(ada.id, 70, 'once')])))
    expect(results.filter(([result]) => !result!.replayed)).toHaveLength(1)
    expect(await balance(ada.id)).toBe(70)
  })

  it('settles several members or nobody', async () => {
    const ada = await addUser(db, 'ada')
    const bo = await addUser(db, 'bo')
    await post(db, [credit(ada.id, 100, 'a')])
    await expect(post(db, [credit(ada.id, 50, 'win'), bet(bo.id, 1, 'broke')])).rejects.toMatchObject({ code: 'insufficient_funds' })
    expect(await balance(ada.id)).toBe(100)
    expect(await db.ledgerTransaction.count()).toBe(1)
  })

  it('does not deadlock when settlements cross', async () => {
    const ada = await addUser(db, 'ada')
    const bo = await addUser(db, 'bo')
    await Promise.all(
      Array.from({ length: 10 }, (_, i) => {
        const [first, second] = i % 2 ? [ada.id, bo.id] : [bo.id, ada.id]
        return post(db, [credit(first, 1, `x-${i}`), credit(second, 1, `y-${i}`)])
      }),
    )
    expect([await balance(ada.id), await balance(bo.id)]).toEqual([10, 10])
  })

  it('rejects more than two decimals', async () => {
    const ada = await addUser(db, 'ada')
    await expect(db.$transaction((tx) => applyEntry(tx, credit(ada.id, 0.001, 'a')))).rejects.toThrow(RangeError)
  })

  it('is guarded by the database itself', async () => {
    const ada = await addUser(db, 'ada')
    await post(db, [credit(ada.id, 5, 'a')])
    await expect(db.user.update({ where: { id: ada.id }, data: { balance: -1 } })).rejects.toThrow()
    await expect(db.ledgerTransaction.updateMany({ data: { amount: 9000 } })).rejects.toThrow(/cannot be changed/)
    await expect(db.ledgerTransaction.deleteMany()).rejects.toThrow(/cannot be changed/)
  })

  it('finds a balance that disagrees and rebuilds it', async () => {
    const ada = await addUser(db, 'ada')
    await post(db, [credit(ada.id, 500, 'a'), bet(ada.id, 100, 'b')])
    await db.user.update({ where: { id: ada.id }, data: { balance: 9999 } })
    const [mismatch] = await findMismatches(db)
    expect(mismatch).toMatchObject({ userId: ada.id, brokenEntries: 0 })
    expect([mismatch!.stored.toNumber(), mismatch!.ledger.toNumber()]).toEqual([9999, 400])
    expect((await rebuildBalance(db, ada.id)).toNumber()).toBe(400)
    expect(await findMismatches(db)).toEqual([])
  })
})
