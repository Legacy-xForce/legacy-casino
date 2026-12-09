import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { LedgerType } from '../src/db.ts'
import { post } from '../src/ledger/ledger.ts'
import { findMismatches } from '../src/ledger/reconcile.ts'
import { saleProceeds } from '../src/shared.ts'
import { testApp, testDb, token, wipe } from './helpers.ts'

const db = testDb()
const DAY = 86_400_000

beforeEach(() => wipe(db))
afterAll(() => db.$disconnect())

const spendAll = async (sub: string) => {
  const user = await db.user.findUniqueOrThrow({ where: { oidcSub: sub } })
  await post(db, [{ userId: user.id, amount: user.balance.negated(), type: LedgerType.BET_PLACED, idempotencyKey: crypto.randomUUID() }])
}

describe('daily claim', () => {
  it('pays once a day, grows with the streak and resets after a missed day', async () => {
    const { call, claim, clock } = testApp(db)
    const ada = await token('ada')
    expect((await call('/api/v1/me', ada)).body).toMatchObject({ dailyAvailable: 1000, streak: 0 })
    expect((await claim('daily', ada)).body).toEqual({ claimed: true, amount: 1000, balance: 1000, streak: 1 })
    expect((await claim('daily', ada)).body).toEqual({ claimed: false, amount: 0, balance: 1000, streak: 1 })
    expect((await call('/api/v1/me', ada)).body).toMatchObject({ dailyAvailable: null, streak: 1 })
    clock.now += DAY
    expect((await claim('daily', ada)).body).toEqual({ claimed: true, amount: 1100, balance: 2100, streak: 2 })
    clock.now += 2 * DAY
    expect((await call('/api/v1/me', ada)).body).toMatchObject({ dailyAvailable: 1000, streak: 0 })
    expect((await claim('daily', ada)).body).toEqual({ claimed: true, amount: 1000, balance: 3100, streak: 1 })
  })

  it('turns over at midnight in Rome', async () => {
    const { claim, clock } = testApp(db, Date.parse('2026-03-10T22:30:00Z')) // 23:30 in Rome
    const ada = await token('ada')
    expect((await claim('daily', ada)).body.claimed).toBe(true)
    clock.now = Date.parse('2026-03-10T23:30:00Z') // 00:30 the next Rome day
    expect((await claim('daily', ada)).body).toMatchObject({ claimed: true, streak: 2 })
  })

  it('pays once when asked many times together', async () => {
    const { claim } = testApp(db)
    const ada = await token('ada')
    const answers = await Promise.all(Array.from({ length: 8 }, () => claim('daily', ada)))
    expect(answers.map((answer) => answer.status)).toEqual(Array(8).fill(200))
    expect(answers.filter((answer) => answer.body.claimed)).toHaveLength(1)
    expect(await db.ledgerTransaction.count()).toBe(1)
    expect(await findMismatches(db)).toEqual([])
  })
})

describe('bailout', () => {
  it('pays only with no chips, once a day', async () => {
    const { claim, clock } = testApp(db)
    const ada = await token('ada')
    await claim('daily', ada)
    expect((await claim('bailout', ada)).body).toMatchObject({ claimed: false, balance: 1000 })
    await spendAll('sub-ada')
    expect((await claim('bailout', ada)).body).toMatchObject({ claimed: true, amount: 100, balance: 100, streak: 1 })
    await spendAll('sub-ada')
    expect((await claim('bailout', ada)).body).toMatchObject({ claimed: false, balance: 0 })
    clock.now += DAY
    expect((await claim('bailout', ada)).body).toMatchObject({ claimed: true, balance: 100 })
  })
})

describe('Phase 0 exit', () => {
  it('two members sign in, a second claim is a no-op, API and ledger agree', async () => {
    const { call, claim } = testApp(db)
    const [ada, bo] = [await token('ada'), await token('bo')]
    for (const bearer of [ada, bo, ada]) await claim('daily', bearer)
    await spendAll('sub-bo')
    for (const [name, bearer] of [
      ['ada', ada],
      ['bo', bo],
    ] as const) {
      const me = (await call('/api/v1/me', bearer)).body
      const ledger = (await call('/api/v1/me/ledger', bearer)).body.entries
      expect(me.balance).toBe(ledger.reduce((sum: number, entry: any) => sum + entry.amount, 0))
      expect(ledger[0].balanceAfter).toBe(me.balance)
      expect(me.id).toBe(`sub-${name}`)
    }
    expect(await findMismatches(db)).toEqual([])
  })
})

