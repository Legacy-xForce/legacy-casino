/**
 * One blackjack round as a synchronous state machine. Pure: no timers, no Vue.
 *
 * The caller (store, simulation, tests) calls `start()`, then answers each
 * `pending()` decision with `insurance()` / `act()` / `timeout()`. Every state
 * change is reported through `emit` as a viewer-safe BlackjackEvent (the hole
 * card is hidden until it is revealed). Money is reported, not moved: stakes in
 * `bet-placed` / `double` / `split` / `insurance`, returns in `round-end`.
 */
import type { CardData, SeenCard, Shoe } from '../cards'
import { hide, show } from '../cards'
import type { BlackjackEvent, BlackjackHandView, HandEndReason, HandOutcome } from './events'
import { BLACKJACK_RULES, cardPoints, dealerShouldHit, handValue, isNatural, isTenValue, naturalWin } from './rules'
import type { BlackjackMove } from './strategy'

export type BlackjackRules = typeof BLACKJACK_RULES

export interface RoundSeatInput {
  seat: number
  bet: number
}

export interface RoundOptions {
  roundId: string
  handNo?: number
  shoe: Shoe
  /** Seats with a bet this round, any order (dealt in seat order). */
  seats: RoundSeatInput[]
  emit?: (event: BlackjackEvent) => void
  /** Whether `seat` can put up `amount` more (double, split, insurance). Defaults to yes. */
  canAfford?: (seat: number, amount: number) => boolean
  rules?: Partial<BlackjackRules>
}

interface HandState {
  id: string
  cards: CardData[]
  bet: number
  doubled: boolean
  fromSplit: boolean
  splitAces: boolean
  status: 'waiting' | 'playing' | 'done' | 'settled'
  endReason?: HandEndReason
  outcome?: HandOutcome
  paid?: number
}

interface SeatRound {
  seat: number
  hands: HandState[]
  insurance: number
  insuranceDecided: boolean
  aceSplits: number
  staked: number
  paid: number
  serial: number
}

export type RoundPhase = 'DEALING' | 'INSURANCE' | 'PLAYER_TURNS' | 'DEALER_TURN' | 'PAYOUT'

export type Decision =
  | { kind: 'insurance'; seat: number; amount: number; evenMoney: boolean }
  | { kind: 'play'; seat: number; handId: string; handIndex: number; legal: BlackjackMove[] }

export class BlackjackRound {
  readonly roundId: string
  readonly handNo: number
  readonly rules: BlackjackRules
  phase: RoundPhase = 'DEALING'
  dealer: CardData[] = []
  holeRevealed = false
  readonly seats: SeatRound[]
  private shoe: Shoe
  private emitFn: (event: BlackjackEvent) => void
  private canAfford: (seat: number, amount: number) => boolean
  private seatCursor = -1
  private handCursor = -1
  private insuranceCursor = -1

  constructor(options: RoundOptions) {
    this.roundId = options.roundId
    this.handNo = options.handNo ?? 0
    this.rules = { ...BLACKJACK_RULES, ...options.rules }
    this.shoe = options.shoe
    this.emitFn = options.emit ?? (() => {})
    this.canAfford = options.canAfford ?? (() => true)
    this.seats = [...options.seats]
      .sort((a, b) => a.seat - b.seat)
      .map((input) => ({
        seat: input.seat,
        hands: [this.newHand(input.seat, 0, input.bet)],
        insurance: 0,
        insuranceDecided: false,
        aceSplits: 0,
        staked: input.bet,
        paid: 0,
        serial: 1,
      }))
    for (const seat of this.seats) {
      if (!Number.isInteger(seat.hands[0]!.bet) || seat.hands[0]!.bet <= 0) throw new Error('bet must be a positive integer')
    }
  }

  private newHand(seat: number, serial: number, bet: number): HandState {
    return {
      id: `${this.roundId}-s${seat}-h${serial}`,
      cards: [],
      bet,
      doubled: false,
      fromSplit: false,
      splitAces: false,
      status: 'waiting',
    }
  }

  private emit(event: BlackjackEvent) {
    this.emitFn(event)
  }

  // ---------------------------------------------------------------- queries

  get upCard(): CardData | undefined {
    return this.dealer[0]
  }

  get dealerNatural(): boolean {
    return this.dealer.length === 2 && handValue(this.dealer).total === 21
  }

  seatRound(seat: number): SeatRound | undefined {
    return this.seats.find((item) => item.seat === seat)
  }

