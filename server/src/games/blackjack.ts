/**
 * The blackjack table (PLAN.md §7.1). The rules are `src/shared/blackjack/`; this
 * holds the seats, the clocks and the chips. Everything that changes the table runs
 * one at a time, and each stake is in the ledger before the cards move on it.
 *
 * A hand is dealt from a six-deck shoe shuffled from the round's committed seed, so
 * the revealed seed and the recorded moves replay it. Seats live in this process: a
 * restart empties them and voids the hand in play.
 *
 * A seat is given up after two missed hands (dealt without a bet from it, or with a
 * decision left to time out), or after two minutes without a connection while it has
 * nothing at stake.
 */
import { z } from '@hono/zod-openapi'
import type { Db, Prisma, Tx } from '../db.ts'
import { ApiError } from '../errors.ts'
import { openRound, placeBet, settleRound, voidRound, type OpenedRound, type Payout } from '../ledger/rounds.ts'
import type { Intents } from '../live/intents.ts'
import { describeError, type Logger } from '../log.ts'
import { roundRng } from '../rng.ts'
import {
  BLACKJACK_RULES,
  BlackjackRound,
  Shoe,
  visibleValue,
  type ApiMember,
  type BlackjackActData,
  type BlackjackBetData,
  type BlackjackBoard,
  type BlackjackEvent,
  type BlackjackInsureData,
  type BlackjackMove,
  type BlackjackResult,
  type BlackjackSitData,
  type BlackjackTurn,
  type BlackjackUpdate,
} from '../shared.ts'
import type { Broadcast } from './wheel.ts'

const ROOM = 'lobby'
export const BETTING_MS = 15_000
/** How long a settled hand stays on the felt, after the time it takes to watch it. */
export const SHOWING_MS = 4_000
export const OFFLINE_MS = 120_000
const MISSED_HANDS = 2
const TICK_MS = 250

/** Roughly what the table takes to show an event; decisions wait this much longer. */
const watchMs = (steps: { event: BlackjackEvent }[]) =>
  Math.min(
    12_000,
    steps.reduce((sum, { event }) => sum + (event.type === 'card-dealt' ? 450 : event.type === 'hole-revealed' ? 700 : 250), 0),
  )

export type DealShoe = (seed: string, roundId: string) => Shoe

export const dealShoe: DealShoe = (seed, roundId) => {
  const rng = roundRng(seed, roundId)
  return new Shoe({ decks: BLACKJACK_RULES.decks, penetration: 1, rng: () => rng.next(), prefix: roundId.slice(0, 8) })
}

interface Seat {
  userId: string
  member: ApiMember
  stack: number
  missed: number
  /** Local time this member was last seen to have gone; null while connected. */
  goneSince: number | null
}

interface Hand {
  round: OpenedRound
  bets: Map<number, number>
  /** Set once dealt. */
  engine: BlackjackRound | null
  shoe: Shoe | null
  closesAt: number
  turn: BlackjackTurn | null
  clearAt: number | null
  payouts: Map<string, { userId: string; amount: number }>
  actions: { seat: number; move: string; auto: boolean }[]
  timedOut: Set<number>
  /**
   * Chips each dealt seat has for this hand: what its member held plus what the hand
   * had taken. The engine counts its own stakes against it, so a move is judged the
   * same before and after the ledger has taken the chips for it.
   */
  purses: Map<number, number>
}

export interface TableDeps {
  db: Db
  log: Logger
  live: Broadcast & { online(userId: string): boolean }
  now?: () => number
  shoe?: DealShoe
}

const emptyDealer = () => ({ cards: [], holeRevealed: false, visibleTotal: 0, soft: false, bust: false })

