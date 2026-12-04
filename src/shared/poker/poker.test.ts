import { describe, expect, it } from 'vitest'
import { face, freshFaces, isHidden, Shoe, stackDeck, type CardData } from '../cards'
import { botDecide } from './bots'
import { redactEvent, PokerHand } from './engine'
import { CATEGORIES, evaluate7, score5, categoryOf } from './evaluator'
import type { PokerEvent } from './events'
import { awardPots, buildPots, leftOfButton } from './pots'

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

let serial = 0
const cards = (text: string): CardData[] => text.split(' ').map((t) => ({ id: `t${(serial += 1)}`, ...face(t) }))
const ev = (text: string) => evaluate7(cards(text))

describe('5-card evaluator', () => {
  it('counts every category exactly over all 2,598,960 hands', () => {
    const deck = freshFaces(1)
    const values = deck.map((c) => ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'].indexOf(c.rank) + 2)
    const suits = deck.map((c) => ['spades', 'hearts', 'diamonds', 'clubs'].indexOf(c.suit))
    const counts = new Array(9).fill(0)
    const v = [0, 0, 0, 0, 0]
    const s = [0, 0, 0, 0, 0]
    for (let a = 0; a < 48; a += 1)
      for (let b = a + 1; b < 49; b += 1)
        for (let c = b + 1; c < 50; c += 1)
          for (let d = c + 1; d < 51; d += 1)
            for (let e = d + 1; e < 52; e += 1) {
              v[0] = values[a]!
              v[1] = values[b]!
              v[2] = values[c]!
              v[3] = values[d]!
              v[4] = values[e]!
              s[0] = suits[a]!
              s[1] = suits[b]!
              s[2] = suits[c]!
              s[3] = suits[d]!
              s[4] = suits[e]!
              counts[categoryOf(score5(v, s))] += 1
            }
    expect(Object.fromEntries(CATEGORIES.map((name, i) => [name, counts[i]]))).toEqual({
      'High card': 1_302_540,
      Pair: 1_098_240,
      'Two pair': 123_552,
      'Three of a kind': 54_912,
      Straight: 10_200,
      Flush: 5_108,
      'Full house': 3_744,
      'Four of a kind': 624,
      'Straight flush': 40,
    })
  }, 60_000)
})

describe('7-card evaluator edge cases', () => {
  it('wheel is a five-high straight and loses to a six-high straight', () => {
    const wheel = ev('As 2d 3c 4h 5s Kd 9c')
    expect(wheel.name).toBe('Straight, five high')
    expect(wheel.best.map((c) => c.rank)).toEqual(['5', '4', '3', '2', 'A'])
    expect(ev('6s 2d 3c 4h 5s Kd 9c').score).toBeGreaterThan(wheel.score)
  })
  it('steel wheel and royal flush', () => {
    expect(ev('Ah 2h 3h 4h 5h Kd Kc').name).toBe('Straight flush, five high')
    expect(ev('Ah Kh Qh Jh 10h 9h 8h').name).toBe('Royal flush')
  })
  it('six-card flush uses the five highest', () => {
    const r = ev('Ah 2h 7h 9h Jh 3h Kc')
    expect(r.category).toBe('Flush')
    expect(r.best.map((c) => c.rank)).toEqual(['A', 'J', '9', '7', '3'])
  })
  it('three pairs play the best two with the best kicker', () => {
    const r = ev('Ks Kd 7c 7h 4s 4d 2c')
    expect(r.name).toBe('Two pair, kings and sevens')
    expect(r.best.map((c) => c.rank)).toEqual(['K', 'K', '7', '7', '4'])
  })
  it('two trips make a full house of the higher over the lower', () => {
    expect(ev('9s 9d 9c 4h 4s 4d Ac').name).toBe('Full house, nines over fours')
  })
  it('quads use the highest kicker', () => {
    const a = ev('8s 8d 8c 8h Ks 2d 3c')
    const b = ev('8s 8d 8c 8h Qs Jd 10c')
    expect(a.score).toBeGreaterThan(b.score)
  })
  it('board plays: both players tie', () => {
    const board = 'As Kd Qc Jh 10s'
    expect(ev(`${board} 2c 3d`).score).toBe(ev(`${board} 4h 5h`).score)
  })
  it('kicker decides one pair; fifth kicker can be counterfeited', () => {
    expect(ev('Ah As Kd 9c 7h 4s 2d').score).toBeGreaterThan(ev('Ac Ad Qd 9h 7s 4c 2h').score)
    // Board 2 2 K Q J; A5 vs A4 tie (fifth card J)
    expect(ev('2s 2d Kc Qh Js Ah 5c').score).toBe(ev('2s 2d Kc Qh Js Ad 4c').score)
  })
  it('straight beats trips; flush beats straight; full house beats flush', () => {
    const s = ev('5s 6d 7c 8h 9s 9d 9c')
    expect(s.category).toBe('Straight')
    expect(ev('2h 5h 7h 9h Jh 9d 9c').category).toBe('Flush')
    expect(ev('2h 2d 7h 7d 7c 9h Jh').category).toBe('Full house')
  })
  it('straight with a pair in it picks one of the pair', () => {
    const r = ev('5s 6d 7c 7h 8s 9d 2c')
    expect(r.category).toBe('Straight')
    expect(r.best.length).toBe(5)
    expect(new Set(r.best.map((c) => c.rank)).size).toBe(5)
  })
})

describe('side pots', () => {
  it('main pot from the shortest stack and exact side pots', () => {
    const pots = buildPots([
      { seat: 0, amount: 100, folded: false },
      { seat: 1, amount: 300, folded: false },
      { seat: 2, amount: 300, folded: false },
      { seat: 3, amount: 50, folded: true },
    ])
    expect(pots).toEqual([
      { amount: 350, eligible: [0, 1, 2] },
      { amount: 400, eligible: [1, 2] },
    ])
  })

  it('odd chip goes to the first winner left of the button', () => {
    const pots = [{ amount: 101, eligible: [2, 5, 8] }]
    const scores = new Map([
      [2, 10],
      [5, 10],
      [8, 3],
    ])
    const [award] = awardPots(pots, scores, leftOfButton(4, 10))
    expect(award!.winners).toEqual([
      { seat: 5, amount: 51 },
      { seat: 2, amount: 50 },
    ])
  })

  it('matrix: 2-10 players, multiple all-ins, random ties: chips conserved, eligibility respected', () => {
    const rng = mulberry32(7)
    for (let players = 2; players <= 10; players += 1) {
      for (let trial = 0; trial < 300; trial += 1) {
        const contributions = Array.from({ length: players }, (_, seat) => ({
          seat,
          amount: 1 + Math.floor(rng() * 6) * 37 + Math.floor(rng() * 3),
          folded: rng() < 0.2,
        }))
        if (contributions.every((c) => c.folded)) contributions[0]!.folded = false
        // As after uncalled refunds: nobody folded put in more than the biggest live total.
        const liveMax = Math.max(...contributions.filter((c) => !c.folded).map((c) => c.amount))
        for (const c of contributions) if (c.folded) c.amount = Math.min(c.amount, liveMax)
        const total = contributions.reduce((s, c) => s + c.amount, 0)
        const pots = buildPots(contributions)
        expect(pots.reduce((s, p) => s + p.amount, 0)).toBe(total)
        const scores = new Map(contributions.filter((c) => !c.folded).map((c) => [c.seat, Math.floor(rng() * 3)]))
        const awards = awardPots(pots, scores, leftOfButton(Math.floor(rng() * players), players))
        const paid = new Map<number, number>()
        for (const a of awards) {
          expect(a.winners.reduce((s, w) => s + w.amount, 0)).toBe(a.amount)
          const shares = a.winners.map((w) => w.amount)
          expect(Math.max(...shares) - Math.min(...shares)).toBeLessThanOrEqual(1)
          for (const w of a.winners) paid.set(w.seat, (paid.get(w.seat) ?? 0) + w.amount)
        }
        expect([...paid.values()].reduce((s, v) => s + v, 0)).toBe(total)
        // A player can win at most min(c, own) from every contributor.
        for (const [seat, won] of paid) {
          const own = contributions.find((c) => c.seat === seat)!.amount
          const cap = contributions.reduce((s, c) => s + Math.min(c.amount, own), 0)
          expect(won).toBeLessThanOrEqual(cap)
        }
      }
    }
  })

  it('all 10 players all-in preflop with distinct stacks', () => {
    const rng = mulberry32(99)
    const stacks = [15, 40, 90, 160, 250, 360, 490, 640, 810, 1000]
    const hand = new PokerHand({
      handId: 'h',
      seats: stacks.map((stack, seat) => ({ seat, stack })),
      button: 0,
      smallBlind: 5,
      bigBlind: 10,
      shoe: new Shoe({ rng }),
    })
    const before = hand.chipsInPlay
    hand.start()
    while (!hand.done) hand.act(hand.toAct!, hand.legal()!.allIn ? 'all-in' : 'call')
    expect(hand.players.reduce((s, p) => s + p.stack, 0)).toBe(before)
    expect(hand.board.length).toBe(5)
  })
})

function playRandom(rng: () => number, players: number, events?: PokerEvent[]) {
  const seats = Array.from({ length: players }, (_, i) => ({ seat: (i * 3) % 10, stack: 20 + Math.floor(rng() * 2000) }))
  const uniq = [...new Map(seats.map((s) => [s.seat, s])).values()]
  const hand = new PokerHand({
    handId: 'r',
    seats: uniq,
    button: uniq[Math.floor(rng() * uniq.length)]!.seat,
    smallBlind: 5,
    bigBlind: 10,
    shoe: new Shoe({ rng }),
    emit: events ? (e) => events.push(e) : undefined,
  })
  const before = hand.chipsInPlay
  hand.start()
  let guard = 0
  while (!hand.done && guard++ < 500) {
    const legal = hand.legal()!
    const p = hand.player(legal.seat)!
    const roll = rng()
    let ok: boolean
    if (roll < 0.5) {
      const d = botDecide({ hole: p.hole, board: hand.board, legal, pot: hand.potTotal, bigBlind: 10, opponents: hand.live.length }, rng)
      ok = hand.act(legal.seat, d.action, d.to)
    } else if (roll < 0.62) ok = hand.act(legal.seat, 'fold')
    else if (roll < 0.8) ok = hand.act(legal.seat, legal.check ? 'check' : 'call')
    else if (roll < 0.93 && legal.canRaise) {
      const to = legal.minRaiseTo + Math.floor(rng() * (legal.maxRaiseTo - legal.minRaiseTo + 1))
      ok = hand.act(legal.seat, legal.raiseKind, to)
    } else ok = hand.act(legal.seat, legal.allIn ? 'all-in' : 'fold')
    expect(ok).toBe(true)
    // Conservation holds at every step.
    expect(hand.chipsInPlay).toBe(before)
  }
  expect(hand.done).toBe(true)
  return { hand, before }
}

describe('poker hand engine', () => {
  it('chips are conserved over 5,000 random hands (2-10 players)', () => {
    const rng = mulberry32(42)
    for (let i = 0; i < 5000; i += 1) {
      const { hand, before } = playRandom(rng, 2 + (i % 9))
      expect(hand.players.reduce((s, p) => s + p.stack, 0)).toBe(before)
    }
  })

  it('heads-up: button posts the small blind and acts first preflop, last postflop', () => {
    const hand = new PokerHand({
      handId: 'h',
      seats: [
        { seat: 2, stack: 1000 },
        { seat: 6, stack: 1000 },
      ],
      button: 6,
      smallBlind: 5,
      bigBlind: 10,
      shoe: new Shoe({ rng: mulberry32(1) }),
    })
    hand.start()
    expect(hand.sbSeat).toBe(6)
    expect(hand.toAct).toBe(6)
    hand.act(6, 'call')
    expect(hand.toAct).toBe(2)
    hand.act(2, 'check')
    expect(hand.stage).toBe('flop')
    expect(hand.toAct).toBe(2)
  })

  it('min-raise is the size of the last complete raise', () => {
    const hand = new PokerHand({
      handId: 'h',
      seats: [0, 1, 2, 3].map((seat) => ({ seat, stack: 1000 })),
      button: 0,
      smallBlind: 5,
      bigBlind: 10,
      shoe: new Shoe({ rng: mulberry32(2) }),
    })
    hand.start() // sb 1, bb 2, utg 3
    expect(hand.legal()).toMatchObject({ seat: 3, call: 10, minRaiseTo: 20 })
    expect(hand.act(3, 'raise', 15)).toBe(false)
    hand.act(3, 'raise', 45) // raise of 35
    expect(hand.legal()).toMatchObject({ seat: 0, call: 45, minRaiseTo: 80 })
  })

  it('an incomplete all-in raise does not reopen raising for a player who already acted', () => {
    const hand = new PokerHand({
      handId: 'h',
      seats: [
        { seat: 0, stack: 1000 },
        { seat: 1, stack: 1000 },
        { seat: 2, stack: 130 },
      ],
      button: 0,
      smallBlind: 5,
      bigBlind: 10,
      shoe: new Shoe({ rng: mulberry32(3) }),
    })
    hand.start() // sb 1, bb 2; first to act 0
    hand.act(0, 'raise', 100)
    hand.act(1, 'call')
    hand.act(2, 'all-in') // to 130: +30, less than the 90 min raise
    const legal = hand.legal()!
    expect(legal.seat).toBe(0)
    expect(legal.canRaise).toBe(false)
    expect(legal.call).toBe(30)
  })

  it('uncalled bet is returned', () => {
    const events: PokerEvent[] = []
    const hand = new PokerHand({
      handId: 'h',
      seats: [
        { seat: 0, stack: 1000 },
        { seat: 1, stack: 1000 },
      ],
      button: 0,
      smallBlind: 5,
      bigBlind: 10,
      shoe: new Shoe({ rng: mulberry32(4) }),
      emit: (e) => events.push(e),
    })
    hand.start()
    hand.act(0, 'raise', 300)
    hand.act(1, 'fold')
    expect(events.find((e) => e.type === 'uncalled-returned')).toMatchObject({ seat: 0, amount: 290 })
    expect(hand.player(0)!.stack).toBe(1010)
  })

  it('showdown names the winner and identifies the winning five cards', () => {
    // Heads-up: button (seat 0) is the SB and is dealt first: seat1, seat0, seat1, seat0, burn, flop..., burn, turn, burn, river
    const order = ['Ah', 'Kc', 'Ad', 'Kd', '2c', 'As', '7d', '9h', '3c', '4s', '4c', '9c'].map(face)
    const hand = new PokerHand({
      handId: 'h',
      seats: [
        { seat: 0, stack: 1000 },
        { seat: 1, stack: 1000 },
      ],
      button: 0,
      smallBlind: 5,
      bigBlind: 10,
      shoe: new Shoe({ stacked: stackDeck(order, mulberry32(5)) }),
    })
    const events: PokerEvent[] = []
    ;(hand as unknown as { emitFn: (e: PokerEvent) => void }).emitFn = (e) => events.push(e)
    hand.start()
    hand.act(0, 'call')
    hand.act(1, 'check')
    for (let i = 0; i < 3; i += 1) {
      hand.act(hand.toAct!, 'check')
      hand.act(hand.toAct!, 'check')
    }
    const award = events.find((e) => e.type === 'pot-awarded')
    expect(award).toMatchObject({ winners: [{ seat: 0, amount: 20 }], handName: 'Full house, aces over nines' })
    expect(award && award.type === 'pot-awarded' && award.bestIds!.length).toBe(5)
  })

  it('redacted events never carry rank or suit of hidden cards', () => {
    const rng = mulberry32(77)
    for (let i = 0; i < 300; i += 1) {
      const events: PokerEvent[] = []
      const { hand } = playRandom(rng, 2 + (i % 9), events)
      const viewer = hand.players[0]!.seat
      const shownIds = new Set<string>()
      for (const e of events) if (e.type === 'showdown') e.hands.forEach((h) => h.cards.forEach((c) => shownIds.add(c.id)))
      for (const raw of events) {
        const e = redactEvent(raw, viewer)
        if (e.type === 'hole-dealt' && e.seat !== viewer) {
          expect(isHidden(e.card)).toBe(true)
          expect(Object.keys(e.card).sort()).toEqual(['hidden', 'id'])
        }
        if (e.type === 'burn') expect(Object.keys(e.card).sort()).toEqual(['hidden', 'id'])
      }
      // Folded players never show.
      for (const p of hand.players) if (p.folded) expect(p.hole.some((c) => shownIds.has(c.id))).toBe(false)
    }
  })
})
