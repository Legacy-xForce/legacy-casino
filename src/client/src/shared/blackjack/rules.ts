/**
 * Blackjack table rules (PLAN.md §7.1). Pure.
 *
 * 6 decks, reshuffle at 75% penetration, S17, blackjack 3:2, double on any two
 * cards, double after split, split to 4 hands, split aces get one card each and
 * may be resplit once, post-split 21 pays 1:1, no surrender, dealer peeks,
 * insurance 2:1, even money offered, never forced.
 */
import type { CardData, SeenCard } from '../cards'
import { isHidden } from '../cards'

export const BLACKJACK_RULES = {
  decks: 6,
  penetration: 0.75,
  /** Net multiple for a natural. Paid as `floor(bet * 3 / 2)`; bets are whole chips. */
  blackjackPays: 1.5,
  dealerHitsSoft17: false,
  maxHands: 4,
  /** Split actions allowed on aces per seat: the first split plus one resplit. */
  maxAceSplits: 2,
  doubleAfterSplit: true,
  /** ms a player has for each decision; timeout stands (or declines insurance). */
  turnMs: 15_000,
  minBet: 10,
  maxBet: 5_000,
  seats: 5,
} as const

export function cardPoints(card: CardData): number {
  if (card.rank === 'A') return 11
  if (card.rank === 'J' || card.rank === 'Q' || card.rank === 'K') return 10
  return Number(card.rank)
}

export interface HandValue {
  total: number
  /** An ace still counts 11. */
  soft: boolean
}

export function handValue(cards: readonly CardData[]): HandValue {
  let total = 0
  let aces = 0
  for (const card of cards) {
    total += cardPoints(card)
    if (card.rank === 'A') aces += 1
  }
  while (total > 21 && aces > 0) {
    total -= 10
    aces -= 1
  }
  return { total, soft: aces > 0 }
}

/** Value of the cards the viewer can see (hidden cards are skipped). */
export function visibleValue(cards: readonly SeenCard[]): HandValue {
  return handValue(cards.filter((card): card is CardData => !isHidden(card)))
}

/** A natural: two cards, 21, not made after a split. */
export function isNatural(cards: readonly CardData[], fromSplit: boolean): boolean {
  return !fromSplit && cards.length === 2 && handValue(cards).total === 21
}

export function isTenValue(card: CardData): boolean {
  return cardPoints(card) === 10
}

/** Dealer draws while below 17; with S17 a soft 17 stands. */
export function dealerShouldHit(cards: readonly CardData[], hitSoft17: boolean = BLACKJACK_RULES.dealerHitsSoft17): boolean {
  const { total, soft } = handValue(cards)
  if (total < 17) return true
  return hitSoft17 && total === 17 && soft
}

export function naturalWin(bet: number): number {
  return Math.floor((bet * 3) / 2)
}
