/**
 * Basic-strategy simulation of the real round engine, used to measure the house
 * edge (calibration.ts).
 */
import { Shoe } from '../cards'
import { BlackjackRound } from './engine'
import { basicStrategy } from './strategy'

export function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Plays `rounds` one-seat rounds with basic strategy and no insurance. */
export function simulateBasicStrategy(rounds: number, seed: number): { net: number; staked: number; edge: number } {
  const rng = mulberry32(seed)
  const shoe = new Shoe({ decks: 6, penetration: 0.75, rng })
  const BET = 2
  let staked = 0
  let net = 0
  for (let i = 0; i < rounds; i += 1) {
    if (shoe.needsShuffle) shoe.shuffle()
    let results: { staked: number; net: number } | undefined
    const r = new BlackjackRound({
      roundId: 'sim',
      shoe,
      seats: [{ seat: 0, bet: BET }],
      emit: (e) => {
        if (e.type === 'round-end') results = e.results[0]
      },
    })
    r.start()
    for (let guard = 0; guard < 50; guard += 1) {
      const d = r.pending()
      if (!d) break
      if (d.kind === 'insurance') r.insurance(d.seat, false)
      else {
        const hand = r.seatRound(0)!.hands[d.handIndex]!
        const move = basicStrategy(hand.cards, r.upCard!, { canDouble: d.legal.includes('double'), canSplit: d.legal.includes('split') })
        r.act(d.seat, d.legal.includes(move) ? move : 'stand')
      }
    }
    staked += BET
    net += results!.net
  }
  return { net, staked, edge: -net / staked }
}
