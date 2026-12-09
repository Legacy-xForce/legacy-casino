/**
 * Chat, group activity and presence (PLAN.md §5.4). Chat is spoken as an intent and
 * echoed to everyone. Activity is never written by a client: it is read back from what
 * the ledger and the markets settled, so no one can announce a win they did not have.
 * Presence is who has a live connection, and the place each says they are in.
 */
import { z } from '@hono/zod-openapi'
import type { Db, GameKind, Prisma } from './db.ts'
import { ApiError } from './errors.ts'
import type { Broadcast } from './games/wheel.ts'
import type { Intents } from './live/intents.ts'
import { describeError, type Logger } from './log.ts'
import { createRateLimiter, type Limit } from './rateLimit.ts'
import {
  CHAT_BODY_MAX,
  CHAT_ROOM,
  type ApiActivityEvent,
  type ApiChatMessage,
  type ApiMember,
  type ApiPresence,
  type ChatSendData,
  type PresenceSetData,
} from './shared.ts'

const ROOM = 'lobby'
const POLL_MS = 3_000
/** A settlement is stamped before it commits, so look back a little for late ones. */
const LOOKBACK_MS = 10_000
const BIG_WIN_GAP_MS = 10 * 60_000
/** Chips won on a round (payout less stake) that make the feed. */
const BIG_WIN_NET = 1_000
const BIG_WIN_MULTIPLIER = 25
const BIG_WIN_MULTIPLIER_NET = 250
const CHAT_PAGE = 50
const FEED_PAGE = 40
const PRESENCE_DELAY_MS = 400
const CHAT_LIMIT: Limit = { burst: 5, perSecond: 0.5 }

const GAMES: Record<GameKind, { kind: string; label: string }> = {
  SLOTS: { kind: 'SLOT_WIN', label: 'Esqueleto Explosivo' },
  CRAZY_TIME: { kind: 'CRAZY_WIN', label: 'Crazy Time' },
  ROULETTE: { kind: 'ROULETTE_WIN', label: 'Roulette' },
  BLACKJACK: { kind: 'BLACKJACK_WIN', label: 'Blackjack' },
  POKER: { kind: 'POKER_WIN', label: 'Poker' },
}

type Person = { oidcSub: string; username: string; displayName: string; avatarUrl: string | null }

export const memberOf = (user: Person): ApiMember => ({
  id: user.oidcSub,
  username: user.username,
  displayName: user.displayName,
  avatarUrl: user.avatarUrl,
})

const chips = (n: number) => Math.round(n).toLocaleString('en-US')

export interface SocialDeps {
  db: Db
  log: Logger
  live: Pick<Broadcast, 'publish'>
  /** Internal ids of the members with a connection open. */
  online: () => string[]
  now?: () => number
}

