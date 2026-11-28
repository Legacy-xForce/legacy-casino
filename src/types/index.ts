export type UserId = string

export interface User {
  id: UserId
  username: string
  displayName: string
  color: string
  isYou?: boolean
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

export type MarketStatus = 'OPEN' | 'LOCKED' | 'PENDING_SETTLEMENT' | 'DISPUTED' | 'RESOLVED'

export interface MarketOption {
  id: string
  label: string
  price: number
  shares: number
  color: string
}

export interface MarketComment {
  id: string
  userId: UserId
  body: string
  createdAt: number
}

export interface Position {
  shares: number
  avgPrice: number
}

export interface Market {
  id: string
  question: string
  category: string
  status: MarketStatus
  creatorId: UserId
  resolverId: UserId
  options: MarketOption[]
  locksAt: number
  resolvesAt?: number
  volume: number
  disputeCount: number
  winningOptionId?: string
  yourShares: Record<string, Position>
  priceHistory: Record<string, number[]>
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

export type BlackjackPhase =
  | 'WAITING_FOR_BETS'
  | 'DEALING'
  | 'PLAYER_TURNS'
  | 'DEALER_TURN'
  | 'PAYOUT'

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
