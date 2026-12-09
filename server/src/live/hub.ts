/**
 * The live connection (PLAN.md §8): Socket.IO opened with a single-use ticket, rooms
 * for what is public, a private channel per member, and intents going in.
 */
import type { Server as HttpServer } from 'node:http'
import { Server, type Socket } from 'socket.io'
import type { Sessions } from '../auth/sessions.ts'
import type { TicketGrant, Tickets } from '../auth/tickets.ts'
import type { Db } from '../db.ts'
import { describeError, type Logger } from '../log.ts'
import { createRateLimiter, INTENT_LIMIT } from '../rateLimit.ts'
import type { LiveBye, LiveHello } from '../shared.ts'
import type { Intents } from './intents.ts'

const CONNECTIONS_PER_MEMBER = 8
const ROOMS_PER_CONNECTION = 50

interface Held {
  grant: TicketGrant
  clientId: string
  expiry?: ReturnType<typeof setTimeout>
}

type Reply = (answer: unknown) => void

export interface HubDeps {
  db: Db
  tickets: Tickets
  sessions: Sessions
  intents: Intents
  corsOrigins: string[]
  log: Logger
  /** A member's first connection opened or their last one closed. */
  onPresence?: () => void
  now?: () => number
}

const userRoom = (userId: string) => `user:${userId}`
const sessionRoom = (sid: string) => `sid:${sid}`

export function createHub(server: HttpServer, { db, tickets, sessions, intents, corsOrigins, log, onPresence, now = Date.now }: HubDeps) {
  const io = new Server(server, {
    serveClient: false,
    transports: ['websocket'],
    maxHttpBufferSize: 16 * 1024,
    // Browsers say where they come from; the ticket is what admits anyone.
    allowRequest: (request, decide) => decide(null, !request.headers.origin || corsOrigins.includes(request.headers.origin)),
  })
  const subscribing = createRateLimiter(INTENT_LIMIT, now)

  const held = (socket: Socket) => socket.data as Held

  async function admit(ticket: unknown): Promise<TicketGrant | null> {
    if (typeof ticket !== 'string') return null
    const grant = tickets.redeem(ticket)
    if (!grant || grant.tokenExpiresAt <= now()) return null
    if (grant.sid && (await sessions.isRevoked(grant.sid))) return null
    const user = await db.user.findUnique({ where: { id: grant.userId }, select: { active: true } })
    return user?.active ? grant : null
  }

  function close(socket: Socket, reason: LiveBye['reason']) {
    socket.emit('bye', { reason } satisfies LiveBye)
    socket.disconnect(true)
  }

  /** The connection lives as long as the token behind its latest ticket. */
  function keep(socket: Socket, grant: TicketGrant) {
    const state = held(socket)
    if (state.grant.sid && state.grant.sid !== grant.sid) void socket.leave(sessionRoom(state.grant.sid))
    state.grant = grant
    if (grant.sid) void socket.join(sessionRoom(grant.sid))
    clearTimeout(state.expiry)
    state.expiry = setTimeout(() => close(socket, 'token_expired'), Math.max(0, grant.tokenExpiresAt - now()))
  }

  async function mayWatch(room: string): Promise<boolean> {
    if (room === 'lobby') return true
    const [, kind, id] = /^(market|table|round):([\w-]{1,64})$/.exec(room) ?? []
    if (!id) return false
    const where = { where: { id }, select: { id: true } } as const
    if (kind === 'market') return (await db.predictionMarket.findUnique(where)) !== null
    if (kind === 'table') return (await db.gameTable.findUnique(where)) !== null
    return (await db.gameRound.findUnique(where)) !== null
  }

  io.use((socket, next) => {
    const { ticket, clientId } = socket.handshake.auth as Record<string, unknown>
    if (typeof clientId !== 'string' || !/^[\w-]{8,64}$/.test(clientId)) return next(new Error('bad_request'))
    admit(ticket).then(
      (grant) => {
        if (!grant) return next(new Error('unauthorized'))
        Object.assign(socket.data, { grant, clientId } satisfies Held)
        next()
      },
      (error: unknown) => {
        log.error('live connection failed', { error: describeError(error) })
        next(new Error('internal'))
      },
    )
  })

  io.on('connection', (socket) => {
    const { grant, clientId } = held(socket)
    const { userId } = grant

    const mine = io.sockets.adapter.rooms.get(userRoom(userId))
    if (mine && mine.size >= CONNECTIONS_PER_MEMBER) io.sockets.sockets.get(mine.values().next().value!)?.disconnect(true)
    void socket.join([userRoom(userId), 'lobby'])
    keep(socket, grant)
    if (!mine?.size) onPresence?.()

    // Every listener is attached before anything awaits: a client may speak at once.
    socket.on('intent', async (raw: unknown, reply: unknown) => {
      const { grant } = held(socket)
      const ack = await intents.dispatch({ userId, clientId, connectionId: socket.id, scopes: grant.scopes }, raw)
      if (typeof reply === 'function') (reply as Reply)(ack)
    })

    /** A fresh ticket extends the connection, so a token refresh does not cut it. */
    socket.on('renew', async (ticket: unknown, reply: unknown) => {
      const next = await admit(ticket).catch(() => null)
      const ok = next !== null && next.userId === userId
      if (ok) keep(socket, next)
      if (typeof reply === 'function') (reply as Reply)({ ok })
    })

    socket.on('subscribe', async (room: unknown, reply: unknown) => {
      const ok =
        typeof room === 'string' &&
        subscribing.take(socket.id) &&
        socket.rooms.size < ROOMS_PER_CONNECTION &&
        (await mayWatch(room).catch(() => false))
      if (ok) await socket.join(room)
      if (typeof reply === 'function') (reply as Reply)({ ok })
    })

    socket.on('unsubscribe', (room: unknown) => {
      if (typeof room === 'string' && /^(lobby|(market|table|round):)/.test(room)) void socket.leave(room)
    })

    socket.on('disconnect', () => {
      clearTimeout(held(socket).expiry)
      intents.forgetConnection(socket.id)
      subscribing.forget(socket.id)
      if (!io.sockets.adapter.rooms.has(userRoom(userId))) onPresence?.()
    })

    socket.emit('hello', { epoch: intents.epoch, seq: intents.lastSeq(userId, clientId) } satisfies LiveHello)
    // A logout that landed between the ticket check and now found no connection to close.
    if (grant.sid) void sessions.isRevoked(grant.sid).then((gone) => gone && close(socket, 'signed_out'))
  })

  const stopListening = sessions.onRevoked((sid) => {
    const room = sessionRoom(sid)
    io.to(room).emit('bye', { reason: 'signed_out' } satisfies LiveBye)
    io.in(room).disconnectSockets(true)
  })

  return {
    io,
    /** To everyone watching a room; the payload is serialized once. */
    publish: (room: string, event: string, payload: unknown) => void io.to(room).emit(event, payload),
    /** To every connection of one member, and no one else. */
    tell: (userId: string, event: string, payload: unknown) => void io.to(userRoom(userId)).emit(event, payload),
    /** Whether a member has a connection open. */
    online: (userId: string) => io.sockets.adapter.rooms.has(userRoom(userId)),
    /** Every member with a connection open, by internal id. */
    onlineIds: () => [...io.sockets.adapter.rooms.keys()].filter((room) => room.startsWith('user:')).map((room) => room.slice(5)),
    /** Closes every connection and the HTTP server under them. */
    close() {
      stopListening()
      return io.close()
    },
  }
}

export type Hub = ReturnType<typeof createHub>
