import { describe, expect, it } from 'vitest'
import { face, isHidden, Shoe, type Rank, type Suit } from '../cards'
import { BlackjackRound } from './engine'
import type { BlackjackEvent } from './events'
import { handValue } from './rules'
import { basicStrategy } from './strategy'

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Stack a shoe: list cards in draw order. Padding avoids running out. */
function stacked(cards: string[]) {
  const faces = cards.map(face)
  const pad: { rank: Rank; suit: Suit }[] = Array.from({ length: 40 }, () => ({ rank: '2', suit: 'clubs' }))
  return new Shoe({ stacked: [...faces, ...pad] })
}

/** Deal order for one seat: p1, d-up, p2, d-hole, then hits. */
function round(cards: string[], bet = 100, extra: Partial<ConstructorParameters<typeof BlackjackRound>[0]> = {}) {
  const events: BlackjackEvent[] = []
  const r = new BlackjackRound({ roundId: 't', shoe: stacked(cards), seats: [{ seat: 0, bet }], emit: (e) => events.push(e), ...extra })
  r.start()
  return { r, events }
}

function result(events: BlackjackEvent[]) {
  const end = events.find((e) => e.type === 'round-end')
  return end && end.type === 'round-end' ? end.results[0]! : undefined
}

describe('shoe', () => {
  it('6-deck shoe has 312 unique cards with unique ids and flags reshuffle at 75%', () => {
    const shoe = new Shoe({ decks: 6, penetration: 0.75, rng: mulberry32(1) })
    const ids = new Set<string>()
    const counts = new Map<string, number>()
    let flaggedAt = -1
    for (let i = 0; i < 312; i += 1) {
      if (flaggedAt < 0 && shoe.needsShuffle) flaggedAt = i
      const card = shoe.draw()
      ids.add(card.id)
      counts.set(card.rank + card.suit, (counts.get(card.rank + card.suit) ?? 0) + 1)
    }
    expect(ids.size).toBe(312)
    expect(counts.size).toBe(52)
    expect([...counts.values()].every((n) => n === 6)).toBe(true)
    expect(flaggedAt).toBe(234)
  })
})

