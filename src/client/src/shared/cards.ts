/**
 * Cards, decks and shoes. Pure: no Vue, no three.
 *
 * Identity and secrecy:
 * - Every card that leaves a shoe gets an id from a per-shoe draw counter
 *   (`<prefix>-<n>`). The id is assigned at draw time, after the shuffle, so it
 *   says nothing about rank or suit and is safe to send for a face-down card.
 * - A card the viewer may not see is sent as `{ id, hidden: true }`; rank and
 *   suit are never present, not even as `undefined` keys with values elsewhere.
 */

export type Suit = 'spades' | 'hearts' | 'diamonds' | 'clubs'
export type Rank = '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | 'J' | 'Q' | 'K' | 'A'

export const SUITS: readonly Suit[] = ['spades', 'hearts', 'diamonds', 'clubs']
/** Low to high. Index + 2 is the poker rank value (A = 14). */
export const RANKS: readonly Rank[] = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A']

/** A card the viewer can see. */
export interface CardData {
  id: string
  rank: Rank
  suit: Suit
}

/** A card the viewer cannot see. The id is the same one the card keeps when revealed. */
export interface HiddenCard {
  id: string
  hidden: true
}

export type SeenCard = CardData | HiddenCard

export type Rng = () => number

export function isHidden(card: SeenCard): card is HiddenCard {
  return (card as HiddenCard).hidden === true
}

export function hide(card: { id: string }): HiddenCard {
  return { id: card.id, hidden: true }
}

/** A copy containing only id/rank/suit, so nothing extra leaks into events. */
export function show(card: CardData): CardData {
  return { id: card.id, rank: card.rank, suit: card.suit }
}

/** Poker rank value 2..14. */
export function rankValue(rank: Rank): number {
  return RANKS.indexOf(rank) + 2
}

export function cardLabel(card: SeenCard): string {
  if (isHidden(card)) return 'face-down card'
  const glyph = { spades: '♠', hearts: '♥', diamonds: '♦', clubs: '♣' }[card.suit]
  return `${card.rank}${glyph}`
}

/** Fisher–Yates, in place. */
export function shuffleInPlace<T>(items: T[], rng: Rng = Math.random): T[] {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = items[i]!
    items[i] = items[j]!
    items[j] = tmp
  }
  return items
}

/** Unshuffled faces (no ids). */
export function freshFaces(decks = 1): { rank: Rank; suit: Suit }[] {
  const faces: { rank: Rank; suit: Suit }[] = []
  for (let d = 0; d < decks; d += 1) for (const suit of SUITS) for (const rank of RANKS) faces.push({ rank, suit })
  return faces
}

/** A full single-deck order that starts with `first` (in order) followed by the rest shuffled. */
export function stackDeck(first: { rank: Rank; suit: Suit }[], rng: Rng = Math.random): { rank: Rank; suit: Suit }[] {
  const key = (face: { rank: Rank; suit: Suit }) => `${face.rank}${face.suit}`
  const used = new Set(first.map(key))
  if (used.size !== first.length) throw new Error('stackDeck: duplicate card')
  const rest = shuffleInPlace(
    freshFaces(1).filter((face) => !used.has(key(face))),
    rng,
  )
  return [...first.map((face) => ({ ...face })), ...rest]
}

/** Parse 'As', 'Td', '10h', '9c' into a face. */
export function face(text: string): { rank: Rank; suit: Suit } {
  const suitChar = text.slice(-1).toLowerCase()
  let rank = text.slice(0, -1).toUpperCase()
  if (rank === 'T') rank = '10'
  const suit = ({ s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' } as const)[suitChar as 's' | 'h' | 'd' | 'c']
  if (!suit || !RANKS.includes(rank as Rank)) throw new Error(`bad card ${text}`)
  return { rank: rank as Rank, suit }
}

export interface ShoeOptions {
  decks?: number
  /** Fraction of the shoe dealt before a reshuffle is due (0..1]. */
  penetration?: number
  rng?: Rng
  /** Id prefix. Ids are `<prefix>-<serial>`; the serial never repeats for this shoe. */
  prefix?: string
  /** Stacked order for scripted hands and tests: drawn first to last. Skips the shuffle. */
  stacked?: { rank: Rank; suit: Suit }[]
}

/**
 * A shuffled shoe (or a single deck with `decks: 1`).
 * `needsShuffle` turns true once `penetration` of the cards are dealt; the
 * table reshuffles between rounds, never mid-round. `draw` reshuffles on its own
 * only if the shoe is truly empty, which a 6-deck blackjack round cannot reach.
 */
export class Shoe {
  readonly decks: number
  readonly penetration: number
  readonly size: number
  private rng: Rng
  private prefix: string
  private serial = 0
  private cards: { rank: Rank; suit: Suit }[] = []
  private dealt = 0
  /** How many times the shoe has been shuffled (including the first). */
  shuffles = 0

  constructor(options: ShoeOptions = {}) {
    this.decks = options.decks ?? 1
    this.penetration = options.penetration ?? 1
    this.size = this.decks * 52
    this.rng = options.rng ?? Math.random
    this.prefix = options.prefix ?? 'c'
    if (options.stacked) {
      this.cards = options.stacked.map((face) => ({ ...face }))
      this.shuffles = 1
    } else {
      this.shuffle()
    }
  }

  shuffle(): void {
    this.cards = shuffleInPlace(freshFaces(this.decks), this.rng)
    this.dealt = 0
    this.shuffles += 1
  }

  get remaining(): number {
    return this.cards.length - this.dealt
  }

  get needsShuffle(): boolean {
    return this.dealt >= Math.floor(this.size * this.penetration)
  }

  draw(): CardData {
    if (this.remaining <= 0) this.shuffle()
    const face = this.cards[this.dealt]!
    this.dealt += 1
    this.serial += 1
    return { id: `${this.prefix}-${this.serial}`, rank: face.rank, suit: face.suit }
  }
}
