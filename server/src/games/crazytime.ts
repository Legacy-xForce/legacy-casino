/**
 * Crazy Time, around the clock (PLAN.md §7.2): one wheel, a round every
 * `everyMs`. A round commits to its seed as bets open; when they close the seed
 * decides wheel, top slot and bonus, and the round is settled at once, or, if a
 * backer has a tile or flapper to pick, when the pick window ends. Wire format:
 * `src/shared/crazytime/live.ts`.
 *
 * The seed of an open round lives only in this process. After a restart the round
 * is voided and its stakes returned (`voidAbandonedRounds`), and the wheel goes on.
 */
import { randomUUID } from 'node:crypto'
import { z } from '@hono/zod-openapi'
import type { Db, Prisma } from '../db.ts'
import { ApiError } from '../errors.ts'
import { openRound, placeBet, settleRound, voidRound, type OpenedRound } from '../ledger/rounds.ts'
import type { Intents } from '../live/intents.ts'
import { describeError, type Logger } from '../log.ts'
import { roundRng } from '../rng.ts'
import {
  CRAZY_SPOTS,
  createRoundPayload,
  isValidPick,
  needsPick,
  resolveRound,
  settleCrazy,
  TIMING,
  type ApiMember,
  type BonusPick,
  type CrazyBet,
  type CrazyBetData,
  type CrazyBetResult,
  type CrazyOpenMessage,
  type CrazyOutcomeMessage,
  type CrazyPickData,
  type CrazyRound,
  type CrazyRoundPayload,
  type CrazySpinMessage,
  type CrazySpot,
  type CrazyStateMessage,
} from '../shared.ts'
import type { Broadcast } from './table.ts'

const ROOM = 'lobby'
export const MAX_BET = 100_000
/** Time a client takes to show the spin, top slot and bonus entrance before the pick window. */
export const PICK_LEAD_MS = TIMING.spinMs + 8_000
const HISTORY = 12

export type DecideCrazy = (seed: string, roundId: string, options: { startedAt: number; startAngle: number }) => CrazyRoundPayload

/** The round a seed decides. */
export const decideCrazy: DecideCrazy = (seed, roundId, options) => createRoundPayload(roundRng(seed, roundId), { ...options, roundId })

interface Betting {
  phase: 'betting'
  round: OpenedRound
  closesAt: number
  /** Bets being written; closing waits for them. */
  writing: Set<Promise<unknown>>
}

interface Spun {
  round: OpenedRound
  resolved: CrazyRound
  /** Stakes by account id. */
  bets: CrazyBet[]
  members: ApiMember[]
  /** Account id to our user id. */
  ids: Map<string, string>
  message: CrazySpinMessage
}

interface Picking extends Spun {
  phase: 'picking'
  deadline: number
  picks: Record<string, BonusPick>
}

type State = { phase: 'idle' } | { phase: 'closing' } | Betting | Picking | (Spun & { phase: 'shown' })

export interface CrazyDeps {
  db: Db
  log: Logger
  live: Broadcast
  everyMs: number
  now?: () => number
  decide?: DecideCrazy
}