describe('blackjack rules', () => {
  it('natural pays 3:2', () => {
    const { events } = round(['As', '9c', 'Kd', '7h'])
    expect(result(events)).toMatchObject({ staked: 100, paid: 250, net: 150 })
  })

  it('soft 17 dealer stands (S17)', () => {
    const { r, events } = round(['10s', '6c', '8d', 'Ah'])
    r.act(0, 'stand')
    expect(handValue(r.dealer).total).toBe(17)
    expect(r.dealer.length).toBe(2)
    expect(result(events)).toMatchObject({ net: 100 })
  })

  it('hole card is hidden until revealed', () => {
    const { r, events } = round(['10s', '9c', '8d', 'Kh'])
    const hole = events.filter((e) => e.type === 'card-dealt' && e.to === 'dealer')[1]!
    expect(hole.type === 'card-dealt' && isHidden(hole.card)).toBe(true)
    expect(JSON.stringify(hole)).not.toMatch(/K|hearts/)
    expect(isHidden(r.dealerView()[1]!)).toBe(true)
    r.act(0, 'stand')
    expect(events.some((e) => e.type === 'hole-revealed')).toBe(true)
  })

  it('dealer peek with ten up ends the round on a dealer natural', () => {
    const { r, events } = round(['10s', 'Kc', '9d', 'Ah'])
    expect(r.phase).toBe('PAYOUT')
    expect(events.find((e) => e.type === 'peek')).toMatchObject({ blackjack: true })
    expect(result(events)).toMatchObject({ net: -100 })
  })

  it('insurance pays 2:1 against a dealer natural', () => {
    const { r, events } = round(['10s', 'Ac', '9d', 'Kh'])
    expect(r.pending()).toMatchObject({ kind: 'insurance', amount: 50, evenMoney: false })
    r.insurance(0, true)
    // bet lost (100), insurance 50 returns 150: net 0
    expect(result(events)).toMatchObject({ staked: 150, paid: 150, net: 0 })
  })

  it('insurance is lost when the dealer has no natural, then play continues', () => {
    const { r, events } = round(['10s', 'Ac', '9d', '5h'])
    r.insurance(0, true)
    expect(r.phase).toBe('PLAYER_TURNS')
    expect(events.find((e) => e.type === 'insurance-settled')).toMatchObject({ paid: 0 })
    r.act(0, 'stand') // 19 vs dealer A5 + 2c = soft 18: hand wins 200, insurance lost
    expect(result(events)).toMatchObject({ staked: 150, paid: 200, net: 50 })
  })

  it('even money is offered to a natural and pays 1:1 immediately', () => {
    const { r, events } = round(['As', 'Ac', 'Kd', 'Kh'])
    expect(r.pending()).toMatchObject({ kind: 'insurance', evenMoney: true })
    r.insurance(0, true)
    expect(result(events)).toMatchObject({ paid: 200, net: 100 })
  })

  it('declining even money pushes against a dealer natural', () => {
    const { r, events } = round(['As', 'Ac', 'Kd', 'Kh'])
    r.insurance(0, false)
    expect(result(events)).toMatchObject({ paid: 100, net: 0 })
  })

  it('timeout declines insurance and auto-stands, never hits', () => {
    const { r, events } = round(['10s', 'Ac', '5d', '6h'])
    r.timeout()
    expect(r.phase).toBe('PLAYER_TURNS')
    r.timeout()
    const done = events.find((e) => e.type === 'hand-done')
    expect(done).toMatchObject({ reason: 'timeout', total: 15, auto: true })
  })

  it('double adds one card and the doubled stake only on that hand', () => {
    const { r, events } = round(['6s', '9c', '5d', '7h', '10c'])
    r.act(0, 'double')
    expect(r.seatRound(0)!.hands[0]!.cards.length).toBe(3)
    // 21 vs dealer 16 -> draws 2c -> 18: win 2x of 200
    expect(result(events)).toMatchObject({ staked: 200, paid: 400, net: 200 })
  })

  it('split makes real hands with own bets; post-split 21 pays 1:1', () => {
    // p: 8 8, dealer 6 + 10. Hand1 gets A? use: split 8s; hand1 receives 3 -> 11, double -> K = 21; hand2 receives 10 = 18 stand
    const { r, events } = round(['8s', '6c', '8d', '10h', '3c', 'Kd', '10s'])
    expect(r.pending()).toMatchObject({ kind: 'play', legal: ['hit', 'stand', 'double', 'split'] })
    r.act(0, 'split')
    const hands = r.seatRound(0)!.hands
    expect(hands.length).toBe(2)
    expect(hands[0]!.cards.map((c) => c.rank)).toEqual(['8', '3'])
    r.act(0, 'double') // DAS
    expect(hands[1]!.cards.map((c) => c.rank)).toEqual(['8', '10'])
    r.act(0, 'stand')
    // dealer 16 draws 2c = 18. hand1 21 (doubled 200) wins 400; hand2 18 pushes 100
    expect(result(events)).toMatchObject({ staked: 300, paid: 500, net: 200 })
  })

  it('split aces get one card each; ace + ten after split is 21 paid 1:1, not 3:2', () => {
    const { r, events } = round(['As', '6c', 'Ad', '10h', 'Kc', '9d'])
    r.act(0, 'split')
    expect(r.phase).toBe('PAYOUT')
    const settled = events.filter((e) => e.type === 'hand-settled')
    expect(settled.map((e) => e.type === 'hand-settled' && e.outcome)).toEqual(['win', 'win'])
    // dealer 16 draws 2 -> 18; A+K = 21 pays 200, A+9 = 20 pays 200
    expect(result(events)).toMatchObject({ staked: 200, paid: 400 })
  })

  it('aces may be resplit once, then no more', () => {
    const { r } = round(['As', '6c', 'Ad', '10h', 'Ah', 'Ac', '5c', '5d', '5h'])
    r.act(0, 'split') // hand1 gets Ah -> may resplit
    expect(r.pending()).toMatchObject({ legal: ['stand', 'split'] })
    r.act(0, 'split') // hand1 A + Ac (cannot resplit again)
    expect(r.seatRound(0)!.hands.length).toBe(3)
    expect(r.phase).toBe('PAYOUT')
  })

  it('split is capped at four hands', () => {
    const { r } = round(['8s', '6c', '8d', '10h', '8h', '8c', '8s', '2c', '2d', '2h', '2s'])
    r.act(0, 'split') // h1: 8 8
    r.act(0, 'split') // h1: 8 8 again
    r.act(0, 'split') // four hands now
    expect(r.seatRound(0)!.hands.length).toBe(4)
    expect(r.pending()!.kind === 'play' && r.pending()).not.toMatchObject({ legal: expect.arrayContaining(['split']) })
  })

  it('double is refused when the player cannot afford it', () => {
    const { r } = round(['6s', '9c', '5d', '7h'], 100, { canAfford: () => false })
    expect(r.pending()).toMatchObject({ legal: ['hit', 'stand'] })
    expect(r.act(0, 'double')).toBe(false)
  })

  it('dealer does not draw when every hand busted', () => {
    const { r } = round(['10s', '6c', '6d', '10h', 'Kc'])
    r.act(0, 'hit')
    expect(r.dealer.length).toBe(2)
  })

  it('rejects actions out of turn and after the round', () => {
    const { r } = round(['10s', '6c', '6d', '10h'])
    expect(r.act(1, 'stand')).toBe(false)
    r.act(0, 'stand')
    expect(r.act(0, 'stand')).toBe(false)
  })
})

describe('basic strategy simulation', () => {
  it('house edge is in the 0.0%..1.0% band (target ~0.4%) over 1,000,000 rounds', () => {
    const rng = mulberry32(20261128)
    const shoe = new Shoe({ decks: 6, penetration: 0.75, rng })
    const ROUNDS = 1_000_000
    const BET = 2
    let staked = 0
    let net = 0
    for (let i = 0; i < ROUNDS; i += 1) {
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
    const edge = -net / staked
    console.info(`[blackjack sim] ${ROUNDS} rounds, house edge ${(edge * 100).toFixed(3)}% of initial bets`)
    expect(edge).toBeGreaterThan(0)
    expect(edge).toBeLessThan(0.01)
  }, 60_000)
})
