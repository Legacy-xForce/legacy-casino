import type { Book, BookOption } from '@/shared/markets/book'

export type UserId = string

export interface User {
  id: UserId
  username: string
  displayName: string
  color: string
  /** Legacy Auth profile picture; initials show when it is missing. */
  avatarUrl?: string
  isYou?: boolean
  /** May resolve abandoned markets (PLAN.md §7.5). */
  isAdmin?: boolean
}

export type ActivityKind =
  | 'BIG_WIN'
  | 'MARKET_CREATED'
  | 'MARKET_RESOLVED'
  | 'DAILY_CLAIM'
  | 'BLACKJACK_WIN'
  | 'CRAZY_WIN'
  | 'ROULETTE_WIN'
  | 'SLOT_WIN'
  | 'POKER_WIN'
  | 'MARKET_TRADE'

export interface ActivityEvent {
  id: string
  kind: ActivityKind
  userId: UserId
  title: string
  detail: string
  multiplier?: number
  createdAt: number
}

export interface ChatMessage {
  id: string
  roomId: string
  userId: UserId
  body: string
  createdAt: number
}

export type MarketStatus = 'OPEN' | 'LOCKED' | 'PENDING_SETTLEMENT' | 'DISPUTED' | 'RESOLVED' | 'CANCELLED'

export interface MarketOption extends BookOption {
  label: string
  color: string
}

export interface MarketComment {
  id: string
  userId: UserId
  body: string
  createdAt: number
}

/** What a casino server decides about a market for this member, from trades the browser is not told of. */
export interface MarketRulings {
  declarerId: UserId
  canDeclare: boolean
  canDispute: boolean
  jury: UserId[]
  voteCount: number
}

export interface Market extends Book {
  /** Set on markets a casino server runs: `trades` and `votes` are then yours alone. */
  rulings?: MarketRulings
  id: string
  question: string
  category: string
  status: MarketStatus
  creatorId: UserId
  resolverId: UserId
  /** Members who can influence the outcome and so cannot trade. */
  excludedIds: UserId[]
  options: MarketOption[]
  createdAt: number
  locksAt: number
  /** While PENDING_SETTLEMENT: when the declared result pays out. */
  settlesAt?: number
  /** While DISPUTED: when the vote closes. */
  voteEndsAt?: number
  resolvesAt?: number
  resolutionNote?: string
  /** Optional picture backing the result (an object URL in the mockup). */
  resolutionPhoto?: string
  /** Who declared it; differs from the resolver after a 48 h handover. */
  declaredBy?: UserId
  /** The declared winner while pending, the final one once resolved. */
  winningOptionId?: string
  disputedBy: UserId[]
  /** Juror → option. */
  votes: Record<UserId, string>
  comments: MarketComment[]
}

export type CardSuit = 'spades' | 'hearts' | 'diamonds' | 'clubs'

export interface Card {
  rank: string
  suit: CardSuit
  faceDown?: boolean
}

export type SeatStatus = 'EMPTY' | 'ACTIVE' | 'SIT_OUT' | 'AWAY'

export interface Seat {
  index: number
  userId?: UserId
  stack: number
  status: SeatStatus
  connected: boolean
  cards?: Card[]
  isWinner?: boolean
}

export type BlackjackPhase = 'WAITING_FOR_BETS' | 'DEALING' | 'PLAYER_TURNS' | 'DEALER_TURN' | 'PAYOUT'

/** One entry per (player, spot). Rules and types live in the shared config. */
export type { CrazyBet, CrazySpot } from '@/shared/crazytime/config'

export type PokerPhase = 'WAITING' | 'PREFLOP' | 'FLOP' | 'TURN' | 'RIVER' | 'SHOWDOWN'

export interface PokerTable {
  id: string
  name: string
  blinds: string
  seats: Seat[]
  pot: number
  phase: PokerPhase
  board: Card[]
  buttonIndex: number
  toActIndex?: number
  yourHole?: Card[]
}

export interface WalletEntry {
  id: string
  label: string
  amount: number
  at: number
}
