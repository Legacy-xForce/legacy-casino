/** Plain names for a hand as its owner sees it, before and after the flop. Pure. */
import type { CardData, Rank } from '../cards'
import { rankValue } from '../cards'
import { evaluate7 } from './evaluator'

const ONE: Record<Rank, string> = {
  '2': 'Two',
  '3': 'Three',
  '4': 'Four',
  '5': 'Five',
  '6': 'Six',
  '7': 'Seven',
  '8': 'Eight',
  '9': 'Nine',
  '10': 'Ten',
  J: 'Jack',
  Q: 'Queen',
  K: 'King',
  A: 'Ace',
}
const many = (rank: Rank) => (rank === '6' ? 'sixes' : `${ONE[rank].toLowerCase()}s`)

/** Empty without two hole cards. Uses only the cards passed in. */
export function describeHand(hole: CardData[], board: CardData[] = []): string {
  if (hole.length < 2) return ''
  if (board.length >= 3) return evaluate7([...hole, ...board]).name
  const [high, low] = [...hole].sort((a, b) => rankValue(b.rank) - rankValue(a.rank)) as [CardData, CardData]
  if (high.rank === low.rank) return `Pocket ${many(high.rank)}`
  return `${ONE[high.rank]}-${ONE[low.rank].toLowerCase()} ${high.suit === low.suit ? 'suited' : 'offsuit'}`
}
