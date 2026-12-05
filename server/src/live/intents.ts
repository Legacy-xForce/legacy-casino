/**
 * Everything a client asks to happen arrives here (PLAN.md §3): checked for shape,
 * allowance, freshness and scope, then handled one at a time per member. Games
 * register what they accept; turn order and betting windows are theirs to refuse.
 */
import { randomUUID } from 'node:crypto'
import { z } from '@hono/zod-openapi'
import type { Db } from '../db.ts'
import { ApiError } from '../errors.ts'
import { describeError, type Logger } from '../log.ts'
import { createRateLimiter, INTENT_LIMIT } from '../rateLimit.ts'
import type { LiveAck } from '../shared.ts'

const Envelope = z.object({
  type: z.string().min(1).max(40),
  epoch: z.string().max(64),
  seq: z.int().min(1),
  roundId: z.string().min(1).max(64).optional(),
  data: z.unknown().optional(),
})

export interface Sender {
  userId: string
  /** The client's own id, stable across its reconnects. */
  clientId: string
  connectionId: string
  scopes: ReadonlySet<string>
}

export interface IntentContext<T> {
  userId: string
  roundId: string | null
  seq: number
  data: T
}

export interface IntentType<T> {
  data: z.ZodType<T>
  /** Set when the intent only makes sense inside a round that is still open. */
  inRound?: boolean
  handle(context: IntentContext<T>): Promise<unknown>
}

/** Clients remembered per member; the one idle longest is forgotten first. */
const CLIENTS_PER_MEMBER = 16

export function createIntents({ db, log, now = Date.now }: { db: Db; log: Logger; now?: () => number }) {
  const types = new Map<string, IntentType<unknown>>()
  const seen = new Map<string, Map<string, number>>()
  const queues = new Map<string, Promise<unknown>>()
  const members = createRateLimiter(INTENT_LIMIT, now)
  const connections = createRateLimiter(INTENT_LIMIT, now)
  // Sequence numbers live in memory, so an intent written before a restart must not pass after it.
  const epoch = randomUUID()

  const lastSeq = (userId: string, clientId: string) => seen.get(userId)?.get(clientId) ?? 0

  function remember(userId: string, clientId: string, seq: number) {
    const clients = seen.get(userId) ?? new Map<string, number>()
    clients.delete(clientId)
    clients.set(clientId, seq)
    if (clients.size > CLIENTS_PER_MEMBER) clients.delete(clients.keys().next().value!)
    seen.set(userId, clients)
  }

  function inTurn<T>(userId: string, run: () => Promise<T>): Promise<T> {
    const next = (queues.get(userId) ?? Promise.resolve()).then(run, run)
    const settled = next.catch(() => {})
    queues.set(userId, settled)
    void settled.then(() => queues.get(userId) === settled && queues.delete(userId))
    return next
  }

  async function checkRound(roundId: string | undefined) {
    if (!roundId) throw new ApiError('bad_request', 'This intent names a round')
    const round = await db.gameRound.findUnique({ where: { id: roundId }, select: { status: true } })
    if (round?.status !== 'ACTIVE') throw new ApiError('round_closed', 'That round has ended')
  }

  return {
    epoch,
    lastSeq,
    register<T>(name: string, type: IntentType<T>) {
      if (types.has(name)) throw new Error(`intent ${name} is registered twice`)
      types.set(name, type as IntentType<unknown>)
    },
    forgetConnection: (connectionId: string) => connections.forget(connectionId),
    async dispatch(sender: Sender, raw: unknown): Promise<LiveAck> {
      const parsed = Envelope.safeParse(raw)
      const seq = parsed.success ? parsed.data.seq : 0
      const refuse = (error: ApiError): LiveAck => ({ ok: false, seq, error: error.code, message: error.message })
      try {
        if (!connections.take(sender.connectionId) || !members.take(sender.userId)) {
          throw new ApiError('rate_limited', 'Too many requests; wait a moment')
        }
        if (!parsed.success) throw new ApiError('bad_request', 'The intent is not valid')
        const intent = parsed.data
        if (intent.epoch !== epoch) throw new ApiError('stale_intent', 'The server restarted; load a snapshot')
        if (!sender.scopes.has('casino.write')) throw new ApiError('forbidden', 'The token lacks the casino.write scope')
        const last = lastSeq(sender.userId, sender.clientId)
        if (intent.seq === last) throw new ApiError('duplicate_intent', 'That intent already arrived')
        if (intent.seq < last) throw new ApiError('stale_intent', 'A later intent already arrived')
        // Spent before anything waits, so a second copy cannot slip in beside the first.
        remember(sender.userId, sender.clientId, intent.seq)

        const type = types.get(intent.type)
        if (!type) throw new ApiError('unknown_intent', 'The server does not know that intent')
        const data = type.data.safeParse(intent.data)
        if (!data.success) throw new ApiError('bad_request', 'The intent is not valid')

        const result = await inTurn(sender.userId, async () => {
          if (type.inRound) await checkRound(intent.roundId)
          return type.handle({ userId: sender.userId, roundId: intent.roundId ?? null, seq: intent.seq, data: data.data })
        })
        return { ok: true, seq, result }
      } catch (error) {
        if (error instanceof ApiError) return refuse(error)
        log.error('intent failed', { userId: sender.userId, roundId: parsed.data?.roundId, error: describeError(error) })
        return refuse(new ApiError('internal', 'Something went wrong'))
      }
    },
  }
}

export type Intents = ReturnType<typeof createIntents>