export function createCrazyTable({ db, log, live, everyMs, now = Date.now, decide = decideCrazy }: CrazyDeps) {
  let state: State = { phase: 'idle' }
  let restAngle = 0
  let nextOpensAt: number | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let running = false

  async function felt(roundId: string) {
    const rows = await db.gameBet.findMany({ where: { roundId }, include: { user: true }, orderBy: { createdAt: 'asc' } })
    const members = new Map<string, ApiMember>()
    const ids = new Map<string, string>()
    const bets = rows.map(({ user, betKey, amount }) => {
      const { oidcSub: id, username, displayName, avatarUrl } = user
      members.set(id, { id, username, displayName, avatarUrl })
      ids.set(id, user.id)
      return { userId: id, spot: betKey as CrazySpot, amount: amount.toNumber() }
    })
    return { bets, members: [...members.values()], ids }
  }

  async function openMessage({ round, closesAt }: Betting): Promise<CrazyOpenMessage> {
    const { bets, members } = await felt(round.id)
    return { roundId: round.id, seedHash: round.seedHash, closesAt, serverNow: now(), bets, members }
  }

  /** Opens bets on a new round. */
  async function open() {
    if (state.phase === 'betting' || state.phase === 'closing' || state.phase === 'picking') throw new Error('a round is under way')
    const round = await db.$transaction((tx) => openRound(tx, { game: 'CRAZY_TIME' }))
    const betting: Betting = { phase: 'betting', round, closesAt: now() + TIMING.bettingSeconds * 1000, writing: new Set() }
    state = betting
    nextOpensAt = null
    live.publish(ROOM, 'crazy:open', await openMessage(betting))
    return betting
  }

  async function abandon(roundId: string, error: unknown) {
    log.error('Crazy Time round voided', { roundId, error: describeError(error) })
    state = { phase: 'idle' }
    // If this fails too, the next start voids the round.
    await db
      .$transaction((tx) => voidRound(tx, roundId))
      .catch((failure: unknown) => log.error('voiding failed', { roundId, error: describeError(failure) }))
    live.publish(ROOM, 'crazy:void', { roundId })
  }

  /** Pays the round and tells its winners. Null when the ledger voided it. */
  async function pay(spun: Spun, picks: Record<string, BonusPick>): Promise<CrazyOutcomeMessage | null> {
    const { round, resolved, bets, ids } = spun
    const winners = settleCrazy(resolved, bets, picks)
    const ending = await db.$transaction((tx) =>
      settleRound(tx, {
        roundId: round.id,
        seed: round.seed,
        result: JSON.parse(JSON.stringify({ ...resolved, picks, winners })) as Prisma.InputJsonObject,
        payouts: winners.map((winner) => ({ userId: ids.get(winner.userId)!, betKey: resolved.winningSpot, amount: winner.amount })),
      }),
    )
    if (ending.status === 'VOID') {
      log.error('Crazy Time round voided: payout above the ceiling', { roundId: round.id })
      live.publish(ROOM, 'crazy:void', { roundId: round.id })
      return null
    }
    for (const winner of winners) {
      const userId = ids.get(winner.userId)!
      const { balance } = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { balance: true } })
      live.tell(userId, 'crazy:paid', { roundId: round.id, amount: winner.amount, balance: balance.toNumber() })
    }
    return { roundId: round.id, bonus: resolved.bonus, winners, seed: round.seed }
  }

  /** Closes bets, spins, and settles unless picks are still to come. */
  async function close() {
    if (state.phase !== 'betting') return
    const { round, writing } = state
    state = { phase: 'closing' }
    try {
      await Promise.allSettled([...writing])
      const { bets, members, ids } = await felt(round.id)
      const resolved = resolveRound(decide(round.seed, round.id, { startedAt: now(), startAngle: restAngle }))
      restAngle = ((resolved.targetAngle % 360) + 360) % 360
      const waits = needsPick(resolved) && bets.some((bet) => bet.spot === resolved.winningSpot)
      const deadline = waits ? resolved.startedAt + PICK_LEAD_MS + TIMING.pickWindowMs : null
      const { winningSegment, topSlot, startedAt, durationMs, startAngle, bonus } = resolved
      const payload = { roundId: round.id, winningSegment, topSlot, startedAt, durationMs, startAngle, bonus: waits ? null : bonus }
      const message: CrazySpinMessage = {
        roundId: round.id,
        serverNow: now(),
        payload,
        bets,
        members,
        pickDeadline: deadline,
        outcome: null,
      }
      const spun: Spun = { round, resolved, bets, members, ids, message }
      if (deadline !== null) {
        state = { ...spun, phase: 'picking', deadline, picks: {} }
      } else {
        message.outcome = await pay(spun, {})
        if (!message.outcome) return void (state = { phase: 'idle' })
        state = { ...spun, phase: 'shown' }
      }
      live.publish(ROOM, 'crazy:spin', message)
    } catch (error) {
      await abandon(round.id, error)
    }
  }

  /** Ends the pick window: the picks are settled and the bonus shown. */
  async function reveal() {
    if (state.phase !== 'picking') return
    const picking = state
    state = { phase: 'closing' }
    try {
      const outcome = await pay(picking, picking.picks)
      if (!outcome) return void (state = { phase: 'idle' })
      const message = { ...picking.message, payload: { ...picking.message.payload, bonus: outcome.bonus }, outcome }
      state = { ...picking, message, phase: 'shown' }
      live.publish(ROOM, 'crazy:outcome', outcome)
    } catch (error) {
      await abandon(picking.round.id, error)
    }
  }

  const closed = () => new ApiError('round_closed', 'Bets are closed')

  async function bet(userId: string, roundId: string, { spot, amount }: CrazyBetData): Promise<CrazyBetResult> {
    const betting = state
    if (betting.phase !== 'betting' || betting.round.id !== roundId || now() >= betting.closesAt) throw closed()
    const write = db.$transaction(async (tx) => {
      const posted = await placeBet(tx, { roundId, userId, betKey: spot, amount, addition: randomUUID() })
      return { balance: posted.balance.toNumber() }
    })
    betting.writing.add(write)
    try {
      const result = await write
      const { bets, members } = await felt(roundId)
      live.publish(ROOM, 'crazy:bets', { roundId, bets, members })
      return result
    } finally {
      betting.writing.delete(write)
    }
  }

  function backer(picking: Picking, userId: string) {
    const account = [...picking.ids].find(([, id]) => id === userId)?.[0]
    const backs = picking.bets.some((b) => b.userId === account && b.spot === picking.resolved.winningSpot)
    return backs ? account! : null
  }

  function pick(userId: string, roundId: string, { pick }: CrazyPickData) {
    if (state.phase !== 'picking' || state.round.id !== roundId || now() >= state.deadline) {
      throw new ApiError('round_closed', 'Picks are closed')
    }
    const account = backer(state, userId)
    if (!account) throw new ApiError('forbidden', 'Only a backer of this bonus picks')
    if (!isValidPick(state.resolved.bonus!.kind, pick)) throw new ApiError('bad_request', 'That is not a choice in this bonus')
    state.picks[account] = pick
    return { pick }
  }

  async function snapshot(userId: string): Promise<CrazyStateMessage> {
    const current = state
    const spin = current.phase === 'picking' || current.phase === 'shown' ? { ...current.message, serverNow: now() } : null
    const past = await db.gameRound.findMany({
      where: { game: 'CRAZY_TIME', status: 'SETTLED', ...(spin ? { id: { not: spin.roundId } } : {}) },
      orderBy: { startedAt: 'desc' },
      take: HISTORY,
      select: { result: true },
    })
    const account = current.phase === 'picking' ? backer(current, userId) : null
    return {
      serverNow: now(),
      nextOpensAt,
      open: current.phase === 'betting' ? await openMessage(current) : null,
      spin,
      pick: current.phase === 'picking' && account ? (current.picks[account] ?? null) : null,
      history: past.map((round) => (round.result as { winningSpot: CrazySpot }).winningSpot),
    }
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
        log.error('Crazy Time round failed', { error: describeError(error) })
      }
      nextOpensAt = Math.max(openedAt + everyMs, now() + 5_000)
      await wait(nextOpensAt)
    }
  }

  return {
    open,
    close,
    reveal,
    bet,
    pick,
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

export type CrazyTable = ReturnType<typeof createCrazyTable>

const BetData = z.object({
  spot: z.enum(CRAZY_SPOTS.map((spot) => spot.spot) as [CrazySpot, ...CrazySpot[]]),
  amount: z.int().min(1).max(MAX_BET),
}) satisfies z.ZodType<CrazyBetData>

const PickData = z.object({
  pick: z.union([z.int().min(0), z.enum(['green', 'blue', 'yellow'])]),
}) satisfies z.ZodType<CrazyPickData>

export function registerCrazyTime(intents: Intents, table: CrazyTable) {
  intents.register('CRAZY_BET', {
    data: BetData,
    inRound: true,
    handle: ({ userId, roundId, data }) => table.bet(userId, roundId!, data),
  })
  intents.register('CRAZY_PICK', {
    data: PickData,
    inRound: true,
    handle: async ({ userId, roundId, data }) => table.pick(userId, roundId!, data),
  })
}
