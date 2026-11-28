/**
 * Simple, believable mock opponents. Not a solver: a hand-strength estimate,
 * pot odds and a little randomness. Inputs are only what that player can see.
 */
import type { CardData, Rng } from '../cards'
import { rankValue } from '../cards'
import { categoryOf, evaluate7 } from './evaluator'
import type { PokerActionType, PokerLegal } from './events'

export interface BotView {
  hole: CardData[]
  board: CardData[]
  legal: PokerLegal
  pot: number
  bigBlind: number
  /** Players still in the hand, including this one. */
  opponents: number
}

export interface BotDecision {
  action: PokerActionType
  to?: number
}

/** 0..1 rough preflop strength (Chen-like). */
export function preflopStrength(hole: CardData[]): number {
  const [a, b] = hole.map((c) => rankValue(c.rank)).sort((x, y) => y - x) as [number, number]
  let score = a >= 14 ? 10 : a === 13 ? 8 : a === 12 ? 7 : a === 11 ? 6 : a / 2
  if (a === b) score = Math.max(5, score * 2)
  if (hole[0]!.suit === hole[1]!.suit) score += 2
  const gap = a - b - 1
  if (a !== b) score -= gap <= 0 ? 0 : gap === 1 ? 1 : gap === 2 ? 2 : gap === 3 ? 4 : 5
  if (a !== b && gap <= 1 && a < 12) score += 1
  return Math.max(0, Math.min(1, score / 20))
}

/** 0..1 rough made-hand strength after the flop. */
export function postflopStrength(hole: CardData[], board: CardData[]): number {
  const rank = evaluate7([...hole, ...board])
  const boardOnly = board.length >= 5 ? evaluate7(board) : undefined
  let cat = categoryOf(rank.score)
  // The board plays: our hand adds nothing.
  if (boardOnly && boardOnly.score === rank.score) cat = Math.max(0, cat - 2)
  const base = [0.12, 0.42, 0.62, 0.74, 0.8, 0.85, 0.92, 0.97, 1][cat]!
  // Pair strength: top pair with a high card beats bottom pair.
  if (cat === 1) {
    const holeRanks = hole.map((c) => rankValue(c.rank))
    const boardTop = Math.max(...board.map((c) => rankValue(c.rank)))
    const paired = holeRanks.some((r) => board.some((c) => rankValue(c.rank) === r))
    const pocket = holeRanks[0] === holeRanks[1]
    if (pocket && holeRanks[0]! > boardTop) return 0.6
    if (paired && holeRanks.some((r) => r === boardTop)) return 0.52
    if (!paired && !pocket) return 0.2
  }
  if (cat === 0) return 0.1 + Math.max(...hole.map((c) => rankValue(c.rank))) / 140
  return base
}

function roundTo(amount: number, step: number) {
  return Math.max(step, Math.round(amount / step) * step)
}

export function botDecide(view: BotView, rng: Rng = Math.random): BotDecision {
  const { legal, pot, bigBlind } = view
  const strength = view.board.length ? postflopStrength(view.hole, view.board) : preflopStrength(view.hole)
  // More opponents means a hand needs to be stronger.
  const adjusted = strength - Math.max(0, view.opponents - 2) * 0.025
  const roll = rng()

  const raiseTo = (fraction: number): BotDecision => {
    const target = legal.committed + legal.call + roundTo((pot + legal.call) * fraction, bigBlind / 2)
    const to = Math.min(legal.maxRaiseTo, Math.max(legal.minRaiseTo, target))
    if (to >= legal.maxRaiseTo) return legal.allIn ? { action: 'all-in' } : { action: legal.check ? 'check' : 'call' }
    return { action: legal.raiseKind, to }
  }

  if (legal.check) {
    if (legal.canRaise && (adjusted > 0.7 ? roll < 0.75 : adjusted > 0.5 ? roll < 0.3 : roll < 0.07)) {
      return raiseTo(adjusted > 0.85 ? 0.75 : 0.5)
    }
    return { action: 'check' }
  }

  const odds = legal.call / (pot + legal.call)
  const pressure = legal.call / Math.max(1, legal.stack + legal.committed)
  if (legal.canRaise && adjusted > 0.82 && roll < 0.55) return raiseTo(0.8)
  if (adjusted > odds + 0.12 + pressure * 0.25 || (pressure < 0.05 && roll < 0.25)) {
    if (legal.call >= legal.stack) return { action: 'all-in' }
    return { action: 'call' }
  }
  if (roll < 0.03 && legal.canRaise) return raiseTo(1)
  return { action: 'fold' }
}
