/**
 * Poker tables as the casino server runs them (PLAN.md §7.4). What everyone is sent
 * holds no card that has not been shown: your own hole cards come to you alone, in
 * `poker:hole`, before the update that deals them, and are matched by card id.
 * A hand's id is its round id. All times are the server's clock.
 *
 * Events: `poker:update` (one table), `poker:closed` (an empty table was removed),
 * `poker:hole` and `poker:chips` (yours alone).
 */
import type { ApiMember } from '../api'
import type { CardData } from '../cards'
import type { PokerActionType, PokerEvent, PokerLegal, PokerPhase, PokerSeatView, PotView, Street } from './events'

export interface PokerSeatState extends Omit<PokerSeatView, 'playerId' | 'name' | 'isYou' | 'isButton' | 'isWinner'> {
  /** Account id of whoever sits here. */
  userId: string | null
  sittingOut: boolean
  /** Leaving once the hand is over. */
  leaving: boolean
  connected: boolean
}

export interface PokerBoard {
  tableId: string
  tableName: string
  handId: string
  handNo: number
  phase: PokerPhase
  button: number
  board: CardData[]
  seats: PokerSeatState[]
  pots: PotView[]
  potTotal: number
  winningIds: string[]
}

export interface PokerTurn {
  seat: number
  /** Includes time to watch the cards that lead up to it. */
  deadline: number
  timeoutMs: number
  legal: PokerLegal
}

export interface PokerUpdate {
  tableId: string
  /** Rises with every update of this table; starts again when the server does. */
  version: number
  serverNow: number
  /** What happened, in order, each with the table as of that moment. */
  steps: { event: PokerEvent; board: PokerBoard }[]
  board: PokerBoard
  turn: PokerTurn | null
  members: ApiMember[]
  /** The hand was cancelled; stacks stand as before it. */
  voided?: boolean
}

export interface PokerHoleMessage {
  tableId: string
  handId: string
  cards: CardData[]
}

/** Your seat was given up. `balance` is null when there was nothing left to bring back. */
export interface PokerChipsMessage {
  tableId: string
  balance: number | null
}

export interface PokerClosedMessage {
  tableId: string
}

/** `GET /api/v1/games/poker`: every table, and your own cards at them. */
export interface PokerStateMessage {
  serverNow: number
  tables: PokerUpdate[]
  holes: PokerHoleMessage[]
}

export interface PokerHandRecord {
  handId: string
  tableName: string
  handNo: number
  playedAt: number
  board: CardData[]
  seats: {
    seat: number
    userId: string
    start: number
    end: number
    won: number
    folded: boolean
    /** Yours, and those shown at showdown. */
    cards: CardData[]
    handName?: string
  }[]
  actions: { seat: number; street: Street; action: PokerActionType; amount: number; auto: boolean }[]
}

/** `GET /api/v1/games/poker/hands`: hands you were dealt into, newest first. */
export interface PokerHistoryMessage {
  hands: PokerHandRecord[]
  members: ApiMember[]
}

/**
 * `POKER_JOIN`: buy in at `tableId`, or at any table with room (a new one when all
 * are full or `fresh`). Answered with `PokerJoinResult`.
 */
export interface PokerJoinData {
  buyIn: number
  tableId?: string
  seat?: number
  fresh?: boolean
}
export interface PokerJoinResult {
  tableId: string
  balance: number
}
/** `POKER_LEAVE` and `POKER_BACK` (return from sitting out). */
export interface PokerTableData {
  tableId: string
}
/** `POKER_ACT`, inside the hand's round. `to` is the street total for bet and raise. */
export interface PokerActData {
  tableId: string
  action: PokerActionType
  to?: number
}
export type { PokerLegal }
