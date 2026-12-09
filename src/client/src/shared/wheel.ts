/**
 * What the casino server and the browser say about a wheel everyone shares (Crazy
 * Time, roulette). All times are the server's clock; `serverNow` corrects for it.
 *
 * A round is `<name>:open` (bets accepted until `closesAt`, the seed already
 * committed to), `<name>:bets` as stakes land, then `<name>:spin`. A round that
 * waits for its backers to choose spins with the choice's results withheld and
 * sends `<name>:outcome` when the window closes. A winner is sent `<name>:paid`,
 * to them alone, just before the message that shows the win. `<name>:void` ends a
 * round without an outcome.
 */
import type { ApiMember } from './api'

/** Every stake on the felt. `userId` is the member's account id. */
export interface WheelFelt<B> {
  bets: B[]
  members: ApiMember[]
}

export interface WheelOpenMessage<B> extends WheelFelt<B> {
  roundId: string
  seedHash: string
  closesAt: number
  serverNow: number
}

export interface WheelBetsMessage<B> extends WheelFelt<B> {
  roundId: string
}

export interface WheelOutcome<W> {
  roundId: string
  winners: W[]
  /** The revealed seed of the round's `seedHash`. */
  seed: string
}

export interface WheelSpinMessage<B, P, O> extends WheelFelt<B> {
  roundId: string
  serverNow: number
  payload: P
  /** Set when backers may still choose. */
  pickDeadline: number | null
  /** Null until choices are closed. */
  outcome: O | null
}

export interface WheelPaidMessage {
  roundId: string
  amount: number
  /** Chips after the win. */
  balance: number
}

export interface WheelVoidMessage {
  roundId: string
}

/** Where a wheel is, for whoever arrives. */
export interface WheelStateMessage<B, S, H> {
  serverNow: number
  /** When bets next open; null while they are open. */
  nextOpensAt: number | null
  open: WheelOpenMessage<B> | null
  /** The latest spin, until the next round opens. */
  spin: S | null
  /** Earlier results, newest first, not counting `spin`. */
  history: H[]
}

export interface WheelBetResult {
  balance: number
}
