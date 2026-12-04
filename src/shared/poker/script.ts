/**
 * Scripted opening hands for the mockup, so the first screen is a valid hand in
 * progress (board out, your hole cards dealt, consistent pot). Replayed through
 * the real engine, so every number is what the rules produce.
 */
import { face, Shoe, stackDeck, type Rng } from '../cards'
import { PokerHand } from './engine'
import type { PokerActionType, PokerEvent } from './events'

export interface OpeningScript {
  button: number
  /** Hole cards per seat. */
  hole: Record<number, [string, string]>
  /** Burn card, then the flop (and optionally turn/river with burns). */
  boardDeal: string[]
  /** Preflop actions in order: [seat, action, raiseTo?]. */
  actions: [number, PokerActionType, number?][]
}

export const TABLE_ONE_OPENING: OpeningScript = {
  button: 3,
  hole: {
    0: ['Ah', 'Qh'], // you: nut flush draw + overcard
    2: ['Kd', 'Js'],
    3: ['9c', '4d'],
    5: ['8s', '3c'],
    7: ['7d', '6d'],
    9: ['Jc', '5h'],
  },
  boardDeal: ['2s', 'Kh', '7c', '2h'],
  // SB 5, BB 7. UTG 9 folds, you raise to 30, 2 calls, button folds, SB folds, BB calls. Pot 95.
  actions: [
    [9, 'fold'],
    [0, 'raise', 30],
    [2, 'call'],
    [3, 'fold'],
    [5, 'fold'],
    [7, 'call'],
  ],
}

/**
 * Build the hand described by `script` with these seats. Returns the hand
 * after the scripted actions (the flop is out and someone is to act).
 */
export function playOpening(
  script: OpeningScript,
  options: {
    handId: string
    handNo: number
    seats: { seat: number; stack: number }[]
    smallBlind: number
    bigBlind: number
    emit: (event: PokerEvent) => void
    rng?: Rng
    timeoutMs?: number
  },
): PokerHand {
  // Deal order: two passes clockwise from the small blind.
  const seats = options.seats.map((s) => s.seat).sort((a, b) => a - b)
  const after = (seat: number) => seats.find((s) => s > seat) ?? seats[0]!
  const sb = seats.length === 2 ? script.button : after(script.button)
  const order: string[] = []
  for (let pass = 0; pass < 2; pass += 1) {
    let seat = sb
    for (let k = 0; k < seats.length; k += 1) {
      order.push(script.hole[seat]![pass]!)
      seat = after(seat)
    }
  }
  order.push(...script.boardDeal)
  const shoe = new Shoe({ stacked: stackDeck(order.map(face), options.rng), prefix: options.handId })
  const hand = new PokerHand({ ...options, button: script.button, shoe })
  hand.start()
  for (const [seat, action, to] of script.actions) {
    if (!hand.act(seat, action, to ?? 0)) throw new Error(`opening script: illegal ${action} by seat ${seat}`)
  }
  return hand
}