export function createSocial({ db, log, live, online, now = Date.now }: SocialDeps) {
  const chatting = createRateLimiter(CHAT_LIMIT, now)
  const places = new Map<string, string>()
  const lastBigWin = new Map<string, number>()
  const seen = new Set<string>()
  // Settlements are stamped by the database host's clock, so this reads the real one.
  let cursor = Date.now()
  let timer: ReturnType<typeof setInterval> | undefined
  let presenceTimer: ReturnType<typeof setTimeout> | undefined
  let polling: Promise<void> | null = null

  // ---- chat

  const chatBody = (row: Prisma.ChatMessageGetPayload<{ include: { user: true } }>): ApiChatMessage => ({
    id: row.id,
    roomId: row.roomId,
    userId: row.user.oidcSub,
    member: memberOf(row.user),
    body: row.body,
    createdAt: row.createdAt.getTime(),
  })

  async function say(userId: string, { room, body }: ChatSendData) {
    const text = body.trim()
    if (!CHAT_ROOM.test(room)) throw new ApiError('bad_request', 'No such room')
    if (!text || text.length > CHAT_BODY_MAX) throw new ApiError('bad_request', `A message is 1 to ${CHAT_BODY_MAX} characters`)
    if (!chatting.take(userId)) throw new ApiError('rate_limited', 'You are talking too fast; wait a moment')
    const row = await db.chatMessage.create({
      data: { roomType: 'ROOM', roomId: room, userId, body: text, createdAt: new Date(now()) },
      include: { user: true },
    })
    const message = chatBody(row)
    live.publish(ROOM, 'chat:message', message)
    return { id: message.id }
  }

  async function history(room: string): Promise<ApiChatMessage[]> {
    if (!CHAT_ROOM.test(room)) throw new ApiError('not_found', 'No such room')
    const rows = await db.chatMessage.findMany({
      where: { roomType: 'ROOM', roomId: room, deletedAt: null },
      orderBy: { createdAt: 'desc' },
      take: CHAT_PAGE,
      include: { user: true },
    })
    return rows.reverse().map(chatBody)
  }

  // ---- activity

  type Event = { userId: string; kind: string; title: string; detail: string; multiplier?: number; at?: number }

  async function record({ userId, kind, title, detail, multiplier, at }: Event) {
    const row = await db.activityEvent.create({
      data: { userId, kind, payload: { title, detail, ...(multiplier ? { multiplier } : {}) }, createdAt: new Date(at ?? now()) },
      include: { user: true },
    })
    live.publish(ROOM, 'activity:new', eventBody(row))
  }

  const eventBody = (row: Prisma.ActivityEventGetPayload<{ include: { user: true } }>): ApiActivityEvent => {
    const payload = row.payload as { title: string; detail: string; multiplier?: number }
    return {
      id: row.id,
      kind: row.kind,
      userId: row.user!.oidcSub,
      member: memberOf(row.user!),
      title: payload.title,
      detail: payload.detail,
      ...(payload.multiplier ? { multiplier: payload.multiplier } : {}),
      createdAt: row.createdAt.getTime(),
    }
  }

  async function feed(): Promise<ApiActivityEvent[]> {
    const rows = await db.activityEvent.findMany({
      where: { userId: { not: null } },
      orderBy: { createdAt: 'desc' },
      take: FEED_PAGE,
      include: { user: true },
    })
    return rows.map(eventBody)
  }

  /** One big win per member per ten minutes; the rest stay in the ledger. */
  function bigWinAllowed(userId: string) {
    const last = lastBigWin.get(userId)
    if (last !== undefined && now() - last < BIG_WIN_GAP_MS) return false
    lastBigWin.set(userId, now())
    return true
  }

  const fresh = (id: string) => {
    if (seen.has(id)) return false
    seen.add(id)
    if (seen.size > 2_000) seen.delete(seen.values().next().value!)
    return true
  }

  async function wins(since: Date) {
    const rounds = await db.gameRound.findMany({
      where: { status: 'SETTLED', settledAt: { gt: since } },
      orderBy: { settledAt: 'asc' },
      include: { bets: { include: { user: true } } },
    })
    for (const round of rounds) {
      if (!fresh(`round:${round.id}`)) continue
      const byMember = new Map<string, { user: (typeof round.bets)[number]['user']; stake: number; paid: number }>()
      for (const bet of round.bets) {
        const entry = byMember.get(bet.userId) ?? { user: bet.user, stake: 0, paid: 0 }
        entry.stake += bet.amount.toNumber()
        entry.paid += bet.payout.toNumber()
        byMember.set(bet.userId, entry)
      }
      const game = GAMES[round.game]
      for (const [userId, { user, stake, paid }] of byMember) {
        const net = paid - stake
        const multiplier = stake > 0 ? Math.round(paid / stake) : 0
        const big = net >= BIG_WIN_NET || (multiplier >= BIG_WIN_MULTIPLIER && net >= BIG_WIN_MULTIPLIER_NET)
        if (!big || !bigWinAllowed(userId)) continue
        await record({
          userId,
          kind: game.kind,
          title: `${user.displayName} won ${chips(paid)} chips`,
          detail: `${game.label} · +${chips(net)} chips`,
          multiplier: multiplier >= 2 ? multiplier : undefined,
          at: round.settledAt?.getTime(),
        })
      }
    }
  }

  async function markets(since: Date) {
    const opened = await db.predictionMarket.findMany({ where: { createdAt: { gt: since } }, include: { creator: true } })
    for (const market of opened) {
      if (!fresh(`opened:${market.id}`)) continue
      await record({
        userId: market.creatorId,
        kind: 'MARKET_CREATED',
        title: `${market.creator.displayName} opened a new market`,
        detail: market.question,
        at: market.createdAt.getTime(),
      })
    }
    const settled = await db.predictionMarket.findMany({
      where: { status: 'RESOLVED', settledAt: { gt: since } },
      include: { creator: true, options: true },
    })
    for (const market of settled) {
      if (!fresh(`resolved:${market.id}`)) continue
      const winner = market.options.find((option) => option.id === market.winningOptionId)
      await record({
        userId: market.creatorId,
        kind: 'MARKET_RESOLVED',
        title: 'Market resolved',
        detail: `${market.question} → ${winner?.label ?? 'cancelled'}`,
        at: market.settledAt?.getTime(),
      })
    }
  }

  async function claims(since: Date) {
    const made = await db.dailyClaim.findMany({ where: { type: 'DAILY_CLAIM', createdAt: { gt: since } }, include: { user: true } })
    for (const claim of made) {
      if (!fresh(`claim:${claim.id}`)) continue
      await record({
        userId: claim.userId,
        kind: 'DAILY_CLAIM',
        title: `${claim.user.displayName} claimed the daily drop`,
        detail: claim.user.loginStreak > 1 ? `${claim.user.loginStreak} day streak` : 'First day',
        at: claim.createdAt.getTime(),
      })
    }
  }

  /** Reads what happened since the last look and announces it. Calls overlap safely. */
  function poll(): Promise<void> {
    polling ??= (async () => {
      const since = new Date(cursor - LOOKBACK_MS)
      cursor = Date.now()
      await wins(since)
      await markets(since)
      await claims(since)
    })()
      .catch((error: unknown) => log.error('activity could not be read', { error: describeError(error) }))
      .finally(() => (polling = null))
    return polling
  }

  // ---- presence

  async function presence(): Promise<ApiPresence> {
    const ids = online()
    const users = ids.length ? await db.user.findMany({ where: { id: { in: ids }, active: true } }) : []
    const where: Record<string, string> = {}
    for (const user of users) {
      const place = places.get(user.id)
      if (place) where[user.oidcSub] = place
    }
    return { online: users.map(memberOf), where }
  }

  async function announce() {
    live.publish(ROOM, 'presence:update', await presence())
  }

  /** A connection opened or closed. Several in a burst make one message. */
  function changed() {
    clearTimeout(presenceTimer)
    presenceTimer = setTimeout(() => {
      // A member who went offline is no longer anywhere.
      const here = new Set(online())
      for (const id of places.keys()) if (!here.has(id)) places.delete(id)
      announce().catch((error: unknown) => log.error('presence could not be sent', { error: describeError(error) }))
    }, PRESENCE_DELAY_MS)
    presenceTimer.unref?.()
  }

  function setPlace(userId: string, place: string) {
    if (place) places.set(userId, place)
    else places.delete(userId)
    changed()
  }

  return {
    say,
    history,
    feed,
    presence,
    changed,
    setPlace,
    poll,
    start() {
      // What happened before now was announced by the last run.
      cursor = Date.now() + LOOKBACK_MS
      timer = setInterval(() => void poll(), POLL_MS)
      timer.unref?.()
    },
    stop() {
      clearInterval(timer)
      clearTimeout(presenceTimer)
    },
  }
}

export type Social = ReturnType<typeof createSocial>

const Say = z.object({
  room: z.string().min(1).max(32),
  body: z
    .string()
    .min(1)
    .max(CHAT_BODY_MAX * 2),
})
const Place = z.object({ place: z.string().max(40) })

export function registerSocial(intents: Intents, social: Social) {
  intents.register<ChatSendData>('CHAT_SEND', { data: Say, handle: ({ userId, data }) => social.say(userId, data) })
  intents.register<PresenceSetData>('PRESENCE_SET', {
    data: Place,
    handle: async ({ userId, data }) => {
      social.setPlace(userId, data.place.trim())
      return {}
    },
  })
}
