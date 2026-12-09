import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { ApiMarket, MarketsMessage } from '../../client/src/shared/markets/live.ts'
import { MARKET_RULES } from '../../client/src/shared/markets/rules.ts'
import { LedgerType, UserRole } from '../src/db.ts'
import { post } from '../src/ledger/ledger.ts'
import { chipFlows } from '../src/ledger/flows.ts'
import { findMismatches } from '../src/ledger/reconcile.ts'
import { testApp, testDb, token, wipe } from './helpers.ts'

const db = testDb()
let app = testApp(db)

beforeEach(async () => {
  await wipe(db)
  app = testApp(db)
})
afterAll(() => db.$disconnect())

const HOUR = 3_600_000

async function member(name: string, chips = 1_000, claims: Record<string, unknown> = {}) {
  const bearer = await token(name, { claims })
  await app.call('/api/v1/me', bearer)
  const user = await db.user.findUniqueOrThrow({ where: { oidcSub: `sub-${name}` } })
  await post(db, [{ userId: user.id, amount: chips, type: LedgerType.DAILY_CLAIM, idempotencyKey: `chips-${name}` }])
  return { bearer, id: user.id, sub: user.oidcSub }
}
type Member = Awaited<ReturnType<typeof member>>

let seq = 0
function send(who: Member, type: string, data: unknown) {
  app.clock.now += 3_000
  return app.intents.dispatch(
    { userId: who.id, clientId: `client-${who.id}`.slice(0, 20), connectionId: who.id, scopes: new Set(['casino.write']) },
    { type, epoch: app.intents.epoch, seq: ++seq, data },
  )
}

const balance = async (who: Member) => (await db.user.findUniqueOrThrow({ where: { id: who.id } })).balance.toNumber()
const read = async (who: Member, id: string) => ((await app.call(`/api/v1/markets/${id}`, who.bearer)).body as MarketsMessage).markets[0]!
const pass = async (ms: number) => {
  app.clock.now += ms
  await app.markets.advance()
}
const worths = async (who: Member) =>
  Object.fromEntries((await app.call('/api/v1/leaderboard', who.bearer)).body.standings.map((row: any) => [row.username, row.netWorth]))

/** Ada creates, Ruth resolves, the rest are ordinary members. */
async function cast() {
  const names = ['ada', 'ruth', 'bo', 'cy', 'di', 'ed', 'fay', 'gil']
  const people: Record<string, Member> = {}
  for (const name of names) people[name] = await member(name)
  return people as Record<'ada' | 'ruth' | 'bo' | 'cy' | 'di' | 'ed' | 'fay' | 'gil', Member>
}

async function open(creator: Member, resolver: Member, excluded: Member[] = [], labels = ['Yes', 'No']) {
  const ack = await send(creator, 'MARKET_CREATE', {
    question: 'Will it rain at the party?',
    options: labels,
    lockDays: 3,
    resolverId: resolver.sub,
    excludedIds: excluded.map((item) => item.sub),
  })
  if (!ack.ok) throw new Error(ack.message)
  return read(creator, (ack.result as { marketId: string }).marketId)
}

const bet = (who: Member, market: ApiMarket, option: number, chips: number) =>
  send(who, 'MARKET_BUY', { marketId: market.id, optionId: market.options[option]!.id, chips, minShares: 0 })

