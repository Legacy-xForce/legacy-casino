/**
 * Prediction markets (PLAN.md §7.5). The maths and the rules are
 * `src/shared/markets/`; this keeps the books in the database. Everything that
 * changes a market holds its row until the transaction ends, so trades on it queue
 * up and each is priced against the one before. Chips move through the ledger.
 */
import { z } from '@hono/zod-openapi'
import { Prisma, UserRole, type Db, type Tx, type User } from './db.ts'
import { ApiError } from './errors.ts'
import { applyEntry, lockUser } from './ledger/ledger.ts'
import type { Intents } from './live/intents.ts'
import { describeError, type Logger } from './log.ts'
import { createRateLimiter, TRADE_LIMIT } from './rateLimit.ts'
import {
  LIQUIDITY,
  MARKET_RULES,
  bettors,
  buyBlocker,
  canDispute,
  cancellationDeltas,
  juryFor,
  only,
  prices,
  resolverAt,
  saleProceeds,
  sharesForChips,
  tallyVotes,
  tradingBlocker,
  type ApiMarket,
  type MarketBuyData,
  type MarketCommentData,
  type MarketCreateData,
  type MarketDeclareData,
  type MarketRefData,
  type MarketSellData,
  type MarketTrade,
  type MarketTradeResult,
  type MarketVoteData,
  type MarketsMessage,
  type TradingMarket,
} from './shared.ts'
import type { Broadcast } from './games/wheel.ts'

const ROOM = 'lobby'
const DAY = 86_400_000
const TICK_MS = 5_000
const HISTORY_POINTS = 48
const SETTLED_LISTED = 100
/** Stands for "any admin" in `resolverAt`. */
const ANY_ADMIN = 'admin'

const include = {
  options: { orderBy: { position: 'asc' } },
  trades: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
  disputes: { orderBy: { createdAt: 'asc' } },
  marketVotes: true,
  comments: { where: { deletedAt: null }, orderBy: { createdAt: 'asc' } },
} satisfies Prisma.PredictionMarketInclude

type Row = Prisma.PredictionMarketGetPayload<{ include: typeof include }>

const rulesTrades = (market: Row): MarketTrade[] =>
  market.trades.map((trade) => ({
    userId: trade.userId,
    optionId: trade.optionId,
    side: trade.side,
    chips: trade.chips,
    shares: trade.shares.toNumber(),
    at: trade.createdAt.getTime(),
  }))

const trading = (market: Row, now: number): TradingMarket => ({
  open: market.status === 'OPEN' && now < market.locksAt.getTime(),
  createdAt: market.createdAt.getTime(),
  locksAt: market.locksAt.getTime(),
  resolverId: market.resolverId,
  excludedIds: market.excludedUserIds,
  trades: rulesTrades(market),
})

const declarer = (market: Row, now: number) =>
  resolverAt(
    {
      resolverId: market.resolverId,
      creatorId: market.creatorId,
      excludedIds: market.excludedUserIds,
      trades: rulesTrades(market),
      locksAt: market.locksAt.getTime(),
    },
    ANY_ADMIN,
    now,
  )

const mayDeclare = (market: Row, user: Pick<User, 'id' | 'role'>, now: number) => {
  const who = declarer(market, now)
  return who === ANY_ADMIN ? user.role === UserRole.ADMIN && !market.excludedUserIds.includes(user.id) : who === user.id
}

const quantities = (market: Row) => market.options.map((option) => option.totalShares.toNumber())

async function activeIds(db: Db | Tx) {
  return (await db.user.findMany({ where: { active: true }, select: { id: true } })).map((user) => user.id)
}

export interface MarketDeps {
  db: Db
  log: Logger
  live: Pick<Broadcast, 'publish'>
  now?: () => number
}

