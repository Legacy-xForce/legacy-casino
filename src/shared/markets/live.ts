/**
 * Prediction markets as the casino server holds them (PLAN.md §7.5). Every figure
 * is cut for the member asking: their own trades and vote, never another's. All ids
 * of members are Legacy account ids; all times are the server's clock.
 *
 * After any change the server publishes `markets:changed` and clients read again.
 */
import type { ApiMember } from '../api'

export type ApiMarketStatus = 'OPEN' | 'LOCKED' | 'PENDING_SETTLEMENT' | 'DISPUTED' | 'RESOLVED' | 'CANCELLED'

export interface ApiMarketTrade {
  optionId: string
  side: 'BUY' | 'SELL'
  chips: number
  shares: number
  at: number
}

export interface ApiMarket {
  id: string
  question: string
  status: ApiMarketStatus
  creatorId: string
  resolverId: string
  excludedIds: string[]
  options: { id: string; label: string; shares: number; price: number; history: number[] }[]
  createdAt: number
  locksAt: number
  settlesAt: number | null
  voteEndsAt: number | null
  resolvedAt: number | null
  declaredBy: string | null
  resolutionNote: string | null
  winningOptionId: string | null
  /** Chips traded in either direction. */
  volume: number
  /** Yours, oldest first. */
  trades: ApiMarketTrade[]
  /** Who may declare the result now: the resolver, or who took over after 48 h. */
  declarerId: string
  canDeclare: boolean
  canDispute: boolean
  disputedBy: string[]
  /** While disputed. */
  jury: string[]
  yourVote: string | null
  voteCount: number
  comments: { id: string; userId: string; body: string; createdAt: number }[]
}

export interface MarketsMessage {
  serverNow: number
  /** Newest first. */
  markets: ApiMarket[]
  members: ApiMember[]
}

export interface MarketsChangedMessage {
  marketId: string
}

/** `MARKET_CREATE`, answered with `{ marketId }`. */
export interface MarketCreateData {
  question: string
  options: string[]
  lockDays: number
  resolverId: string
  excludedIds: string[]
}
/** `MARKET_BUY`: refused if it would now buy fewer shares than `minShares`. */
export interface MarketBuyData {
  marketId: string
  optionId: string
  chips: number
  minShares: number
}
/** `MARKET_SELL`: refused if it would now pay less than `minChips`. */
export interface MarketSellData {
  marketId: string
  optionId: string
  /** Of the holding, 0–1. */
  fraction: number
  minChips: number
}
/** `MARKET_LOCK` and `MARKET_FLAG`. */
export interface MarketRefData {
  marketId: string
}
export interface MarketDeclareData {
  marketId: string
  optionId: string
  note: string
}
export interface MarketVoteData {
  marketId: string
  optionId: string
}
export interface MarketCommentData {
  marketId: string
  body: string
}
/** Trades answer with the chips left, and a sale with what it paid. */
export interface MarketTradeResult {
  balance: number
  chips: number
}