describe('trading', () => {
  it('prices each bet against the one before, keeps the price history and counts positions in net worth', async () => {
    const { ada, ruth, bo, cy } = await cast()
    const market = await open(ada, ruth)
    expect(market.options.map((option) => [option.label, option.price])).toEqual([
      ['Yes', 0.5],
      ['No', 0.5],
    ])
    expect(await bet(bo, market, 0, 200)).toMatchObject({ ok: true, result: { balance: 800 } })
    await bet(cy, market, 1, 100)
    const seen = await read(bo, market.id)
    expect(seen.options[0]!.history).toHaveLength(3)
    expect(seen.options[0]!.history[1]).toBeCloseTo(0.62, 2)
    expect(seen.volume).toBe(300)
    // Only your own trades come back.
    expect(seen.trades.map((trade) => trade.chips)).toEqual([200])
    expect((await read(ada, market.id)).trades).toEqual([])
    const worth = await worths(ada)
    expect(worth.bo).toBeGreaterThan(900)
    expect(worth.bo).toBeLessThanOrEqual(1_100)
    expect((await app.call('/api/v1/me', bo.bearer)).body.netWorth).toBe(worth.bo)
    expect(app.sent.filter((message) => message.event === 'markets:changed').length).toBeGreaterThanOrEqual(3)
  })

  it('sells back for less than a round trip can profit from, and refuses a quote the market has left behind', async () => {
    const { ada, ruth, bo, cy } = await cast()
    const market = await open(ada, ruth)
    await bet(bo, market, 0, 200)
    const mine = (await read(bo, market.id)).trades[0]!
    await bet(cy, market, 1, 150)
    const yes = market.options[0]!.id
    expect(await send(bo, 'MARKET_SELL', { marketId: market.id, optionId: yes, fraction: 1, minChips: 200 })).toMatchObject({
      error: 'bad_request',
      message: expect.stringContaining('odds moved'),
    })
    expect(await send(cy, 'MARKET_BUY', { marketId: market.id, optionId: yes, chips: 50, minShares: mine.shares })).toMatchObject({
      error: 'bad_request',
    })
    expect(await send(bo, 'MARKET_SELL', { marketId: market.id, optionId: yes, fraction: 0.5, minChips: 0 })).toMatchObject({ ok: true })
    expect(await send(bo, 'MARKET_SELL', { marketId: market.id, optionId: yes, fraction: 1, minChips: 0 })).toMatchObject({ ok: true })
    expect(await balance(bo)).toBeLessThan(1_000)
    expect(await send(bo, 'MARKET_SELL', { marketId: market.id, optionId: yes, fraction: 1, minChips: 0 })).toMatchObject({
      error: 'bad_request',
    })
    expect(await findMismatches(db)).toEqual([])
  })

  it('keeps the resolver and the excluded out, holds the limits, and stops at the lock', async () => {
    const { ada, ruth, bo, cy } = await cast()
    const market = await open(ada, ruth, [cy])
    expect(await bet(ruth, market, 0, 50)).toMatchObject({ error: 'bad_request', message: expect.stringContaining('resolve') })
    expect(await bet(cy, market, 0, 50)).toMatchObject({ error: 'bad_request', message: expect.stringContaining('influence') })
    await bet(bo, market, 0, MARKET_RULES.earlyCap)
    expect(await bet(bo, market, 0, 10)).toMatchObject({ error: 'bad_request', message: expect.stringContaining('limit') })
    app.clock.now += MARKET_RULES.earlyWindowMs
    expect(await bet(bo, market, 0, 500)).toMatchObject({ ok: true })
    await pass(4 * 24 * HOUR)
    expect((await read(bo, market.id)).status).toBe('LOCKED')
    expect(await bet(ada, market, 0, 50)).toMatchObject({ error: 'bad_request' })
  })

  it('allows two open markets each, with a resolver who can be one', async () => {
    const { ada, ruth, cy } = await cast()
    const create = (resolver: Member, excluded: Member[] = []) =>
      send(ada, 'MARKET_CREATE', {
        question: 'Who wins?',
        options: ['Red', 'Blue'],
        lockDays: 1,
        resolverId: resolver.sub,
        excludedIds: excluded.map((item) => item.sub),
      })
    expect(await create(cy, [cy])).toMatchObject({ error: 'bad_request' })
    expect(await create(ruth)).toMatchObject({ ok: true })
    expect(await create(ruth)).toMatchObject({ ok: true })
    expect(await create(ruth)).toMatchObject({ error: 'bad_request' })
  })

  it('limits how fast one member trades', async () => {
    const { ada, ruth, bo } = await cast()
    const market = await open(ada, ruth)
    const answers = []
    for (let i = 0; i < 14; i++) {
      app.clock.now -= 2_900
      answers.push(await bet(bo, market, 0, 10))
    }
    expect(answers.at(-1)).toMatchObject({ error: 'rate_limited' })
  })
})

