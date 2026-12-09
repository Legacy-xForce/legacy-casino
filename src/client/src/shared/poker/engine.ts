/**
 * One No-Limit Hold'em hand as a synchronous state machine (PLAN.md §7.4). Pure.
 *
 * `start()` posts blinds and deals; answer each turn with `act()` or
 * `timeout()` until `done`. Events are TRUTH events (hole cards in full); give
 * presenters `redactEvent(event, viewerSeat)` and `view(viewerSeat)` only.
 *
 * Betting: min bet = big blind; min raise = size of the last complete raise; an
 * all-in short of a full raise does not reopen raising to players who already
 * acted. Uncalled chips are returned before pots are built. Zero rake.
 */
import type { CardData, SeenCard, Shoe } from '../cards'
import { hide, show } from '../cards'
import { evaluate7, type HandRank } from './evaluator'
import type { PokerActionType, PokerEvent, PokerLegal, PotView, ShownHand, Street } from './events'
import { awardPots, buildPots, leftOfButton } from './pots'

export interface PokerSeatInput {
  seat: number
  stack: number
}

export interface HandOptions {
  handId: string
  handNo?: number
  tableSize?: number
  seats: PokerSeatInput[]
  button: number
  smallBlind: number
  bigBlind: number
  shoe: Shoe
  emit?: (event: PokerEvent) => void
  /** Per-action timer reported in `turn` events. */
  timeoutMs?: number
}

export interface PlayerState {
  seat: number
  stack: number
  /** Chips in front on this street. */
  committed: number
  /** Chips put in this hand (after uncalled refunds). */
  total: number
  folded: boolean
  allIn: boolean
  hole: CardData[]
  acted: boolean
  /** Faced only an incomplete all-in raise since acting: may call or fold, not raise. */
  raiseLocked: boolean
  lastAction?: PokerActionType
  won: number
  shown?: ShownHand
}

export type HandStage = 'preflop' | 'flop' | 'turn' | 'river' | 'showdown' | 'done'

export class PokerHand {
  readonly handId: string
  readonly handNo: number
  readonly tableSize: number
  readonly button: number
  readonly smallBlind: number
  readonly bigBlind: number
  readonly timeoutMs: number
  readonly players: PlayerState[]
  stage: HandStage = 'preflop'
  board: CardData[] = []
  pots: PotView[] = []
  currentBet = 0
  lastRaise: number
  toAct: number | undefined
  sbSeat = -1
  bbSeat = -1
  winningIds: string[] = []
  private shoe: Shoe
  private emitFn: (event: PokerEvent) => void
  private started = false

  constructor(options: HandOptions) {
    this.handId = options.handId
    this.handNo = options.handNo ?? 0
    this.tableSize = options.tableSize ?? 10
    this.button = options.button
    this.smallBlind = options.smallBlind
    this.bigBlind = options.bigBlind
    this.lastRaise = options.bigBlind
    this.timeoutMs = options.timeoutMs ?? 10_000
    this.shoe = options.shoe
    this.emitFn = options.emit ?? (() => {})
    this.players = options.seats
      .filter((s) => s.stack > 0)
      .sort((a, b) => a.seat - b.seat)
      .map((s) => ({
        seat: s.seat,
        stack: s.stack,
        committed: 0,
        total: 0,
        folded: false,
        allIn: false,
        hole: [],
        acted: false,
        raiseLocked: false,
        won: 0,
      }))
    if (this.players.length < 2) throw new Error('need two players with chips')
    if (!this.players.some((p) => p.seat === this.button)) throw new Error('button must be on a player')
  }

  private emit(event: PokerEvent) {
    this.emitFn(event)
  }

  get done(): boolean {
    return this.stage === 'done'
  }

  player(seat: number): PlayerState | undefined {
    return this.players.find((p) => p.seat === seat)
  }

  /** Next player clockwise after `seat` matching `pred` (not `seat` itself unless it is the only one). */
  private next(seat: number, pred: (p: PlayerState) => boolean): PlayerState | undefined {
    for (let step = 1; step <= this.tableSize; step += 1) {
      const p = this.player((seat + step) % this.tableSize)
      if (p && pred(p)) return p
    }
    return undefined
  }

