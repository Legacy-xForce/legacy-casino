/**
 * Poker hand evaluator. Pure.
 *
 * `score5` returns an integer where higher is better and equal means a tie:
 *   category * 15^5 + tie-break ranks (base 15, most significant first).
 * `evaluate7` picks the best five of up to seven cards and says which five.
 */
import type { CardData } from '../cards'
import { rankValue } from '../cards'

export const CATEGORIES = [
  'High card',
  'Pair',
  'Two pair',
  'Three of a kind',
  'Straight',
  'Flush',
  'Full house',
  'Four of a kind',
  'Straight flush',
] as const

export type HandCategory = (typeof CATEGORIES)[number]

const B = 15
const B5 = B ** 5

/** Category index 0..8 of a score. */
export function categoryOf(score: number): number {
  return Math.floor(score / B5)
}

/**
 * Score five cards given rank values (2..14) and suit indices.
 * Allocation-light so the exhaustive 2.6M-hand test runs fast.
 */
export function score5(values: readonly number[], suits: readonly number[]): number {
  const counts = new Uint8Array(15)
  for (let i = 0; i < 5; i += 1) counts[values[i]!]! += 1
  const flush = suits[0] === suits[1] && suits[0] === suits[2] && suits[0] === suits[3] && suits[0] === suits[4]

  // Groups ordered by (count desc, rank desc).
  const groups: number[] = []
  for (let count = 4; count >= 1; count -= 1) {
    for (let rank = 14; rank >= 2; rank -= 1) if (counts[rank] === count) groups.push(rank)
  }

  let straightHigh = 0
  if (groups.length === 5) {
    if (groups[0]! - groups[4]! === 4) straightHigh = groups[0]!
    else if (groups[0] === 14 && groups[1] === 5) straightHigh = 5 // wheel A-2-3-4-5
  }

  const tie = (ranks: number[]) => {
    let value = 0
    for (let i = 0; i < 5; i += 1) value = value * B + (ranks[i] ?? 0)
    return value
  }

  if (straightHigh && flush) return 8 * B5 + tie([straightHigh])
  const top = counts[groups[0]!]!
  if (top === 4) return 7 * B5 + tie(groups)
  if (top === 3 && groups.length === 2) return 6 * B5 + tie(groups)
  if (flush) return 5 * B5 + tie(groups)
  if (straightHigh) return 4 * B5 + tie([straightHigh])
  if (top === 3) return 3 * B5 + tie(groups)
  if (top === 2 && groups.length === 3) return 2 * B5 + tie(groups)
  if (top === 2) return 1 * B5 + tie(groups)
  return tie(groups)
}

const SUIT_INDEX = { spades: 0, hearts: 1, diamonds: 2, clubs: 3 } as const

export interface HandRank {
  score: number
  category: HandCategory
  /** e.g. "Full house, kings over sevens". */
  name: string
  /** The five cards that make the hand, most significant first. */
  best: CardData[]
}

const RANK_NAMES: Record<number, [string, string]> = {
  2: ['two', 'twos'],
  3: ['three', 'threes'],
  4: ['four', 'fours'],
  5: ['five', 'fives'],
  6: ['six', 'sixes'],
  7: ['seven', 'sevens'],
  8: ['eight', 'eights'],
  9: ['nine', 'nines'],
  10: ['ten', 'tens'],
  11: ['jack', 'jacks'],
  12: ['queen', 'queens'],
  13: ['king', 'kings'],
  14: ['ace', 'aces'],
}

function describe(score: number): string {
  const cat = categoryOf(score)
  const digits: number[] = []
  let rest = score % B5
  for (let i = 0; i < 5; i += 1) {
    digits.unshift(rest % B)
    rest = Math.floor(rest / B)
  }
  const one = (v: number) => RANK_NAMES[v]![0]
  const many = (v: number) => RANK_NAMES[v]![1]
  switch (cat) {
    case 8:
      return digits[0] === 14 ? 'Royal flush' : `Straight flush, ${one(digits[0]!)} high`
    case 7:
      return `Four of a kind, ${many(digits[0]!)}`
    case 6:
      return `Full house, ${many(digits[0]!)} over ${many(digits[1]!)}`
    case 5:
      return `Flush, ${one(digits[0]!)} high`
    case 4:
      return `Straight, ${one(digits[0]!)} high`
    case 3:
      return `Three of a kind, ${many(digits[0]!)}`
    case 2:
      return `Two pair, ${many(digits[0]!)} and ${many(digits[1]!)}`
    case 1:
      return `Pair of ${many(digits[0]!)}`
    default:
      return `High card, ${one(digits[0]!)}`
  }
}

/** Order five cards for display: by group size, then rank; wheel puts the ace last. */
function orderBest(cards: CardData[], score: number): CardData[] {
  const counts = new Map<number, number>()
  for (const card of cards) counts.set(rankValue(card.rank), (counts.get(rankValue(card.rank)) ?? 0) + 1)
  const cat = categoryOf(score)
  const wheel = (cat === 4 || cat === 8) && score % B5 === 5 * B ** 4
  const key = (card: CardData) => {
    const v = rankValue(card.rank)
    const r = wheel && v === 14 ? 1 : v
    return counts.get(v)! * 100 + r
  }
  return [...cards].sort((a, b) => key(b) - key(a))
}

export function evaluate5(cards: readonly CardData[]): HandRank {
  if (cards.length !== 5) throw new Error('evaluate5 needs 5 cards')
  const score = score5(
    cards.map((c) => rankValue(c.rank)),
    cards.map((c) => SUIT_INDEX[c.suit]),
  )
  return { score, category: CATEGORIES[categoryOf(score)]!, name: describe(score), best: orderBest([...cards], score) }
}

/** Best five of 5..7 cards. Ties between equal fives keep the first found. */
export function evaluate7(cards: readonly CardData[]): HandRank {
  const n = cards.length
  if (n < 5 || n > 7) throw new Error('evaluate7 needs 5 to 7 cards')
  const values = cards.map((c) => rankValue(c.rank))
  const suits = cards.map((c) => SUIT_INDEX[c.suit])
  let bestScore = -1
  let bestIdx: number[] = []
  const v = [0, 0, 0, 0, 0]
  const s = [0, 0, 0, 0, 0]
  for (let a = 0; a < n - 4; a += 1)
    for (let b = a + 1; b < n - 3; b += 1)
      for (let c = b + 1; c < n - 2; c += 1)
        for (let d = c + 1; d < n - 1; d += 1)
          for (let e = d + 1; e < n; e += 1) {
            const idx = [a, b, c, d, e]
            for (let i = 0; i < 5; i += 1) {
              v[i] = values[idx[i]!]!
              s[i] = suits[idx[i]!]!
            }
            const score = score5(v, s)
            if (score > bestScore) {
              bestScore = score
              bestIdx = idx
            }
          }
  const best = bestIdx.map((i) => cards[i]!)
  return { score: bestScore, category: CATEGORIES[categoryOf(bestScore)]!, name: describe(bestScore), best: orderBest(best, bestScore) }
}
