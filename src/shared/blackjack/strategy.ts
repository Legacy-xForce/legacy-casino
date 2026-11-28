/**
 * Basic strategy for 4-8 decks, S17, double after split, no surrender.
 * Used by mock players and by the house-edge simulation.
 */
import type { CardData } from '../cards'
import { cardPoints, handValue } from './rules'

export type BlackjackMove = 'hit' | 'stand' | 'double' | 'split'

export interface StrategyContext {
  canDouble: boolean
  canSplit: boolean
}

/** Dealer up-card as 2..11 (ace = 11). */
function up(card: CardData): number {
  return cardPoints(card)
}

function pairSplit(rankPoints: number, dealer: number): boolean {
  switch (rankPoints) {
    case 11:
    case 8:
      return true
    case 10:
    case 5:
      return false
    case 9:
      return (dealer >= 2 && dealer <= 6) || dealer === 8 || dealer === 9
    case 7:
    case 3:
    case 2:
      return dealer >= 2 && dealer <= 7
    case 6:
      return dealer >= 2 && dealer <= 6
    case 4:
      return dealer === 5 || dealer === 6
    default:
      return false
  }
}

export function basicStrategy(cards: readonly CardData[], dealerUp: CardData, context: StrategyContext): BlackjackMove {
  const dealer = up(dealerUp)
  if (context.canSplit && cards.length === 2 && cardPoints(cards[0]!) === cardPoints(cards[1]!)) {
    if (pairSplit(cardPoints(cards[0]!), dealer)) return 'split'
  }
  const { total, soft } = handValue(cards)
  const dbl = (fallback: BlackjackMove): BlackjackMove => (context.canDouble ? 'double' : fallback)

  if (soft && total < 21) {
    if (total >= 19) return 'stand'
    if (total === 18) {
      if (dealer >= 3 && dealer <= 6) return dbl('stand')
      if (dealer === 2 || dealer === 7 || dealer === 8) return 'stand'
      return 'hit'
    }
    if (total === 17) return dealer >= 3 && dealer <= 6 ? dbl('hit') : 'hit'
    if (total === 15 || total === 16) return dealer >= 4 && dealer <= 6 ? dbl('hit') : 'hit'
    // soft 13-14
    return dealer === 5 || dealer === 6 ? dbl('hit') : 'hit'
  }

  if (total >= 17) return 'stand'
  if (total >= 13) return dealer <= 6 ? 'stand' : 'hit'
  if (total === 12) return dealer >= 4 && dealer <= 6 ? 'stand' : 'hit'
  if (total === 11) return dealer <= 10 ? dbl('hit') : 'hit'
  if (total === 10) return dealer <= 9 ? dbl('hit') : 'hit'
  if (total === 9) return dealer >= 3 && dealer <= 6 ? dbl('hit') : 'hit'
  return 'hit'
}