  private canAct(p: PlayerState) {
    return !p.folded && !p.allIn
  }

  get live(): PlayerState[] {
    return this.players.filter((p) => !p.folded)
  }

  /** Pots plus bets on the felt. */
  get potTotal(): number {
    return this.pots.reduce((sum, pot) => sum + pot.amount, 0) + this.players.reduce((sum, p) => sum + p.committed, 0)
  }

  /** Chips in stacks + pots + bets; constant through the hand. */
  get chipsInPlay(): number {
    return this.players.reduce((sum, p) => sum + p.stack + p.total, 0)
  }

  // ------------------------------------------------------------------ start

  start(): void {
    if (this.started) return
    this.started = true
    const heads = this.players.length === 2
    const sb = heads ? this.player(this.button)! : this.next(this.button, () => true)!
    const bb = this.next(sb.seat, () => true)!
    this.sbSeat = sb.seat
    this.bbSeat = bb.seat
    this.emit({
      type: 'hand-start',
      handId: this.handId,
      handNo: this.handNo,
      button: this.button,
      smallBlindSeat: sb.seat,
      bigBlindSeat: bb.seat,
      smallBlind: this.smallBlind,
      bigBlind: this.bigBlind,
      seats: this.players.map((p) => ({ seat: p.seat, stack: p.stack })),
    })
    this.post(sb, this.smallBlind, 'small')
    this.post(bb, this.bigBlind, 'big')
    this.currentBet = Math.max(sb.committed, bb.committed, this.bigBlind)
    this.lastRaise = this.bigBlind

    for (let index = 0; index < 2; index += 1) {
      let p: PlayerState = sb
      for (let k = 0; k < this.players.length; k += 1) {
        const card = this.shoe.draw()
        p.hole.push(card)
        this.emit({ type: 'hole-dealt', seat: p.seat, index, card: show(card) })
        p = this.next(p.seat, () => true)!
      }
    }
    this.toAct = bb.seat
    this.advance()
  }

  private post(p: PlayerState, blind: number, kind: 'small' | 'big') {
    const amount = Math.min(blind, p.stack)
    this.pay(p, amount)
    this.emit({ type: 'blind-posted', seat: p.seat, blind: kind, amount, stack: p.stack, committed: p.committed })
  }

  private pay(p: PlayerState, amount: number) {
    p.stack -= amount
    p.committed += amount
    p.total += amount
    if (p.stack === 0) p.allIn = true
  }

  // ------------------------------------------------------------------ legal

  legal(): PokerLegal | null {
    if (this.toAct === undefined || this.stage === 'showdown' || this.stage === 'done') return null
    const p = this.player(this.toAct)!
    const toCall = Math.max(0, this.currentBet - p.committed)
    const others = this.players.some((o) => o !== p && this.canAct(o))
    const maxTo = p.committed + p.stack
    const minTo = this.currentBet === 0 ? Math.min(this.bigBlind, maxTo) : Math.min(this.currentBet + this.lastRaise, maxTo)
    const canRaise = others && !p.raiseLocked && p.stack > toCall
    return {
      seat: p.seat,
      fold: true,
      check: toCall === 0,
      call: Math.min(toCall, p.stack),
      raiseKind: this.currentBet === 0 ? 'bet' : 'raise',
      canRaise,
      minRaiseTo: minTo,
      maxRaiseTo: maxTo,
      allIn: p.stack > 0 && (canRaise || p.stack <= toCall),
      stack: p.stack,
      committed: p.committed,
    }
  }

