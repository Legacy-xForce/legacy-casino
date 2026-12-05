/**
 * A wheel everyone shares, around the clock: a round every `everyMs`. It commits to
 * its seed as bets open; when they close the seed decides the round, and it is
 * settled at once, or, when a backer still has a choice to make, when that window
 * ends. What differs between games is in `WheelRules`; the wire format is
 * `src/shared/wheel.ts`.
 *
 * The seed of an open round lives only in this process. After a restart the round
 * is voided and its stakes returned (`voidAbandonedRounds`), and the wheel goes on.
 */
import { randomUUID } from 'node:crypto'
import type { Db, GameKind, Prisma } from '../db.ts'
import { ApiError } from '../errors.ts'
import { openRound, placeBet, settleRound, voidRound, type OpenedRound } from '../ledger/rounds.ts'
import { describeError, type Logger } from '../log.ts'
import type { ApiMember, WheelBetResult, WheelOpenMessage, WheelSpinMessage, WheelStateMessage } from '../shared.ts'

const ROOM = 'lobby'
const HISTORY = 12
/** At least this long between rounds, however late the last one ended. */
const MIN_PAUSE_MS = 5_000

/** What a game's rules hand back per winning bet, by account id. */
export interface WheelPayout {
  userId: string
  betKey: string
  amount: number
}

export interface WheelRules<B extends { userId: string }, R, P, W, E extends object, H> {
  game: GameKind
  /** Names the events: `<name>:open`. */
  name: string
  bettingMs: number
  /** Most one member may have on one bet. */
  maxPerBet: number
  stake(userId: string, betKey: string, amount: number): B
  /** The round a seed decides. */
  decide(seed: string, roundId: string, options: { startedAt: number; startAngle: number }): R
  restAngle(round: R): number
  /** What a client needs to show the spin. `hidden` while choices are open. */
  payload(round: R, hidden: boolean): P
  /** When this round waits for choices, the moment the window ends. */
  deadline(round: R, bets: B[]): number | null
  /** Whether `member` (account id) may make `choice`; throws why not. */
  checkChoice(round: R, bets: B[], member: string, choice: unknown): void
  settle(round: R, bets: B[], choices: Record<string, unknown>): { winners: W[]; payouts: WheelPayout[] }
  /** Parts of the outcome beyond winners and seed. */
  reveal(round: R): E
  /** Kept on the round. */
  result(round: R, winners: W[], choices: Record<string, unknown>): object
  past(result: unknown): H
}

type Outcome<W, E> = E & { roundId: string; winners: W[]; seed: string }

interface Betting {
  phase: 'betting'
  round: OpenedRound
  closesAt: number
  /** Bets being written; closing waits for them. */
  writing: Set<Promise<unknown>>
}

interface Spun<B, R, P, W, E> {
  round: OpenedRound
  decided: R
  /** Stakes by account id. */
  bets: B[]
  /** Account id to our user id. */
  ids: Map<string, string>
  message: WheelSpinMessage<B, P, Outcome<W, E>>
}

export interface WheelDeps {
  db: Db
  log: Logger
  live: Broadcast
  everyMs: number
  now?: () => number
}

/** What a game everyone watches sends through the live connection (`live/hub.ts`). */
export interface Broadcast {
  /** To everyone watching a room. */
  publish(room: string, event: string, payload: unknown): void
  /** To one member's connections only. */
  tell(userId: string, event: string, payload: unknown): void
}