  /** The dealer as the viewer sees it. */
  dealerView(): SeenCard[] {
    return this.dealer.map((card, index) => (index === 1 && !this.holeRevealed ? hide(card) : show(card)))
  }

  handViews(seat: number): BlackjackHandView[] {
    const round = this.seatRound(seat)
    if (!round) return []
    return round.hands.map((hand) => {
      const value = handValue(hand.cards)
      return {
        id: hand.id,
        cards: hand.cards.map(show),
        bet: hand.bet,
        doubled: hand.doubled,
        fromSplit: hand.fromSplit,
        splitAces: hand.splitAces,
        total: value.total,
        soft: value.soft,
        status: hand.status,
        endReason: hand.endReason,
        outcome: hand.outcome,
        paid: hand.paid,
      }
    })
  }

  pending(): Decision | null {
    if (this.phase === 'INSURANCE') {
      const round = this.seats[this.insuranceCursor]
      if (!round) return null
      const hand = round.hands[0]!
      return { kind: 'insurance', seat: round.seat, amount: Math.floor(hand.bet / 2), evenMoney: isNatural(hand.cards, false) }
    }
    if (this.phase === 'PLAYER_TURNS') {
      const round = this.seats[this.seatCursor]
      const hand = round?.hands[this.handCursor]
      if (!round || !hand || hand.status !== 'playing') return null
      return { kind: 'play', seat: round.seat, handId: hand.id, handIndex: this.handCursor, legal: this.legalFor(round, hand) }
    }
    return null
  }

  private legalFor(round: SeatRound, hand: HandState): BlackjackMove[] {
    if (hand.status !== 'playing') return []
    const two = hand.cards.length === 2
    const canSplitPair =
      two &&
      cardPoints(hand.cards[0]!) === cardPoints(hand.cards[1]!) &&
      round.hands.length < this.rules.maxHands &&
      this.canAfford(round.seat, hand.bet)
    if (hand.splitAces) {
      // One card each; the only choice is a resplit of a second ace.
      const resplit = canSplitPair && hand.cards[1]!.rank === 'A' && round.aceSplits < this.rules.maxAceSplits
      return resplit ? ['stand', 'split'] : []
    }
    const moves: BlackjackMove[] = ['hit', 'stand']
    const doubleOk = two && (!hand.fromSplit || this.rules.doubleAfterSplit) && this.canAfford(round.seat, hand.bet)
    if (doubleOk) moves.push('double')
    if (canSplitPair && (hand.cards[0]!.rank !== 'A' || round.aceSplits < this.rules.maxAceSplits)) moves.push('split')
    return moves
  }

  // ---------------------------------------------------------------- flow

  /** Place bets, deal, and run until the first decision (or the end). */
  start(): void {
    if (this.dealer.length) return
    this.emit({ type: 'round-start', roundId: this.roundId, handNo: this.handNo, seats: this.seats.map((s) => s.seat) })
    for (const round of this.seats) {
      const hand = round.hands[0]!
      this.emit({ type: 'bet-placed', seat: round.seat, handId: hand.id, amount: hand.bet, total: hand.bet })
    }
    for (let pass = 0; pass < 2; pass += 1) {
      for (const round of this.seats) this.dealTo(round, round.hands[0]!)
      this.dealDealer(pass === 1)
    }
    if (this.upCard!.rank === 'A') {
      this.phase = 'INSURANCE'
      this.insuranceCursor = -1
      this.nextInsurance()
    } else {
      this.peek()
    }
  }

  private dealTo(round: SeatRound, hand: HandState) {
    const card = this.shoe.draw()
    hand.cards.push(card)
    const value = handValue(hand.cards)
    this.emit({
      type: 'card-dealt',
      to: 'seat',
      seat: round.seat,
      handId: hand.id,
      handIndex: round.hands.indexOf(hand),
      card: show(card),
      total: value.total,
      soft: value.soft,
    })
  }

  private dealDealer(hole: boolean) {
    const card = this.shoe.draw()
    this.dealer.push(card)
    const visible = hole && !this.holeRevealed ? [this.dealer[0]!] : this.dealer
    this.emit({ type: 'card-dealt', to: 'dealer', card: hole ? hide(card) : show(card), hole, visibleTotal: handValue(visible).total })
  }