export function createBlackjackTable({ db, log, live, now = Date.now, shoe = dealShoe }: TableDeps) {
  const seats: (Seat | null)[] = Array.from({ length: BLACKJACK_RULES.seats }, () => null)
  let hand: Hand | null = null
  let handNo = 0
  let version = 0
  let steps: BlackjackUpdate['steps'] = []
  let queue: Promise<unknown> = Promise.resolve()
  let timer: ReturnType<typeof setInterval> | undefined

  function inTurn<T>(run: () => Promise<T>): Promise<T> {
    const next = queue.then(run, run)
    queue = next.catch(() => {})
    return next
  }

  const seatOf = (userId: string) => seats.findIndex((seat) => seat?.userId === userId)
  const size = BLACKJACK_RULES.decks * 52

  function board(): BlackjackBoard {
    const engine = hand?.engine ?? null
    const dealer = engine ? engine.dealerView() : []
    const shown = visibleValue(dealer)
    return {
      roundId: hand?.round.id ?? null,
      handNo,
      phase: engine ? engine.phase : 'WAITING_FOR_BETS',
      seats: seats.map((seat, index) => {
        const dealt = engine?.seatRound(index)
        return {
          seat: index,
          userId: seat?.member.id ?? null,
          connected: seat ? seat.goneSince === null : false,
          stack: seat?.stack ?? 0,
          bet: seat ? (hand?.bets.get(index) ?? 0) : 0,
          playing: !!dealt,
          hands: engine ? engine.handViews(index) : [],
          insurance: dealt?.insurance ?? 0,
          insuranceDecided: dealt?.insuranceDecided ?? false,
        }
      }),
      dealer: engine
        ? {
            cards: dealer,
            holeRevealed: engine.holeRevealed,
            visibleTotal: shown.total,
            soft: shown.soft,
            bust: shown.total > 21,
          }
        : emptyDealer(),
      shoe: { remaining: hand?.shoe?.remaining ?? size, size, cutCard: 0 },
    }
  }

  function update(taken: BlackjackUpdate['steps'], voided = false): BlackjackUpdate {
    return {
      version,
      serverNow: now(),
      steps: taken,
      board: board(),
      turn: hand?.turn ?? null,
      closesAt: hand && !hand.engine ? hand.closesAt : null,
      members: seats.flatMap((seat) => (seat ? [seat.member] : [])),
      ...(voided ? { voided } : {}),
    }
  }

  function publish(voided = false) {
    version += 1
    live.publish(ROOM, 'blackjack:update', update(steps.splice(0), voided))
  }

  const emit = (event: BlackjackEvent) => {
    if (!hand) return
    if (event.type === 'hand-settled') pay(`seat:${event.seat}`, event.seat, event.paid)
    if (event.type === 'insurance-settled') pay(`seat:${event.seat}:insurance`, event.seat, event.paid)
    steps.push({ event, board: board() })
  }

  function pay(betKey: string, index: number, amount: number) {
    if (amount <= 0 || !hand) return
    const owed = hand.payouts.get(betKey) ?? { userId: seats[index]!.userId, amount: 0 }
    owed.amount += amount
    hand.payouts.set(betKey, owed)
  }

  async function readStacks() {
    const ids = seats.flatMap((seat) => (seat ? [seat.userId] : []))
    const users = await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, balance: true } })
    for (const seat of seats) if (seat) seat.stack = users.find((user) => user.id === seat.userId)?.balance.toNumber() ?? 0
  }

  async function abandon(error: unknown) {
    const lost = hand
    if (!lost) return
    log.error('blackjack hand voided', { roundId: lost.round.id, error: describeError(error) })
    hand = null
    steps = []
    // If this fails too, the next start voids the round.
    await db
      .$transaction((tx) => voidRound(tx, lost.round.id))
      .catch((failure: unknown) => log.error('voiding failed', { roundId: lost.round.id, error: describeError(failure) }))
    await readStacks().catch(() => {})
    publish(true)
  }

  /** Brings the seats' chips and the hand's purses up to date with the ledger. */
  async function count() {
    await readStacks()
    for (const index of hand!.bets.keys()) {
      const staked = hand!.engine?.seatRound(index)?.staked ?? hand!.bets.get(index)!
      hand!.purses.set(index, (seats[index]?.stack ?? 0) + staked)
    }
  }

  /** After the engine has moved: sets the next clock, or settles. */
  async function proceed() {
    const current = hand!
    const engine = current.engine!
    const next = engine.pending()
    if (next) {
      current.turn = {
        seat: next.seat,
        kind: next.kind,
        deadline: now() + watchMs(steps) + BLACKJACK_RULES.turnMs,
        ...(next.kind === 'play'
          ? { handId: next.handId, handIndex: next.handIndex, legal: next.legal, amount: 0, evenMoney: false }
          : { legal: [] as BlackjackMove[], amount: next.amount, evenMoney: next.evenMoney }),
      }
      return publish()
    }
    current.turn = null
    current.clearAt = now() + watchMs(steps) + SHOWING_MS
    const payouts: Payout[] = [...current.payouts].map(([betKey, owed]) => ({ betKey, ...owed }))
    const result = {
      handNo,
      dealer: engine.dealer,
      seats: engine.seats.map(({ seat }) => ({ seat, userId: seats[seat]!.member.id, hands: engine.handViews(seat) })),
      actions: current.actions,
    }
    const ending = await db.$transaction((tx) =>
      settleRound(tx, {
        roundId: current.round.id,
        seed: current.round.seed,
        result: JSON.parse(JSON.stringify(result)) as Prisma.InputJsonObject,
        payouts,
      }),
    )
    if (ending.status === 'VOID') return abandon(new Error('payout above the ceiling'))
    await readStacks()
    const totals = new Map<string, number>()
    for (const { userId, amount } of payouts) totals.set(userId, (totals.get(userId) ?? 0) + amount)
    for (const [userId, amount] of totals) {
      const balance = seats.find((seat) => seat?.userId === userId)!.stack
      live.tell(userId, 'blackjack:paid', { roundId: current.round.id, amount, balance })
    }
    publish()
  }

  /** Runs a move of the engine; anything unexpected cancels the hand. */
  async function play(move: () => void) {
    try {
      move()
      await proceed()
    } catch (error) {
      await abandon(error)
    }
  }

  async function deal() {
    const current = hand!
    seats.forEach((seat, index) => {
      if (!seat || current.bets.has(index)) return
      seat.missed += 1
      if (seat.missed >= MISSED_HANDS) seats[index] = null
    })
    handNo += 1
    await count()
    await play(() => {
      current.shoe = shoe(current.round.seed, current.round.id)
      current.engine = new BlackjackRound({
        roundId: current.round.id,
        handNo,
        shoe: current.shoe,
        seats: [...current.bets].map(([seat, bet]) => ({ seat, bet })),
        emit,
        canAfford: (seat, amount) => current.purses.get(seat)! - current.engine!.seatRound(seat)!.staked >= amount,
      })
      current.engine.start()
    })
  }

  const everyoneIn = () => seats.every((seat, index) => !seat || seat.goneSince !== null || hand!.bets.has(index))

  function leaveSeat(index: number) {
    seats[index] = null
  }

  async function clear() {
    const done = hand!
    seats.forEach((seat, index) => {
      if (!seat || !done.bets.has(index)) return
      seat.missed = done.timedOut.has(index) ? seat.missed + 1 : 0
      if (seat.missed >= MISSED_HANDS) leaveSeat(index)
    })
    hand = null
    steps.push({ event: { type: 'table-cleared' }, board: board() })
    publish()
  }

  /** Moves the table on to wherever the clock has reached. */
  function advance() {
    return inTurn(async () => {
      let changed = false
      seats.forEach((seat, index) => {
        if (!seat) return
        const online = live.online(seat.userId)
        if (online !== (seat.goneSince === null)) changed = true
        seat.goneSince = online ? null : (seat.goneSince ?? now())
        if (seat.goneSince !== null && now() - seat.goneSince >= OFFLINE_MS && !hand?.bets.has(index)) {
          leaveSeat(index)
          changed = true
        }
      })
      if (hand && !hand.engine && (now() >= hand.closesAt || everyoneIn())) return deal()
      if (hand?.turn && now() >= hand.turn.deadline) {
        const { seat } = hand.turn
        hand.timedOut.add(seat)
        hand.actions.push({ seat, move: 'timeout', auto: true })
        return play(() => void hand!.engine!.timeout())
      }
      if (hand?.clearAt && now() >= hand.clearAt) return clear()
      if (changed) publish()
    })
  }

  const balanceOf = async (tx: Db | Tx, userId: string) =>
    (await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { balance: true } })).balance.toNumber()

  function sit(userId: string, { seat: index }: BlackjackSitData) {
    return inTurn(async () => {
      if (seatOf(userId) >= 0) throw new ApiError('bad_request', 'You already have a seat')
      if (seats[index]) throw new ApiError('bad_request', 'That seat is taken')
      const user = await db.user.findUniqueOrThrow({ where: { id: userId } })
      const { oidcSub: id, username, displayName, avatarUrl } = user
      seats[index] = {
        userId,
        member: { id, username, displayName, avatarUrl },
        stack: user.balance.toNumber(),
        missed: 0,
        goneSince: null,
      }
      publish()
      return {}
    })
  }

  function leave(userId: string) {
    return inTurn(async () => {
      const index = seatOf(userId)
      if (index < 0) return {}
      if (hand?.bets.has(index) && !hand.clearAt) throw new ApiError('bad_request', 'Your bet is on this hand')
      hand?.bets.delete(index)
      leaveSeat(index)
      publish()
      return {}
    })
  }

  function bet(userId: string, { amount }: BlackjackBetData): Promise<BlackjackResult> {
    return inTurn(async () => {
      const index = seatOf(userId)
      if (index < 0) throw new ApiError('forbidden', 'Take a seat first')
      if (hand && (hand.engine || now() >= hand.closesAt)) throw new ApiError('round_closed', 'Bets are closed until the next hand')
      if (hand?.bets.has(index)) throw new ApiError('bad_request', 'Your bet is already down')
      const open = hand
      const placed = await db.$transaction(async (tx) => {
        const round = open?.round ?? (await openRound(tx, { game: 'BLACKJACK' }))
        const posted = await placeBet(tx, { roundId: round.id, userId, betKey: `seat:${index}`, amount })
        return { round, balance: posted.balance.toNumber() }
      })
      hand ??= {
        round: placed.round,
        bets: new Map(),
        engine: null,
        shoe: null,
        closesAt: now() + BETTING_MS,
        turn: null,
        clearAt: null,
        payouts: new Map(),
        actions: [],
        timedOut: new Set(),
        purses: new Map(),
      }
      hand.bets.set(index, amount)
      const seat = seats[index]!
      seat.stack = placed.balance
      seat.missed = 0
      seat.goneSince = null
      if (everyoneIn()) await deal()
      else publish()
      return { balance: await balanceOf(db, userId) }
    })
  }

  /** The decision `userId` is being asked for in `roundId`. */
  function asked(userId: string, roundId: string, kind: 'play' | 'insurance') {
    const turn = hand?.turn
    if (!turn || hand!.round.id !== roundId || turn.kind !== kind || seats[turn.seat]?.userId !== userId || now() >= turn.deadline) {
      throw new ApiError('round_closed', 'It is not your turn')
    }
    return turn
  }

  /** Puts more chips behind a decision before the engine acts on it. */
  async function raise(userId: string, betKey: string, amount: number) {
    const current = hand!
    const posted = await db.$transaction((tx) =>
      placeBet(tx, { roundId: current.round.id, userId, betKey, amount, addition: String(current.actions.length) }),
    )
    seats[current.turn!.seat]!.stack = posted.balance.toNumber()
  }

  function act(userId: string, roundId: string, { move }: BlackjackActData): Promise<BlackjackResult> {
    return inTurn(async () => {
      const turn = asked(userId, roundId, 'play')
      await count()
      if (!turn.legal.includes(move)) throw new ApiError('bad_request', 'That move is not open to this hand')
      if (move === 'double' || move === 'split') {
        const extra = hand!.engine!.seatRound(turn.seat)!.hands[turn.handIndex!]!.bet
        await raise(userId, `seat:${turn.seat}`, extra)
      }
      hand!.actions.push({ seat: turn.seat, move, auto: false })
      await play(() => {
        if (!hand!.engine!.act(turn.seat, move)) throw new Error('the engine refused a legal move')
      })
      return { balance: await balanceOf(db, userId) }
    })
  }

  function insure(userId: string, roundId: string, { take }: BlackjackInsureData): Promise<BlackjackResult> {
    return inTurn(async () => {
      const turn = asked(userId, roundId, 'insurance')
      await count()
      if (take && !turn.evenMoney) await raise(userId, `seat:${turn.seat}:insurance`, turn.amount)
      hand!.actions.push({ seat: turn.seat, move: take ? 'insure' : 'decline', auto: false })
      await play(() => {
        if (!hand!.engine!.insurance(turn.seat, take)) throw new Error('the engine refused the answer')
      })
      return { balance: await balanceOf(db, userId) }
    })
  }

  return {
    sit,
    leave,
    bet,
    act,
    insure,
    advance,
    snapshot: () => inTurn(async () => update([])),
    start() {
      timer ??= setInterval(
        () => void advance().catch((error) => log.error('blackjack clock failed', { error: describeError(error) })),
        TICK_MS,
      )
    },
    stop() {
      clearInterval(timer)
      timer = undefined
    },
  }
}