describe('resolution', () => {
  async function traded() {
    const people = await cast()
    const market = await open(people.ada, people.ruth)
    await bet(people.bo, market, 0, 200)
    await bet(people.cy, market, 1, 100)
    await bet(people.di, market, 0, 50)
    return { ...people, market }
  }
  const declare = (who: Member, market: ApiMarket, option: number) =>
    send(who, 'MARKET_DECLARE', { marketId: market.id, optionId: market.options[option]!.id, note: 'It happened.' })

  it('pays one chip a winning share, twelve hours after an undisputed result', async () => {
    const { bo, cy, di, ruth, market } = await traded()
    expect(await declare(bo, market, 0)).toMatchObject({ error: 'forbidden' })
    expect(await declare(ruth, market, 0)).toMatchObject({ ok: true })
    expect(await read(bo, market.id)).toMatchObject({ status: 'PENDING_SETTLEMENT', canDispute: true, declaredBy: ruth.sub })
    const pays = Math.floor((await read(bo, market.id)).trades[0]!.shares)
    await pass(MARKET_RULES.settlementDelayMs - HOUR)
    expect(await balance(bo)).toBe(800)
    await pass(2 * HOUR)
    expect(await balance(bo)).toBe(800 + pays)
    expect(await balance(cy)).toBe(900)
    expect((await read(di, market.id)).status).toBe('RESOLVED')
    expect((await worths(bo)).bo).toBe(800 + pays)
    await pass(HOUR)
    expect(await findMismatches(db)).toEqual([])
    // What the two weeks' review reads: the maker paid out what winners got beyond what everyone put in.
    const flows = await chipFlows(db, new Date(0))
    expect(flows.minted).toBe(8_000)
    expect(flows.markets).toMatchObject([{ marketId: market.id, status: 'RESOLVED' }])
    expect(flows.subsidy).toBe((await balance(bo)) + (await balance(cy)) + (await balance(di)) - 3_000)
  })

  it('cancels with too few bettors and returns what each spent', async () => {
    const { ada, ruth, bo, cy } = await cast()
    const market = await open(ada, ruth)
    await bet(bo, market, 0, 200)
    await bet(cy, market, 1, 100)
    await declare(ruth, market, 0)
    expect((await read(bo, market.id)).status).toBe('CANCELLED')
    expect([await balance(bo), await balance(cy)]).toEqual([1_000, 1_000])
  })

  it('lets a jury of members who never traded overturn a disputed result', async () => {
    const { ada, ruth, bo, cy, di, ed, fay, gil, market } = await traded()
    await declare(ruth, market, 0)
    expect(await send(ed, 'MARKET_FLAG', { marketId: market.id })).toMatchObject({ error: 'forbidden' })
    await send(cy, 'MARKET_FLAG', { marketId: market.id })
    await send(cy, 'MARKET_FLAG', { marketId: market.id })
    expect((await read(cy, market.id)).status).toBe('PENDING_SETTLEMENT')
    await send(di, 'MARKET_FLAG', { marketId: market.id })
    const disputed = await read(ed, market.id)
    expect(disputed.status).toBe('DISPUTED')
    expect(disputed.jury.sort()).toEqual([ada, ed, fay, gil].map((who) => who.sub).sort())
    const no = market.options[1]!.id
    expect(await send(bo, 'MARKET_VOTE', { marketId: market.id, optionId: no })).toMatchObject({ error: 'forbidden' })
    for (const juror of [ada, ed, fay]) await send(juror, 'MARKET_VOTE', { marketId: market.id, optionId: no })
    const open = await read(gil, market.id)
    // Others' votes are only counted, never shown.
    expect([open.status, open.voteCount, open.yourVote]).toEqual(['DISPUTED', 3, null])
    const pays = Math.floor((await read(cy, market.id)).trades[0]!.shares)
    await send(gil, 'MARKET_VOTE', { marketId: market.id, optionId: no })
    expect(await read(bo, market.id)).toMatchObject({ status: 'RESOLVED', winningOptionId: no })
    expect([await balance(bo), await balance(cy)]).toEqual([800, 900 + pays])
    expect(await findMismatches(db)).toEqual([])
  })

  it('cancels a tied or thin vote when it closes', async () => {
    const { ada, ruth, bo, cy, di, ed, market } = await traded()
    await declare(ruth, market, 0)
    await send(bo, 'MARKET_FLAG', { marketId: market.id })
    await send(cy, 'MARKET_FLAG', { marketId: market.id })
    await send(ada, 'MARKET_VOTE', { marketId: market.id, optionId: market.options[0]!.id })
    await send(ed, 'MARKET_VOTE', { marketId: market.id, optionId: market.options[1]!.id })
    await pass(MARKET_RULES.voteWindowMs)
    expect((await read(bo, market.id)).status).toBe('CANCELLED')
    expect([await balance(bo), await balance(cy), await balance(di)]).toEqual([1_000, 1_000, 1_000])
  })

  it('claws profit already taken back on cancellation, never below zero', async () => {
    const { ada, ruth, bo, cy } = await cast()
    const market = await open(ada, ruth)
    await bet(bo, market, 0, 100)
    await bet(cy, market, 0, 250)
    await send(bo, 'MARKET_SELL', { marketId: market.id, optionId: market.options[0]!.id, fraction: 1, minChips: 101 })
    expect(await balance(bo)).toBeGreaterThan(1_000)
    await declare(ruth, market, 0)
    expect([await balance(bo), await balance(cy)]).toEqual([1_000, 1_000])
    expect(await findMismatches(db)).toEqual([])
  })

  it('hands a silent resolver’s market to the creator after 48 h, and to an admin if the creator traded', async () => {
    const people = await cast()
    const { ada, ruth, bo } = people
    const boss = await member('boss', 0, { role: 'admin' })
    const mine = await open(ada, ruth)
    const traded = await open(bo, ruth)
    await bet(bo, traded, 0, 20)
    expect(await declare(ada, mine, 0)).toMatchObject({ error: 'forbidden' })
    await pass(3 * 24 * HOUR + MARKET_RULES.resolverIdleMs)
    expect(await read(ada, mine.id)).toMatchObject({ canDeclare: true, declarerId: ada.sub })
    expect(await read(bo, traded.id)).toMatchObject({ canDeclare: false, declarerId: boss.sub })
    expect(await declare(ruth, mine, 0)).toMatchObject({ error: 'forbidden' })
    expect(await declare(bo, traded, 0)).toMatchObject({ error: 'forbidden' })
    expect(await declare(boss, traded, 0)).toMatchObject({ ok: true })
    expect(await declare(ada, mine, 0)).toMatchObject({ ok: true })
    expect((await db.user.findUniqueOrThrow({ where: { id: boss.id } })).role).toBe(UserRole.ADMIN)
  })

  it('lets the resolver close betting early, and keeps comments', async () => {
    const { ada, ruth, bo } = await cast()
    const market = await open(ada, ruth)
    expect(await send(bo, 'MARKET_LOCK', { marketId: market.id })).toMatchObject({ error: 'forbidden' })
    expect(await send(ruth, 'MARKET_LOCK', { marketId: market.id })).toMatchObject({ ok: true })
    await send(bo, 'MARKET_COMMENT', { marketId: market.id, body: '  Too early!  ' })
    expect(await read(ada, market.id)).toMatchObject({ status: 'LOCKED', comments: [{ userId: bo.sub, body: 'Too early!' }] })
    const list = (await app.call('/api/v1/markets', ada.bearer)).body as MarketsMessage
    expect(list.markets.map((item) => item.id)).toEqual([market.id])
  })
})