export function createWheel<B extends { userId: string }, R, P, W, E extends object, H>(
  rules: WheelRules<B, R, P, W, E, H>,
  { db, log, live, everyMs, now = Date.now }: WheelDeps,
) {
  type Picking = Spun<B, R, P, W, E> & { phase: 'picking'; deadline: number; choices: Record<string, unknown> }
  type State = { phase: 'idle' } | { phase: 'closing' } | Betting | Picking | (Spun<B, R, P, W, E> & { phase: 'shown' })

  let state: State = { phase: 'idle' }
  let restAngle = 0
  let nextOpensAt: number | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let running = false

  const say = (event: string, payload: unknown) => live.publish(ROOM, `${rules.name}:${event}`, payload)

  async function felt(roundId: string) {
    const rows = await db.gameBet.findMany({ where: { roundId }, include: { user: true }, orderBy: { createdAt: 'asc' } })
    const members = new Map<string, ApiMember>()
    const ids = new Map<string, string>()
    const bets = rows.map(({ user, betKey, amount }) => {
      const { oidcSub: id, username, displayName, avatarUrl } = user
      members.set(id, { id, username, displayName, avatarUrl })
      ids.set(id, user.id)
      return rules.stake(id, betKey, amount.toNumber())
    })
    return { bets, members: [...members.values()], ids }
  }

  async function openMessage({ round, closesAt }: Betting): Promise<WheelOpenMessage<B>> {
    const { bets, members } = await felt(round.id)
    return { roundId: round.id, seedHash: round.seedHash, closesAt, serverNow: now(), bets, members }
  }

  /** Opens bets on a new round. */
  async function open() {
    if (state.phase === 'betting' || state.phase === 'closing' || state.phase === 'picking') throw new Error('a round is under way')
    const round = await db.$transaction((tx) => openRound(tx, { game: rules.game }))
    const betting: Betting = { phase: 'betting', round, closesAt: now() + rules.bettingMs, writing: new Set() }
    state = betting
    nextOpensAt = null
    say('open', await openMessage(betting))
    return betting
  }

  async function abandon(roundId: string, error: unknown) {
    log.error('wheel round voided', { game: rules.game, roundId, error: describeError(error) })
    state = { phase: 'idle' }
    // If this fails too, the next start voids the round.
    await db
      .$transaction((tx) => voidRound(tx, roundId))
      .catch((failure: unknown) => log.error('voiding failed', { roundId, error: describeError(failure) }))
    say('void', { roundId })
  }

  /** Pays the round and tells its winners. Null when the ledger voided it. */
  async function pay({ round, decided, bets, ids }: Spun<B, R, P, W, E>, choices: Record<string, unknown>) {
    const { winners, payouts } = rules.settle(decided, bets, choices)
    const ending = await db.$transaction((tx) =>
      settleRound(tx, {
        roundId: round.id,
        seed: round.seed,
        result: JSON.parse(JSON.stringify(rules.result(decided, winners, choices))) as Prisma.InputJsonObject,
        payouts: payouts.map((payout) => ({ ...payout, userId: ids.get(payout.userId)! })),
      }),
    )
    if (ending.status === 'VOID') {
      log.error('wheel round voided: payout above the ceiling', { game: rules.game, roundId: round.id })
      say('void', { roundId: round.id })
      return null
    }
    const totals = new Map<string, number>()
    for (const { userId, amount } of payouts) totals.set(ids.get(userId)!, (totals.get(ids.get(userId)!) ?? 0) + amount)
    for (const [userId, amount] of totals) {
      const { balance } = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { balance: true } })
      live.tell(userId, `${rules.name}:paid`, { roundId: round.id, amount, balance: balance.toNumber() })
    }
    return { ...rules.reveal(decided), roundId: round.id, winners, seed: round.seed } as Outcome<W, E>
  }

  /** Closes bets, spins, and settles unless choices are still to come. */
  async function close() {
    if (state.phase !== 'betting') return
    const { round, writing } = state
    state = { phase: 'closing' }
    try {
      await Promise.allSettled([...writing])
      const { bets, members, ids } = await felt(round.id)
      const decided = rules.decide(round.seed, round.id, { startedAt: now(), startAngle: restAngle })
      restAngle = rules.restAngle(decided)
      const deadline = rules.deadline(decided, bets)
      const message: WheelSpinMessage<B, P, Outcome<W, E>> = {
        roundId: round.id,
        serverNow: now(),
        payload: rules.payload(decided, deadline !== null),
        bets,
        members,
        pickDeadline: deadline,
        outcome: null,
      }
      const spun = { round, decided, bets, ids, message }
      if (deadline !== null) {
        state = { ...spun, phase: 'picking', deadline, choices: {} }
      } else {
        message.outcome = await pay(spun, {})
        if (!message.outcome) return void (state = { phase: 'idle' })
        state = { ...spun, phase: 'shown' }
      }
      say('spin', message)
    } catch (error) {
      await abandon(round.id, error)
    }
  }

  /** Ends the window for choices: they are settled and the rest of the round shown. */
  async function reveal() {
    if (state.phase !== 'picking') return
    const picking = state
    state = { phase: 'closing' }
    try {
      const outcome = await pay(picking, picking.choices)
      if (!outcome) return void (state = { phase: 'idle' })
      const message = { ...picking.message, payload: rules.payload(picking.decided, false), outcome }
      state = { ...picking, message, phase: 'shown' }
      say('outcome', outcome)
    } catch (error) {
      await abandon(picking.round.id, error)
    }
  }

  const closed = () => new ApiError('round_closed', 'Bets are closed')

  async function bet(userId: string, roundId: string, betKey: string, amount: number): Promise<WheelBetResult> {
    const betting = state
    if (betting.phase !== 'betting' || betting.round.id !== roundId || now() >= betting.closesAt) throw closed()
    const write = db.$transaction(async (tx) => {
      const posted = await placeBet(tx, { roundId, userId, betKey, amount, addition: randomUUID() })
      const held = await tx.gameBet.findUniqueOrThrow({ where: { roundId_userId_betKey: { roundId, userId, betKey } } })
      if (held.amount.greaterThan(rules.maxPerBet)) throw new ApiError('bad_request', `One bet takes at most ${rules.maxPerBet} chips`)
      return { balance: posted.balance.toNumber() }
    })
    betting.writing.add(write)
    try {
      const result = await write
      const { bets, members } = await felt(roundId)
      say('bets', { roundId, bets, members })
      return result
    } finally {
      betting.writing.delete(write)
    }
  }

  /** The account id this user bets under in the round on screen. */
  const accountOf = (picking: Picking, userId: string) => [...picking.ids].find(([, id]) => id === userId)?.[0]

  function choose(userId: string, roundId: string, choice: unknown) {
    if (state.phase !== 'picking' || state.round.id !== roundId || now() >= state.deadline) {
      throw new ApiError('round_closed', 'Picks are closed')
    }
    const member = accountOf(state, userId) ?? ''
    rules.checkChoice(state.decided, state.bets, member, choice)
    state.choices[member] = choice
  }

  async function snapshot(userId: string) {
    const current = state
    const spin = current.phase === 'picking' || current.phase === 'shown' ? { ...current.message, serverNow: now() } : null
    const past = await db.gameRound.findMany({
      where: { game: rules.game, status: 'SETTLED', ...(spin ? { id: { not: spin.roundId } } : {}) },
      orderBy: { startedAt: 'desc' },
      take: HISTORY,
      select: { result: true },
    })
    const member = current.phase === 'picking' ? accountOf(current, userId) : undefined
    const answer: WheelStateMessage<B, typeof spin, H> = {
      serverNow: now(),
      nextOpensAt,
      open: current.phase === 'betting' ? await openMessage(current) : null,
      spin,
      history: past.map((round) => rules.past(round.result)),
    }
    return { ...answer, pick: current.phase === 'picking' && member ? (current.choices[member] ?? null) : null }
  }

  const wait = (until: number) => new Promise<void>((resolve) => (timer = setTimeout(resolve, Math.max(0, until - now()))))

  async function run() {
    while (running) {
      const openedAt = now()
      try {
        const betting = await open()
        await wait(betting.closesAt)
        if (!running) return
        await close()
        const after = state as State
        if (after.phase === 'picking') {
          await wait(after.deadline)
          if (!running) return
          await reveal()
        }
      } catch (error) {
        log.error('wheel round failed', { game: rules.game, error: describeError(error) })
      }
      if (!running) return
      nextOpensAt = Math.max(openedAt + everyMs, now() + MIN_PAUSE_MS)
      await wait(nextOpensAt)
    }
  }

  return {
    open,
    close,
    reveal,
    bet,
    choose,
    snapshot,
    /** Runs rounds until `stop`. */
    start() {
      if (running) return
      running = true
      void run()
    },
    stop() {
      running = false
      clearTimeout(timer)
    },
  }
}