  /**
   * Act for the seat to act. `to` is the street total for bet/raise.
   * Returns false (and changes nothing) for an illegal action.
   */
  act(seat: number, action: PokerActionType, to = 0, auto = false): boolean {
    const legal = this.legal()
    if (!legal || legal.seat !== seat) return false
    const p = this.player(seat)!
    const toCall = Math.max(0, this.currentBet - p.committed)
    let raiseTo = 0

    switch (action) {
      case 'fold':
        p.folded = true
        break
      case 'check':
        if (!legal.check) return false
        break
      case 'call':
        if (toCall === 0) return false
        this.pay(p, legal.call)
        break
      case 'bet':
      case 'raise': {
        if (!legal.canRaise || (action === 'bet') !== (legal.raiseKind === 'bet')) return false
        if (!Number.isInteger(to) || to > legal.maxRaiseTo || (to < legal.minRaiseTo && to !== legal.maxRaiseTo)) return false
        raiseTo = to
        break
      }
      case 'all-in': {
        if (!legal.allIn) return false
        const allTo = p.committed + p.stack
        if (allTo <= this.currentBet) this.pay(p, p.stack)
        else raiseTo = allTo
        break
      }
    }

    if (raiseTo > 0) {
      const increment = raiseTo - this.currentBet
      const full = increment >= this.lastRaise
      this.pay(p, raiseTo - p.committed)
      for (const o of this.players) {
        if (o === p || !this.canAct(o)) continue
        if (full) o.raiseLocked = false
        else if (o.acted) o.raiseLocked = true
        o.acted = false
      }
      if (full) this.lastRaise = increment
      this.currentBet = raiseTo
    }
    p.acted = true
    p.lastAction = action
    this.emit({
      type: 'action',
      seat,
      action,
      amount: this.lastPushed(p, action, toCall, raiseTo, legal),
      committed: p.committed,
      stack: p.stack,
      auto,
    })
    this.advance()
    return true
  }

  private lastPushed(p: PlayerState, action: PokerActionType, toCall: number, raiseTo: number, legal: PokerLegal): number {
    if (action === 'fold' || action === 'check') return 0
    if (raiseTo > 0) return raiseTo - legal.committed
    if (action === 'call') return Math.min(toCall, legal.stack)
    return legal.stack - p.stack
  }

  /** Timer ran out: check if free, otherwise fold. */
  timeout(): boolean {
    const legal = this.legal()
    if (!legal) return false
    return this.act(legal.seat, legal.check ? 'check' : 'fold', 0, true)
  }

  // ------------------------------------------------------------------ flow

  private bettingDone(): boolean {
    const actors = this.players.filter((p) => this.canAct(p))
    if (actors.length === 0) return true
    if (actors.length === 1) {
      const only = actors[0]!
      // Nobody left to bet against; done once this player has matched the bet.
      return only.committed >= this.currentBet || (only.acted && only.committed >= this.currentBet)
    }
    return actors.every((p) => p.acted && p.committed === this.currentBet)
  }

  private advance() {
    if (this.live.length === 1) {
      this.toAct = undefined
      this.collect()
      this.finishUncontested()
      return
    }
    if (this.bettingDone()) {
      this.toAct = undefined
      this.endStreet()
      return
    }
    const from = this.toAct ?? this.button
    const nextP = this.next(from, (p) => this.canAct(p) && (!p.acted || p.committed < this.currentBet))!
    this.toAct = nextP.seat
    this.emitTurn()
  }

  private emitTurn() {
    const legal = this.legal()!
    this.emit({
      type: 'turn',
      seat: legal.seat,
      timeoutMs: this.timeoutMs,
      toCall: legal.call,
      minRaiseTo: legal.minRaiseTo,
      pot: this.potTotal,
    })
  }

  private streetName(): Street {
    return this.stage === 'showdown' || this.stage === 'done' ? 'river' : this.stage
  }

  /** Return an uncalled excess, then sweep street bets into pots. */
  private collect() {
    const sorted = [...this.players].sort((a, b) => b.committed - a.committed)
    const top = sorted[0]!
    const second = sorted[1]?.committed ?? 0
    if (top.committed > second) {
      const refund = top.committed - second
      top.committed -= refund
      top.total -= refund
      top.stack += refund
      if (top.stack > 0) top.allIn = false
      this.emit({ type: 'uncalled-returned', seat: top.seat, amount: refund, stack: top.stack })
    }
    const collected = this.players.filter((p) => p.committed > 0).map((p) => ({ seat: p.seat, amount: p.committed }))
    this.pots = buildPots(this.players.map((p) => ({ seat: p.seat, amount: p.total, folded: p.folded })))
    for (const p of this.players) {
      p.committed = 0
      p.acted = false
      p.raiseLocked = false
    }
    this.currentBet = 0
    this.lastRaise = this.bigBlind
    if (collected.length)
      this.emit({ type: 'bets-collected', street: this.streetName(), collected, pots: this.pots.map((pot) => ({ ...pot })) })
  }

