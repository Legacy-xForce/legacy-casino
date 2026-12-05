/**
 * Single-use tickets for opening a live connection, so no access token ever travels in
 * the handshake (PLAN.md §2.2). Held in memory: v1 runs one server process.
 */
import { randomBytes } from 'node:crypto'
import type { Principal } from './verify.ts'

export const TICKET_TTL_MS = 30_000
/** Unredeemed tickets one member may hold; more drops the oldest. */
const PER_MEMBER = 8

export interface TicketGrant {
  userId: string
  sid: string | null
  scopes: ReadonlySet<string>
  /** When the access token that asked for the ticket lapses, epoch ms. */
  tokenExpiresAt: number
}

export function createTickets(now: () => number = Date.now) {
  const held = new Map<string, TicketGrant & { until: number }>()

  function prune() {
    for (const [ticket, grant] of held) if (grant.until <= now()) held.delete(ticket)
  }

  return {
    issue(userId: string, who: Principal) {
      prune()
      const mine = [...held].filter(([, grant]) => grant.userId === userId)
      for (const [ticket] of mine.slice(0, Math.max(0, mine.length - PER_MEMBER + 1))) held.delete(ticket)
      const ticket = randomBytes(32).toString('base64url')
      held.set(ticket, { userId, sid: who.sid, scopes: who.scopes, tokenExpiresAt: who.expiresAt, until: now() + TICKET_TTL_MS })
      return { ticket, expiresIn: TICKET_TTL_MS / 1000 }
    },
    /** What the ticket stood for, once. Null when unknown, used or late. */
    redeem(ticket: string): TicketGrant | null {
      prune()
      const grant = held.get(ticket)
      if (!grant) return null
      held.delete(ticket)
      const { until: _, ...rest } = grant
      return rest
    },
    /** A signed-out session's tickets die with it. */
    dropSession(sid: string) {
      for (const [ticket, grant] of held) if (grant.sid === sid) held.delete(ticket)
    },
  }
}

export type Tickets = ReturnType<typeof createTickets>
