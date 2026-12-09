/**
 * The blackjack table as the casino server runs it (PLAN.md §7.1). One table, five
 * seats. A hand is dealt from a six-deck shoe shuffled from that round's committed
 * seed. The first bet opens a 15 s betting window; it closes early once everyone
 * seated and connected has bet.
 *
 * Every change is a `blackjack:update` to everyone watching; `blackjack:paid` goes
 * to a winner alone, just before the update that shows the settlement. All times are
 * the server's clock.
 */
import type { ApiMember } from '../api'
import type { BlackjackEvent, BlackjackHandView, BlackjackMove, BlackjackPhase, BlackjackSnapshot } from './events'

export interface BlackjackSeatState {
  seat: number
  /** Account id of whoever sits here. */
  userId: string | null
  connected: boolean
  /** Their saved chips. */
  stack: number
  /** The bet on the coming or current hand; 0 when none. */
  bet: number
  /** Dealt into the current hand. */
  playing: boolean
  hands: BlackjackHandView[]
  insurance: number
  insuranceDecided: boolean
}

/** What lies on the table. */
export interface BlackjackBoard {
  roundId: string | null
  handNo: number
  phase: BlackjackPhase
  seats: BlackjackSeatState[]
  dealer: BlackjackSnapshot['dealer']
  shoe: BlackjackSnapshot['shoe']
}

export interface BlackjackTurn {
  seat: number
  kind: 'play' | 'insurance'
  handId?: string
  handIndex?: number
  /** Includes time to watch the cards that lead up to it. */
  deadline: number
  legal: BlackjackMove[]
  /** Insurance only: its price, and whether the offer is even money. */
  amount: number
  evenMoney: boolean
}

export interface BlackjackUpdate {
  /** Rises with every update; starts again when the server does. */
  version: number
  serverNow: number
  /** What happened, in order, each with the table as of that moment. */
  steps: { event: BlackjackEvent; board: BlackjackBoard }[]
  board: BlackjackBoard
  turn: BlackjackTurn | null
  /** Set while a betting window is open. */
  closesAt: number | null
  members: ApiMember[]
  /** The hand was cancelled and every stake returned. */
  voided?: boolean
}

/** `GET /api/v1/games/blackjack`: an update with no steps. */
export type BlackjackStateMessage = BlackjackUpdate

export interface BlackjackPaidMessage {
  roundId: string
  /** Everything returned to this member in the hand. */
  amount: number
  balance: number
}

/** `BJ_SIT`. */
export interface BlackjackSitData {
  seat: number
}
/** `BJ_BET`: your bet on the next hand. */
export interface BlackjackBetData {
  amount: number
}
/** `BJ_ACT`, inside a round. */
export interface BlackjackActData {
  move: BlackjackMove
}
/** `BJ_INSURE`, inside a round: take or decline insurance or even money. */
export interface BlackjackInsureData {
  take: boolean
}
/** `BJ_BET`, `BJ_ACT` and `BJ_INSURE` answer with the chips left. */
export interface BlackjackResult {
  balance: number
}