describe('ledger pages', () => {
  it('walks back through only your own entries', async () => {
    const { call, claim, clock } = testApp(db)
    const [ada, bo] = [await token('ada'), await token('bo')]
    for (let i = 0; i < 3; i++, clock.now += DAY) await claim('daily', ada)
    await claim('daily', bo)
    const first = (await call('/api/v1/me/ledger?limit=2', ada)).body
    expect(first.entries.map((entry: any) => entry.balanceAfter)).toEqual([3300, 2100])
    const rest = (await call(`/api/v1/me/ledger?limit=2&before=${first.next}`, ada)).body
    expect(rest.entries.map((entry: any) => entry.balanceAfter)).toEqual([1000])
    expect(rest.next).toBeNull()
    expect((await call('/api/v1/me/ledger?limit=1000', ada)).status).toBe(400)
  })
})

describe('leaderboard', () => {
  it('ranks by balance plus what selling the shares now would pay', async () => {
    const { call, claim, clock } = testApp(db)
    const [ada, bo] = [await token('ada'), await token('bo')]
    await claim('daily', ada)
    await claim('daily', bo)
    clock.now += DAY
    await claim('daily', bo)
    const holder = await db.user.findUniqueOrThrow({ where: { oidcSub: 'sub-ada' } })
    const market = await db.predictionMarket.create({
      data: {
        creatorId: holder.id,
        resolverId: holder.id,
        question: 'Rain on Sunday?',
        locksAt: new Date(clock.now + DAY),
        options: {
          create: [
            { id: 'a-yes', label: 'Yes', totalShares: 2000 },
            { id: 'b-no', label: 'No' },
          ],
        },
      },
    })
    await db.marketPosition.create({ data: { userId: holder.id, marketId: market.id, optionId: 'a-yes', shares: 2000, avgPrice: 0.6 } })
    const worth = 1000 + saleProceeds([2000, 0], [2000, 0])
    expect(worth).toBeGreaterThan(2100)
    const { standings } = (await call('/api/v1/leaderboard', ada)).body
    expect(standings.map((row: any) => [row.rank, row.username, row.netWorth])).toEqual([
      [1, 'ada', worth],
      [2, 'bo', 2100],
    ])
    expect((await call('/api/v1/me', ada)).body.netWorth).toBe(worth)

    // A settled market has paid out already: its shares count for nothing.
    await db.predictionMarket.update({ where: { id: market.id }, data: { status: 'RESOLVED' } })
    expect((await call('/api/v1/me', ada)).body.netWorth).toBe(1000)
  })
})

describe('service', () => {
  it('reports health without a token', async () => {
    const health = await testApp(db).call('/health')
    expect(health.status).toBe(200)
    expect(health.body).toMatchObject({ status: 'ok', version: 'test', activeRounds: 0 })
  })

  it('publishes its OpenAPI document', async () => {
    const { body } = await testApp(db).call('/api/openapi.json')
    expect(Object.keys(body.paths).sort()).toEqual([
      '/api/v1/activity',
      '/api/v1/chat/{room}',
      '/api/v1/claims/bailout',
      '/api/v1/claims/daily',
      '/api/v1/games/blackjack',
      '/api/v1/games/crazy-time',
      '/api/v1/games/poker',
      '/api/v1/games/poker/hands',
      '/api/v1/games/roulette',
      '/api/v1/leaderboard',
      '/api/v1/markets',
      '/api/v1/markets/{id}',
      '/api/v1/me',
      '/api/v1/me/ledger',
      '/api/v1/presence',
      '/api/v1/rounds/{id}',
      '/api/v1/state/snapshot',
      '/api/v1/streams/ticket',
      '/auth/backchannel-logout',
      '/health',
    ])
    expect(body.components.securitySchemes.bearer).toMatchObject({ scheme: 'bearer' })
  })

  it('answers the browser only from known origins', async () => {
    const { app } = testApp(db)
    const preflight = (origin: string) =>
      app.request('/api/v1/me', { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'GET' } })
    expect((await preflight('https://casino.test')).headers.get('access-control-allow-origin')).toBe('https://casino.test')
    expect((await preflight('https://evil.test')).headers.get('access-control-allow-origin')).toBeNull()
  })
})