  private nextInsurance() {
    for (let index = this.insuranceCursor + 1; index < this.seats.length; index += 1) {
      const round = this.seats[index]!
      const hand = round.hands[0]!
      const natural = isNatural(hand.cards, false)
      const amount = Math.floor(hand.bet / 2)
      if (!natural && (amount <= 0 || !this.canAfford(round.seat, amount))) {
        round.insuranceDecided = true
        continue
      }
      this.insuranceCursor = index
      this.emit({ type: 'insurance-offered', seat: round.seat, amount, evenMoney: natural, timeoutMs: this.rules.turnMs })
      return
    }
    this.insuranceCursor = this.seats.length
    this.peek()
  }

  /** Answer the insurance (or even-money) offer for the seat being asked. */
  insurance(seat: number, take: boolean, auto = false): boolean {
    const decision = this.pending()
    if (!decision || decision.kind !== 'insurance' || decision.seat !== seat) return false
    const round = this.seats[this.insuranceCursor]!
    const hand = round.hands[0]!
    round.insuranceDecided = true
    this.emit({
      type: 'insurance',
      seat,
      taken: take,
      amount: decision.evenMoney ? 0 : decision.amount,
      evenMoney: decision.evenMoney,
      auto,
    })
    if (take && decision.evenMoney) {
      hand.status = 'done'
      hand.endReason = 'even-money'
      this.settleHand(round, hand, 'even-money', hand.bet * 2)
    } else if (take) {
      round.insurance = decision.amount
      round.staked += decision.amount
    }
    this.nextInsurance()
    return true
  }

  private peek() {
    const up = this.upCard!
    if (up.rank === 'A' || isTenValue(up)) {
      const blackjack = this.dealerNatural
      this.emit({ type: 'peek', blackjack })
      if (blackjack) {
        this.revealHole()
        this.emit({ type: 'dealer-done', total: 21, bust: false, blackjack: true })
        this.settleAll()
        return
      }
      for (const round of this.seats) {
        if (round.insurance > 0) this.emit({ type: 'insurance-settled', seat: round.seat, amount: round.insurance, paid: 0 })
      }
    }
    this.phase = 'PLAYER_TURNS'
    this.seatCursor = 0
    this.handCursor = 0
    this.enterHand()
  }

  /** Make the hand at the cursor playable, or finish it and move on. */
  private enterHand() {
    for (;;) {
      const round = this.seats[this.seatCursor]
      if (!round) {
        this.dealerTurn()
        return
      }
      const hand = round.hands[this.handCursor]
      if (!hand) {
        this.seatCursor += 1
        this.handCursor = 0
        continue
      }
      if (hand.status === 'done' || hand.status === 'settled') {
        this.handCursor += 1
        continue
      }
      if (hand.cards.length < 2) this.dealTo(round, hand)
      hand.status = 'playing'
      if (isNatural(hand.cards, hand.fromSplit)) {
        this.finishHand(round, hand, 'blackjack', false)
        continue
      }
      if (handValue(hand.cards).total === 21) {
        this.finishHand(round, hand, 'twenty-one', false)
        continue
      }
      const legal = this.legalFor(round, hand)
      if (hand.splitAces && legal.length === 0) {
        this.finishHand(round, hand, 'split-aces', false)
        continue
      }
      this.emit({ type: 'turn', seat: round.seat, handId: hand.id, handIndex: this.handCursor, timeoutMs: this.rules.turnMs, legal })
      return
    }
  }

  private finishHand(round: SeatRound, hand: HandState, reason: HandEndReason, auto: boolean) {
    hand.status = 'done'
    hand.endReason = reason
    this.emit({ type: 'hand-done', seat: round.seat, handId: hand.id, reason, total: handValue(hand.cards).total, auto })
  }

