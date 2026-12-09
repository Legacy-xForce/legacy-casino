/**
 * UI helpers for cards. Rules and decks live in src/shared (cards.ts,
 * blackjack/, poker/). There is deliberately no `drawCard()`: cards come from a
 * Shoe so a deck never repeats a card.
 */
import type { CardSuit } from '@/types'

export { handValue } from '@/shared/blackjack/rules'
export { cardLabel, isHidden } from '@/shared/cards'
export type { CardData, HiddenCard, SeenCard } from '@/shared/cards'

export function suitGlyph(suit: CardSuit): string {
  return { spades: '♠', hearts: '♥', diamonds: '♦', clubs: '♣' }[suit]
}

export function suitColor(suit: CardSuit): string {
  return suit === 'hearts' || suit === 'diamonds' ? '#ef4444' : '#1e293b'
}