  private dealStreet() {
    const next: Record<string, Exclude<Street, 'preflop'>> = { preflop: 'flop', flop: 'turn', turn: 'river' }
    const street = next[this.stage]!
    this.emit({ type: 'burn', card: hide(this.shoe.draw()) })
    const count = street === 'flop' ? 3 : 1
    const cards = Array.from({ length: count }, () => this.shoe.draw())
    this.board.push(...cards)
    this.stage = street
    this.emit({ type: 'street', street, cards: cards.map(show), board: this.board.map(show) })
  }

  private endStreet() {
    this.collect()
    const actors = this.players.filter((p) => this.canAct(p))
    if (this.stage === 'river') {
      this.showdown()
      return
    }
    if (actors.length <= 1) {
      while (this.board.length < 5) this.dealStreet()
      this.showdown()
      return
    }
    for (const p of this.players) p.lastAction = p.folded ? 'fold' : p.allIn ? 'all-in' : undefined
    this.dealStreet()
    this.toAct = this.next(this.button, (p) => this.canAct(p))!.seat
    this.emitTurn()
  }

  private finishUncontested() {
    const winner = this.live[0]!
    const amount = this.pots.reduce((sum, pot) => sum + pot.amount, 0)
    winner.stack += amount
    winner.won += amount
    this.emit({
      type: 'pot-awarded',
      potIndex: 0,
      amount,
      eligible: [winner.seat],
      winners: [{ seat: winner.seat, amount }],
      uncontested: true,
    })
    this.finish([winner.seat])
  }

  private showdown() {
    this.stage = 'showdown'
    const order = leftOfButton(this.button, this.tableSize)
    const contenders = order.map((seat) => this.player(seat)).filter((p): p is PlayerState => !!p && !p.folded)
    const ranks = new Map<number, HandRank>()
    const hands: ShownHand[] = contenders.map((p) => {
      const rank = evaluate7([...p.hole, ...this.board])
      ranks.set(p.seat, rank)
      p.shown = { seat: p.seat, cards: p.hole.map(show), category: rank.category, name: rank.name, bestIds: rank.best.map((c) => c.id) }
      return p.shown
    })
    this.emit({ type: 'showdown', hands })
    const scores = new Map([...ranks].map(([seat, rank]) => [seat, rank.score]))
    const awards = awardPots(this.pots, scores, order)
    const winners = new Set<number>()
    for (const award of [...awards].reverse()) {
      for (const w of award.winners) {
        const p = this.player(w.seat)!
        p.stack += w.amount
        p.won += w.amount
        winners.add(w.seat)
      }
      const first = award.winners[0]
      const rank = first ? ranks.get(first.seat) : undefined
      if (award.potIndex === 0 && rank) this.winningIds = rank.best.map((c) => c.id)
      this.emit({
        type: 'pot-awarded',
        potIndex: award.potIndex,
        amount: award.amount,
        eligible: award.eligible,
        winners: award.winners,
        handName: rank?.name,
        bestIds: rank?.best.map((c) => c.id),
        uncontested: award.eligible.length === 1,
      })
    }
    this.finish([...winners])
  }

  private finish(winners: number[]) {
    this.stage = 'done'
    this.toAct = undefined
    for (const p of this.players) p.total = 0
    this.pots = []
    this.emit({ type: 'hand-end', handId: this.handId, stacks: this.players.map((p) => ({ seat: p.seat, stack: p.stack })), winners })
  }
}

/**
 * The hole cards of `p` as `viewer` may see them: own cards and cards shown at
 * showdown in full, others hidden, folded hands mucked (none).
 */
export function visibleHole(p: PlayerState, viewer: number | undefined): SeenCard[] {
  if (p.folded) return []
  if (p.seat === viewer || p.shown) return p.hole.map(show)
  return p.hole.map(hide)
}

/** What `viewer` may see of a truth event. Pass `undefined` for a spectator. */
export function redactEvent(event: PokerEvent, viewer: number | undefined): PokerEvent {
  if (event.type === 'hole-dealt' && event.seat !== viewer) return { ...event, card: hide(event.card) }
  return event
}
