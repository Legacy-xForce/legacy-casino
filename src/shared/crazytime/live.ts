/**
 * Crazy Time as the casino server runs it: one wheel for everyone. All times are the
 * server's clock; `serverNow` is what to correct them by.
 *
 * A round is `crazy:open` (bets accepted until `closesAt`, the seed already committed
 * to), `crazy:bets` as stakes land, then `crazy:spin`. A bonus that waits for picks
 * (Cash Hunt, Crazy Time) spins with its bonus withheld and sends `crazy:outcome`
 * when the window closes. A winner is sent `crazy:paid`, to them alone, just before
 * the message that shows the win. `crazy:void` ends a round without an outcome.
 */
import type { ApiMember } from '../api'
import type { BonusOutcome, BonusPick } from './bonus'
import type { CrazyBet, CrazySpot } from './config'
import type { CrazyRoundPayload, Settlement } from './resolve'

/** `CRAZY_BET`, inside a round: more chips on a spot. */
export interface CrazyBetData {
  spot: CrazySpot
  amount: number
}

export interface CrazyBetResult {
  balance: number
}

/** `CRAZY_PICK`, inside a round, until `pickDeadline`; the last one counts. */
export interface CrazyPickData {
  pick: BonusPick
}

/** Every stake on the felt. `userId` is the member's account id. */
export interface CrazyFelt {
  bets: CrazyBet[]
  members: ApiMember[]
}

export interface CrazyOpenMessage extends CrazyFelt {
  roundId: string
  seedHash: string
  closesAt: number
  serverNow: number
}

export interface CrazyBetsMessage extends CrazyFelt {
  roundId: string
}

export interface CrazyOutcomeMessage {
  roundId: string
  bonus: BonusOutcome | null
  winners: Settlement[]
  /** The revealed seed of the round's `seedHash`. */
  seed: string
}

export interface CrazySpinMessage extends CrazyFelt {
  roundId: string
  serverNow: number
  /** `bonus` is null while picks are open. */
  payload: CrazyRoundPayload
  /** Set when backers may still pick. */
  pickDeadline: number | null
  /** Null until picks are closed. */
  outcome: CrazyOutcomeMessage | null
}

export interface CrazyPaidMessage {
  roundId: string
  amount: number
  /** Chips after the win. */
  balance: number
}

export interface CrazyVoidMessage {
  roundId: string
}

/** `GET /api/v1/games/crazy-time`: where the wheel is, for whoever arrives. */
export interface CrazyStateMessage {
  serverNow: number
  /** When bets next open; null while they are open. */
  nextOpensAt: number | null
  open: CrazyOpenMessage | null
  /** The latest spin, until the next round opens. */
  spin: CrazySpinMessage | null
  /** The member's own pick in a window still open. */
  pick: BonusPick | null
  /** Winning spots of earlier rounds, newest first, not counting `spin`. */
  history: CrazySpot[]
}