  /** Apply a move for the hand whose turn it is. Returns false if it is not legal. */
  act(seat: number, move: BlackjackMove, auto = false): boolean {
    const decision = this.pending()
    if (!decision || decision.kind !== 'play' || decision.seat !== seat || !decision.legal.includes(move)) return false
    const round = this.seats[this.seatCursor]!
    const hand = round.hands[this.handCursor]!

    if (move === 'stand') {
      this.finishHand(round, hand, auto ? 'timeout' : 'stand', auto)
      this.handCursor += 1
      this.enterHand()
      return true
    }
    if (move === 'hit') {
      this.dealTo(round, hand)
      const total = handValue(hand.cards).total
      if (total > 21) this.finishHand(round, hand, 'bust', auto)
      else if (total === 21) this.finishHand(round, hand, 'twenty-one', auto)
      else {
        this.emit({
          type: 'turn',
          seat,
          handId: hand.id,
          handIndex: this.handCursor,
          timeoutMs: this.rules.turnMs,
          legal: this.legalFor(round, hand),
        })
        return true
      }
      this.handCursor += 1
      this.enterHand()
      return true
    }
    if (move === 'double') {
      const extra = hand.bet
      hand.bet += extra
      hand.doubled = true
      round.staked += extra
      this.emit({ type: 'double', seat, handId: hand.id, amount: extra, bet: hand.bet })
      this.dealTo(round, hand)
      this.finishHand(round, hand, handValue(hand.cards).total > 21 ? 'bust' : 'doubled', auto)
      this.handCursor += 1
      this.enterHand()
      return true
    }
    // split
    const aces = hand.cards[0]!.rank === 'A'
    const moved = hand.cards.pop()!
    const fresh = this.newHand(seat, round.serial, hand.bet)
    round.serial += 1
    fresh.cards.push(moved)
    fresh.fromSplit = true
    hand.fromSplit = true
    if (aces) {
      round.aceSplits += 1
      hand.splitAces = true
      fresh.splitAces = true
    }
    round.staked += hand.bet
    round.hands.splice(this.handCursor + 1, 0, fresh)
    this.emit({
      type: 'split',
      seat,
      handId: hand.id,
      handIndex: this.handCursor,
      newHandId: fresh.id,
      newHandIndex: this.handCursor + 1,
      movedCardId: moved.id,
      bet: fresh.bet,
    })
    this.enterHand()
    return true
  }

  /** The player ran out of time: insurance is declined, a hand stands. */
  timeout(): boolean {
    const decision = this.pending()
    if (!decision) return false
    if (decision.kind === 'insurance') return this.insurance(decision.seat, false, true)
    return this.act(decision.seat, 'stand', true)
  }

  private revealHole() {
    if (this.holeRevealed) return
    this.holeRevealed = true
    const value = handValue(this.dealer)
    this.emit({ type: 'hole-revealed', card: show(this.dealer[1]!), total: value.total, soft: value.soft })
  }

  private dealerTurn() {
    this.phase = 'DEALER_TURN'
    this.seatCursor = this.seats.length
    this.revealHole()
    const live = this.seats.some((round) =>
      round.hands.some(
        (hand) => hand.status === 'done' && hand.endReason !== 'bust' && hand.endReason !== 'blackjack' && hand.endReason !== 'even-money',
      ),
    )
    if (live) {
      while (dealerShouldHit(this.dealer, this.rules.dealerHitsSoft17)) this.dealDealer(false)
    }
    const total = handValue(this.dealer).total
    this.emit({ type: 'dealer-done', total, bust: total > 21, blackjack: false })
    this.settleAll()
  }

  private settleHand(round: SeatRound, hand: HandState, outcome: HandOutcome, paid: number) {
    hand.status = 'settled'
    hand.outcome = outcome
    hand.paid = paid
    round.paid += paid
    this.emit({ type: 'hand-settled', seat: round.seat, handId: hand.id, outcome, bet: hand.bet, paid, net: paid - hand.bet })
  }

  private settleAll() {
    const dealerTotal = handValue(this.dealer).total
    const dealerBj = this.dealerNatural
    for (const round of this.seats) {
      if (dealerBj && round.insurance > 0) {
        const paid = round.insurance * 3
        round.paid += paid
        this.emit({ type: 'insurance-settled', seat: round.seat, amount: round.insurance, paid })
      }
      for (const hand of round.hands) {
        if (hand.status === 'settled') continue
        if (hand.status !== 'done') {
          hand.status = 'done'
          hand.endReason = 'dealer-blackjack'
        }
        const { total } = handValue(hand.cards)
        const natural = isNatural(hand.cards, hand.fromSplit)
        let outcome: HandOutcome
        let paid: number
        if (total > 21) [outcome, paid] = ['bust', 0]
        else if (dealerBj) [outcome, paid] = natural ? ['push', hand.bet] : ['lose', 0]
        else if (natural) [outcome, paid] = ['blackjack', hand.bet + naturalWin(hand.bet)]
        else if (dealerTotal > 21 || total > dealerTotal) [outcome, paid] = ['win', hand.bet * 2]
        else if (total === dealerTotal) [outcome, paid] = ['push', hand.bet]
        else [outcome, paid] = ['lose', 0]
        this.settleHand(round, hand, outcome, paid)
      }
    }
    this.phase = 'PAYOUT'
    this.emit({
      type: 'round-end',
      roundId: this.roundId,
      results: this.seats.map((round) => ({ seat: round.seat, staked: round.staked, paid: round.paid, net: round.paid - round.staked })),
    })
  }
}
