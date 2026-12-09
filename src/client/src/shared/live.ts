/**
 * The live connection's wire format (PLAN.md §8), spoken by `server/src/live/`.
 *
 * Connect with `auth: { ticket, clientId }`: a ticket from `POST /api/v1/streams/ticket`
 * and a random id this client keeps across reconnects. The server answers `hello`.
 * Anything that changes something is an `intent`, acknowledged with a `LiveAck`.
 */
import type { RoundOutcome } from './explosivo/types'

export interface LiveHello {
  /** Changes when the server restarts; an intent written for another one is stale. */
  epoch: string
  /** The last `seq` accepted from this client. The next intent needs a higher one. */
  seq: number
}

export interface LiveIntent {
  /** `BET`, `SPIN`, `HIT`, … */
  type: string
  epoch: string
  /** Rises with every intent of this client; one that does not is refused. */
  seq: number
  /** For intents inside a round: the round they were meant for. */
  roundId?: string
  data?: unknown
}

export type LiveAck =
  | { ok: true; seq: number; result?: unknown }
  /** `error` is a code: `duplicate_intent`, `stale_intent`, `round_closed`, `rate_limited`, … */
  | { ok: false; seq: number; error: string; message: string }

/** `SPIN`: one whole slot round, free spins included, decided and paid by the server. */
export interface SpinIntentData {
  bet: number
  /** `ante` pays 25% more for more scatters; `buy` buys the free-spin feature. */
  mode: 'base' | 'ante' | 'buy'
}

export interface SpinIntentResult {
  /** Already settled. `outcome.seed` is the revealed seed of `seedHash`. */
  outcome: RoundOutcome
  seedHash: string
  /** The member's chips after the round. */
  balance: number
}

/** `lobby`, `market:<id>`, `table:<id>` or `round:<id>`. */
export type LiveRoom = string

/** Why the server is about to close the connection. */
export interface LiveBye {
  reason: 'signed_out' | 'token_expired'
}
