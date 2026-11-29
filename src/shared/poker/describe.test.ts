import { describe, expect, it } from 'vitest'
import { face, type CardData } from '../cards'
import { describeHand } from './describe'

const cards = (...text: string[]): CardData[] => text.map((t, i) => ({ id: `${t}-${i}`, ...face(t) }))

describe('describeHand', () => {
  it('names a starting hand, high card first', () => {
    expect(describeHand(cards('Qh', 'Ah'))).toBe('Ace-queen suited')
    expect(describeHand(cards('7d', 'Kc'))).toBe('King-seven offsuit')
    expect(describeHand(cards('6d', '6c'))).toBe('Pocket sixes')
  })

  it('uses the evaluator once the flop is out', () => {
    expect(describeHand(cards('Ah', 'Qh'), cards('2s', 'Kh', '7c')).toLowerCase()).toContain('high')
    expect(describeHand(cards('Ah', 'Qh'), cards('2h', 'Kh', '7h')).toLowerCase()).toContain('flush')
  })

  it('says nothing without two cards', () => {
    expect(describeHand([])).toBe('')
    expect(describeHand(cards('As'))).toBe('')
  })
})