export type BlackjackTable = ReturnType<typeof createBlackjackTable>

const Sit = z.object({
  seat: z
    .int()
    .min(0)
    .max(BLACKJACK_RULES.seats - 1),
}) satisfies z.ZodType<BlackjackSitData>
const Bet = z.object({ amount: z.int().min(BLACKJACK_RULES.minBet).max(BLACKJACK_RULES.maxBet) }) satisfies z.ZodType<BlackjackBetData>
const Act = z.object({ move: z.enum(['hit', 'stand', 'double', 'split']) }) satisfies z.ZodType<BlackjackActData>
const Insure = z.object({ take: z.boolean() }) satisfies z.ZodType<BlackjackInsureData>

export function registerBlackjack(intents: Intents, table: BlackjackTable) {
  intents.register('BJ_SIT', { data: Sit, handle: ({ userId, data }) => table.sit(userId, data) })
  intents.register('BJ_LEAVE', { data: z.object({}).optional(), handle: ({ userId }) => table.leave(userId) })
  intents.register('BJ_BET', { data: Bet, handle: ({ userId, data }) => table.bet(userId, data) })
  intents.register('BJ_ACT', { data: Act, inRound: true, handle: ({ userId, roundId, data }) => table.act(userId, roundId!, data) })
  intents.register('BJ_INSURE', {
    data: Insure,
    inRound: true,
    handle: ({ userId, roundId, data }) => table.insure(userId, roundId!, data),
  })
}