export function createMarkets({ db, log, live, now = Date.now }: MarketDeps) {
  const trades = createRateLimiter(TRADE_LIMIT, now)
  let timer: ReturnType<typeof setInterval> | undefined

  const changed = (marketId: string) => live.publish(ROOM, 'markets:changed', { marketId })

  const throttle = (userId: string) => {
    if (!trades.take(userId)) throw new ApiError('rate_limited', 'Too many trades; wait a moment')
  }

  /** Runs `work` holding the market's row, and tells everyone afterwards. */
  async function on<T>(marketId: string, work: (tx: Tx, market: Row) => Promise<T>): Promise<T> {
    const result = await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "PredictionMarket" WHERE "id" = ${marketId} FOR UPDATE`
      const market = await tx.predictionMarket.findUnique({ where: { id: marketId }, include })
      if (!market) throw new ApiError('not_found', 'No such market')
      return work(tx, market)
    })
    changed(marketId)
    return result
  }

  const optionIndex = (market: Row, optionId: string) => {
    const index = market.options.findIndex((option) => option.id === optionId)
    if (index < 0) throw new ApiError('bad_request', 'Pick an outcome')
    return index
  }

  async function recordPrices(tx: Tx, marketId: string) {
    const options = await tx.marketOption.findMany({ where: { marketId }, orderBy: { position: 'asc' } })
    const next = prices(
      options.map((option) => option.totalShares.toNumber()),
      LIQUIDITY,
    )
    await tx.marketPricePoint.createMany({
      data: options.map((option, index) => ({ marketId, optionId: option.id, price: next[index]!.toFixed(6), createdAt: new Date(now()) })),
    })
  }

  /** Moves one member's holding and the maker's book by `delta` shares, and records the trade. */
  async function book(tx: Tx, market: Row, userId: string, optionId: string, side: 'BUY' | 'SELL', chips: number, shares: Prisma.Decimal) {
    const delta = side === 'BUY' ? shares : shares.negated()
    const held = await tx.marketPosition.findUnique({ where: { userId_optionId: { userId, optionId } } })
    const before = held?.shares ?? new Prisma.Decimal(0)
    const after = before.plus(delta)
    const spent = (held?.avgPrice ?? new Prisma.Decimal(0)).times(before)
    const avgPrice = (side === 'BUY' ? spent.plus(chips).dividedBy(after) : (held?.avgPrice ?? new Prisma.Decimal(0))).toFixed(6)
    await tx.marketPosition.upsert({
      where: { userId_optionId: { userId, optionId } },
      create: { userId, optionId, marketId: market.id, shares: after, avgPrice },
      update: { shares: after, avgPrice },
    })
    await tx.marketOption.update({ where: { id: optionId }, data: { totalShares: { increment: delta } } })
    const trade = await tx.marketTrade.create({
      data: { marketId: market.id, userId, optionId, side, chips, shares, createdAt: new Date(now()) },
    })
    await recordPrices(tx, market.id)
    if (!chips) return (await lockUser(tx, userId)).balance.toNumber()
    const posted = await applyEntry(tx, {
      userId,
      amount: side === 'BUY' ? -chips : chips,
      type: side === 'BUY' ? 'MARKET_BUY' : 'MARKET_SELL',
      idempotencyKey: `market-trade:${trade.id}`,
      reference: { type: 'MARKET', id: market.id },
    })
    return posted.balance.toNumber()
  }

  async function create(userId: string, data: MarketCreateData) {
    throttle(userId)
    const marketId = await db.$transaction(async (tx) => {
      await lockUser(tx, userId)
      if ((await tx.predictionMarket.count({ where: { creatorId: userId, status: 'OPEN' } })) >= MARKET_RULES.maxOpenPerCreator) {
        throw new ApiError('bad_request', `You already have ${MARKET_RULES.maxOpenPerCreator} open markets`)
      }
      const named = [...new Set([data.resolverId, ...data.excludedIds])]
      const users = await tx.user.findMany({ where: { oidcSub: { in: named }, active: true } })
      if (users.length !== named.length) throw new ApiError('bad_request', 'Someone named here is not a member')
      const internal = new Map(users.map((user) => [user.oidcSub, user.id]))
      if (data.excludedIds.includes(data.resolverId)) {
        throw new ApiError('bad_request', 'The resolver cannot be someone who can influence the outcome')
      }
      const market = await tx.predictionMarket.create({
        data: {
          creatorId: userId,
          resolverId: internal.get(data.resolverId)!,
          excludedUserIds: [...new Set(data.excludedIds)].map((sub) => internal.get(sub)!),
          question: data.question,
          liquidityParam: LIQUIDITY,
          createdAt: new Date(now()),
          locksAt: new Date(now() + data.lockDays * DAY),
          options: { create: data.options.map((label, position) => ({ label, position })) },
        },
      })
      await recordPrices(tx, market.id)
      return market.id
    })
    changed(marketId)
    return { marketId }
  }

  async function buy(userId: string, { marketId, optionId, chips, minShares }: MarketBuyData): Promise<MarketTradeResult> {
    throttle(userId)
    return on(marketId, async (tx, market) => {
      const index = optionIndex(market, optionId)
      const { balance } = await lockUser(tx, userId)
      const refused = buyBlocker(trading(market, now()), userId, chips, balance.toNumber(), now())
      if (refused) throw new ApiError(refused === 'Not enough chips.' ? 'insufficient_funds' : 'bad_request', refused)
      const shares = sharesForChips(quantities(market), index, chips, market.liquidityParam.toNumber())
      if (shares < minShares) throw new ApiError('bad_request', 'The odds moved; check the new quote')
      return { balance: await book(tx, market, userId, optionId, 'BUY', chips, new Prisma.Decimal(shares.toFixed(6))), chips }
    })
  }

  async function sell(userId: string, { marketId, optionId, fraction, minChips }: MarketSellData): Promise<MarketTradeResult> {
    throttle(userId)
    return on(marketId, async (tx, market) => {
      const index = optionIndex(market, optionId)
      const refused = tradingBlocker(trading(market, now()), userId, now())
      if (refused) throw new ApiError('bad_request', refused)
      const position = await tx.marketPosition.findUnique({ where: { userId_optionId: { userId, optionId } } })
      const held = position?.shares ?? new Prisma.Decimal(0)
      const shares = fraction >= 1 ? held : held.times(fraction).toDecimalPlaces(6, Prisma.Decimal.ROUND_DOWN)
      if (!shares.greaterThan(0)) throw new ApiError('bad_request', 'You hold nothing on this outcome')
      const chips = saleProceeds(
        quantities(market),
        only(index, shares.toNumber(), market.options.length),
        market.liquidityParam.toNumber(),
      )
      if (chips < minChips) throw new ApiError('bad_request', 'The odds moved; check the new quote')
      return { balance: await book(tx, market, userId, optionId, 'SELL', chips, shares), chips }
    })
  }

  async function lock(userId: string, { marketId }: MarketRefData) {
    return on(marketId, async (tx, market) => {
      const user = await tx.user.findUniqueOrThrow({ where: { id: userId } })
      if (market.status !== 'OPEN') throw new ApiError('bad_request', 'Betting is already closed')
      if (!mayDeclare(market, user, now())) throw new ApiError('forbidden', 'Only the resolver can close betting early')
      await tx.predictionMarket.update({
        where: { id: market.id },
        data: { status: 'LOCKED', locksAt: new Date(Math.min(market.locksAt.getTime(), now())) },
      })
      return {}
    })
  }

  /** Returns every member's net spend; profit already taken comes back as far as their balance goes. */
  async function cancel(tx: Tx, market: Row, reason: string) {
    const traded = rulesTrades(market)
    const balances = new Map<string, number>()
    for (const userId of [...new Set(traded.map((trade) => trade.userId))].sort()) {
      balances.set(userId, Math.floor((await lockUser(tx, userId)).balance.toNumber()))
    }
    for (const [userId, delta] of Object.entries(cancellationDeltas(traded, (userId) => balances.get(userId) ?? 0))) {
      await applyEntry(tx, {
        userId,
        amount: delta,
        type: 'MARKET_CANCEL_REFUND',
        idempotencyKey: `market-cancel:${market.id}:${userId}`,
        reference: { type: 'MARKET', id: market.id },
      })
    }
    await close(tx, market.id, { status: 'CANCELLED', winningOptionId: null, cancellationReason: reason })
  }

  async function close(tx: Tx, marketId: string, data: Prisma.PredictionMarketUpdateInput) {
    await tx.predictionMarket.update({ where: { id: marketId }, data: { ...data, settledAt: new Date(now()) } })
    await tx.marketDispute.updateMany({ where: { marketId }, data: { status: 'RESOLVED' } })
  }

  /** One share of the winning outcome pays one chip; fractions stay with the maker. */
  async function settle(tx: Tx, market: Row, optionId: string) {
    const winners = await tx.marketPosition.findMany({ where: { optionId, shares: { gt: 0 } }, orderBy: { userId: 'asc' } })
    for (const position of winners) {
      const chips = position.shares.floor()
      if (!chips.greaterThan(0)) continue
      await applyEntry(tx, {
        userId: position.userId,
        amount: chips,
        type: 'MARKET_SETTLEMENT',
        idempotencyKey: `market-settle:${market.id}:${position.userId}`,
        reference: { type: 'MARKET', id: market.id },
      })
    }
    await close(tx, market.id, { status: 'RESOLVED', winningOptionId: optionId })
  }

  async function declare(userId: string, { marketId, optionId, note }: MarketDeclareData) {
    return on(marketId, async (tx, market) => {
      if (market.status !== 'OPEN' && market.status !== 'LOCKED') throw new ApiError('bad_request', 'This market cannot be resolved now')
      optionIndex(market, optionId)
      const user = await tx.user.findUniqueOrThrow({ where: { id: userId } })
      if (!mayDeclare(market, user, now())) throw new ApiError('forbidden', 'The result is not yours to declare')
      const declared = {
        declaredById: userId,
        resolutionNote: note,
        locksAt: new Date(Math.min(market.locksAt.getTime(), now())),
        resolvesAt: new Date(now()),
      }
      if (bettors(rulesTrades(market)).length < MARKET_RULES.minBettors) {
        await tx.predictionMarket.update({ where: { id: market.id }, data: declared })
        await cancel(tx, market, 'quorum')
      } else {
        await tx.predictionMarket.update({
          where: { id: market.id },
          data: {
            ...declared,
            status: 'PENDING_SETTLEMENT',
            winningOptionId: optionId,
            settlesAt: new Date(now() + MARKET_RULES.settlementDelayMs),
          },
        })
      }
      return {}
    })
  }

  async function flag(userId: string, { marketId }: MarketRefData) {
    return on(marketId, async (tx, market) => {
      if (market.status !== 'PENDING_SETTLEMENT' || now() >= market.settlesAt!.getTime()) {
        throw new ApiError('bad_request', 'There is no result to dispute')
      }
      if (!canDispute(rulesTrades(market), market.declaredById!, userId)) {
        throw new ApiError('forbidden', 'Only people who bet on this market can flag it')
      }
      if (market.disputes.some((dispute) => dispute.flaggerId === userId)) return {}
      await tx.marketDispute.create({ data: { marketId: market.id, flaggerId: userId } })
      if (market.disputes.length + 1 >= MARKET_RULES.disputesNeeded) {
        await tx.marketDispute.updateMany({ where: { marketId: market.id }, data: { status: 'VOTING' } })
        await tx.predictionMarket.update({
          where: { id: market.id },
          data: { status: 'DISPUTED', settlesAt: null, voteEndsAt: new Date(now() + MARKET_RULES.voteWindowMs) },
        })
      }
      return {}
    })
  }

  async function closeVote(tx: Tx, market: Row, votes: Record<string, string>) {
    const winner = tallyVotes(votes)
    if (winner) await settle(tx, market, winner)
    else await cancel(tx, market, 'vote')
  }

  async function vote(userId: string, { marketId, optionId }: MarketVoteData) {
    return on(marketId, async (tx, market) => {
      if (market.status !== 'DISPUTED' || now() >= market.voteEndsAt!.getTime()) throw new ApiError('bad_request', 'No vote is open')
      optionIndex(market, optionId)
      const jury = juryFor(await activeIds(tx), rulesTrades(market), market.declaredById!)
      if (!jury.includes(userId)) throw new ApiError('forbidden', 'You are not on this jury')
      await tx.marketVote.upsert({
        where: { marketId_userId: { marketId, userId } },
        create: { marketId, userId, optionId },
        update: { optionId },
      })
      const votes: Record<string, string> = Object.fromEntries(market.marketVotes.map((item) => [item.userId, item.optionId]))
      votes[userId] = optionId
      if (jury.every((id) => votes[id])) await closeVote(tx, market, votes)
      return {}
    })
  }

  async function comment(userId: string, { marketId, body }: MarketCommentData) {
    throttle(userId)
    return on(marketId, async (tx, market) => {
      await tx.marketComment.create({ data: { marketId: market.id, userId, body, createdAt: new Date(now()) } })
      return {}
    })
  }

  /** Applies whatever time alone decides: closing, paying out, ending a vote. */
  async function advance() {
    const at = new Date(now())
    const due = await db.predictionMarket.findMany({
      where: {
        OR: [
          { status: 'OPEN', locksAt: { lte: at } },
          { status: 'PENDING_SETTLEMENT', settlesAt: { lte: at } },
          { status: 'DISPUTED', voteEndsAt: { lte: at } },
        ],
      },
      select: { id: true },
    })
    for (const { id } of due) {
      // Read again under the lock: a member may have got there first.
      await on(id, async (tx, market) => {
        if (market.status === 'OPEN' && market.locksAt <= at) {
          await tx.predictionMarket.update({ where: { id }, data: { status: 'LOCKED' } })
        } else if (market.status === 'PENDING_SETTLEMENT' && market.settlesAt! <= at) {
          await settle(tx, market, market.winningOptionId!)
        } else if (market.status === 'DISPUTED' && market.voteEndsAt! <= at) {
          await closeVote(tx, market, Object.fromEntries(market.marketVotes.map((item) => [item.userId, item.optionId])))
        }
      }).catch((error: unknown) => log.error('market could not move on', { marketId: id, error: describeError(error) }))
    }
  }

  /** The markets as `viewer` may see them: one of them, or the open and recent ones. */
  async function view(viewer: Pick<User, 'id' | 'role'>, marketId?: string): Promise<MarketsMessage> {
    const settled = { in: ['RESOLVED', 'CANCELLED'] as ('RESOLVED' | 'CANCELLED')[] }
    const rows = marketId
      ? await db.predictionMarket.findMany({ where: { id: marketId }, include })
      : [
          ...(await db.predictionMarket.findMany({ where: { NOT: { status: settled } }, include })),
          ...(await db.predictionMarket.findMany({
            where: { status: settled },
            include,
            orderBy: { settledAt: 'desc' },
            take: SETTLED_LISTED,
          })),
        ].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    if (marketId && !rows.length) throw new ApiError('not_found', 'No such market')
    const points = await db.marketPricePoint.findMany({
      where: { marketId: { in: rows.map((row) => row.id) } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { optionId: true, price: true },
    })
    const history = Map.groupBy(points, (point) => point.optionId)
    const users = await db.user.findMany()
    const sub = new Map(users.map((user) => [user.id, user.oidcSub]))
    const external = (id: string) => sub.get(id)!
    const active = users.filter((user) => user.active).map((user) => user.id)
    const admin = users.find((user) => user.active && user.role === UserRole.ADMIN)
    const time = now()

    const markets: ApiMarket[] = rows.map((market) => {
      const traded = rulesTrades(market)
      const price = prices(quantities(market), market.liquidityParam.toNumber())
      const who = declarer(market, time)
      const disputed = market.status === 'DISPUTED'
      return {
        id: market.id,
        question: market.question,
        status: market.status === 'OPEN' && time >= market.locksAt.getTime() ? 'LOCKED' : market.status,
        creatorId: external(market.creatorId),
        resolverId: external(market.resolverId),
        excludedIds: market.excludedUserIds.map(external),
        options: market.options.map((option, index) => ({
          id: option.id,
          label: option.label,
          shares: option.totalShares.toNumber(),
          price: price[index]!,
          history: (history.get(option.id) ?? []).slice(-HISTORY_POINTS).map((point) => point.price.toNumber()),
        })),
        createdAt: market.createdAt.getTime(),
        locksAt: market.locksAt.getTime(),
        settlesAt: market.settlesAt?.getTime() ?? null,
        voteEndsAt: market.voteEndsAt?.getTime() ?? null,
        resolvedAt: market.settledAt?.getTime() ?? null,
        declaredBy: market.declaredById ? external(market.declaredById) : null,
        resolutionNote: market.resolutionNote,
        winningOptionId: market.winningOptionId,
        volume: traded.reduce((sum, trade) => sum + trade.chips, 0),
        trades: traded.filter((trade) => trade.userId === viewer.id).map(({ userId: _, ...trade }) => trade),
        declarerId: who === ANY_ADMIN ? (admin?.oidcSub ?? external(market.resolverId)) : external(who),
        canDeclare: (market.status === 'OPEN' || market.status === 'LOCKED') && mayDeclare(market, viewer, time),
        canDispute: market.status === 'PENDING_SETTLEMENT' && canDispute(traded, market.declaredById!, viewer.id),
        disputedBy: market.disputes.map((dispute) => external(dispute.flaggerId)),
        jury: disputed ? juryFor(active, traded, market.declaredById!).map(external) : [],
        yourVote: market.marketVotes.find((item) => item.userId === viewer.id)?.optionId ?? null,
        voteCount: market.marketVotes.length,
        comments: market.comments.map((item) => ({
          id: item.id,
          userId: external(item.userId),
          body: item.body,
          createdAt: item.createdAt.getTime(),
        })),
      }
    })
    return {
      serverNow: time,
      markets,
      members: users.map((user) => ({
        id: user.oidcSub,
        username: user.username,
        displayName: user.displayName,
        avatarUrl: user.avatarUrl,
      })),
    }
  }

  return {
    create,
    buy,
    sell,
    lock,
    declare,
    flag,
    vote,
    comment,
    advance,
    view,
    start() {
      const run = () => void advance().catch((error) => log.error('market clock failed', { error: describeError(error) }))
      run()
      timer ??= setInterval(run, TICK_MS)
    },
    stop() {
      clearInterval(timer)
      timer = undefined
    },
  }
}

export type Markets = ReturnType<typeof createMarkets>

const id = z.string().min(1).max(64)
const text = (max: number) => z.string().trim().min(1).max(max)
const Ref = z.object({ marketId: id }) satisfies z.ZodType<MarketRefData>
const Create = z.object({
  question: text(200),
  options: z
    .array(text(60))
    .min(MARKET_RULES.minOutcomes)
    .max(MARKET_RULES.maxOutcomes)
    .refine((labels) => new Set(labels.map((label) => label.toLowerCase())).size === labels.length),
  lockDays: z.int().min(1).max(90),
  resolverId: id,
  excludedIds: z.array(id).max(50),
})
const chips = z.int().min(0).max(1_000_000_000)
const Buy = z.object({
  marketId: id,
  optionId: id,
  chips: z.int().min(MARKET_RULES.minTrade).max(MARKET_RULES.netSpendCap),
  minShares: z.number().min(0),
})
const Sell = z.object({ marketId: id, optionId: id, fraction: z.number().gt(0).max(1), minChips: chips })
const Declare = z.object({ marketId: id, optionId: id, note: text(500) })
const Vote = z.object({ marketId: id, optionId: id })
const Comment = z.object({ marketId: id, body: text(500) })

export function registerMarkets(intents: Intents, markets: Markets) {
  intents.register<MarketCreateData>('MARKET_CREATE', { data: Create, handle: ({ userId, data }) => markets.create(userId, data) })
  intents.register<MarketBuyData>('MARKET_BUY', { data: Buy, handle: ({ userId, data }) => markets.buy(userId, data) })
  intents.register<MarketSellData>('MARKET_SELL', { data: Sell, handle: ({ userId, data }) => markets.sell(userId, data) })
  intents.register<MarketRefData>('MARKET_LOCK', { data: Ref, handle: ({ userId, data }) => markets.lock(userId, data) })
  intents.register<MarketDeclareData>('MARKET_DECLARE', { data: Declare, handle: ({ userId, data }) => markets.declare(userId, data) })
  intents.register<MarketRefData>('MARKET_FLAG', { data: Ref, handle: ({ userId, data }) => markets.flag(userId, data) })
  intents.register<MarketVoteData>('MARKET_VOTE', { data: Vote, handle: ({ userId, data }) => markets.vote(userId, data) })
  intents.register<MarketCommentData>('MARKET_COMMENT', { data: Comment, handle: ({ userId, data }) => markets.comment(userId, data) })
}
